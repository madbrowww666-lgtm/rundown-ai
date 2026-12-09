/* Rundown UI — renders the three-agent flow:
 * Mastermind breakdown -> Workhorse Draft v1 -> Devil's Advocate review
 * (work sent back) -> Workhorse Final v2 with fixes marked. */
(function () {
  'use strict';
  var E = window.Rundown;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var DEMO = {
    type: 'wedding', date: '2027-02-14', startTime: '16:00', durationMin: 300,
    guests: 200, budget: 20000, currency: 'USD',
    title: "Alya & Bima's Wedding", city: 'Jakarta', venue: 'The Garden Hall',
    host: 'Alya & Bima', theme: 'Garden party at sunset'
  };

  function readForm() {
    return {
      type: $('f-type').value,
      date: $('f-date').value,
      startTime: $('f-start').value,
      durationMin: Number($('f-duration').value),
      guests: Number($('f-guests').value),
      budget: Number($('f-budget').value),
      currency: $('f-currency').value,
      title: $('f-title').value,
      city: $('f-city').value,
      venue: $('f-venue').value,
      host: $('f-host').value,
      theme: $('f-theme').value
    };
  }

  function fillForm(v) {
    $('f-type').value = v.type;
    $('f-date').value = v.date;
    $('f-start').value = v.startTime;
    $('f-duration').value = String(v.durationMin);
    $('f-guests').value = v.guests;
    $('f-budget').value = v.budget;
    $('f-currency').value = v.currency;
    $('f-title').value = v.title;
    $('f-city').value = v.city;
    $('f-venue').value = v.venue;
    $('f-host').value = v.host;
    $('f-theme').value = v.theme;
  }

  /* ---------- plain-text renderings for the copy buttons ---------- */

  function scheduleText(spec, plan) {
    var out = ['SCHEDULE — ' + spec.title + ' (' + spec.dateLabel + ')'];
    plan.schedule.forEach(function (b) {
      out.push(E.formatTime(b.startMin) + ' – ' + E.formatTime(b.endMin) + '  ' + b.title + ' — ' + b.note);
    });
    return out.join('\n');
  }
  function budgetText(spec, plan) {
    var out = ['BUDGET — total ' + E.money(spec.budget, spec.currency)];
    plan.budget.lines.forEach(function (l) {
      out.push(l.name + ' (' + l.pct + '%): ' + E.money(l.amount, spec.currency));
    });
    out.push('TOTAL: ' + E.money(plan.budget.total, spec.currency));
    return out.join('\n');
  }
  function checklistText(spec, plan) {
    var out = ['CHECKLIST — counting back from ' + spec.dateLabel];
    plan.checklist.forEach(function (t) {
      out.push((t.days === 0 ? 'D-day' : 'D-' + t.days) + ' · ' + E.formatDate(t.date) + ' — ' + t.task + ' (' + t.owner + ')');
    });
    return out.join('\n');
  }

  function copyBtn(label, text) {
    return '<button type="button" class="copy-btn" data-copy="' + esc(encodeURIComponent(text)) + '">Copy ' + esc(label) + '</button>';
  }

  /* ---------- HTML renderings ---------- */

  function scheduleTable(spec, plan, full) {
    var rows = plan.schedule.map(function (b) {
      return '<tr' + (b.revised ? ' class="row-added"' : '') + '><td class="num">' +
        esc(E.formatTime(b.startMin)) + ' – ' + esc(E.formatTime(b.endMin)) + '</td><td>' +
        esc(b.title) + (full ? ' <span style="color:var(--ink-soft)">— ' + esc(b.note) + '</span>' : '') +
        (b.revised ? ' <span class="tag-revised">revised</span>' : '') +
        '</td><td class="num">' + b.mins + ' min</td></tr>';
    }).join('');
    return '<table class="mini-table"><thead><tr><th>Time</th><th>Block</th><th class="num">Length</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function budgetTable(spec, plan, full) {
    var rows = plan.budget.lines.map(function (l) {
      var perGuest = spec.guests > 0 ? Math.floor(l.amount / spec.guests) : 0;
      return '<tr' + (l.added || l.revised ? ' class="row-added"' : '') + '><td>' + esc(l.name) +
        (l.added ? ' <span class="tag-new">added</span>' : '') +
        (l.revised ? ' <span class="tag-revised">revised</span>' : '') +
        '</td><td class="num">' + l.pct + '%</td>' +
        (full ? '<td class="bar-cell"><span class="bar"><span style="width:' + l.pct + '%"></span></span></td>' : '') +
        '<td class="num">' + esc(E.money(l.amount, spec.currency)) + '</td>' +
        (full ? '<td class="num">' + esc(E.money(perGuest, spec.currency)) + ' / guest</td>' : '') +
        '</tr>';
    }).join('');
    var head = '<tr><th>Category</th><th class="num">Share</th>' + (full ? '<th></th>' : '') +
      '<th class="num">Amount</th>' + (full ? '<th class="num">Per guest</th>' : '') + '</tr>';
    var pctSum = plan.budget.lines.reduce(function (a, l) { return a + l.pct; }, 0);
    var total = '<tr class="total-row"><td>Total</td><td class="num">' + pctSum + '%</td>' + (full ? '<td></td>' : '') +
      '<td class="num">' + esc(E.money(plan.budget.total, spec.currency)) + '</td>' + (full ? '<td></td>' : '') + '</tr>';
    return '<table class="mini-table"><thead>' + head + '</thead><tbody>' + rows + total + '</tbody></table>';
  }

  function checklistTable(plan, full) {
    var rows = plan.checklist.map(function (t) {
      return '<tr' + (t.added ? ' class="row-added"' : '') + '><td><span class="d-badge">' +
        (t.days === 0 ? 'D-day' : 'D-' + t.days) + '</span></td><td>' + esc(E.formatDate(t.date)) + '</td><td>' +
        esc(t.task) + (t.added ? ' <span class="tag-new">added</span>' : '') +
        (t.critical ? ' <span class="tag-revised">critical</span>' : '') +
        '</td><td>' + esc(t.owner) + '</td></tr>';
    }).join('');
    return '<table class="mini-table"><thead><tr><th>Due</th><th>Date</th><th>Task</th><th>Owner</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function renderMastermind(result) {
    var spec = result.spec;
    var chips = [
      ['Type', spec.typeLabel], ['Date', spec.dateLabel],
      ['Time', spec.startLabel + ' – ' + spec.endLabel], ['Guests', spec.guests],
      ['Budget', E.money(spec.budget, spec.currency)], ['City', spec.city]
    ].map(function (c) { return '<span class="spec-chip"><strong>' + esc(c[0]) + ':</strong> ' + esc(c[1]) + '</span>'; }).join('');
    var ws = result.mastermind.workstreams.map(function (w) {
      return '<li><div class="ws-name">' + esc(w.name) + '</div><div class="ws-detail">' + esc(w.detail) + '</div></li>';
    }).join('');
    var asg = result.mastermind.assignments.map(function (a) {
      var cls = a.agent === 'Workhorse' ? 'a-workhorse' : (a.agent === "Devil's Advocate" ? 'a-advocate' : 'a-mastermind');
      return '<li><span class="step-num">' + a.step + '</span><span><span class="assign-agent ' + cls + '">' +
        esc(a.agent) + '</span> — ' + esc(a.instruction) + '</span></li>';
    }).join('');
    $('mm-body').innerHTML =
      '<div class="spec-chips">' + chips + '</div>' +
      '<p class="out-title">Workstreams</p><ul class="ws-list">' + ws + '</ul>' +
      '<p class="out-title">Assignments handed out</p><ol class="assign-list">' + asg + '</ol>';
  }

  function renderDraft(result) {
    var spec = result.spec, draft = result.draft;
    var schedTotal = draft.schedule.reduce(function (a, b) { return a + b.mins; }, 0);
    $('draft-body').innerHTML =
      '<p class="out-title">Schedule — first pass</p>' + scheduleTable(spec, draft, false) +
      '<p class="sum-line">Blocks total ' + schedTotal + ' of ' + spec.durationMin + ' planned minutes.</p>' +
      '<p class="out-title">Budget split — first pass</p>' + budgetTable(spec, draft, false) +
      '<p class="sum-line">Lines total ' + esc(E.money(draft.budget.total, spec.currency)) + ' of ' +
      esc(E.money(spec.budget, spec.currency)) + '.</p>' +
      '<p class="out-title">Checklist — first pass</p>' + checklistTable(draft, false) +
      '<p class="sum-line">Draft handed to the Devil\'s Advocate for audit…</p>';
  }

  function reviewHTML(review, isFinal) {
    var errors = review.issues.filter(function (i) { return i.severity === 'error'; });
    var warns = review.issues.filter(function (i) { return i.severity === 'warning'; });
    var verdict;
    if (isFinal) {
      verdict = errors.length === 0
        ? '<p class="verdict"><span class="v-good">Re-check passed.</span> No errors remain' +
          (warns.length ? ' — ' + warns.length + ' advisory note(s) below.' : '.') + '</p>'
        : '<p class="verdict"><span class="v-bad">' + errors.length + ' error(s) remain.</span></p>';
    } else {
      verdict = '<p class="verdict"><span class="v-bad">' + errors.length + ' problem' + (errors.length === 1 ? '' : 's') +
        ' found</span>' + (warns.length ? ' + ' + warns.length + ' warning' : '') +
        ' — this work is <span class="v-bad">sent back</span> to the Workhorse.</p>';
    }
    var issues = review.issues.map(function (i) {
      return '<div class="issue' + (i.severity === 'warning' ? ' warn' : '') + '">' +
        '<div class="issue-top"><span class="sev sev-' + i.severity + '">' + i.severity + '</span>' +
        '<span class="issue-area">' + esc(i.area) + ' · check ' + esc(i.id) + '</span></div>' +
        '<p class="issue-msg">' + esc(i.message) + '</p>' +
        '<p class="sendback"><strong>' + (i.severity === 'warning' ? 'Note:' : 'Sent back:') + '</strong> ' + esc(i.sendBack) + '</p></div>';
    }).join('');
    var passed = review.passed.length
      ? '<ul class="passed-list">' + review.passed.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>'
      : '';
    return verdict + issues + passed;
  }

  function renderFinal(result) {
    var spec = result.spec, fin = result.final;
    var fixes = result.fixes.length
      ? '<div class="fix-note"><strong>What the Workhorse fixed after the send-back:</strong><ul>' +
        result.fixes.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul></div>'
      : '';
    var errorsLeft = result.finalReview.issues.filter(function (i) { return i.severity === 'error'; }).length;
    var finalWarns = result.finalReview.issues.filter(function (i) { return i.severity === 'warning'; });
    var signoff = '<p class="signoff"><strong>Devil\'s Advocate, re-check:</strong> ' +
      (errorsLeft === 0
        ? 'all structural checks pass on v2 — budget sums exactly, schedule fills the full duration, critical task in place. Approved for the host.'
        : errorsLeft + ' error(s) remain — see the review panel above.') + '</p>' +
      (finalWarns.length
        ? finalWarns.map(function (i) {
            return '<div class="issue warn"><div class="issue-top"><span class="sev sev-warning">warning</span>' +
              '<span class="issue-area">' + esc(i.area) + ' · check ' + esc(i.id) + ' · still open</span></div>' +
              '<p class="issue-msg">' + esc(i.message) + '</p></div>';
          }).join('')
        : '');
    $('final-body').innerHTML =
      fixes +
      '<p class="out-title">Schedule ' + copyBtn('schedule', scheduleText(spec, fin)) + '</p>' + scheduleTable(spec, fin, true) +
      '<p class="out-title">Budget split ' + copyBtn('budget', budgetText(spec, fin)) + '</p>' + budgetTable(spec, fin, true) +
      '<p class="sum-line">Lines sum to exactly ' + esc(E.money(fin.budget.total, spec.currency)) +
      ' — the full stated budget, nothing unaccounted.</p>' +
      '<p class="out-title">Checklist ' + copyBtn('checklist', checklistText(spec, fin)) + '</p>' + checklistTable(fin, true) +
      signoff +
      '<p class="out-title">Bonus — guest concierge message ' + copyBtn('message', fin.concierge) + '</p>' +
      '<pre class="concierge">' + esc(fin.concierge) + '</pre>';
  }

  /* ---------- run ---------- */

  var timers = [];
  function run(raw) {
    var result = E.generate(raw);
    $('placeholder').hidden = true;
    $('flow').hidden = false;
    timers.forEach(clearTimeout); timers = [];
    var cards = ['card-mastermind', 'card-draft', 'card-review', 'card-final'];
    cards.forEach(function (id) { $(id).classList.remove('show'); });
    $('status-line').innerHTML = 'Planning <strong>' + esc(result.spec.title) + '</strong> — ' +
      esc(result.spec.typeLabel) + ', ' + esc(result.spec.dateLabel) + ', ' + result.spec.guests + ' guests.';
    renderMastermind(result);
    renderDraft(result);
    $('review-body').innerHTML = reviewHTML(result.review, false);
    renderFinal(result);
    var fast = /[?&]fast=1/.test(location.search);
    if (fast) document.body.classList.add('fast');
    cards.forEach(function (id, idx) {
      timers.push(setTimeout(function () {
        $(id).classList.add('show');
        if (idx === cards.length - 1 && !fast) $(id).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, fast ? 0 : 150 * (idx + 1)));
    });
  }

  $('brief-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    run(readForm());
  });
  $('btn-demo').addEventListener('click', function () { fillForm(DEMO); run(readForm()); });

  /* when the event type changes, adopt its typical duration */
  $('f-type').addEventListener('change', function () {
    var t = E.TYPES[$('f-type').value];
    if (t) $('f-duration').value = String(t.defaultDuration);
  });

  /* copy buttons (event delegation) */
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-copy]') : null;
    if (!btn) return;
    var text = decodeURIComponent(btn.getAttribute('data-copy'));
    var done = function () {
      var old = btn.textContent;
      btn.textContent = 'Copied ✓';
      setTimeout(function () { btn.textContent = old; }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, done);
    } else { done(); }
  });

  /* screenshot / judge convenience: #demo auto-runs the demo brief */
  if (/(#|[?&])demo/.test(location.hash + location.search)) {
    fillForm(DEMO);
    run(readForm());
  }
})();
