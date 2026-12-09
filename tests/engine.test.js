/* Rundown engine tests — plain Node, zero dependencies.
 * Run: node tests/engine.test.js
 * Proves:
 *  (a) Final budget lines sum EXACTLY to the input budget (incl. odd numbers).
 *  (b) Checklist deadlines are on/before the event date and counted back correctly.
 *  (c) Determinism: same brief twice -> byte-identical pipeline output.
 *  (d) The Devil's Advocate catches planted errors, and the revision fixes them.
 *  (e) The tight-budget advisory (B3) fires when catering per guest is too low.
 */
'use strict';
const E = require('../app/engine.js');

let passed = 0, failed = 0;
function ok(cond, name) {
  if (cond) { passed++; console.log('  ok  ' + name); }
  else { failed++; console.log('  FAIL ' + name); }
}
function eq(a, b, name) { ok(a === b, name + ' (got ' + a + ', want ' + b + ')'); }
function section(s) { console.log('\n== ' + s); }

const TYPE_KEYS = Object.keys(E.TYPES);
const BASE = { startTime: '16:00', city: 'Jakarta', title: 'Test Event', host: 'Tester' };

/* ---------- (a) budget sums exactly ---------- */
section('(a) budget lines sum exactly to the budget');
const BUDGETS = [20000, 9999, 123457, 1000003, 1, 7, 100, 55555];
for (const type of TYPE_KEYS) {
  for (const budget of BUDGETS) {
    const r = E.generate({ ...BASE, type, date: '2027-03-20', guests: 120, budget, currency: 'USD' });
    const sum = r.final.budget.lines.reduce((a, l) => a + l.amount, 0);
    eq(sum, budget, type + ' budget ' + budget + ' sums exactly');
    eq(r.final.budget.total, budget, type + ' budget ' + budget + ' total field');
    const cont = r.final.budget.lines.find(l => l.key === 'contingency');
    ok(!!cont && cont.amount >= Math.floor(budget * 0.05) || budget < 20,
      type + ' budget ' + budget + ' has >=5% contingency');
  }
}

/* ---------- (b) checklist deadlines ---------- */
section('(b) checklist deadlines counted back, never after the event date');
// Independently known answers (checked against a calendar):
eq(E.addDays('2026-12-31', -45), '2026-11-16', 'D-45 from 2026-12-31');
eq(E.addDays('2027-01-05', -14), '2026-12-22', 'D-14 from 2027-01-05 crosses the year');
eq(E.addDays('2028-03-01', -1), '2028-02-29', 'leap year: D-1 from 2028-03-01 is Feb 29');
eq(E.addDays('2027-03-01', -1), '2027-02-28', 'non-leap: D-1 from 2027-03-01 is Feb 28');
eq(E.addDays('2027-02-14', 0), '2027-02-14', 'D-0 is the day itself');
for (const type of TYPE_KEYS) {
  const r = E.generate({ ...BASE, type, date: '2027-06-15', guests: 80, budget: 9000, currency: 'USD' });
  ok(r.final.checklist.every(t => t.date <= '2027-06-15'), type + ': all deadlines <= event date');
  ok(r.final.checklist.every(t => t.date === E.addDays('2027-06-15', -t.days)),
    type + ': every deadline is exactly event date minus its D-offset');
  const sorted = [...r.final.checklist].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.days - a.days));
  eq(JSON.stringify(r.final.checklist), JSON.stringify(sorted), type + ': checklist is in date order');
  ok(r.final.checklist.some(t => t.critical === true), type + ': critical task present in final checklist');
}

/* ---------- (c) determinism ---------- */
section('(c) determinism');
for (const type of TYPE_KEYS) {
  const brief = { ...BASE, type, date: '2027-02-14', guests: 200, budget: 20000, currency: 'USD', durationMin: 300 };
  const a = JSON.stringify(E.generate(brief));
  const b = JSON.stringify(E.generate(brief));
  ok(a === b, type + ': two runs are byte-identical (' + a.length + ' bytes)');
}

/* ---------- (d) the Advocate bites; the revision fixes ---------- */
section("(d) Devil's Advocate catches errors; v2 passes");
function issueIds(review) { return review.issues.filter(i => i.severity === 'error').map(i => i.id); }

for (const type of TYPE_KEYS) {
  const r = E.generate({ ...BASE, type, date: '2027-02-14', guests: 200, budget: 20000, currency: 'USD', durationMin: E.TYPES[type].defaultDuration });
  const draftIds = issueIds(r.review);
  ok(draftIds.includes('B1'), type + ': draft flagged B1 (budget does not sum)');
  ok(draftIds.includes('B2'), type + ': draft flagged B2 (no contingency)');
  ok(draftIds.includes('S1'), type + ': draft flagged S1 (schedule gap/overrun)');
  ok(draftIds.includes('C2'), type + ': draft flagged C2 (critical task missing)');
  eq(issueIds(r.finalReview).length, 0, type + ': final v2 has ZERO errors on re-check');
}

// Planted errors on an otherwise-perfect final plan:
{
  const brief = { ...BASE, type: 'wedding', date: '2027-02-14', guests: 200, budget: 20000, currency: 'USD', durationMin: 300 };
  const good = E.generate(brief);
  const spec = good.spec;
  const clone = () => JSON.parse(JSON.stringify(good.final));

  const tamperedBudget = clone();
  tamperedBudget.budget.lines[0].amount += 500;
  ok(issueIds(E.advocateReview(spec, tamperedBudget)).includes('B1'),
    'planted: +500 on a budget line is caught (B1)');

  const noCritical = clone();
  noCritical.checklist = noCritical.checklist.filter(t => !t.critical);
  ok(issueIds(E.advocateReview(spec, noCritical)).includes('C2'),
    'planted: removing the critical task is caught (C2)');

  const gapped = clone();
  gapped.schedule.splice(2, 1); // remove a middle block -> gap + shortfall
  const gapIds = issueIds(E.advocateReview(spec, gapped));
  ok(gapIds.includes('S1') && gapIds.includes('S2'),
    'planted: removing a schedule block is caught (S1 + S2)');

  const overlapped = clone();
  overlapped.schedule[1].startMin -= 15; // overlap with previous block
  ok(issueIds(E.advocateReview(spec, overlapped)).includes('S2'),
    'planted: an overlapping block is caught (S2)');

  const lateTask = clone();
  lateTask.checklist.push({ days: -3, task: 'Impossible task', owner: 'Nobody', date: E.addDays(spec.date, 3), critical: false, added: false });
  ok(issueIds(E.advocateReview(spec, lateTask)).includes('C1'),
    'planted: a deadline after the event date is caught (C1)');

  const noContingency = clone();
  noContingency.budget.lines = noContingency.budget.lines.filter(l => l.key !== 'contingency');
  ok(issueIds(E.advocateReview(spec, noContingency)).includes('B2'),
    'planted: deleting contingency is caught (B2)');
}

/* ---------- (e) tight-budget advisory ---------- */
section('(e) tight-budget advisory (B3)');
{
  const tight = E.generate({ ...BASE, type: 'wedding', date: '2027-02-14', guests: 500, budget: 3000, currency: 'USD' });
  ok(tight.finalReview.issues.some(i => i.id === 'B3' && i.severity === 'warning'),
    'wedding, 500 guests, $3,000 -> B3 advisory fires');
  const comfortable = E.generate({ ...BASE, type: 'wedding', date: '2027-02-14', guests: 200, budget: 20000, currency: 'USD' });
  ok(!comfortable.finalReview.issues.some(i => i.id === 'B3'),
    'wedding, 200 guests, $20,000 -> no B3 advisory');
}

/* ---------- schedule integrity of the final plan ---------- */
section('final schedule integrity');
for (const type of TYPE_KEYS) {
  const r = E.generate({ ...BASE, type, date: '2027-02-14', guests: 150, budget: 15000, currency: 'USD', durationMin: 270 });
  const total = r.final.schedule.reduce((a, b) => a + (b.endMin - b.startMin), 0);
  eq(total, 270, type + ': final schedule fills exactly 270 minutes');
  eq(r.final.schedule[0].startMin, r.spec.startMin, type + ': starts at the brief start time');
  eq(r.final.schedule[r.final.schedule.length - 1].endMin, r.spec.endMin, type + ': ends exactly at the planned end');
  let contiguous = true;
  for (let i = 1; i < r.final.schedule.length; i++) {
    if (r.final.schedule[i].startMin !== r.final.schedule[i - 1].endMin) contiguous = false;
  }
  ok(contiguous, type + ': final blocks are back-to-back');
}

console.log('\n==================================');
console.log('TOTAL: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
