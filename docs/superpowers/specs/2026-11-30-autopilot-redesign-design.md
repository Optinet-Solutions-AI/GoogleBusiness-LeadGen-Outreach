# Autopilot redesign (the page that was "Brain") — design

Date: 30 Nov 2026. Source: the operator's review notes on the Brain page (30 Nov 2026) and four answers given in chat.

## Why

The Brain works, but the page reads like a form stacked under a text box: long warnings, a wall of help text, settings
appended at the bottom, a search that looks frozen for minutes, and a plan that asks the operator things the tool
should decide itself ("how many a day"). The operator wants it to feel like one guided flow that does the thinking,
with the noise tucked away.

## Goals

- One guided flow, one step on screen at a time: **Describe → Set up → Find & check → Review → Running**.
- Less text on screen: explanations move into (i) tooltips; warnings become one small chip.
- The setup step links **budget and number of leads**, and lets the operator choose which AI checks to pay for.
- The plan table is where everything about a lead is seen and changed: its email, its offer, its channels.
- The search never looks stuck.
- It moves: transitions between steps, live counters, rows that arrive.

## Non-goals (this round)

- **Auto-building sample websites** inside Autopilot (operator: next round, its own design).
- No change to who may be contacted, the kill switch, suppression, verification, EU rules, calling hours.
- No database rename: the URL `/brain`, the API routes, tables (`brain_jobs`, `brain_job_leads`) and `lib/brain/`
  keep their names. Only what people read changes.

## Anti-goals

- A prettier page that hides something the operator must see before approving (who gets contacted, what is sent, cost).
- Animations that slow the operator down or ignore "reduce motion".
- A Test mode switch that flips without a clear warning of what going live means.

## Operator decisions (30 Nov 2026)

1. New name: **Autopilot**.
2. Test mode gets a **switch in the app**, with a simple confirm (Proceed / Cancel) in both directions. This replaces
   "only by asking, no switch in the app". Claude still never switches it off itself.
3. The three AI checks in setup are **off by default**.
4. Sample websites: next round.

## 1. Names and wording (visible text only)

| Now | New |
|---|---|
| Brain (nav, page title, toasts, notices, "Already in another brain job") | Autopilot |
| "What should I do?" | "What's the mission?" |
| Placeholder "Get me 100 plumbers in Texas and work them" | "Tell Autopilot what to find and who to reach…" |
| "Try: … Press + to attach…" paragraph | gone from the page; an (i) icon beside the title opens a small popover with the two examples (click = fills the box) and the three short lines about files, the mic and "nothing is sent before you approve" |
| "Logs (n)" fold | a hamburger button, top right, opens a side drawer titled **Library** (same jobs, same filter) |
| "You: <command>" + "waiting for your answers" | the command as the job's title; the status as a chip: Needs your answers → **Setting up** · searching → **Finding businesses** · planning → **Picking the best leads** · review → **Ready for you** · Running · Paused · Done · Cancelled |
| "Before I start" | "Set up the mission" |
| "Start" | "Continue" |
| Steps: Understand the job / Find businesses / Check each business (…) / Judge each lead (…) / Plan ready for you | **Mission received** / Find businesses / Check each business / **Pick the best leads** / **Plan ready** |
| "Cancel job" | "Cancel" |
| "Contact by" column | "Channels" |
| "Why" column | "AI analysis" |
| "My plan: …" | "Plan: …" (same numbers) |

The in-app assistant's guide (`lib/assistant/knowledge.ts`), the workflow and CLAUDE.md follow the new names.

## 2. The flow (page shell)

- A slim **stepper** across the top of the job card shows the five steps; the current one is highlighted, finished
  ones ticked. It is display only (no jumping back).
- **Describe**: the composer card alone (title, box, +, mic, (i)). Nothing else on the page.
- Once a job exists, the composer card **collapses** to a "+ New mission" button (top, beside the Library button).
  Pressing it opens the composer above the job, so more missions can be given while one runs. Sending a new mission
  selects it.
- **Set up** replaces the composer in place (same card position, slide/fade), it is not appended under it.
- **Find & check**: the progress card. Pause is an **icon button** and Cancel a text button, both at the card's top
  right. Resume replaces Pause when paused.
- **Review**: toolbar + plan table (section 5).
- **Running**: the numbers, Send now, Pause icon / Cancel top right, Raise budget, the table read-only (as today).

## 3. Test mode chip and switch

- The blue strip on every page becomes one small chip in the top bar: **Test mode** + a switch + an (i) tooltip
  holding the text the strip showed. Builder's call: on every page, not only Autopilot (one treatment, one place for
  the switch).
- When Test mode is off the chip reads **Live** in the warning colour, same switch.
- Flipping the switch opens a modal:
  - to Live: "Go live? From now on emails, contact forms and AI calls go to real businesses, including jobs that are
    already running." Proceed / Cancel.
  - to Test: "Back to Test mode? From now on everything goes to the test list instead of real businesses." Proceed / Cancel.
- `POST /api/test-mode` gains `{action: "set", on: boolean}` → `setTestMode` (history kept, as today). The chip
  refreshes after it.
- The Test mode paragraph on the plan (review step) and on the batch email preview is removed; the per-lead
  "Test → address" marks and the "Emails go to: …" line stay.

## 4. Set up the mission

Shown for a job in "asking" once nothing is missing. One compact card:

- **Leads** (find-new-leads jobs only): a number, 1–300, starts at what was asked. For "work a batch" / an attached
  list it is shown as text (fixed).
- **Budget**: a number in dollars. Starts at, and can never be set below, the estimate for the current choices
  (rounded up to the next whole dollar, at least $1). Quick chips: the minimum, $10, $20, $50 (only those ≥ minimum).
- **Linked**: changing Leads moves Budget to the new minimum when it was at the old minimum or is now below it.
  Changing Budget shows "enough for about N leads" and, when the budget is below the current leads' estimate, lowers
  Leads to N. Pure function, tested: `leadsForBudget(budget, perLeadUsd, fixedUsd)` and `minBudget(estimate)`.
- **AI checks** (find-new-leads and attached-list jobs; hidden for "work a batch", which has what it has), three
  tick-boxes, all **off** by default, each with its price per lead:
  - "Check their websites with AI" (old / good / no website; ~1¢)
  - "AI Lookup" (finds emails, phones, owner; ~3.5¢)
  - "AI analysis of each lead" (score and reasons; ~0.5¢). Needs the other two: ticking it ticks them, unticking
    either unticks it. The server enforces the same.
  The estimate, the minimum budget and "enough for N leads" follow the ticks.
- **Include EU / UK leads**: only when the place is in the EU / UK (already the rule). The note "Left out by default
  (GDPR rule)" is removed; the label says "(email and contact form only, never called)".
- Bottom row: **Continue** + one short cost line: "≈ $0.59 · stops at $10". The breakdown (search, AI checks,
  picking leads, contact forms) is in an (i) tooltip. The line "You choose how to contact them…" is removed.

Server:
- `PATCH /api/brain/jobs/:id {action: start, settings}`: `settings` gains `leads?`, `aiChecks: {website, lookup, analysis}`.
  The server recomputes the estimate from them and refuses a budget below it (409, plain reason).
- The search batch is created with `limit = leads` and `batches.settings.ai_checks = {website, lookup, analysis}`.
  Stage 1 skips a check whose flag is `false`. A batch without `ai_checks` (every non-Autopilot batch) behaves as today.
- With AI Lookup off the free own-site scan still runs (it is free), so some leads still get an email.
- With analysis off there is no lead score: the plan lists leads in the order found and the "AI analysis" column shows
  Autopilot's one-line reason.

## 5. The search never looks stuck

- While the Apify search runs, the worker reports a line at least every ~10 seconds: "searching Google Maps… 23 found
  so far", from the run's own status (a free status request Apify already allows; no new paid call).
- Before the worker has reported anything, the page shows "starting up…" with a running clock (m:ss) so it visibly
  moves; the same clock sits beside the current step for the whole Find & check step.

## 6. Review: the plan

Toolbar above the table (one row, replaces the "How to contact them" box):
- Channel switches: Email · Contact form · AI call (as today: off unticks it on every row, on restores Autopilot's pick).
- Follow-up emails: None / 1 / 2 / 3 (as today).
- **No "how many a day" inputs.** Autopilot paces itself: 10 emails, 10 contact forms, 5 calls a day (today's
  defaults), stated in an (i) tooltip. The server uses the defaults.
- **Select all / Unselect all** (rows that can be contacted), and a header tick-box doing the same.
- Approve (n) · Cancel. The order-per-lead sentence moves into the (i) tooltip.

Table columns: ☐ · Business (score chip, "Test → …") · Website · Offer · Channels · **Email** · **AI analysis**.

- **Email column**: a "View" button per ticked row with the email channel → a window with that lead's exact email
  (subject + body for its offer, its details filled in; the same composer the batch email uses, so a kept saved
  template or a wording test applies). The operator can edit it; Save marks the row "edited". At Approve the edited
  wording is stored as that lead's first email and sent as approved (never rewritten). The same text is the contact
  form message. Changing the row's offer afterwards drops the edit (the window says so).
  The "View the emails" fold above the table is removed.
- **Offer dropdown**: the same list as Send email's "What are you offering?": the ready-made offers, then the saved
  templates. Autopilot's pick is preselected; the usual offers for that kind of lead are listed first under
  "Recommended". Picking one outside the recommended list is allowed (as in Send email) and shows a small amber mark
  with the reason on hover ("not the usual offer for a business with a good website"). Builder's call.
  - Closure, exhibitor and review-site leads keep only their own offer (never a website).
  - A saved template has no AI call script: the call box is unticked and disabled for that row.
  - Autopilot's own choice still stays inside the rules; only a person can go outside them.
- **AI analysis column**: the lead score's band, its reasons and what's holding it back when the lead was analysed;
  otherwise Autopilot's one-line reason. The "standard rule" tag stays.

Server: `POST /api/brain/jobs/:id/approve` rows gain `email?: {subject, body}` and accept an offer that is any
ready-made offer valid for that lead type or `saved:<templateId>`; `settings.perDay` is no longer sent (defaults).
`GET /api/brain/jobs/:id/email?leadId=&offer=` returns the email preview (free, no AI call).

## 7. Motion

CSS only (no new dependency), all under `prefers-reduced-motion: no-preference`:
- step change: the outgoing card fades, the incoming slides up and fades in (~200 ms);
- stepper: the active dot pulses softly while Autopilot is working; a finished step's tick draws in;
- progress: the bar eases to its new width; counters tick up;
- plan rows: new rows fade in while leads are being picked;
- Library drawer and the composer open / close with a slide.

## Left to the builder

- Exact Tailwind classes, icon choices, tooltip component (reuse the app's existing one if there is one).
- Where the per-lead prices in setup come from (the existing estimate / env rates).
- How the Apify "found so far" number is read (run status vs dataset count), as long as it is a free request.

## Open after this round

- Auto-built sample websites in Autopilot.
- A login for the dashboard (the Test mode switch is open to anyone with the link until then).
