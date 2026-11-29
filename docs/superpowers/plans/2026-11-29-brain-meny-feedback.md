# Brain: Meny's Demo Feedback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Leads first / channels later on the Brain, no lead score until the website is checked, a daily cap per test inbox in Test mode, and factual score / plan reasons.

**Architecture:** Pure rules first (`lib/brain/view.ts`, `lib/leads/lead-score.ts`, `lib/test-mode-rules.ts`), then the server paths that use them (approve, score loader + scoring, email sender), then the UI (Questions, plan panel, score chip). No migration.

**Tech Stack:** TypeScript, Next.js 14, Supabase, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-brain-meny-feedback-design.md`

## Global Constraints

- No change to what the Brain may judge (allowed offers / channels, EU, suppression) or to live sending.
- Approve clamps, never re-judges; a job never sends on a channel the operator didn't see on the plan.
- `TEST_INBOX_DAILY_CAP` default 5; email only; a lead whose own address is on the test list is not capped.
- A lead with a real website (`website_kind === "real"` and a `website_url`) is score-ready only when `website_review.verdict` is set.
- Plain-English operator texts; required file header on new files; client components dumb; thin routes.

## Review Focus

1. A job approved with a channel switched off on the plan panel: no row keeps that channel (server clamp, not only the page) — Task 2 test.
2. A lead scored before this change with an unchecked website: no number on lists / lead page, and not first in the Brain / batch email ordering — Task 3 test (loader).
3. Two test inboxes, the usual one at its cap: the email goes to the other; both full → automatic waits, hand send refused — Task 5 tests.
4. A website check that fails twice during scraping: the lead is saved unscored, nothing paid for a score — Task 4 test (pure gate) + code path.
5. An old job still in "asking": gets only the budget (+EU) question and starts with default channels — Task 1 test.

---

### Task 1: Brain asks only the budget (and EU/UK) before Start; cost line next to Start

**Files:** Modify `web/lib/brain/command.ts` (`buildQuestions`), `web/components/brain/JobView.tsx` (`Questions`); Test `web/lib/brain/command.test.ts`.

**Interfaces:** Produces `buildQuestions(...)` returning only `budget` (+ `includeEu` when `isEuPlace`); the budget question keeps its `note`. New export `costLine(estimateUsd: number, budgetUsd: number): string` → `` `About $${estimate.toFixed(2)} for this job (it stops at your $${budget} budget).` ``.

- [ ] Step 1: failing tests — `buildQuestions(...).map(q => q.key)` equals `["budget"]` (non-EU) and `["budget","includeEu"]` (EU); `costLine(0.59, 10)` === `"About $0.59 for this job (it stops at your $10 budget)."`.
- [ ] Step 2: run → FAIL. Step 3: implement; `Questions` shows `costLine` in larger type next to Start; the settings it posts keep the old keys' defaults (it already sends a full `JobSettings`: channels / perDay / followUps fall back to `DEFAULT_SETTINGS` via `cleanSettings`).
- [ ] Step 4: PASS; typecheck. Step 5: commit `feat(web): the brain asks only the budget before searching`.

### Task 2: Choose channels on the plan; Approve clamps to them

**Files:** Modify `web/lib/brain/view.ts`, `web/lib/brain/request.ts` (`approveBody`), `web/lib/brain/approve.ts`, `web/app/api/brain/jobs/[id]/approve/route.ts`, `web/components/brain/JobView.tsx`; Test `web/lib/brain/view.test.ts`, `web/lib/brain/approve.test.ts`.

**Interfaces:**
- `approveBody` gains optional `settings: { channels: {email,form,call: boolean}, perDay: {emails,forms,calls: number}, followUps: 0|1|2|3 }`.
- `approvePlan(jobId, picks, deps?, settings?: Partial<JobSettings>)`: merged = `cleanSettings({ ...job.settings, ...settings, budgetUsd: job.settings.budgetUsd, includeEu: job.settings.includeEu })`; saved with `updateJob(jobId, { settings: merged })` before use; every later use of `job.settings` in approve uses `merged` (so `allowedMoves(facts, merged)` drops switched-off channels from every row).
- Pure `switchChannel(picks: Record<string, RowPick>, original: Record<string, RowPick>, channel: Channel, on: boolean): Record<string, RowPick>` in view.ts — off → removes `channel` from every row's channels; on → adds it back to the rows whose ORIGINAL channels had it (kept in fixed order email, form, call).
- [ ] Step 1: failing tests — `switchChannel` off/on (restores only originally-chosen rows); approve with `settings.channels.call = false` and picks ticking call → no call scheduled (`d.scheduleCall`/equivalent not called, `saveRow` rows have no "call") and `updateJob` called with `settings` containing `channels.call: false`.
- [ ] Step 2: run → FAIL. Step 3: implement; JobView review: a "How to contact them" panel above the plan table (channel ticks, emails / forms / calls a day, follow-ups) starting from `job.settings`; channel ticks call `switchChannel`; Approve posts `{ rows, settings }`.
- [ ] Step 4: PASS; typecheck. Step 5: commit `feat(web): choose how to contact the leads on the brain's plan`.

### Task 3: Scores wait for the website check (rule + loader + UI)

**Files:** Modify `web/lib/leads/lead-score.ts`, `web/lib/leads/lead-score-load.ts`, `web/components/leads/ScoreChip.tsx`, `web/components/leads/LeadScoreBox.tsx` (+ the lead page passing the website fields); Test `web/lib/leads/lead-score.test.ts`.

**Interfaces:**
- `scoreReady(l: { website_kind?: string | null; website_url?: string | null; website_review?: { verdict?: string | null; error?: string | null } | null }): { ready: true } | { ready: false; why: "check" | "failed" }` — no real website → ready; real website + verdict → ready; real website + `error` and no verdict → `failed`; real website, nothing → `check`.
- `WAIT_TEXT = { check: "Waiting for the website check", failed: "Website check failed — Check website again" }`.
- `ScoreSummary` becomes `{ score: number | null; band: ScoreBand | null; waiting?: "check" | "failed"; reasons; holding_back }`; `fetchLeadScores` selects `website_kind,website_url,website_review` too, no longer filters `lead_score not null`, and returns `score: null, waiting` for not-ready leads (their saved score is hidden; ordering treats them as unscored).
- [ ] Step 1: failing tests — `scoreReady` four cases; `WAIT_TEXT` values.
- [ ] Step 2: FAIL. Step 3: implement; ScoreChip renders `WAIT_TEXT[waiting]` (muted) when `score` is null and `waiting` set; LeadScoreBox shows the wait text instead of a score when not ready (it gets the website fields from the lead page). Fix the type ripple (`plan.ts`, `batch-email-plan.ts`, `approve.ts` already read `?.score`).
- [ ] Step 4: PASS; typecheck. Step 5: commit `feat(web): no lead score until the website is checked`.

### Task 4: Scoring only when ready; a failed website check retried once

**Files:** Modify `web/lib/pipeline/stage-1-scrape.ts` (`enrichOne` website check, `scoreRow`), `web/lib/leads/lead-score-run.ts` (Score again), `web/lib/leads/lead-score-batch.ts` (Score this batch); Test `web/lib/leads/lead-score.test.ts` (refusal text).

**Interfaces:** `SCORE_NOT_READY_TEXT = "Check the website first: the score needs the website check."` exported from lead-score.ts.

- [ ] Step 1: failing test — `SCORE_NOT_READY_TEXT` exact value.
- [ ] Step 2: FAIL. Step 3: implement — stage 1: when the AI website check returns a review with no `verdict`, ask once more (same budget accounting); `scoreRow` skips a row where `!scoreReady(row).ready`. Score again: refuse with `SCORE_NOT_READY_TEXT` (409) before any paid call; Score this batch: select the website fields and skip not-ready leads (count them as skipped).
- [ ] Step 4: PASS; full suite; typecheck. Step 5: commit `feat(pipeline): score a lead only after its website check`.

### Task 5: Test inbox daily cap

**Files:** Modify `web/lib/test-mode-rules.ts`, `web/lib/services/email-sender.ts`; Test `web/lib/test-mode-rules.test.ts`, `web/lib/services/email-sender.test.ts`.

**Interfaces:**
- `testInbox(m: TestMode, real: string, sentToday: Record<string, number>, cap: number): { to: string; redirected: boolean } | "full" | null` — like `testRecipient`, but when the stable choice has `sentToday[addr] >= cap` it tries the other test emails in list order; all full → `"full"`; on-list real address → unchanged (never capped); no test email → null.
- `TEST_INBOX_FULL_TEXT(addr: string, cap: number)` → `` `Test mode: ${addr} already got ${cap} test emails today, so this one wasn't sent. Try tomorrow, or add another test address.` ``
- email-sender: `countTestSends(addrs: string[]): Promise<Record<string, number>>` (email_messages outbound, `to_addr` in addrs, `status = 'sent'`, last 24 h); env `TEST_INBOX_DAILY_CAP` (config, default 5). `sendOutreachEmail`: `"full"` → `{ sent: false, noop: false, messageId: null, reason: "paused" }`. `sendFromAccount`: `"full"` → `{ success: false, error: TEST_INBOX_FULL_TEXT(...) }`.
- [ ] Step 1: failing tests — `testInbox` (stable under cap; falls over to the other inbox; all full → "full"; on-list unchanged even when full; empty list → null); sender: hand send refused with the full text, sequence held `reason: "paused"`, Ongage not called.
- [ ] Step 2: FAIL. Step 3: implement; the Brain plan / batch preview Test-mode line adds "each test inbox gets at most 5 emails a day; the rest wait" (`TEST_BANNER_TEXT` stays, plus a `TEST_CAP_TEXT(cap)` export).
- [ ] Step 4: PASS; typecheck. Step 5: commit `feat(web): test mode caps emails per test inbox per day`.

### Task 6: Factual reasons; docs

**Files:** Modify `web/lib/leads/lead-score.ts` (`SCORE_INSTRUCTIONS`), `web/lib/brain/judge.ts` (`judgeInstructions`); docs `workflows/run_brain_job.md`, `workflows/score_leads.md`, `workflows/use_test_mode.md`, `CLAUDE.md`, `web/lib/assistant/knowledge.ts`, `web/.env.example`/root `.env.example` (`TEST_INBOX_DAILY_CAP`); Test `web/lib/leads/lead-score.test.ts`, `web/lib/brain/judge.test.ts`.

- [ ] Step 1: failing tests — both instruction texts contain `"Never guess what isn't in the facts (call volume, missed calls, revenue, staff, how busy they are)."`.
- [ ] Step 2: FAIL. Step 3: add that line to both; docs updated.
- [ ] Step 4: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` green. Step 5: commit `docs(web): brain feedback changes; factual reasons`.
