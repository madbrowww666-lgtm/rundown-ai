# Rundown — AI Event Manager

**Three AI agents plan your event. One of them does nothing but catch mistakes.**

Planning an event means juggling the schedule, the budget, and a hundred tasks — and
mistakes are easy to miss. Rundown is a web app where you enter the **event type, date,
budget, and number of guests**, and three agents build the plan in front of you:

| Agent | Role |
|---|---|
| **Mastermind** | Breaks the event down into workstreams and hands out numbered assignments |
| **Workhorse** | Completes each step — the schedule, the budget split, the checklist |
| **Devil's Advocate** | Checks every number, finds the mistakes, and **sends the work back** |

The Workhorse's first draft makes the classic planning mistakes: budget lines that
don't add up to the total, no contingency reserve, a schedule that leaves dead air
before the planned end, and a checklist missing its most critical task. The Devil's
Advocate catches each one with measured evidence, sends the work back with precise
redo instructions, and the Workhorse produces a corrected **Final Plan v2** — every
changed line marked REVISED — which the Advocate re-checks and signs off.

## Live demo

- **Try it:** https://fluffy-quokka-350808.netlify.app/ *(link added after deployment)*
- **Showcase post:** <!-- LINKEDIN_URL --> *(link added after posting)*

## How to run

No build step, no dependencies, no API keys, no network calls.

- Open `app/index.html` in any modern browser, **or**
- serve the folder with any static server, e.g. `python3 -m http.server 8000` from the
  repo root, then visit `http://localhost:8000/app/`

Click **"Load the demo brief"** for a one-click wedding example, or open
`app/index.html#demo` to run it automatically.

## What you get

For any of the five event types (wedding, birthday party, corporate meetup, community
gathering, product launch):

1. **Mastermind's breakdown** — the parsed brief, the workstreams, and the assignments.
2. **Draft v1** — the Workhorse's fast first pass (schedule, budget, checklist).
3. **The Devil's Advocate review panel** — every failed check with evidence and a
   send-back instruction, plus the checks that passed.
4. **Final Plan v2** — a timed run-of-show that fills the duration exactly, a budget
   split whose lines sum **exactly** to your budget (contingency included), and a
   checklist with real calendar deadlines counted back from the event date — with the
   fixes marked. Plus a ready-to-send guest concierge message as a bonus.

## The prompt pipeline

Each agent is one explicit prompt with a role, context, constraints, and a fixed
output contract. The full templates — including the audit checklist and the send-back
revision prompt — are in **[PROMPTS.md](PROMPTS.md)**. In this build the prompts are
executed by a small deterministic engine (`app/engine.js`), so the same brief always
produces byte-identical output and the demo can never fail live. The audit is real
logic, not theatre: `advocateReview()` grades any plan object, and the test suite
feeds it deliberately broken plans to prove it bites.

## Tests

```bash
node tests/engine.test.js
```

The suite proves, with no dependencies:

- budget lines sum **exactly** to the stated budget for every event type, including
  odd amounts (9,999; 123,457; 1; 7);
- checklist deadlines are real dates, counted back correctly across month, year, and
  leap-year boundaries, and never fall after the event date;
- the Devil's Advocate catches planted errors (a tampered budget line, a removed
  critical task, a broken schedule) and the revised v2 passes every structural check;
- the tight-budget advisory fires when catering per guest drops below the floor;
- the full pipeline is deterministic — same brief in, byte-identical plan out.

## Tech

Plain HTML, CSS, and vanilla JavaScript. Zero dependencies, zero build, zero network.
`app/engine.js` is environment-agnostic (browser + Node), which is what lets the test
suite exercise the exact code the page runs.

## Built for

**PromptWars × Syntax Squad** (Hack2skill × Syntax Squad, supported by Google for
Developers) — challenge: *event manager ai*, 9 December 2026. Built solo inside the
event window.
