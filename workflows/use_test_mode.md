# Test mode (safeguard while QA tests)

Since 26 Nov 2026 (operator: "make sure there are safeguards so QA won't make a mistake"). Migration **075**.

## What it does (redirect since 28 Nov 2026, spec docs/superpowers/specs/2026-11-28-test-mode-redirect-design.md)

While **Test mode** is on, the app sends nothing to a real business: **every send goes to the test list instead**, so
real batches and Brain jobs run end to end. The same rules as live decide *whether* to send (verified email, not
unsubscribed, EU/UK, daily limits, budget); only the recipient changes. A business always goes to the same test contact.

| What | Where the swap happens | What QA gets |
|---|---|---|
| Every email (Send email, Reply, Compose, follow-ups, batch emails, Brain, stage-5) | `lib/services/email-sender.ts` `sendFromAccount` (the bottom of every email) | the email at a test address, subject `[TEST → <real address>] …`; `email_messages.to_addr` = the test address |
| Contact forms (Contact page, Send to, automatic, Brain) | `lib/contact-form/runs.ts` `formTarget` (look + send) | the form filled on `<PUBLIC_BASE_URL>/test-form` → **Test form received** |
| AI calls (Call with AI, campaigns, Brain) | `quick-call.ts` (saved as the call's test number), `call-scheduler.ts`, `voizo.ts` `placeCall` | the call on a test phone |
| SMS (dormant) | `mobivate.ts` `sendSms` | a text on a test phone |
| Brain Approve / Email this batch | `approve.ts` `testModeGap`; batch preview `testMode` | approved as live; the plan / preview say "everything is sent to the test list" |

- **Replies:** a reply from a test inbox lands on the lead we emailed there (`replyCandidates`: the `[TEST → …]` tag, then
  who we emailed at that address). AI labels and drafts work as live.
- **Testers never opt a business out:** a "remove me" / AI "stop" from a test address (on the list, not the lead's own
  email) is labelled Asked to stop and closed, but never unsubscribes / adds a suppression.
- **Bounces / Ongage reports for a test address** are ignored (never suppress the test inbox, never pause a mailbox); an
  email bounced at a test address never marks the real address invalid.
- **Leads used in testing count as contacted** (stage, "already emailed", forms once): live runs use fresh batches.
- **Results:** Templates → Results and Analytics → Cost per reply leave Test mode activity out.
- **Daily cap per test inbox** (29 Nov 2026, Meny: "you're going to kill the domain"): `TEST_INBOX_DAILY_CAP` (5) emails
  per test address in 24 hours. When a business's usual test inbox is full its email goes to another test inbox under
  the cap; when all are full, automatic emails wait for the next day and a hand send is refused with a plain message.
  A QA lead whose own email is on the list isn't capped.
- **No test contact of the kind** (no test email / phone, or `PUBLIC_BASE_URL` unset on the worker for forms) → refused
  with a plain message, never the real business.

**Fail-closed:** if the setting can't be read (migration 075 not run, database error), Test mode counts as ON with an
empty list, so there is no test contact and nothing at all is sent. A blue banner on every page says Test mode is on.

## The Test list page (QA)

`/test-list` (sidebar "Test list", and the link in the blue banner): QA adds / removes **their own** email and phone
(with country code), ticking "this is my own (or a teammate's), not a business's" (operator, 26 Nov 2026: "let the QA
add it, just keep the instructions clear"). `POST /api/test-mode {action: add|remove, kind: email|phone, value}` →
`editTestList` (reads the row fresh; a failed read changes nothing). The page cannot switch Test mode off and cannot
change the website list.

QA's steps (also on the page): 1. add your email + phone; 2. on the test lead set email / phone to those and the
contact page to `/test-form`; 3. test as normal; 4. "Test mode is on" = not on the list, nothing was sent.

## The switch

Since 30 Nov 2026 (operator decision) the app has a switch: the small **Test mode** chip at the top right of every
page (it reads **Live** in amber when Test mode is off). Flip it and a window asks first: "Go live? From now on
emails, contact forms and AI calls go to real businesses, including jobs that are already running." → **Proceed** /
Cancel (and the same going back to Test mode). It can take up to a minute to apply everywhere. The (i) on the chip
says what Test mode does and links to the test list. The dashboard has no login yet, so anyone with the link can use
the switch. `POST /api/test-mode {action: "set", on}` → `lib/test-mode.ts` switchTestMode (refuses when the setting
can't be read; the on / off history is kept). **Claude never flips it**: only the operator, in the app or by asking.

The script still works. From `web/`:

```
npx tsx --tsconfig tsconfig.json scripts/test-mode.ts --get
npx tsx --tsconfig tsconfig.json scripts/test-mode.ts --add-email=qa@example.com --add-phone=+15125550123
npx tsx --tsconfig tsconfig.json scripts/test-mode.ts --add-host=example-test-site.com
npx tsx --tsconfig tsconfig.json scripts/test-mode.ts --off      # go live (operator's word only)
npx tsx --tsconfig tsconfig.json scripts/test-mode.ts --on
```

The test addresses are private: they live in the database (`app_settings`), never in git. The printout masks them.
The app's own host (for `/test-form`) is on the list from the migration. Changes take effect within 30 seconds.

## Going live

1. QA passed. 2. The operator flips the chip's switch and presses Proceed (or says "switch to live" and Claude runs `--off`). 3. From then on sends go to the real businesses: check the
Campaigns page and the Brain first and pause anything started during testing that shouldn't reach real businesses.

## When it fails

- "Test mode is on and the Test list has no test …" → add a test email / phone on the Test list page.
- A contact form refused with "the app's address isn't set on the worker" → set `PUBLIC_BASE_URL` on Cloud Run.
- Nothing is sent at all, even to the test list → migration 075 not run (fail-closed).

## Seeing what it sent (29 Nov 2026)

- **Test list page → "Sent in Test mode"**: every email the app redirected (business, its real address, the test
  address, mailbox), every contact form filled on the test form, every AI call to a test phone, last 7 days; plus
  **Coming up** (next 48 hours, and where each goes). A live send never appears there. `lib/test-mode-activity{,-load}.ts`.
- The batch email preview says "Emails go to: a@ (N), b@ (M)". (The Autopilot plan's per-lead "Test → address" mark was removed on 30 Nov 2026.)
- **Send now** (Brain job / batch email) skips business hours; in Test mode it also rings the test phone right away.
- To test 5–10 leads in a day: each test email gets 5 a day (`TEST_INBOX_DAILY_CAP`) — add more test emails or raise it.

## The Test label (1 Dec 2026, migration 085)

Test data is kept apart from real data, so testing never bends the numbers.

- **What gets labelled:** a batch made while Test mode is on is a test batch, and every lead in it is a test lead. The database sets this by itself.
- **Where you see it:** a small "Test" tag next to the batch in Batches and next to the lead in Leads.
- **What it is left out of:** every number. Today, Analytics, Cost per reply, Revenue, Status and the CRM board count real data only.
- **Changing it:** the **Test** switch on the batch's page turns the label on or off. All the batch's leads follow.
- **Before migration 085 is run:** nothing is labelled and the numbers count everything.

Before going live on 1 Dec 2026, all the old test batches, leads, campaigns and missions were deleted, after a full
backup kept on the operator's computer (`C:\Users\Chris-Optinet\gblg-backups\2026-12-01-before-cleanup`). Clients,
email templates, mailboxes and settings were kept.
