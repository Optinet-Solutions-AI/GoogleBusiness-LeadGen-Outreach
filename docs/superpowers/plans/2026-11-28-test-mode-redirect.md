# Test Mode Redirect Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While Test mode is on, every send (email, contact form, AI call, SMS) goes to a test contact instead of the real business, so real batches and Brain jobs run end to end without contacting anyone real.

**Architecture:** Pure rules in `lib/test-mode-rules.ts` decide the recipient (`testRecipient`) and the tagged subject. Each channel's lowest layer (email sender, contact-form run target, call queue / dial, SMS) swaps the recipient instead of blocking. Records keep the address actually used, so the Inbox matches replies from a test inbox back to the right lead. A tester's opt-out never unsubscribes the real business.

**Tech Stack:** TypeScript, Next.js 14, Supabase, vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-test-mode-redirect-design.md`

## Global Constraints

- Same gates as live, different recipient: every rule deciding *whether* to send runs on the REAL lead first; only the final recipient is swapped.
- A real business is never contacted while Test mode is on. Fail-closed: unreadable setting = on; no test contact of the kind → refused / held, never the real one.
- Test mode off = byte-for-byte today's behaviour (no tag, no redirect).
- Subject tag exactly: `[TEST → <real address>] <subject>`.
- Test recipient = stable choice by the real address / number over the test list (same business → same test inbox).
- No migration. The lead's own `email` / `phone` columns are never changed by a redirect.
- A tester's "remove me" / AI "stop" (sender on the test list and not the lead's own email) never sets `lifecycle_stage` `unsubscribed` / `dnc`, never records `email_unsubscribe`, never adds a suppression.
- Plain-English operator texts; required file header on new files; client components dumb; thin routes.

## Review Focus

1. Test mode on, test list has a test email but the lead's own email IS on the test list (a QA test lead like "The Onion"): sent to it unchanged, no tag, opt-outs apply (it's a test lead) — Task 1 + Task 3 tests.
2. A reply from the test inbox whose subject lost the `[TEST → …]` tag ("Re: Your website"): still lands on a lead we emailed at that address (best effort), never dropped — Task 3 test.
3. Test mode switched off between the send and the reply: the reply still matches via the outbound record; opt-out still treated as a tester's (sender on the list… list is still there) — Task 3 test uses the list, not `on`.
4. A contact-form look done before Test mode (real page) reused while Test mode is on: never reused for the test send — Task 5 test.
5. Test list with emails but no phones: AI calls refused with the plain "add a test phone" text, never queued for the real number — Task 6 test.

---

### Task 1: Test-mode recipient rules (pure)

**Files:**
- Modify: `web/lib/test-mode-rules.ts`
- Test: `web/lib/test-mode-rules.test.ts`

**Interfaces:**
- Produces:
  - `testRecipient(m: TestMode, kind: "email" | "phone", real: string | null | undefined): { to: string; redirected: boolean } | null` — off → `{to: real, redirected: false}` (null when real is empty); on + real on the list → unchanged; on + list of that kind non-empty → a test contact chosen by a stable hash of the normalised real value (`cleanEmail` / `phoneKey`), `redirected: true`; on + list empty → `null`. Real empty → `null` in every mode.
  - `testSubject(subject: string, real: string): string` → `` `[TEST → ${real}] ${subject}` ``
  - `testTagAddress(subject: string | null | undefined): string | null` — the real address inside a `[TEST → x]` tag anywhere in the subject (after any "Re:"), lower-cased; else null.
  - `isTestSender(m: TestMode, from: string | null | undefined, leadEmail: string | null | undefined): boolean` — `from` is on the test email list (regardless of `on`) and differs from `leadEmail` (case-insensitive).
  - `testFormUrl(baseUrl: string | null | undefined): string | null` — `${base}/test-form` (trailing slashes trimmed); null when empty or the host is `localhost` / `127.0.0.1`.
  - `TEST_MODE_TEXT` (new wording, same export): `"Test mode is on and the Test list has no test contact for this, so nothing was sent (a real business is never contacted in Test mode). Add one on the Test list page."`
  - `TEST_FORM_TEXT = "Test mode is on but the app's address isn't set on the worker (PUBLIC_BASE_URL), so the test contact page can't be used. Nothing was sent."`
  - `TEST_BANNER_TEXT = "Test mode: everything is sent to the test list instead of the business."`

- [ ] **Step 1: Write the failing tests** (`describe("redirect rules (28 Nov 2026)")`):
  - `testRecipient(on([a@t.com, b@t.com]), "email", "info@joes.com")` → `{redirected: true}` with `to` ∈ list, and the same value on a second call (stable); a different real address may map elsewhere but always within the list.
  - on, real `"A@T.com"` on the list → `{to: "A@T.com", redirected: false}`.
  - on, empty email list → `null`; off → `{to: "info@joes.com", redirected: false}`; real `null` → `null` (on and off).
  - phones: on with `["+15125550100"]`, real `"(212) 555-0199"` → `{to: "+15125550100", redirected: true}`; real `"512-555-0100"` → unchanged.
  - `testSubject("Your website", "info@joes.com")` === `"[TEST → info@joes.com] Your website"`.
  - `testTagAddress("Re: RE: [TEST → Info@Joes.com] Your website")` === `"info@joes.com"`; `testTagAddress("Re: Your website")` === null.
  - `isTestSender(m, "a@t.com", "info@joes.com")` true; `isTestSender(m, "a@t.com", "A@t.com")` false; `isTestSender(m, "x@y.com", "z@y.com")` false; true also when `m.on === false` but `a@t.com` is still on the list.
  - `testFormUrl("https://app.example.com/")` === `"https://app.example.com/test-form"`; `testFormUrl("http://localhost:3000")` null; `testFormUrl("")` null.
- [ ] **Step 2:** `npx vitest run lib/test-mode-rules.test.ts` → FAIL (not functions).
- [ ] **Step 3:** Implement in `test-mode-rules.ts` (stable hash: any deterministic string hash, e.g. 32-bit FNV-1a, mod list length). Update the file header (Outputs, the "Fail-closed" paragraph: redirect, not block).
- [ ] **Step 4:** Run → PASS. `npm run typecheck`.
- [ ] **Step 5:** Commit `feat(web): test mode recipient rules for redirecting sends`.

### Task 2: Emails redirect at the sender

**Files:**
- Modify: `web/lib/services/email-sender.ts` (`sendFromAccount`, `sendOutreachEmail`, `EmailSendResult`)
- Modify: `web/lib/email/send-simple.ts`, `web/lib/pipeline/sequence-scheduler.ts`, `web/lib/pipeline/stage-5-email.ts`, `web/app/api/inbox/compose/route.ts`, `web/app/api/leads/[id]/reply/route.ts`
- Test: `web/lib/services/email-sender.test.ts`, `web/lib/email/send-simple.test.ts`

**Interfaces:**
- Consumes: Task 1 `testRecipient`, `testSubject`, `TEST_MODE_TEXT`.
- Produces: `sendFromAccount(...)` → `{ success: true; messageId: string; to: string; subject: string } | { success: false; error: string }` (`to` / `subject` = what was actually sent). `EmailSendResult` gains optional `to?: string; subject?: string` on a sent result. send-simple `SimpleDeps.send` returns the same shape; `SimpleDeps.allowed` is replaced by `recipient: (email: string) => Promise<{ to: string; redirected: boolean } | null>`.

- [ ] **Step 1: Failing tests**
  - email-sender: Test mode on with `emails: ["qa@t.com"]`: `sendFromAccount(acc, "info@joes.com", "Hi", html, {})` calls Ongage with to `"qa@t.com"`, subject `"[TEST → info@joes.com] Hi"`, and returns `{success: true, to: "qa@t.com", subject: "[TEST → info@joes.com] Hi"}`; empty list → `{success: false, error: TEST_MODE_TEXT}` and Ongage not called; Test mode off → to/subject unchanged.
  - email-sender: `sendOutreachEmail` with Test mode on and a real recipient now SENDS (redirected) instead of returning `reason: "paused"`; returns `to`.
  - send-simple: a real lead with Test mode on sends, and `record` receives `{to: "qa@t.com", subject: "[TEST → …] …"}`; empty test list → refusal `"test_mode"`.
- [ ] **Step 2:** Run both → FAIL.
- [ ] **Step 3:** Implement: `sendFromAccount` computes `testRecipient(await getTestMode(), "email", to)`; null → refuse with `TEST_MODE_TEXT`; else send to `r.to` with `r.redirected ? testSubject(subject, to) : subject`. Remove `sendOutreachEmail`'s Test-mode hold. The five recorders store `to_addr: res.to ?? lead.email` and `subject: res.subject ?? subject` in `email_messages` (and `meta.to` / `meta.subject` in the `email_sent` event the same way). Header comments updated.
- [ ] **Step 4:** Run tests → PASS; `npm run typecheck`.
- [ ] **Step 5:** Commit `feat(web): test mode sends emails to the test list instead`.

### Task 3: Replies from a test inbox reach the right lead; testers never opt a business out

**Files:**
- Modify: `web/lib/email/reply-match.ts` (new pure helper), `web/lib/pipeline/inbox-sync.ts`, `web/lib/email/reply-ai.ts`, `web/lib/email/reply-ai-run.ts`
- Test: `web/lib/email/reply-match.test.ts`, `web/lib/email/reply-ai.test.ts`, `web/lib/email/reply-ai-run.test.ts`

**Interfaces:**
- Consumes: Task 1 `testTagAddress`, `isTestSender`.
- Produces:
  - `replyCandidates(o: { from: string; subject: string | null; leadsByEmail: Map<string, string[]>; outboundTo: Map<string, OutboundRef[]> }): string[]` — order: leads whose email = `testTagAddress(subject)` that we emailed at `from` (outbound to `from` with that lead id); else leads with email = `from`, plus the lead ids of outbound emails to `from` (deduped). `pickReplyLead` then chooses among them as today.
  - `keywordOptOut(o?: { testSender?: boolean })` — `testSender` → `leadPatch` without `lifecycle_stage` (still `reply_category: "stop"`, `inbox_status: "closed"`, `next_follow_up_at: null`).
  - `categoryEffects(c, lead, now, o?: { testSender?: boolean })` — `stop` + `testSender` → `{ leadPatch: { reply_category: "stop", next_follow_up_at: null }, unsubscribe: false, inboxStatus: "closed" }`.
  - `DraftContext.testSender?: boolean` (loaded from the message's `from_addr`, the lead's email and the test list).

- [ ] **Step 1: Failing tests**
  - reply-match: `replyCandidates` with `from: "qa@t.com"`, no lead has that email, outbound to `qa@t.com` for leads L1 (subject "[TEST → a@x.com] Hi") and L2 → returns `["L1","L2"]`-order containing both; with subject `"Re: [TEST → a@x.com] Hi"` and `leadsByEmail` a@x.com → [L1] → `["L1"]` first.
  - reply-match: subject without tag ("Re: Hi") still returns the outbound leads (Review Focus 2).
  - reply-ai: `keywordOptOut({ testSender: true }).leadPatch` has no `lifecycle_stage`; `categoryEffects("stop", {next_follow_up_at: null}, now, { testSender: true })` equals the object above.
  - reply-ai-run: a `stop` draft with `ctx.testSender = true` → `applyLead` called with `unsubscribe: false`, no `lifecycle_stage`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. inbox-sync: (a) extend the sender lookup so tagged addresses are also looked up in `leadsByEmail` (add them to the `.in("email", …)` list); use `replyCandidates` before `pickReplyLead`; (b) compute `testSender = isTestSender(testMode, m.from, lead.email)` (load the test mode once per sync; lead email from the leads already loaded or one select); keyword unsubscribe branch → `keywordOptOut({ testSender })`, and when `testSender` record the event as `email_reply` with `meta.test_opt_out: true` instead of `email_unsubscribe` (still `stopSequenceIfActive`); (c) bounce branch: if the bounced message's lead was last emailed at a test address (latest outbound `to_addr` on the test list and ≠ lead email), record `email_bounced` with `meta.test: true` and do NOT set `verification_status: "invalid"`. reply-ai-run: load `testSender` into the context and pass it to `categoryEffects`. Header comments.
- [ ] **Step 4:** Run tests → PASS; typecheck.
- [ ] **Step 5:** Commit `feat(web): replies from a test inbox reach the lead; testers never opt out`.

### Task 4: Ongage reports for a test address are ignored

**Files:**
- Modify: `web/lib/email/ongage-events.ts`
- Test: `web/lib/email/ongage-events.test.ts`

**Interfaces:**
- Consumes: Task 1 (test list); `OngageDeps` gains `testEmails: () => Promise<string[]>`.

- [ ] **Step 1: Failing test:** an unsubscribe / bounce / complaint event for `qa@t.com` (on the test list) → no lead update, no event insert, counted in the summary as ignored (`ignored` or the existing skip counter).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement (default dep: `(await getTestMode()).emails`). Header line: "A report for a test address is ignored (28 Nov 2026): never suppresses the test inbox, never counts toward mailbox auto-pause."
- [ ] **Step 4:** PASS. **Step 5:** Commit `fix(web): ignore ongage reports for test addresses`.

### Task 5: Contact forms go to the test contact page

**Files:**
- Modify: `web/lib/contact-form/runs.ts`
- Test: `web/lib/contact-form/runs.test.ts`

**Interfaces:**
- Consumes: Task 1 `testFormUrl`, `allowUrl`, `TEST_FORM_TEXT`.
- Produces: pure `formTarget(lead: FormLead, m: TestMode, baseUrl: string): { siteUrl: string | null; contactUrl: string | null; host: string } | "no_site" | "no_test_page"` — off, or lead's own host on `m.hosts` → the lead's own (`leadHost`, `ownContactUrl`); on otherwise → `{ siteUrl: base, contactUrl: testFormUrl(base), host: host of base }`, or `"no_test_page"` when `testFormUrl` is null; lead with no website / contact page → `"no_site"` (the real lead's gate, as live). `RunsDeps.allowedUrl` is replaced by `target: (lead: FormLead) => Promise<ReturnType<typeof formTarget>>`. New refusal key `test_page` → `TEST_FORM_TEXT`.

- [ ] **Step 1: Failing tests**
  - `formTarget` cases above (base `"https://app.example.com"`).
  - `startSend` / `startLookThenSend` with Test mode on for a real lead now proceed (no `test_mode` refusal); with `"no_test_page"` → refusal `test_page`.
  - `runLookStep` looks at the target (`siteUrl`/`contactUrl`/`host` of the test page) when redirected.
  - `runSendStep` sends with `host` = the target host; a run whose `contact_url` host ≠ the current target host → status `blocked`, nothing sent (Review Focus 4: a real look reused in Test mode).
  - `startLook` reuse: a previous look whose `contact_url` host ≠ the current target host is not reused.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; default `target` dep uses `getTestMode()` and `env.PUBLIC_BASE_URL`.
- [ ] **Step 4:** PASS; typecheck. **Step 5:** Commit `feat(web): test mode fills the test contact page instead`.

### Task 6: AI calls and SMS dial a test phone

**Files:**
- Modify: `web/lib/calls/quick-call.ts`, `web/lib/pipeline/call-scheduler.ts`, `web/lib/services/voizo.ts`, `web/lib/services/mobivate.ts`
- Test: `web/lib/calls/quick-call.test.ts`

**Interfaces:**
- Consumes: Task 1 `testRecipient`, `TEST_MODE_TEXT`.

- [ ] **Step 1: Failing tests** (quick-call): Test mode on with phones `["+15125550100"]`, real lead phone `+12125550199` → queued, and the queue entry's `call_phone` = `+15125550100`; phones `[]` → `{queued: false, message: "Test mode is on and the Test list has no test phone, so the call wasn't queued. Add one on the Test list page."}` (Review Focus 5); Test mode off → as today.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement: quick-call uses `testRecipient(tm, "phone", testPhone ?? e164)`; redirected → store it as `call_phone`. call-scheduler: `dialNumber = testRecipient(...)?.to`; null → held as today. voizo `placeCall` and mobivate `sendSms`: swap to `testRecipient(...)?.to`; null → today's refusal. (callBlock / EU / hours checks stay before, on the real lead.)
- [ ] **Step 4:** PASS; typecheck. **Step 5:** Commit `feat(web): test mode dials a test phone instead`.

### Task 7: Brain Approve and Email this batch run in Test mode

**Files:**
- Modify: `web/lib/brain/approve.ts`, `web/lib/campaigns/batch-email.ts`, `web/lib/campaigns/batch-email-plan.ts`, `web/components/brain/JobView.tsx`, `web/components/batches/BatchEmailButton.tsx`
- Test: `web/lib/brain/approve.test.ts`, `web/lib/campaigns/batch-email.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: pure `testModeGap(m: TestMode, channels: ("email" | "form" | "call")[]): string | null` in `test-mode-rules.ts` — on + email ticked + no test email → `"Test mode is on and the Test list has no test email, so nothing would be sent. Add one on the Test list page."`; same for call / test phone; else null. Batch email preview result gains `testMode: boolean`.

- [ ] **Step 1: Failing tests:** approve with real (non-test) leads and Test mode on with a test email → starts (no refusal); with no test email and email ticked → refused with the `testModeGap` text; `skipReason` never returns `"test_mode"` (the `testMode` option is removed); `testModeGap` cases.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; remove the `test_mode` skip from `BatchSkip` / `SKIP_TEXT` and its plan wiring; UI: JobView review section and the batch email preview show `TEST_BANNER_TEXT` when Test mode is on (data from the server: JobView via the job GET payload `testMode`, batch preview via `testMode`).
- [ ] **Step 4:** PASS; typecheck. **Step 5:** Commit `feat(web): brain and batch email run in test mode, sending to the test list`.

### Task 8: Results leave test sends out; banner and docs

**Files:**
- Modify: `web/lib/email/email-results-load.ts`, `web/components/TestModeBanner.tsx`, `web/components/TestListClient.tsx` (intro line), `workflows/use_test_mode.md`, `CLAUDE.md` (TEST MODE note), `web/lib/assistant/knowledge.ts`
- Test: `web/lib/email/email-results.test.ts` (only if the filter is pure there; else covered by the loader using `inTestPeriod`)

- [ ] **Step 1:** Loader: drop sends and responses whose `created_at` is in `testPeriods(await getTestMode(), new Date())` (as `cost-per-reply-load.ts` does). Banner shows `TEST_BANNER_TEXT`.
- [ ] **Step 2:** Docs: workflow (redirect, the tag, replies, forms → Test form received, calls → test phone, testers never opt out, Ongage reports ignored, leads used in testing count as contacted), CLAUDE.md note, knowledge.ts entry.
- [ ] **Step 3:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` — all green.
- [ ] **Step 4:** Commit `docs(web): test mode redirects; results leave test sends out`.
