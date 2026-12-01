# One Find-Leads Place (Batches + Autopilot) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Batches becomes the one place to find leads; the Find leads form ends with "I'll work them myself" or "Autopilot works them", and Autopilot missions live on their batch's page.

**Architecture:** The mission engine (lib/brain/*) stays as is. New: a one-step "create + start" from the form or from a batch, a pure rules file for the merge, a loader joining missions to batches, and UI moves (form section, Batches list mode, batch page Autopilot tab, nav + redirects). Missions are found through `brain_jobs.batch_id` (one batch → many missions, newest shown).

**Tech Stack:** Next.js 14 App Router, TypeScript strict, Tailwind, Supabase, vitest.

**Spec:** docs/superpowers/specs/2026-12-01-batches-autopilot-merge-design.md

## Global Constraints

- Every new TS file starts with the header (filename — purpose / Inputs / Outputs / Used by). Pure rules in their own file with vitest tests; client components dumb; route handlers thin (zod → lib/), response envelope `{ success, data | error }`.
- No change to what Autopilot decides, sends, spends or stops on; nothing is sent or paid without a button that says so; no migration.
- Copy, exactly: button "Find leads"; choice "I'll work them myself" / "Autopilot works them"; primary "Find leads" / "Find leads and plan"; "Describe it instead"; "Let Autopilot work this batch" with "Plan it"; "Lists are worked by Autopilot"; fold "Missions that stopped before finding anyone (n)"; "Earlier missions on this batch (n)"; redirect note "That mission stopped before it found any businesses."
- Stage words (Mode chip and Status for Autopilot rows) are today's mission pill words: Setting up · Finding businesses · Picking the best leads · Ready for you · Running · Paused · Done · Cancelled · Stopped.
- Defaults: manual = all three AI checks ticked; Autopilot = none ticked unless the gap needs the website check (ticked + locked). Autopilot cost line = `costShort(setupEstimate(...).totalUsd, budget)` ("≈ $3.85 · stops at $10").
- With Autopilot picked, "Email this batch automatically" is hidden. "Autopilot works them" only for Local businesses and My own list.
- Commands run from `C:\Users\Chris-Optinet\GBLG\web` (capital C). Each task ends with `npx tsc --noEmit`, `npx vitest run`, `npm run lint` green and a commit ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Closing the form after "Describe it instead" leaves a draft mission behind: it must be cancelled (no "asking" job left listed or charged). Test in Task 2 (`cancelDraft`) and wired in Task 4.
2. A batch with a mission that is still active is handed over again: refused with today's busy reason, never a second live mission. Test in Task 1 (`handOverRefusal`).
3. A mission started from the form while Test mode is on, or with calls unavailable: same as today (startJob handles it); the form must not bypass `startJob`. Test in Task 2 (createFormJob calls startJob's checks: budget too low refused).
4. `/brain?job=<id>` for a mission with no batch, an unknown id, or a malformed id: lands on Batches with the note, never a 500. Test in Task 1 (`brainRedirect`).
5. A Describe answer naming a niche not in the dropdown, or a state instead of a city: lands in Custom / City, not dropped. Test in Task 1 (`prefillFromAsk`).

---

### Task 1: Pure merge rules

**Files:**
- Create: `web/lib/brain/merge.ts`, `web/lib/brain/merge.test.ts`

**Interfaces:**
- Produces:
  - `export interface FormMission { niche: string; place: string; countryCode: string; count: number }`
  - `formToAsk(f: FormMission): Ask` (Ask from `./command`): `{ intent: "find_and_work", niche, place, countryCode, count, batchHint: null, missing: null }`, trimmed; `count` clamped to 1..MAX_COUNT (rules.ts).
  - `export interface FormPrefill { niche: string; custom: boolean; place: string; countryCode: string; count: number | null }`
  - `prefillFromAsk(ask: Ask, knownNiches: readonly string[]): FormPrefill` — niche lower-cased; `custom` true when not in `knownNiches`; place as given (a state stays as typed); countryCode default "us".
  - `missionStage(status: JobStatus): { label: string; tone: "act" | "pos" | "warn" | "neu" | "urg" }` — asking→"Setting up", searching→"Finding businesses", planning→"Picking the best leads", review→"Ready for you" (act), running→"Running" (pos), paused→"Paused" (warn), done→"Done", cancelled→"Cancelled" (neu), failed→"Stopped" (urg).
  - `ACTIVE_MISSION: readonly JobStatus[]` = asking, searching, planning, review, running, paused.
  - `handOverRefusal(i: { batchStatus: string; activeMission: boolean; emailBusy: string | null }): string | null` — not "done" → "Only a finished batch can be handed to Autopilot."; activeMission → "Autopilot is already working this batch."; emailBusy → that text; else null.
  - `brainRedirect(job: { id: string; batch_id: string | null } | null): { to: string; note: string | null }` — with batch → `/batches/<batch>?tab=autopilot`; without → `/batches?note=stopped`, note "That mission stopped before it found any businesses."; null → `/batches`.
  - `needsOperator(status: JobStatus): boolean` — review, paused (the Autopilot tab opens first).

- [ ] **Step 1: Write the failing tests** (`merge.test.ts`): one `describe` per export; include: unknown niche "pool cleaner" → custom true; place "Texas" kept; count 0 → clamped to 1, 999 → MAX_COUNT; every JobStatus has a stage; handOverRefusal order (status first, then active, then email); brainRedirect for null, no batch, with batch.
- [ ] **Step 2: Run** `npx vitest run lib/brain/merge.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement `web/lib/brain/merge.ts`.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): rules for one find-leads place, manual or autopilot`

### Task 2: One-step missions on the server

**Files:**
- Modify: `web/lib/brain/jobs.ts`, `web/lib/brain/jobs.test.ts`
- Modify: `web/app/api/brain/jobs/route.ts` (POST `{ form, settings }` JSON), `web/app/api/brain/jobs/[id]/route.ts` (PATCH `{ action: "form", form, settings }`), `web/lib/brain/request.ts` (zod for both)
- Create: `web/app/api/batches/[id]/autopilot/route.ts` (POST `{ settings }`), `web/app/api/brain/prices/route.ts` (GET `?intent=find_and_work|work_list|work_batch&leads=n` → `SetupPrices`)

**Interfaces:**
- Consumes: Task 1 `formToAsk`, `FormMission`.
- Produces (jobs.ts):
  - `createFormJob(form: FormMission, input: { settings: unknown; gap?: GapKey | null; oidcToken: string | null }, deps?): Promise<{ ok: true; job: BrainJob } | { ok: false; message: string }>` — `insertJob({ command: "Find <count> <niche> in <place> and work them", intent: "find_and_work", ask: formToAsk(form), batch_id: null, settings: gap ? { gap } : undefined })` then `startJob(id, …)`; if start fails the job is set `cancelled` with that message as notice.
  - `startDraftWithForm(id: string, form: FormMission | null, input: { settings: unknown; oidcToken: string | null }, deps?)` — job must be `asking`; for find_and_work replaces `ask` with `formToAsk(form)` (conditional on "asking"); work_list keeps its rows (form null); then `startJob`.
  - `createBatchJob(batchId: string, input: { settings: unknown; oidcToken: string | null }, deps?)` — refuses with Task 1 `handOverRefusal` (active mission via `jobsWithStatus(ACTIVE_MISSION)` filtered by batch; email via `deps.batchBusy`); else `insertJob({ command: "Work the <niche> · <city> batch", intent: "work_batch", ask: {…intent work_batch}, batch_id })` then `startJob`.
  - `cancelDraft(id: string, deps?): Promise<boolean>` — `updateJob(id, { status: "cancelled", notice: "Closed before it started. Nothing was spent." }, ["asking"])`.
- Route shapes: POST /api/brain/jobs JSON `{ form: FormMission, settings, gap? }` → `{ job }` (200) or 409 + message; PATCH action "form" → `{ job }`; PATCH action "cancel_draft" → `{ cancelled }`; POST /api/batches/:id/autopilot `{ settings }` → `{ job }` or 409; GET /api/brain/prices → `{ prices }`. Existing `{ command }` POST stays (Describe).

- [ ] **Step 1: Failing tests** in `jobs.test.ts` with the existing fake deps: createFormJob inserts the find_and_work ask and starts the search (createBatch called with niche/city/limit from the form, `brain_job_id` = job id); a budget under the estimate → `{ ok:false }` and the job ends `cancelled`; startDraftWithForm on a non-asking job → refused; on an asking job → ask replaced then search started; createBatchJob refused when another mission on the batch is active, when batchBusy returns a reason, when the batch is not done; allowed → work_batch job with that batch_id; cancelDraft only from asking.
- [ ] **Step 2: Run** `npx vitest run lib/brain/jobs.test.ts` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the four functions in jobs.ts and the routes (thin: zod → lib; Cloud Run OIDC token obtained exactly as the existing start action does).
- [ ] **Step 4: Run** the file, then the whole suite — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): start autopilot from the find-leads form or a finished batch`

### Task 3: Missions joined to batches

**Files:**
- Create: `web/lib/brain/batch-missions.ts`, `web/lib/brain/batch-missions.test.ts`

**Interfaces:**
- Produces:
  - `export interface BatchMission { jobId: string; status: JobStatus; notice: string | null; createdAt: string }`
  - `pickLatest(rows: { id: string; batch_id: string | null; status: JobStatus; notice: string | null; created_at: string }[]): Map<string, { latest: BatchMission; earlier: BatchMission[] }>` (pure, tested).
  - `missionsForBatches(batchIds: string[]): Promise<Map<string, { latest: BatchMission; earlier: BatchMission[] }>>` — reads `brain_jobs` (id, batch_id, status, notice, created_at) where batch_id in ids; missing table (074) → empty map.
  - `strandedMissions(): Promise<{ id: string; command: string; status: JobStatus; notice: string | null; created_at: string }[]>` — batch_id null and status in cancelled / failed, newest first, 50 max; missing table → [].

- [ ] **Step 1: Failing tests** for `pickLatest`: newest per batch is `latest`, the rest `earlier` newest first; rows without batch ignored.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(web): find each batch's autopilot missions`

### Task 4: The Find leads form

**Files:**
- Modify: `web/components/NewBatchModal.tsx` (props, AI checks row, source "My own list", Then section, submit), `web/components/NewBatchButton.tsx` (label "Find leads")
- Create: `web/components/batches/AutopilotFields.tsx` (budget chips, EU / UK, gap line with ×, cost line; dumb), `web/components/batches/AiChecksRow.tsx` (three ticks, prices, locked state; dumb)

**Interfaces:**
- Consumes: Task 1 `FormPrefill`; Task 2 routes; `lib/brain/setup.ts` (`initialSetup`, `withLeads`, `withBudget`, `withCheck`, `keepLocked`, `costShort`, `setupEstimate`), `lib/brain/gaps.ts` (`gapDef`), GET /api/brain/prices.
- Produces: `NewBatchModal` props `{ onClose: () => void; prefill?: { jobId?: string; form?: FormPrefill; gap?: GapKey | null; autopilot?: boolean; attachments?: AttachmentNote[] } }`.

- [ ] **Step 1:** AI checks: replace the "Run AI Lookup on every lead" box with `AiChecksRow`; manual sends `settings.ai_checks` + `ai_lookup` (= lookup tick) to POST /api/batches; defaults per Global Constraints.
- [ ] **Step 2:** Source "My own list" (5th card, hint "CSV or Excel, up to 1,000 rows"): a file input posts multipart to POST /api/brain/jobs with command "Work the businesses in this list" and the file; on success keep `jobId`, show the job's attachment note (rows used / skipped), fix Then to Autopilot with the line "Lists are worked by Autopilot", hide How many.
- [ ] **Step 3:** Then section (only for Local businesses / My own list): two radio cards with the spec's words; Autopilot shows `AutopilotFields`; hides "Email this batch automatically"; the cost chip switches to the Autopilot cost line; primary label per Global Constraints.
- [ ] **Step 4:** Submit: manual → today's POST /api/batches; Autopilot with `prefill.jobId` → PATCH `{ action: "form" }`; without → POST /api/brain/jobs `{ form, settings, gap }`; success → `router.push('/batches/' + job.batch_id + '?tab=autopilot')` (list jobs, whose batch comes from the start, same). Closing with a `jobId` the form did not start → PATCH `{ action: "cancel_draft" }`.
- [ ] **Step 5:** Run typecheck, suite, lint; check by hand in `npm run dev` that the manual path posts the same body as before plus `ai_checks`.
- [ ] **Step 6: Commit** `feat(web): find leads form ends with manual or autopilot`

### Task 5: Batches page — Describe box, Mode column, stranded fold

**Files:**
- Modify: `web/app/(dashboard)/batches/page.tsx`, `web/components/BatchesTable.tsx`
- Create: `web/components/batches/DescribeBox.tsx` (Composer + gap pills; opens NewBatchModal with prefill)

**Interfaces:**
- Consumes: Task 1 `missionStage`, `prefillFromAsk`; Task 3 `missionsForBatches`, `strandedMissions`; Task 4 `NewBatchModal` prefill; existing POST /api/brain/jobs `{ command, gap? }` (+ files).
- Produces: `BatchRow` gains `mission?: { status: JobStatus } | null`; page reads `?mode=all|manual|autopilot` and `?note=stopped`.

- [ ] **Step 1:** DescribeBox: send → POST /api/brain/jobs; `kind: "reply"` → show the text under the box; a job with intent `work_batch` and `batch_id` → cancel the draft and `router.push('/batches/<id>?handover=1')`; else open NewBatchModal with `prefill = { jobId, form: prefillFromAsk(job.ask, nicheValues), gap, autopilot: true, attachments }`. Gap pills fill the box text as today and carry the gap.
- [ ] **Step 2:** Mode column ("Manual" / "Autopilot" chip) and Mode filter; an Autopilot row's Status cell shows `missionStage(latest.status)` in its tone.
- [ ] **Step 3:** Fold "Missions that stopped before finding anyone (n)" under the table (command, stage, notice, date); `?note=stopped` shows the redirect note above the list.
- [ ] **Step 4:** Typecheck, suite, lint. **Step 5: Commit** `feat(web): batches list shows autopilot missions; describe it instead`

### Task 6: Batch page — Autopilot tab and handover

**Files:**
- Modify: `web/app/(dashboard)/batches/[id]/page.tsx`
- Create: `web/components/batches/AutopilotTab.tsx` (client: wraps `JobView` for the latest mission + "Earlier missions on this batch (n)"), `web/components/batches/HandOverButton.tsx` (window with Budget + EU / UK → POST /api/batches/:id/autopilot; greyed with reason when refused)

**Interfaces:**
- Consumes: Task 1 `missionStage`, `needsOperator`, `handOverRefusal`; Task 2 route; Task 3 `missionsForBatches`; `components/brain/JobView` (`{ jobId, onChanged }`), `components/brain/Stepper`.
- Produces: page reads `?tab=autopilot|leads` and `?handover=1`.

- [ ] **Step 1:** Header: for a batch with a mission, the stage chip beside the title and the mission's Stepper under it; header Pause / Cancel act on the mission through POST /api/brain/jobs/:id/control (today's control.ts covers searching).
- [ ] **Step 2:** Tabs row: "Autopilot" first (count from the plan when ready), then the existing tabs; default tab = autopilot when `needsOperator(latest.status)` or `?tab=autopilot`.
- [ ] **Step 3:** HandOverButton beside Email this batch (done batches); `?handover=1` opens it on load; refusal from `handOverRefusal` shown greyed with the reason.
- [ ] **Step 4:** Typecheck, suite, lint. **Step 5: Commit** `feat(web): autopilot tab and hand-over on the batch page`

### Task 7: Menu, redirects, links, docs

**Files:**
- Modify: `web/lib/nav.ts` (drop Autopilot), `web/app/(dashboard)/brain/page.tsx` (server redirect via Task 1 `brainRedirect`), `web/lib/today/today.ts` + test (held link → `/batches/<batch>?tab=autopilot`; input gains `batchId`), `web/lib/today/today-load.ts` (select batch_id via brain_jobs), `web/lib/assistant/knowledge.ts`, `CLAUDE.md`, `workflows/run_brain_job.md`, `docs/status/2026-W49.md`

- [ ] **Step 1:** Failing test in `today.test.ts`: held row links to `/batches/B1?tab=autopilot`. Run — FAIL. Implement. Run — PASS.
- [ ] **Step 2:** `/brain` page: look up the job by `?job=` (uuid check first) and `redirect(brainRedirect(job).to)`; no param → `/batches?mode=autopilot`.
- [ ] **Step 3:** Docs: the assistant's guide (Autopilot section rewritten around Batches → Find leads → Then), CLAUDE.md note, workflow, status.
- [ ] **Step 4:** Typecheck, suite, lint. **Step 5: Commit** `feat(web): autopilot lives in batches; old links redirect`
