# Test mode redirects instead of blocking — design

Date: 28 Nov 2026 · Status: draft for the operator's approval (builder check done; answers below)

## Why

Test mode (migration 075) protects real businesses while QA tests: today it **blocks** every send whose recipient
isn't on the test list. That makes real batches untestable: on 27 Nov the operator and Meny ran real batches through
the Brain and Approve refused ("Test mode is on: 3 ticked leads aren't test contacts… Nothing was sent"). They expected
Test mode to send to the test list instead. Operator decision (28 Nov 2026):

- **Redirect, don't block.** While Test mode is on, everything runs end to end exactly as live, but every send goes to
  a test contact instead of the business.
- **Everywhere**: Brain, Email this batch, Send email on a lead, follow-ups / sequence, Inbox replies and compose,
  stage-5 offer email, contact forms, AI calls, SMS.

## Goals

1. A real batch or Brain job can be approved and runs as it would live; QA receives every email, form and call.
2. **The real business is never contacted** while Test mode is on (same guarantee as today, fail-closed).
3. Replies from the test inbox land on the right lead, so AI reply handling, stops and wins can be tested.
4. Every redirected send says so: the email subject shows who it was really for.

## Non-goals

- No change to how Test mode is switched on/off (only the operator, by asking; `scripts/test-mode.ts --off`).
- No change to the live path (Test mode off): identical behaviour.
- No new database migration.

## Anti-goals (a failure even if it "works")

- Any email / form / call / SMS reaching a real business while Test mode is on.
- Test mode silently doing nothing (e.g. an empty test list) — if there is no test contact of the needed kind, the
  send is **held / refused as today**, never sent to the real one.
- Live behaviour changing.

## The rules (as decided, plus my calls marked *call*)

**Same gates as live, different recipient.** Every rule that decides *whether* to send still runs first on the REAL
lead (verification status, unsubscribe / DNC, EU/UK, calling hours, quotas, daily limits, budgets, Brain rules). Only
the final recipient is swapped. So a test shows exactly what live would do. A lead with no email is still skipped for
email, as live.

1. **Email** — at the one place every email passes (`sendFromAccount` in `lib/services/email-sender.ts`):
   - If the recipient is already on the test list → sent to it unchanged (today's behaviour).
   - Else → sent to a test email instead; subject becomes `[TEST → <real address>] <subject>`. *call:* the real
     address (not the business name) because the sender only knows the address; it is unambiguous for QA.
   - Which test email: *call:* chosen by the real address (stable hash over the test list), so one business always
     goes to the same test inbox — its follow-ups and replies stay in one conversation, and with 2 testers each gets
     about half.
   - No test email on the list → refused as today ("Test mode is on…"), nothing sent.
   - The sender returns the address and subject actually used; the five places that record a sent email
     (`send-simple`, `sequence-scheduler`, `stage-5-email`, `api/inbox/compose`, `api/leads/[id]/reply`) save
     `to_addr` = the address actually used (the test one) and the subject actually used. The lead's own email column
     is never changed.
   - `sendOutreachEmail`'s Test-mode "hold" goes away (it calls `sendFromAccount`, which now redirects).
2. **Replies** — `lib/pipeline/inbox-sync.ts` finds a reply's lead by the sender's address. A test inbox isn't any
   lead's email, so: *the candidates also include the leads we emailed at that address* (`email_messages` outbound
   `to_addr` = sender). `pickReplyLead` already chooses among candidates by subject (the `[TEST → …]` subject matches)
   and mailbox. This also helps live (a lead whose address changed). Unsubscribe / bounce / AI labels then apply to the
   right lead, as live.
3. **Contact forms** — `lib/contact-form/runs.ts`: the run's target page becomes the RateUp test form
   (`${PUBLIC_BASE_URL}/test-form`, which records what it received on `/test-form-received`) for both the look and the
   send. The real site is never opened for sending. *call:* the look also uses the test page (the send fills whatever
   the look found). Messages arrive on the Test form received page.
4. **AI calls** — `quick-call`, `call-scheduler` and `voizo.placeCall` dial a test phone instead (stable choice by the
   real number, like email). No test phone → held as today. EU / hours / quota / "shadow" checks unchanged and run on
   the real lead first.
5. **SMS** (dormant) — same as calls, a test phone.
6. **Brain Approve** and **Email this batch** — the "not a test contact" refusal / skip ("test_mode") goes away; the
   sends redirect at the points above. The Brain's plan and the batch preview say "Test mode: every email goes to the
   test list" so nobody thinks it's live.
7. **Banner** — the blue Test mode banner text changes from "nothing is sent outside the test list" to "everything
   is sent to the test list instead of the business".

8. **What a test does to the real lead** (operator decision, 28 Nov 2026): leads used in testing **count as used** —
   stage, follow-ups, "each lead once" for forms, "already emailed", call results all apply as live, so they won't be
   contacted again when live (live runs use fresh batches). But **a tester never opts a real business out**: a "remove
   me" / AI "stop" reply that came from a test address (sender on the test list and not the lead's own email) stops
   that lead's sequence, closes it in the Inbox and labels it "Asked to stop" (so the flow can be tested), but never
   sets `lifecycle_stage = unsubscribed` / `dnc` and never adds a suppression.
9. **Bounces / complaints / unsubscribes reported by Ongage for a test address** (*call*): ignored — never applied to a
   lead, never suppress the test inbox, never counted toward mailbox auto-pause.
10. **Reply matching** (*call*): a reply whose subject carries `[TEST → <address>]` is matched to the lead we emailed at
    that real address first (parsed from the tag); otherwise the candidates above and `pickReplyLead` (best effort).
11. **Contact forms** (*call*): the real lead's gates still run first (has a website or contact page, each lead once,
    suppression). `PUBLIC_BASE_URL` is required for the redirect: unset / localhost on the worker → refused with a plain
    message, never the real site. A look done on the test page is stored with the test page's address, so a test look is
    never reused for a live send (and the other way round).
12. **Test list edits** (*call*): the stable choice may move a business to the other test inbox when the list changes;
    accepted (rare, and replies still match by the subject tag).
13. **Results / wording tests** (*call*): sends while Test mode is on are left out of Templates → Results and wording
    tests (the same test periods cost-per-reply already uses).
14. **No test phone on the list** (*call*): AI calls / SMS are refused with a plain message ("add a test phone on the
    Test list") — the Brain row shows it as needing a person, never waiting forever.

## Safety argument

The swap happens at the lowest layer of each channel (email sender, contact-form run target, Voizo dial, SMS send),
which every path already passes through today (that's why the block lives there). Fail-closed stays: an unreadable
Test mode setting = on; no test contact of the kind = held/refused. Tests pin: a real address is never the recipient
while on; off = unchanged.

## What's left to the builder

- Exact wording of the banner / plan / preview lines (plain English, short).
- Where the stable choice helper lives (pure, in `lib/test-mode-rules.ts`).
- Updating the workflow `workflows/use_test_mode.md`, CLAUDE.md's TEST MODE note and `lib/assistant/knowledge.ts`.

## Open points for the operator

- `PUBLIC_BASE_URL` must be the live app address on Cloud Run for the contact-form redirect (the robot opens
  `<it>/test-form`). If it isn't set there, contact forms in Test mode are refused with a plain message until it is
  (I will check the worker's setting before saying it works).
