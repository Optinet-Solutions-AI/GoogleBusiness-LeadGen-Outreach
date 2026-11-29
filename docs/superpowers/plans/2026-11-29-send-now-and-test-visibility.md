# Send Now, Test Visibility, Mailbox Spread, Our Calling Hours — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send now (Brain job + batch email), which test inbox each lead goes to, a "Sent in Test mode" list, least-used mailbox first, English-only AI text, and our own calling hours for AI calls.

**Architecture:** Pure rules first (send-now release, lead call hours, least-used pick, test activity shaping), then the server paths (email tick window gate, Brain runner form window, call scheduler, batch email assignment, compose default), then routes + UI. No migration.

**Tech Stack:** TypeScript, Next.js 14, Supabase, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-send-now-and-test-visibility-design.md`

## Global Constraints

- Send now ignores sending hours / timezone only; Test mode redirect, test inbox cap, kill switch, suppression, email check, mailbox caps, campaign daily limit and budget all still apply.
- Live Send now never releases AI calls early; in Test mode it does.
- Live AI calls only Mon–Fri `CALL_START_HOUR` (9) – `CALL_END_HOUR` (17) in the lead's local time; Test mode any time.
- A pinned sender (a conversation's follow-ups) never changes; review-site leads keep OptiRate mailboxes.
- No migration; required file headers; client components dumb; thin routes; plain-English texts.

## Review Focus

1. Send now on a live (Test mode off) Brain job: calls keep `call_due_at`; emails/forms go now — Task 2 test.
2. A lead released by Send now whose address fails the email check: skipped as live, not sent — code path in the tick (unchanged gate after the window).
3. A US lead in California at 8am Pacific = 11am Eastern: not called live until 9am Pacific — Task 6 test.
4. A 10-lead job with 3 mailboxes, all at 0 today: assigned 4/3/3 (spread), not 10 to one — Task 1 test.
5. "Sent in Test mode" never lists a live (non-redirected) send — Task 5 test.

---

### Task 1: English only + least-used mailbox

**Files:** `web/lib/brain/judge.ts`, `web/lib/leads/lead-score.ts`, `web/lib/email/reply-ai.ts` (instructions); `web/lib/email/mailbox-pick.ts` (+test); `web/lib/campaigns/batch-email-plan.ts` (assignment); `web/lib/email/compose-context.ts` (starting mailbox); Tests `judge.test.ts`, `lead-score.test.ts`, `reply-ai.test.ts`, `mailbox-pick.test.ts`.

**Interfaces:** `ENGLISH_LINE = "Write everything in English."` (judge + score); reply AI: `"Write the summary in English; write the draft in the language of their reply."`. `leastUsed<T extends { email: string }>(pool: T[], sent: Record<string, number>): T` (fewest sends in 24 h, ties → list order); `assignMailboxes<T extends { email: string }>(pool: T[], sent: Record<string, number>, n: number): T[]` (picks one at a time, adding 1 to the picked count). `countMailboxSends(emails: string[]): Promise<Record<string, number>>` in a server module (email_messages outbound, `from_addr`, sent, 24 h).

- [ ] Step 1: failing tests — instruction texts contain the lines; `leastUsed` picks the lowest / first on ties; `assignMailboxes(3 boxes all 0, n=10)` → counts 4/3/3 in list order; with `{a: 5}` start → a gets fewer.
- [ ] Step 2: FAIL. Step 3: implement; batch email: per offer pool, `assignMailboxes(pool, sent, count)` instead of `pool[n % pool.length]`; compose-context: `preferredSender` for non-reputation = least-used active mailbox.
- [ ] Step 4: PASS; typecheck. Step 5: commit `feat(web): spread sends over the least-used mailbox; english-only ai text`.

### Task 2: Send now — release rules and the gates that honour them

**Files:** `web/lib/brain/send-now.ts` (new, pure + loader), `web/lib/brain/rules.ts` (`JobSettings.sendNowAt`), `web/lib/brain/runner.ts` (form window), `web/lib/pipeline/sequence-scheduler.ts` (`LeadCopy.ignore_window`, window gate), `web/lib/campaigns/send-now.ts` (new); Tests `web/lib/brain/send-now.test.ts`, `web/lib/brain/rules.test.ts`.

**Interfaces:**
- `JobSettings.sendNowAt?: string | null` — kept by `cleanSettings` when a valid ISO date.
- pure `releasePlan(rows: { lead_id: string; channels: Channel[]; first_touch_at: string | null; call_due_at: string | null; form_state: string | null; call_state: string | null; outcome: string | null }[], now: Date, testMode: boolean): { emails: string[]; forms: string[]; calls: string[] }` — rows with no outcome and `first_touch_at` in the future → email (if "email" in channels) and form (if "form" and `form_state === "pending"`); calls (if "call", `call_state === "pending"`) only when `testMode`.
- pure `releasedForm(row: { first_touch_at: string | null }, sendNowAt: string | null | undefined): boolean` — `first_touch_at <= sendNowAt`.
- `sendNowJob(jobId, opts: { oidcToken }): Promise<{ ok: true; emails: number; forms: number; calls: number } | { ok: false; message }>` — only a running job; writes rows (`first_touch_at`, `call_due_at` = now for released), job `settings.sendNowAt` = now, each released email lead: `seq_next_step_at` = now + `seq_copy_overrides["1"].ignore_window = true`; triggers Cloud Run `MODE=sequence` and `MODE=automation`.
- `sendNowCampaign(campaignId, opts): Promise<{ ok: true; emails: number } | { ok: false; message }>` — its leads with `seq_status = 'active'`, `seq_step = 0`, step 1 `campaign_id` = id → same email release; triggers `MODE=sequence`.
- Tick: the window gate is skipped when the step's plan has `ignore_window: true`. Runner: due forms are sent outside the window when `releasedForm(row, job.settings.sendNowAt)`.

- [ ] Step 1: failing tests — `releasePlan` (future rows release email + form; test mode adds call; live no call; rows with an outcome or past first touch untouched); `releasedForm`; `cleanSettings` keeps a valid `sendNowAt`, drops junk.
- [ ] Step 2: FAIL. Step 3: implement.
- [ ] Step 4: PASS; full suite; typecheck. Step 5: commit `feat(pipeline): send now releases first emails, forms (and test calls)`.

### Task 3: Send now — routes and buttons

**Files:** `web/lib/brain/request.ts` (`controlBody` + `send_now`), `web/app/api/brain/jobs/[id]/control/route.ts`, `web/lib/brain/control.ts` (delegates), `web/components/brain/JobView.tsx`; `web/app/api/campaigns/[id]/send-now/route.ts` (new), the campaign page component; Test `web/lib/brain/control.test.ts`.

- [ ] Step 1: failing test — `controlJob("J1", { kind: "send_now" }, deps)` on a non-running job → `{ ok: false }` with "Only a running job…"; running → calls `deps.sendNow`.
- [ ] Step 2: FAIL. Step 3: implement; JobView: "Send now" button beside Pause while running, confirm text from the spec with counts (from the rows: future first touches); campaign page: "Send now" for an active email campaign with the same confirm.
- [ ] Step 4: PASS; typecheck. Step 5: commit `feat(web): send now buttons on brain jobs and batch emails`.

### Task 4: Which test inbox each lead goes to

**Files:** `web/app/api/brain/jobs/[id]/route.ts` (rows get `testTo`), `web/components/brain/PlanTable.tsx`, `web/lib/campaigns/batch-email-plan.ts` (`testInboxes: { address, count }[]`), `web/components/batches/BatchEmailButton.tsx`; Test `web/lib/test-mode-rules.test.ts`.

**Interfaces:** pure `testInboxSummary(m: TestMode, emails: (string | null)[]): { address: string; count: number }[]` (redirected leads grouped by `testRecipient`).

- [ ] Step 1: failing test for `testInboxSummary`. Step 2: FAIL. Step 3: implement + show ("Test → address" under the business; preview line "Test mode: emails go to a@ (N), b@ (M)").
- [ ] Step 4: PASS. Step 5: commit `feat(web): show which test inbox each lead goes to`.

### Task 5: "Sent in Test mode"

**Files:** `web/lib/test-mode-activity.ts` (new: pure shaping + loader), `web/app/api/test-mode/activity/route.ts` (new GET), `web/components/TestListClient.tsx` (section); Test `web/lib/test-mode-activity.test.ts`.

**Interfaces:** pure `activityRows(o: { emails: { created_at; to_addr; subject; from_addr; business }[]; forms: { created_at; status; contact_url; business }[]; calls: { created_at; status; phone; business; test: boolean }[]; testHost: string | null }): { at: string; kind: "email" | "form" | "call"; business: string; realTo: string | null; testTo: string; result: string }[]` — emails only with a `[TEST → x]` subject (realTo = x), forms only on the test host, calls only `test: true`; newest first. `comingUp(...)` for the next 48 h.

- [ ] Step 1: failing tests — a live email (no tag) is not listed; a tagged one is, with realTo parsed; a form on a business host is not listed; ordering.
- [ ] Step 2: FAIL. Step 3: implement + section on the Test list page (Sent / Coming up).
- [ ] Step 4: PASS. Step 5: commit `feat(web): see what the app sent in test mode`.

### Task 6: Our own calling hours; docs

**Files:** `web/lib/calls/lead-hours.ts` (new, pure), `web/lib/config.ts` (`CALL_START_HOUR` 9, `CALL_END_HOUR` 17), `web/lib/pipeline/call-scheduler.ts` (claimNext); docs: `workflows/run_brain_job.md`, `workflows/email_a_batch.md`, `workflows/use_test_mode.md`, `workflows/call_leads_voizo.md`, `CLAUDE.md`, `web/lib/assistant/knowledge.ts`, `.env.example`; Test `web/lib/calls/lead-hours.test.ts`.

**Interfaces:** `leadTimezone(l: { address?: string | null; country_code?: string | null }): string` (US state from the address → zone map, else `campaignTimezone(country)`); `callOpen(l, now: Date, hours: { start: number; end: number }): { open: true } | { open: false; nextAt: string }` (Mon–Fri local).

- [ ] Step 1: failing tests — "…, Los Angeles, CA 90001" at 2026-11-30T16:30Z (08:30 PT Mon) → closed, nextAt 2026-11-30T17:00Z; at 17:30Z → open; Saturday → nextAt Monday 9:00 local; a UK lead uses Europe/London.
- [ ] Step 2: FAIL. Step 3: implement; call-scheduler: when Test mode is off and `callOpen` is closed, push the member's `next_call_at` to `nextAt` and skip it; Test mode skips the check. Docs updated.
- [ ] Step 4: `npm test`, typecheck, lint, build. Step 5: commit `feat(pipeline): our own calling hours for ai calls; docs`.
