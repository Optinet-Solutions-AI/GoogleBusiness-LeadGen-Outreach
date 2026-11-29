# Send now, test visibility, mailbox spread, our own calling hours — design

Date: 29 Nov 2026 · Status: approved by the operator in chat ("go"), written up for the plan

## Why

The operator approved one lead in a Brain job on a Sunday and nothing happened: first emails and contact forms wait
for Mon–Fri 9–17 in the lead's country, AI calls wait 2 days, and Voizo refuses calls outside its campaign hours. In
Test mode that waiting only slows testing. They also can't see which test inbox gets what, the sending mailbox is
"always Grace", and one AI reason ended with an Arabic word. Operator decisions (29 Nov 2026):

- **Send now**, always available (also when live), with a confirm.
- Send now releases **first emails + contact forms**; **in Test mode also the AI call** (it only rings a tester).
- **Voizo will accept our shadow calls 24/7; our app enforces calling hours itself** (the operator asks the Voizo team).
- Test real Brain campaigns of 5–10 leads in Test mode (no separate "test business").

## Goals and rules (my calls marked *call*)

### 1. Send now

- **Where:** a running Brain job (button next to Pause) and a running batch email campaign (its campaign page).
- **Brain job:** every approved row whose first touch is still in the future (no outcome yet) is due now: its first
  email (the lead's `seq_next_step_at` = now) and its contact form (`first_touch_at` = now). In Test mode its AI call
  too (`call_due_at` = now). When live, calls keep their slot (2 days after the first touch, within calling hours).
- **Batch email campaign:** its leads' pending first emails go now. *call:* forms of a batch email (automation part
  "contact forms for leads with no email") keep their schedule — the operator's test path is the Brain.
- **Hours ignored for these:** the email tick's send window (Mon–Fri 9–17 in the lead's country) and the Brain runner's
  window for forms are skipped for touches released by Send now. Everything else still applies: Test mode redirect,
  the test inbox cap, kill switch, unsubscribe / suppression, the email check, mailbox daily caps, the campaign's daily
  limit, budget.
- **Runs at once:** Send now starts the worker immediately (the email tick and the automation tick for forms / calls)
  instead of waiting for the 15-minute schedulers.
- **Confirm:** "Send now ignores the lead's business hours and timezone. Send N first emails and M contact forms now?"
  (+ "and K AI calls (Test mode: they ring the test phone)").
- *call:* the release is marked per lead (the first email's saved plan carries `ignore_window: true`; the Brain job keeps
  `settings.sendNowAt`, the moment Send now was pressed) so a later tick knows which touches skip the window. No migration.

### 2. Which test inbox each lead goes to

- Brain plan / running job rows show "Test → <test address>" under the business while Test mode is on (the same rule
  the sender uses: `testRecipient`, the stable pick; when the usual inbox is full on the day, the sender may use
  another one — the "Sent in Test mode" list shows what really happened).
- The batch email preview shows "Test mode: emails go to <address> (N), <address> (M)".

### 3. "Sent in Test mode" (Test list page)

- **Sent** (last 7 days, newest first): each email the app redirected (`[TEST → real]` subject: business, real address,
  test address, mailbox, time), each contact form filled on the test form (business, time, result) and each AI call
  dialled to a test number (business, number, result).
- **Coming up** (next 48 h): leads with a first email / follow-up scheduled and where it will go, Brain forms / calls due.

### 4. Least-used mailbox first

- *call:* "least used" = fewest emails sent in the last 24 hours (email_messages from that mailbox), then list order.
- Used for: a batch email / Brain job's first-email mailbox per lead (counted as it assigns, so a 10-lead job spreads),
  and the Send email window's starting mailbox. Review-site leads keep only the OptiRate mailboxes (`poolFor`).
  A pinned mailbox (follow-ups of a conversation) never changes.

### 5. English only

- The Brain judge's, the lead score's and the reply AI's instructions: "Write everything in English." (the reply AI
  drafts in the language of their reply — *call:* it keeps doing that; only summaries / labels are English).

### 7. Our own calling hours

- **Live:** an AI call is dialled only Mon–Fri 9:00–17:00 in the **lead's** local time (`CALL_START_HOUR` 9 /
  `CALL_END_HOUR` 17). Timezone: US leads by the state in their address (a state → zone map, *call*), else the country's
  zone (`campaignTimezone`). Outside hours the call waits for the next open time (`next_call_at`).
- **Test mode:** any time.
- Applies to every AI call (Call with AI, campaigns, the Brain). Existing rules stay (EU/UK never, do-not-call, 100/day,
  one at a time, `shadow` must be on). Voizo's own window, while it still has one, can still refuse a dial.

## Non-goals / anti-goals

- No migration. No change to who may be contacted. Never a real business in Test mode.
- Live Send now never releases calls early.

## Left to the builder

Wording, where pure helpers live (`lib/brain/send-now.ts`, `lib/calls/lead-hours.ts`, `lib/email/mailbox-pick.ts`,
`lib/test-mode/activity.ts`), docs (run_brain_job, email_a_batch, use_test_mode, call_leads_voizo, CLAUDE.md, knowledge.ts).
