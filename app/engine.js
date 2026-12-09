/* Rundown — AI Event Manager engine.
 * Three deterministic agents:
 *   Mastermind       — parses the brief, breaks the event into assignments.
 *   Workhorse        — executes assignments (Draft v1, then the revised Final v2).
 *   Devil's Advocate — audits any plan; sends faulty work back with instructions.
 * Pure functions of the input brief only: no clock, no randomness, no network.
 * Works in the browser (window.Rundown) and in Node (module.exports) for tests.
 */
(function (global) {
  'use strict';

  /* ---------------- locale-free date / time helpers ---------------- */

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function parseDateStr(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var ms = Date.UTC(y, mo - 1, d);
    var dt = new Date(ms);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return { y: y, mo: mo, d: d };
  }

  function dateStr(y, mo, d) { return y + '-' + pad2(mo) + '-' + pad2(d); }

  function addDays(dateString, n) {
    var p = parseDateStr(dateString);
    var dt = new Date(Date.UTC(p.y, p.mo - 1, p.d) + n * 86400000);
    return dateStr(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  function formatDate(dateString) {
    var p = parseDateStr(dateString);
    var dow = new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay();
    return DAYS[dow] + ', ' + p.d + ' ' + MONTHS[p.mo - 1] + ' ' + p.y;
  }

  function parseTime(str) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(str || ''));
    if (!m) return 10 * 60;
    return (+m[1]) * 60 + (+m[2]);
  }

  function formatTime(mins) {
    var t = ((mins % 1440) + 1440) % 1440;
    var h = Math.floor(t / 60), mm = t % 60;
    var ap = h < 12 ? 'AM' : 'PM';
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + pad2(mm) + ' ' + ap;
  }

  /* ---------------- money ---------------- */

  var CURRENCIES = {
    USD: { symbol: '$', floorBase: 1 },
    INR: { symbol: '₹', floorBase: 80 },
    IDR: { symbol: 'Rp', floorBase: 15000 }
  };

  function groupNum(n) {
    var s = String(Math.round(Math.abs(n)));
    var out = '';
    while (s.length > 3) { out = ',' + s.slice(-3) + out; s = s.slice(0, -3); }
    return s + out;
  }

  function money(amount, currency) {
    var c = CURRENCIES[currency] || CURRENCIES.USD;
    return (amount < 0 ? '-' : '') + c.symbol + groupNum(amount);
  }

  /* ---------------- exact allocation (largest remainder) ----------------
   * Splits an integer total across weights so the parts sum EXACTLY to total. */
  function allocate(total, weights) {
    var sumW = 0, i;
    for (i = 0; i < weights.length; i++) sumW += weights[i];
    var raw = weights.map(function (w) { return sumW === 0 ? 0 : (total * w) / sumW; });
    var base = raw.map(function (r) { return Math.floor(r); });
    var used = 0;
    for (i = 0; i < base.length; i++) used += base[i];
    var rem = total - used;
    var order = raw.map(function (r, idx) { return { frac: r - Math.floor(r), idx: idx }; });
    order.sort(function (a, b) { return (b.frac - a.frac) || (a.idx - b.idx); });
    for (var k = 0; k < rem && order.length > 0; k++) base[order[k % order.length].idx] += 1;
    return base;
  }

  /* ---------------- event-type knowledge base ---------------- */

  var TYPES = {
    wedding: {
      label: 'Wedding',
      defaultDuration: 300,
      dressCode: 'Semi-formal — please avoid white',
      cateringKey: 'catering',
      cateringFloorUSD: 25,
      splits: [
        { key: 'venue', name: 'Venue', pct: 25 },
        { key: 'catering', name: 'Catering', pct: 30 },
        { key: 'decor', name: 'Decoration & flowers', pct: 12 },
        { key: 'docs', name: 'Photo & video', pct: 10 },
        { key: 'entertainment', name: 'Entertainment & MC', pct: 8 },
        { key: 'attire', name: 'Attire & beauty', pct: 7 },
        { key: 'contingency', name: 'Contingency', pct: 8 }
      ],
      blocks: [
        { title: 'Guest arrival & welcome drinks', note: 'Doors open; welcome table and guest book ready.', mins: 30 },
        { title: 'The ceremony', note: 'Vows and ring exchange; officiant leads.', mins: 45 },
        { title: 'Family photo session', note: 'Shot list prepared in advance; groups called in order.', mins: 30 },
        { title: 'Reception dinner', note: 'Courses served; dietary requests flagged to the kitchen.', mins: 60 },
        { title: "First dance & toasts", note: 'Couple’s first dance, then speeches in the agreed order.', mins: 30 },
        { title: 'Cake cutting', note: 'Cake moved to the centre; photographer in position.', mins: 15 },
        { title: 'Live entertainment & open floor', note: 'Band/DJ set; dance floor open to all guests.', mins: 60 },
        { title: 'Closing & send-off', note: 'Thank-yous, farewell line, transport pointers.', mins: 10 }
      ],
      tasks: [
        { days: 60, task: 'Book the venue and sign the contract', owner: 'Venue' },
        { days: 45, task: 'Book catering and schedule a menu tasting', owner: 'Caterer' },
        { days: 30, task: 'Send invitations and open the RSVP list', owner: 'Host' },
        { days: 21, task: 'Book the photo & video team and share the shot list', owner: 'Documentation' },
        { days: 14, task: 'Confirm entertainment, MC, and the ceremony order', owner: 'Entertainment' },
        { days: 10, task: 'Order flowers and decoration items', owner: 'Decorator' },
        { days: 3, task: 'Final outfit fitting and attire pick-up', owner: 'Host' },
        { days: 1, task: 'Venue setup, decoration, and ceremony rehearsal', owner: 'All vendors' },
        { days: 0, task: 'Event day — doors open one hour before the start', owner: 'Host' }
      ],
      critical: { days: 7, task: 'Give the caterer the final guest count', owner: 'Caterer' }
    },
    birthday: {
      label: 'Birthday Party',
      defaultDuration: 180,
      dressCode: 'Smart casual',
      cateringKey: 'catering',
      cateringFloorUSD: 12,
      splits: [
        { key: 'venue', name: 'Venue & setup', pct: 20 },
        { key: 'catering', name: 'Catering & drinks', pct: 30 },
        { key: 'decor', name: 'Decoration', pct: 15 },
        { key: 'docs', name: 'Photo & video', pct: 8 },
        { key: 'entertainment', name: 'Entertainment & games', pct: 15 },
        { key: 'cake', name: 'Cake & sweets', pct: 7 },
        { key: 'contingency', name: 'Contingency', pct: 5 }
      ],
      blocks: [
        { title: 'Arrival & welcome', note: 'Music on, welcome drinks, gift table ready.', mins: 20 },
        { title: 'Ice-breaker games', note: 'Host-led games to mix the guests.', mins: 20 },
        { title: 'Food & grazing table opens', note: 'Mains and snacks served buffet-style.', mins: 30 },
        { title: 'Cake & candle ceremony', note: 'Lights down, candles lit, everyone sings.', mins: 20 },
        { title: 'Entertainment show', note: 'Performer or headline game of the day.', mins: 30 },
        { title: 'Group photo session', note: 'Full-group photo first, then small groups.', mins: 15 },
        { title: 'Mingling & music', note: 'Free time; background playlist and dessert.', mins: 25 },
        { title: 'Closing & goodie bags', note: 'Thank-yous and goodie bags at the door.', mins: 10 }
      ],
      tasks: [
        { days: 30, task: 'Reserve the venue or prepare the home setup plan', owner: 'Host' },
        { days: 21, task: 'Order the birthday cake', owner: 'Bakery' },
        { days: 14, task: 'Send invitations and open the RSVP list', owner: 'Host' },
        { days: 10, task: 'Book entertainment or a games host', owner: 'Entertainment' },
        { days: 7, task: 'Confirm catering, drinks, and ice', owner: 'Caterer' },
        { days: 5, task: 'Buy decorations, candles, and goodie bags', owner: 'Host' },
        { days: 1, task: 'Decorate the room and set up the tables', owner: 'Host' },
        { days: 0, task: 'Event day — arrive one hour early for final setup', owner: 'Host' }
      ],
      critical: { days: 2, task: 'Confirm the final guest count and cake size with the bakery', owner: 'Bakery' }
    },
    corporate: {
      label: 'Corporate Meetup',
      defaultDuration: 240,
      dressCode: 'Business casual',
      cateringKey: 'catering',
      cateringFloorUSD: 15,
      splits: [
        { key: 'venue', name: 'Venue & AV', pct: 30 },
        { key: 'catering', name: 'Catering', pct: 25 },
        { key: 'speakers', name: 'Speakers & content', pct: 15 },
        { key: 'docs', name: 'Documentation', pct: 10 },
        { key: 'branding', name: 'Branding & materials', pct: 10 },
        { key: 'contingency', name: 'Contingency', pct: 10 }
      ],
      blocks: [
        { title: 'Registration & coffee', note: 'Badge desk open; coffee and light bites.', mins: 20 },
        { title: 'Opening keynote', note: 'Host welcome and the headline talk.', mins: 40 },
        { title: 'Main panel session', note: 'Moderated panel with audience questions.', mins: 45 },
        { title: 'Networking break', note: 'Coffee refill; themed discussion corners.', mins: 20 },
        { title: 'Breakout workshops', note: 'Parallel small-group working sessions.', mins: 50 },
        { title: 'Lunch', note: 'Buffet lunch; dietary options labelled.', mins: 40 },
        { title: 'Fireside chat', note: 'Informal interview and open discussion.', mins: 30 },
        { title: 'Closing & group photo', note: 'Key takeaways, next steps, group photo.', mins: 15 }
      ],
      tasks: [
        { days: 30, task: 'Book the venue and AV package', owner: 'Venue' },
        { days: 21, task: 'Confirm speakers and the session agenda', owner: 'Program team' },
        { days: 14, task: 'Open registration and send invitations', owner: 'Host' },
        { days: 10, task: 'Order catering and coffee service', owner: 'Caterer' },
        { days: 7, task: 'Print badges, signage, and handouts', owner: 'Operations' },
        { days: 1, task: 'Room setup and speaker rehearsal', owner: 'Operations' },
        { days: 0, task: 'Event day — registration desk opens one hour early', owner: 'Host' }
      ],
      critical: { days: 3, task: 'Run the AV and livestream technical test', owner: 'AV team' }
    },
    community: {
      label: 'Community Gathering',
      defaultDuration: 180,
      dressCode: 'Casual & comfortable',
      cateringKey: 'catering',
      cateringFloorUSD: 8,
      splits: [
        { key: 'venue', name: 'Venue', pct: 15 },
        { key: 'catering', name: 'Shared meal & catering', pct: 30 },
        { key: 'activities', name: 'Activities & materials', pct: 20 },
        { key: 'decor', name: 'Decoration', pct: 8 },
        { key: 'docs', name: 'Documentation', pct: 7 },
        { key: 'entertainment', name: 'Entertainment', pct: 10 },
        { key: 'contingency', name: 'Contingency', pct: 10 }
      ],
      blocks: [
        { title: 'Welcome & registration', note: 'Sign-in sheet and name tags at the door.', mins: 15 },
        { title: 'Opening & community updates', note: 'Welcome, announcements, and news.', mins: 20 },
        { title: 'Main talk / activity', note: 'The headline session of the gathering.', mins: 40 },
        { title: 'Group games & activities', note: 'Mixed-group activities run by volunteers.', mins: 30 },
        { title: 'Shared meal', note: 'Communal meal; contributions labelled.', mins: 35 },
        { title: 'Open mic & sharing circle', note: 'Members share stories and updates.', mins: 20 },
        { title: 'Group photo', note: 'One full-group photo for the community album.', mins: 10 },
        { title: 'Closing & announcements', note: 'Next gathering date announced.', mins: 5 }
      ],
      tasks: [
        { days: 21, task: 'Reserve the venue and arrange permits', owner: 'Community team' },
        { days: 14, task: 'Announce the gathering and open the RSVP list', owner: 'Host' },
        { days: 10, task: 'Arrange shared-meal contributions', owner: 'Catering team' },
        { days: 7, task: 'Prepare activity materials and the playlist', owner: 'Program team' },
        { days: 1, task: 'Set up the room and run a sound check', owner: 'Volunteers' },
        { days: 0, task: 'Event day — doors open 30 minutes early', owner: 'Host' }
      ],
      critical: { days: 3, task: 'Confirm volunteers and assign day-of roles', owner: 'Coordinator' }
    },
    launch: {
      label: 'Product Launch',
      defaultDuration: 150,
      dressCode: 'Smart casual',
      cateringKey: 'catering',
      cateringFloorUSD: 10,
      splits: [
        { key: 'venue', name: 'Venue & staging', pct: 28 },
        { key: 'demo', name: 'Demo & experience booths', pct: 15 },
        { key: 'docs', name: 'Documentation & livestream', pct: 15 },
        { key: 'catering', name: 'Catering', pct: 15 },
        { key: 'pr', name: 'PR & media kits', pct: 12 },
        { key: 'entertainment', name: 'Entertainment', pct: 5 },
        { key: 'contingency', name: 'Contingency', pct: 10 }
      ],
      blocks: [
        { title: 'Guest & media check-in', note: 'Press badges and media kits at the desk.', mins: 15 },
        { title: 'Teaser & countdown', note: 'Lights down; teaser reel on the main screen.', mins: 10 },
        { title: 'Product reveal keynote', note: 'The reveal moment and headline features.', mins: 30 },
        { title: 'Live demo', note: 'Guided demo on stage with a backup unit ready.', mins: 25 },
        { title: 'Media Q&A', note: 'Moderated questions from the press row.', mins: 20 },
        { title: 'Experience booths & networking', note: 'Hands-on stations open; team on the floor.', mins: 30 },
        { title: 'Closing & press kit handover', note: 'Final remarks; digital press kit link shared.', mins: 10 }
      ],
      tasks: [
        { days: 21, task: 'Book the venue and staging', owner: 'Production' },
        { days: 14, task: 'Send media invitations and open RSVPs', owner: 'PR team' },
        { days: 10, task: 'Finalize demo units and booth setup', owner: 'Product team' },
        { days: 7, task: 'Approve the press kit and key visuals', owner: 'PR team' },
        { days: 2, task: 'Confirm media RSVPs and press-row seating', owner: 'PR team' },
        { days: 0, task: 'Event day — check-in desk opens one hour early', owner: 'Production' }
      ],
      critical: { days: 1, task: 'Full technical rehearsal with the demo team', owner: 'Production' }
    }
  };

  /* ---------------- AGENT 1 · Mastermind ----------------
   * Parses the brief into a spec and breaks the event into assignments. */

  function parseBrief(raw) {
    raw = raw || {};
    var type = TYPES[raw.type] ? raw.type : 'wedding';
    var t = TYPES[type];
    var guests = Math.max(1, Math.floor(Number(raw.guests) || 0) || 1);
    var budget = Math.max(0, Math.floor(Number(raw.budget) || 0));
    var currency = CURRENCIES[raw.currency] ? raw.currency : 'USD';
    var date = parseDateStr(raw.date) ? raw.date : '2027-02-14';
    var durationMin = Math.max(60, Math.round((Number(raw.durationMin) || t.defaultDuration) / 5) * 5);
    var startMin = parseTime(raw.startTime || '10:00');
    var title = String(raw.title || '').trim() || ('Our ' + t.label);
    var host = String(raw.host || '').trim() || 'the host';
    return {
      type: type, typeLabel: t.label, title: title, host: host,
      date: date, dateLabel: formatDate(date),
      startMin: startMin, startLabel: formatTime(startMin),
      durationMin: durationMin, endMin: startMin + durationMin,
      endLabel: formatTime(startMin + durationMin),
      guests: guests, budget: budget, currency: currency,
      city: String(raw.city || '').trim() || 'the city',
      venue: String(raw.venue || '').trim(),
      theme: String(raw.theme || '').trim()
    };
  }

  function mastermind(spec) {
    var t = TYPES[spec.type];
    var workstreams = [
      { name: 'Schedule', detail: 'A timed run-of-show for ' + spec.dateLabel + ', ' +
          spec.startLabel + ' – ' + spec.endLabel + ' (' + spec.durationMin + ' minutes).' },
      { name: 'Budget', detail: 'Split ' + money(spec.budget, spec.currency) + ' across ' +
          t.splits.length + ' categories for ' + spec.guests + ' guests.' },
      { name: 'Checklist', detail: 'Preparation tasks with deadlines counted back from ' +
          spec.dateLabel + '.' },
      { name: 'Guest message', detail: 'A ready-to-send concierge note written from the final, audited plan.' }
    ];
    var assignments = [
      { step: 1, agent: 'Workhorse', instruction: 'Build the event schedule: ' + t.blocks.length +
          ' blocks for a ' + spec.typeLabel.toLowerCase() + ', starting ' + spec.startLabel + '.' },
      { step: 2, agent: 'Workhorse', instruction: 'Split the budget of ' + money(spec.budget, spec.currency) +
          ' across the ' + spec.typeLabel.toLowerCase() + ' categories.' },
      { step: 3, agent: 'Workhorse', instruction: 'Build the preparation checklist, counting deadlines back from ' +
          spec.dateLabel + '.' },
      { step: 4, agent: "Devil's Advocate", instruction: 'Audit the schedule, budget, and checklist. ' +
          'Check every number. Send back anything that is wrong.' },
      { step: 5, agent: 'Workhorse', instruction: 'Revise whatever the Advocate rejects, then write the guest concierge message from the corrected plan.' }
    ];
    return { workstreams: workstreams, assignments: assignments };
  }

  /* ---------------- AGENT 2 · Workhorse (draft) ----------------
   * First pass: fast and naive, like a rushed human planner.
   * - Budget: category percentages floored, NO contingency line -> under-sums.
   * - Schedule: blocks at natural lengths -> total != planned duration.
   * - Checklist: the critical per-type task is missing. */

  function workhorseDraft(spec) {
    var t = TYPES[spec.type];
    var cursor = spec.startMin;
    var schedule = t.blocks.map(function (b) {
      var block = { title: b.title, note: b.note, startMin: cursor, endMin: cursor + b.mins, mins: b.mins };
      cursor += b.mins;
      return block;
    });
    var lines = t.splits.filter(function (s) { return s.key !== 'contingency'; })
      .map(function (s) {
        return { key: s.key, name: s.name, pct: s.pct, amount: Math.floor(spec.budget * s.pct / 100) };
      });
    var total = lines.reduce(function (a, l) { return a + l.amount; }, 0);
    var checklist = t.tasks.map(function (task) {
      return { days: task.days, task: task.task, owner: task.owner, date: addDays(spec.date, -task.days), critical: false, added: false };
    });
    return { schedule: schedule, budget: { lines: lines, total: total }, checklist: checklist, concierge: null };
  }

  /* ---------------- AGENT 3 · Devil's Advocate ----------------
   * A real audit over ANY plan object of the shape
   * { schedule:[], budget:{lines:[],total}, checklist:[] }.
   * Returns { issues:[{id,severity,area,message,sendBack}], passed:[strings] }. */

  function advocateReview(spec, plan) {
    var t = TYPES[spec.type];
    var issues = [], passed = [], i;

    /* B1 — budget must sum EXACTLY to the stated budget */
    var sum = 0;
    for (i = 0; i < plan.budget.lines.length; i++) sum += plan.budget.lines[i].amount;
    if (sum !== spec.budget) {
      issues.push({
        id: 'B1', severity: 'error', area: 'Budget',
        message: 'Budget lines add up to ' + money(sum, spec.currency) + ', but the stated budget is ' +
          money(spec.budget, spec.currency) + ' — ' + money(spec.budget - sum, spec.currency) + ' is unaccounted for.',
        sendBack: 'Re-allocate the split so every unit of the budget is assigned and the lines sum exactly to the total.'
      });
    } else {
      passed.push('Budget lines sum exactly to the stated budget');
    }

    /* B2 — a contingency reserve of at least 5% must exist */
    var cont = null;
    for (i = 0; i < plan.budget.lines.length; i++) {
      if (plan.budget.lines[i].key === 'contingency') cont = plan.budget.lines[i];
    }
    if (!cont) {
      issues.push({
        id: 'B2', severity: 'error', area: 'Budget',
        message: 'There is no contingency line. One surprise cost — a broken speaker, extra chairs — and this budget breaks.',
        sendBack: 'Add a contingency reserve of at least 5% of the budget and re-balance the other lines.'
      });
    } else if (cont.amount < Math.floor(spec.budget * 0.05)) {
      issues.push({
        id: 'B2', severity: 'error', area: 'Budget',
        message: 'Contingency is only ' + money(cont.amount, spec.currency) + ', below 5% of the budget.',
        sendBack: 'Raise the contingency reserve to at least 5% of the budget.'
      });
    } else {
      passed.push('Contingency reserve of at least 5% is present');
    }

    /* B3 — advisory: catering cost per guest vs a realistic floor */
    var cat = null;
    for (i = 0; i < plan.budget.lines.length; i++) {
      if (plan.budget.lines[i].key === t.cateringKey) cat = plan.budget.lines[i];
    }
    if (cat && spec.guests > 0) {
      var perGuest = Math.floor(cat.amount / spec.guests);
      var floor = t.cateringFloorUSD * (CURRENCIES[spec.currency].floorBase || 1);
      if (perGuest < floor) {
        issues.push({
          id: 'B3', severity: 'warning', area: 'Budget',
          message: 'Catering works out to ' + money(perGuest, spec.currency) + ' per guest — below the realistic floor of ' +
            money(floor, spec.currency) + ' for a ' + spec.typeLabel.toLowerCase() + '. The food budget is too tight for ' +
            spec.guests + ' guests.',
          sendBack: 'Advisory only — a human must raise the budget or trim the guest list; no automatic fix applied.'
        });
      } else {
        passed.push('Catering per guest is above the realistic floor');
      }
    }

    /* S1 — the schedule must fill the planned duration exactly */
    var schedTotal = 0;
    for (i = 0; i < plan.schedule.length; i++) schedTotal += (plan.schedule[i].endMin - plan.schedule[i].startMin);
    if (schedTotal !== spec.durationMin) {
      var diff = spec.durationMin - schedTotal;
      issues.push({
        id: 'S1', severity: 'error', area: 'Schedule',
        message: diff > 0
          ? 'The schedule ends ' + diff + ' minutes before the planned end — ' + diff + ' minutes of the event are unassigned and guests will feel the dead air.'
          : 'The schedule overruns the planned end by ' + (-diff) + ' minutes — the venue booking and vendors are only booked until ' + spec.endLabel + '.',
        sendBack: 'Rescale the blocks proportionally so the schedule fills exactly ' + spec.durationMin + ' minutes, keeping their order.'
      });
    } else {
      passed.push('Schedule fills the full planned duration');
    }

    /* S2 — blocks must be contiguous: no overlaps, no gaps between blocks */
    var contiguous = true;
    for (i = 0; i < plan.schedule.length; i++) {
      var expected = i === 0 ? spec.startMin : plan.schedule[i - 1].endMin;
      if (plan.schedule[i].startMin !== expected) contiguous = false;
    }
    if (!contiguous) {
      issues.push({
        id: 'S2', severity: 'error', area: 'Schedule',
        message: 'Schedule blocks overlap or leave gaps between each other.',
        sendBack: 'Re-lay the blocks back-to-back from the start time with no overlap and no gap.'
      });
    } else {
      passed.push('No overlaps or gaps between schedule blocks');
    }

    /* C1 — every checklist deadline must be on or before the event date */
    var late = plan.checklist.filter(function (task) { return task.date > spec.date; });
    if (late.length > 0) {
      issues.push({
        id: 'C1', severity: 'error', area: 'Checklist',
        message: late.length + ' checklist task(s) are dated after the event itself: ' +
          late.map(function (x) { return '"' + x.task + '"'; }).join(', ') + '.',
        sendBack: 'Move every preparation deadline to on or before the event date.'
      });
    } else {
      passed.push('Every checklist deadline is on or before the event date');
    }

    /* C2 — the critical task for this event type must be present */
    var hasCritical = plan.checklist.some(function (task) { return task.task === t.critical.task; });
    if (!hasCritical) {
      issues.push({
        id: 'C2', severity: 'error', area: 'Checklist',
        message: 'Missing critical task: "' + t.critical.task + '" (due D-' + t.critical.days + '). ' +
          'Skip this and the event day starts with an avoidable fire.',
        sendBack: 'Add the missing critical task at D-' + t.critical.days + ' and keep the checklist in date order.'
      });
    } else {
      passed.push('Critical task for this event type is present');
    }

    return { issues: issues, passed: passed };
  }

  /* ---------------- AGENT 2 · Workhorse (revision) ----------------
   * Applies exactly the fixes the Advocate demanded:
   * - Budget rebuilt with the full split (incl. contingency) via largest-
   *   remainder allocation -> sums EXACTLY to the budget.
   * - Schedule blocks rescaled proportionally in 5-minute units -> fills the
   *   duration exactly, back-to-back.
   * - Critical task inserted; checklist sorted by date.
   * Changed lines are flagged so the UI can mark them REVISED. */

  function workhorseRevise(spec, draft) {
    var t = TYPES[spec.type];
    var fixes = [];

    /* --- budget --- */
    var amounts = allocate(spec.budget, t.splits.map(function (s) { return s.pct; }));
    var draftByKey = {};
    draft.budget.lines.forEach(function (l) { draftByKey[l.key] = l.amount; });
    var lines = t.splits.map(function (s, idx) {
      var isNew = !(s.key in draftByKey);
      return {
        key: s.key, name: s.name, pct: s.pct, amount: amounts[idx],
        added: isNew, revised: !isNew && draftByKey[s.key] !== amounts[idx]
      };
    });
    var total = lines.reduce(function (a, l) { return a + l.amount; }, 0);
    if (draft.budget.total !== total || lines.some(function (l) { return l.added; })) {
      fixes.push('Rebuilt the budget split: added the Contingency line and balanced every line so the split sums exactly to ' +
        money(spec.budget, spec.currency) + '.');
    }

    /* --- schedule --- */
    var units = allocate(spec.durationMin / 5, t.blocks.map(function (b) { return b.mins; }));
    var cursor = spec.startMin;
    var draftMins = {};
    draft.schedule.forEach(function (b) { draftMins[b.title] = b.endMin - b.startMin; });
    var schedule = t.blocks.map(function (b, idx) {
      var mins = units[idx] * 5;
      var block = {
        title: b.title, note: b.note, startMin: cursor, endMin: cursor + mins, mins: mins,
        revised: draftMins[b.title] !== mins
      };
      cursor += mins;
      return block;
    });
    var draftTotal = draft.schedule.reduce(function (a, b) { return a + (b.endMin - b.startMin); }, 0);
    if (draftTotal !== spec.durationMin) {
      fixes.push('Rescaled the schedule blocks proportionally so the plan fills the full ' +
        spec.durationMin + ' minutes, ending exactly at ' + spec.endLabel + '.');
    }

    /* --- checklist --- */
    var tasks = draft.checklist.map(function (task) {
      return { days: task.days, task: task.task, owner: task.owner, date: task.date, critical: false, added: false };
    });
    if (!tasks.some(function (x) { return x.task === t.critical.task; })) {
      tasks.push({
        days: t.critical.days, task: t.critical.task, owner: t.critical.owner,
        date: addDays(spec.date, -t.critical.days), critical: true, added: true
      });
      fixes.push('Added the missing critical task: "' + t.critical.task + '" (D-' + t.critical.days + ').');
    }
    tasks.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return b.days - a.days;
    });

    var final = { schedule: schedule, budget: { lines: lines, total: total }, checklist: tasks, concierge: null };
    final.concierge = conciergeWrite(spec, final);
    return { plan: final, fixes: fixes };
  }

  /* ---------------- concierge message (from the corrected plan) ---------------- */

  function conciergeWrite(spec, plan) {
    var t = TYPES[spec.type];
    var cat = plan.budget.lines.filter(function (l) { return l.key === t.cateringKey; })[0];
    var highlights = plan.schedule.slice(0, 4).map(function (b) {
      return formatTime(b.startMin) + ' — ' + b.title;
    });
    var rsvpDate = formatDate(addDays(spec.date, -7));
    var lines = [];
    lines.push('Hi everyone,');
    lines.push('');
    lines.push('You are warmly invited to ' + spec.title + ' — a ' + spec.typeLabel.toLowerCase() +
      ' in ' + spec.city + (spec.theme ? ', themed "' + spec.theme + '"' : '') + '.');
    lines.push('');
    lines.push('When: ' + spec.dateLabel + ', ' + spec.startLabel + ' – ' + spec.endLabel);
    lines.push('Where: ' + (spec.venue ? spec.venue + ', ' + spec.city : spec.city + ' (full address to follow)'));
    lines.push('Dress code: ' + t.dressCode);
    lines.push('');
    lines.push('A few highlights:');
    highlights.forEach(function (h) { lines.push('  • ' + h); });
    lines.push('');
    if (cat) lines.push('Food and drinks are on us — just bring yourselves.');
    lines.push('Please RSVP to ' + spec.host + ' by ' + rsvpDate + ' so we can confirm the final guest count.');
    lines.push('');
    lines.push('We cannot wait to celebrate with you!');
    lines.push('— ' + spec.host);
    return lines.join('\n');
  }

  /* ---------------- full pipeline ---------------- */

  function generate(raw) {
    var spec = parseBrief(raw);
    var mm = mastermind(spec);
    var draft = workhorseDraft(spec);
    var review = advocateReview(spec, draft);
    var revision = workhorseRevise(spec, draft);
    var finalReview = advocateReview(spec, revision.plan);
    return {
      spec: spec, mastermind: mm, draft: draft, review: review,
      final: revision.plan, fixes: revision.fixes, finalReview: finalReview
    };
  }

  var api = {
    TYPES: TYPES, CURRENCIES: CURRENCIES,
    parseBrief: parseBrief, mastermind: mastermind,
    workhorseDraft: workhorseDraft, advocateReview: advocateReview,
    workhorseRevise: workhorseRevise, generate: generate,
    allocate: allocate, addDays: addDays, formatDate: formatDate,
    formatTime: formatTime, money: money
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Rundown = api;
})(typeof window !== 'undefined' ? window : globalThis);
