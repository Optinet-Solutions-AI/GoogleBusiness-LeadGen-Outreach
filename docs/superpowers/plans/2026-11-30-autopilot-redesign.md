# Autopilot Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Brain page into "Autopilot": one guided flow (Describe → Set up → Find & check → Review → Running) with less text, linked budget / leads, optional AI checks, a per-lead email you can view and edit, and a Test mode switch.

**Architecture:** Visible names change, routes / tables / `lib/brain/` keep theirs. New pure rule files carry the logic (setup maths, flow step, select-all, switch wording) with vitest; server files stay thin callers; client components stay dumb. One small migration (082) stores a row's approved email.

**Tech Stack:** Next.js 14 App Router, Tailwind (CSS-only motion), Supabase, vitest, Cloud Run worker.

**Spec:** `docs/superpowers/specs/2026-11-30-autopilot-redesign-design.md`

## Global Constraints

- Run from `web/`. Every TS file keeps / gets the 4-line header (purpose, Inputs, Outputs, Used by).
- Client components never import `lib/db.ts` or `lib/services/*`. Routes: zod → `lib/` → `{ success, data | error }`.
- No new npm dependency. Motion is CSS only and only under `motion-safe:` / `prefers-reduced-motion: no-preference`.
- URL `/brain`, API paths, tables, `lib/brain/` and `components/brain/` folder names do not change.
- Test mode: the code may gain a switch; nobody but the operator flips it. Never run `scripts/test-mode.ts --off`.
- No paid API call while building or testing (unit tests use fakes). No push, no deploy.
- Code tolerates migration 082 missing (edits still reach the email; only the contact form falls back to the standard text).
- After each task: `npx vitest run <its tests>`, then the task's commit. End of plan: full `npx vitest run`, `npm run typecheck`, `npm run lint`, `npm run build`.

## Review Focus

1. A budget below the estimate, or leads 0 / 5000, posted straight to the API → 409 with a plain reason / clamped to 1–300; nothing starts.
2. `aiChecks.analysis: true` with `lookup: false` posted straight to the API → saved as analysis off (never a score without its inputs).
3. A batch whose settings have no `ai_checks` (every non-Autopilot batch, every older Autopilot batch) runs exactly as before.
4. Approve with an offer that isn't valid for that lead type (a website for an exhibitor lead), or a saved template that was deleted → the row's own offer / the ready-made email is used; nothing half-filled is sent.
5. The Test mode switch when the setting can't be read → refused with a reason, nothing changed; the chip keeps showing the real state.

---

### Task 1: Names and wording

**Files:**
- Modify: `lib/brain/view.ts` (STATUS), `lib/progress.ts` (BRAIN_STEPS labels, "starting up…"), `lib/brain/rules.ts` ("Already in another Autopilot job"), `lib/brain/jobs.ts` + `lib/brain/approve.ts` + `lib/brain/control.ts` + `lib/brain/plan.ts` (operator-visible strings saying "Brain" / "brain"), `app/(dashboard)/brain/page.tsx` (title), the nav item (find with `grep -rn '"/brain"' components app`), `components/brain/*.tsx` visible strings
- Test: `lib/brain/view.test.ts`, `lib/progress.test.ts`

**Interfaces:**
- Produces: `statusText` values: asking "Setting up" · searching "Finding businesses" · planning "Picking the best leads" · review "Ready for you" · running "Running" · paused "Paused" (budget: "Paused: budget reached") · done "Done" · cancelled "Cancelled" · failed "Stopped". `BRAIN_STEPS` labels: "Mission received", "Find businesses", "Check each business", "Pick the best leads", "Plan ready" (keys unchanged).

- [ ] **Step 1:** In `view.test.ts` add `it("uses the Autopilot status names")` asserting the nine values above; in `progress.test.ts` assert `BRAIN_STEPS.map(s => s.label)` equals the five labels and that `brainProgress("searching", null, null, now).line === "starting up…"`.
- [ ] **Step 2:** Run both test files. Expected: the new tests FAIL.
- [ ] **Step 3:** Change the strings. Rename every operator-visible "Brain" → "Autopilot" under `lib/brain/`, `components/brain/`, the page and the nav (campaign name prefix `Brain · ` → `Autopilot · `; check nothing matches on that prefix first: `grep -rn "Brain ·" lib app components`). Fix other tests that assert the old strings.
- [ ] **Step 4:** `npx vitest run lib/brain lib/progress.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `refactor(web): rename brain to autopilot in what people read`.

### Task 2: Test mode chip and switch

**Files:**
- Modify: `lib/test-mode-rules.ts` (+ test), `lib/test-mode.ts`, `app/api/test-mode/route.ts`, `app/(dashboard)/layout.tsx`, `components/brain/JobView.tsx`, `components/batches/BatchEmailButton.tsx`
- Create: `components/TestModeChip.tsx` (client), `components/ui/InfoTip.tsx` (client), `components/ui/ConfirmModal.tsx` (client; reuse an existing modal if `grep -rln "role=\"dialog\"" components` finds a generic one)
- Delete: `components/TestModeBanner.tsx` (the chip's server wrapper lives in the layout)
- Test: `lib/test-mode-rules.test.ts`

**Interfaces:**
- Produces: `switchText(toOn: boolean): { title: string; body: string; confirm: string }` in `test-mode-rules.ts` — to live: title "Go live?", body "From now on emails, contact forms and AI calls go to real businesses, including jobs that are already running. It can take up to a minute to apply everywhere."; to test: title "Back to Test mode?", body "From now on everything goes to the test list instead of real businesses. It can take up to a minute to apply everywhere."; confirm "Proceed".
- Produces: `switchTestMode(on: boolean): Promise<{ ok: true; mode: TestMode } | { ok: false; message: string }>` in `lib/test-mode.ts` (fresh read; a failed read refuses; keeps the lists; uses `setTestMode`).
- Produces: `POST /api/test-mode` also accepts `{ action: "set", on: boolean }` → the mode, or 409 + reason.
- Produces: `<InfoTip text | children />` (an (i) button; popover on hover, focus and click; `role="tooltip"`), `<ConfirmModal open title body confirm onConfirm onCancel busy />`.

- [ ] **Step 1:** Test `switchText(false).title === "Go live?"`, `switchText(true).title === "Back to Test mode?"`, both bodies contain "up to a minute". Run → FAIL.
- [ ] **Step 2:** Implement `switchText`, `switchTestMode`, the route's `set` action (zod discriminated union with the existing add / remove body).
- [ ] **Step 3:** Build `InfoTip`, `ConfirmModal`, `TestModeChip` (`initial: { on: boolean; contacts: number }`; chip "Test mode" (action colour) or "Live" (warning colour) + switch + InfoTip with the old strip's text and the Test list link; switch → modal → POST → `router.refresh()`; a failed POST shows the reason as a toast and leaves the switch where it was). The layout reads `getTestMode()` (noStore, fail-closed = on) and renders the chip in a slim right-aligned row where the strip was.
- [ ] **Step 4:** Remove the `TEST_BANNER_TEXT` paragraph from JobView's review step and from BatchEmailButton (keep "Emails go to: …"). Run `npx vitest run lib/test-mode-rules.test.ts` → PASS; `npm run typecheck` → clean.
- [ ] **Step 5:** Commit `feat(web): test mode chip with a switch`.

### Task 3: Setup rules and the server side of setup

**Files:**
- Create: `lib/brain/setup.ts` (pure), `lib/brain/setup.test.ts`
- Modify: `lib/brain/rules.ts` (JobSettings + cleanSettings), `lib/batch-settings.ts` (+ test), `lib/pipeline/stage-1-scrape.ts` and `lib/pipeline/orchestrator.ts` (caps), `lib/brain/jobs.ts`, `lib/brain/command.ts` (drop `buildQuestions`, `costLine`, `Question`), `app/api/brain/jobs/[id]/route.ts`
- Test: `lib/brain/setup.test.ts`, `lib/brain/rules.test.ts`, `lib/batch-settings.test.ts`, `lib/brain/jobs.test.ts`

**Interfaces:**
- Produces (`setup.ts`):
  ```ts
  export interface AiChecks { website: boolean; lookup: boolean; analysis: boolean }
  export const NO_CHECKS: AiChecks                       // all false
  export function cleanAiChecks(raw: unknown): AiChecks  // analysis only when website && lookup
  export function toggleCheck(c: AiChecks, key: keyof AiChecks, on: boolean): AiChecks // analysis on → all on; website/lookup off → analysis off
  export interface SetupPrices { searchPerLead: number; judgePerLead: number; formPerLead: number; websitePerLead: number; lookupPerLead: number; analysisPerLead: number; checkCap: number; maxLeads: number }
  export function setupEstimate(leads: number, checks: AiChecks, p: SetupPrices): { searchUsd: number; judgeUsd: number; formsUsd: number; totalUsd: number } // searchUsd = search + ticked checks (each on min(leads, checkCap))
  export function minBudget(totalUsd: number): number    // max(1, ceil(totalUsd))
  export function leadsForBudget(budgetUsd: number, checks: AiChecks, p: SetupPrices): number // most leads (1..maxLeads) whose setupEstimate total ≤ budget; 1 when none
  export function costShort(totalUsd: number, budgetUsd: number): string // "≈ $0.59 · stops at $10"
  ```
- Produces (`rules.ts`): `JobSettings.leads?: number` (1–300, integer) and `JobSettings.aiChecks?: AiChecks`; `cleanSettings` keeps them (clamped / cleaned), absent stays absent.
- Produces (`batch-settings.ts`): `ai_checks: z.object({ website: z.boolean(), lookup: z.boolean(), analysis: z.boolean() }).optional()`; `batchAiCap` returns 0 when `ai_checks.lookup === false`; new `batchSiteCap(envCap, settings)` and `batchScoreCap(envCap, settings)` return 0 when their flag is `false`, else `batchCap(...)`. Stage 1 and the orchestrator use them in place of `batchCap` for the site / score caps.
- Produces (`jobs.ts`): `JobAsk.setup?: { leads: number; leadsEditable: boolean; prices: SetupPrices; showChecks: boolean; showEu: boolean; estimate: JobEstimate }` replaces `questions`; `JobsDeps.prices(intent): SetupPrices` replaces `searchUsd`; `startJob` uses `settings.leads` (find jobs only) and `settings.aiChecks ?? NO_CHECKS`, refuses `budgetUsd < setupEstimate(...).totalUsd` with "The budget is below what this job needs: about $X. Raise the budget or ask for fewer leads.", creates the batch with `limit: leads` and `settings: { ai_lookup: checks.lookup, ai_checks: checks, ... }`, and stores `ask.count = leads`.
- `prices`: find → `searchPerLead` = Apify per lead from `lib/pricing.ts`; list → 0. `websitePerLead` 0.01, `lookupPerLead` 0.02, `analysisPerLead` 0.005 (the constants `importEstimate` documents; reuse `lib/pricing.ts` constants where they exist), `judgePerLead` `JUDGE_USD_PER_LEAD`, `formPerLead` `FORM_USD × FORM_SHARE`, `checkCap` = the env cap (list jobs: the row count), `maxLeads` `MAX_COUNT`. work_batch: every check price 0, `leadsEditable: false`, `showChecks: false`.

- [ ] **Step 1:** `setup.test.ts`: `cleanAiChecks({analysis:true,lookup:false,website:true})` → analysis false; `toggleCheck(NO_CHECKS,"analysis",true)` → all true; `toggleCheck(allOn,"lookup",false)` → lookup false, analysis false, website true; with `p = {searchPerLead:0.004, judgePerLead:0.01, formPerLead:0.05, websitePerLead:0.01, lookupPerLead:0.02, analysisPerLead:0.005, checkCap:100, maxLeads:300}`: `setupEstimate(10, NO_CHECKS, p).totalUsd` = 0.64; `setupEstimate(10, allOn, p).totalUsd` = 0.99; `setupEstimate(200, allOn, p).searchUsd` = 0.8 + 3.5 = 4.3 (checks capped at 100 leads); `minBudget(0.64)` = 1; `minBudget(4.01)` = 5; `leadsForBudget(1, NO_CHECKS, p)` = 15; `leadsForBudget(0.01, NO_CHECKS, p)` = 1; `leadsForBudget(500, NO_CHECKS, p)` = 300; `costShort(0.59, 10)` = "≈ $0.59 · stops at $10". Run → FAIL.
- [ ] **Step 2:** Implement `setup.ts` (money rounded to cents). Run → PASS.
- [ ] **Step 3:** Tests for `cleanSettings` (`leads: 5000` → 300, `leads: 0` → 1, `aiChecks` cleaned, both absent stay absent) and for `batchAiCap / batchSiteCap / batchScoreCap` (flag false → 0; no `ai_checks` → the env cap; `import_caps` 250 with flags true → 250). Run → FAIL. Implement. Run → PASS.
- [ ] **Step 4:** `jobs.test.ts`: a find job started with `{ budgetUsd: 1, leads: 10, aiChecks: {lookup:true, website:false, analysis:true} }` creates a batch with `limit 10` and `settings.ai_checks = {website:false, lookup:true, analysis:false}`; started with `budgetUsd: 0.2` → `ok: false` and no batch; `jobAsk` returns `setup` (and no `questions`). Run → FAIL. Implement in `jobs.ts`, remove `buildQuestions / costLine / Question` and their tests, return `setup` from the job GET route. Run `npx vitest run lib/brain lib/batch-settings.test.ts lib/pipeline` → PASS.
- [ ] **Step 5:** Commit `feat(pipeline): autopilot setup: linked budget and leads, optional ai checks`.

### Task 4: The search shows what it found so far

**Files:**
- Modify: `lib/services/apify.ts`, `lib/pipeline/stage-1-scrape.ts`, `lib/progress.ts` (+ test), `app/api/brain/jobs/[id]/route.ts`, `components/ProgressSteps.tsx`
- Test: `lib/progress.test.ts`

**Interfaces:**
- Produces: `searchLine(found: number): string` in `lib/progress.ts` → "searching Google Maps… 23 found so far" (0 → "searching Google Maps…").
- Produces: `searchGoogleMaps` option `onFound?: (found: number) => void`, called after each poll with the dataset's `itemCount` (`GET {BASE_URL}/datasets/{datasetId}?token=…`, free; a failed read is ignored).
- Produces: the job GET adds `workingSince: string | null` (the search batch's `created_at` for find / list jobs, else null); `ProgressSteps` takes an optional `since?: string | null` and shows a running `m:ss` clock beside the current step (client timer; falls back to the time the component mounted).

- [ ] **Step 1:** Test `searchLine(23)` and `searchLine(0)`. Run → FAIL. Implement → PASS.
- [ ] **Step 2:** Add `onFound` to `apify.ts`; stage 1 passes `onFound: (n) => ctl?.report?.("search", searchLine(n))`.
- [ ] **Step 3:** `workingSince` in the route; the clock in `ProgressSteps`. `npm run typecheck` → clean.
- [ ] **Step 4:** Commit `feat(pipeline): live count and clock while autopilot searches`.

### Task 5: The page shell and the setup card

**Files:**
- Modify: `lib/brain/view.ts` (+ test), `components/brain/BrainClient.tsx`, `components/brain/JobView.tsx`, `components/brain/Composer.tsx` (placeholder only), `app/globals.css`
- Create: `components/brain/Stepper.tsx`, `components/brain/SetupCard.tsx`, `components/brain/Library.tsx`

**Interfaces:**
- Consumes: `setup` from Task 3; `InfoTip`, `ConfirmModal` from Task 2; `setupEstimate`, `minBudget`, `leadsForBudget`, `toggleCheck`, `costShort` from `lib/brain/setup.ts`.
- Produces (`view.ts`): `FLOW = ["Describe", "Set up", "Find & check", "Review", "Running"]`; `stepOf(status: JobStatus | null): number` — null 0 · asking 1 · searching / planning 2 · review 3 · running / paused / done / cancelled / failed 4.
- Produces: `globals.css` keyframes `ap-rise` (opacity 0 + translateY 8px → none, 200 ms), `ap-fade`, `ap-pulse`, `ap-slide-in` (drawer), each used through a class wrapped in `@media (prefers-reduced-motion: no-preference)`.

- [ ] **Step 1:** Test `stepOf` for every status and null. Run → FAIL. Implement → PASS.
- [ ] **Step 2:** `BrainClient`: title "What's the mission?" + InfoTip (the two examples as buttons that fill the box, then three short lines: "+ attaches a list (CSV / Excel) or a brief", "the mic lets you speak", "nothing is sent before you approve"); placeholder "Tell Autopilot what to find and who to reach…"; when a job is selected the composer card is replaced by a "+ New mission" button in the top row (pressing it shows the composer above the job; sending or Esc closes it); a hamburger button opens `Library` (side drawer, the same `logs` list, closes on pick / Esc / backdrop).
- [ ] **Step 3:** `JobView`: header = the command as the title + status chip (pulsing dot while `isWorking`) + spend; `Stepper` under it; "asking" renders `SetupCard` (Leads number or text, Budget number with chips, "enough for about N leads", the three AI check boxes with prices when `showChecks`, the EU / UK box when `showEu`, **Continue** + `costShort` + InfoTip with the breakdown; posts `{ action: "start", settings: { budgetUsd, leads, aiChecks, includeEu } }`); the progress card gets Pause as an icon button (`aria-label="Pause"`, title) or Resume, and Cancel as text, top right; the running card the same two, top right. Each step's card carries the `ap-rise` class.
- [ ] **Step 4:** `npm run typecheck`, `npm run lint` → clean. `npx vitest run lib/brain` → PASS.
- [ ] **Step 5:** Commit `feat(web): autopilot flow: stepper, setup card, library drawer, motion`.

### Task 6: The plan toolbar and table

**Files:**
- Modify: `lib/brain/view.ts` (+ test), `lib/brain/request.ts`, `lib/brain/approve.ts` (perDay optional), `components/brain/JobView.tsx`, `components/brain/PlanTable.tsx`, `app/api/brain/jobs/[id]/route.ts` (the score's reasons on each row when not already there)

**Interfaces:**
- Produces (`view.ts`): `selectAll(rows: ViewRow[], picks: Record<string, RowPick>, on: boolean): Record<string, RowPick>` — on: every row with `allowed_channels.length && allowed_offers.length` gets `approved: true` (channels = its current ones, or `allowed_channels` when none; offer = current ?? `allowed_offers[0]`); off: every row `approved: false`; rows that can't be contacted never change. `allSelected(rows, picks): boolean`.
- Changes: `approveBody.settings.perDay` optional; `approvePlan` keeps the job's own `perDay` when it is absent. The page stops sending it.
- UI: toolbar = channel switches · follow-ups select · Select all / Unselect all · InfoTip ("Autopilot paces itself: up to 10 emails, 10 contact forms and 5 calls a day. Order per lead: day 0 the email and the contact form, day 2 the AI call, then any follow-up emails. Everything stops for a lead as soon as they reply.") · Approve (n) · Cancel. Table: header tick-box (select all), "Channels", "AI analysis" (score band + reasons + "Holding back: …" when `r.score` has them, else `r.reason`). The "How to contact them" box, its per-day inputs and the "View the emails" fold are removed.

- [ ] **Step 1:** Tests for `selectAll` (on / off / a row that can't be contacted stays unticked / a skipped row ticked gets its allowed channels) and `allSelected`. Run → FAIL. Implement → PASS.
- [ ] **Step 2:** Request + approve change with a test in `approve.test.ts`: approving with `settings` lacking `perDay` keeps the job's `perDay`. Run → FAIL → implement → PASS.
- [ ] **Step 3:** Toolbar and table UI. `npm run typecheck` → clean.
- [ ] **Step 4:** Commit `feat(web): autopilot plan: select all, ai analysis column, no per-day boxes`.

### Task 7: Each lead's email, and the offer list from Send email

**Files:**
- Create: `db/migrations/082_brain_row_email.sql`, `lib/brain/compose.ts`, `lib/brain/compose.test.ts`, `app/api/brain/jobs/[id]/email/route.ts`, `components/brain/EmailWindow.tsx`
- Modify: `db/schema.sql`, `lib/brain/rules.ts` (+ test), `lib/brain/view.ts` (+ test), `lib/brain/request.ts`, `lib/brain/approve.ts` (+ test), `lib/campaigns/batch-email.ts` (+ test), `lib/campaigns/batch-email-plan.ts`, `lib/brain/runner.ts`, `lib/brain/plan.ts` (SavedRow.email), `app/api/brain/jobs/[id]/route.ts`, `components/brain/PlanTable.tsx`, `components/brain/JobView.tsx`

**Interfaces:**
- Migration 082: `alter table brain_job_leads add column if not exists email jsonb;` (`{ key?: string, subject?: string, body?: string }`).
- Produces (`rules.ts`): `operatorOffers(segment: string | null): ServiceKey[]` — liquidation / exhibitor / reputation → `allowedOffers(segment)`; any other known segment → every `SERVICES` key except `custom`; unknown → `[]`.
- Produces (`view.ts`): `RowPick` gains `emailKey?: string | null` (`saved:<id>`) and `email?: { subject: string; body: string } | null`; `approvePayload` sends them when set; `pickOffer(p: RowPick, value: string): RowPick` — a `saved:` value sets `emailKey`, clears `email`, and drops `"call"` from channels; a service key sets `offer`, clears `emailKey` and `email`.
- Produces (`request.ts`): approve rows gain `emailKey: z.string().regex(/^saved:[0-9a-f-]{36}$/).nullable().optional()` and `email: z.object({ subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(5000) }).optional()`.
- Produces (`batch-email.ts`): `applyOverride(email: FilledEmail, o?: { subject?: string; body?: string }): { email: FilledEmail; edited: boolean }`; `buildLeadPlan` takes `edited?: boolean` → `used.edited`.
- Produces (`batch-email-plan.ts`): `startBatchEmail` option `overrides?: Record<string, { key?: string; subject?: string; body?: string }>` (by lead id): `key` replaces the picker's choice for that lead, subject / body replace the filled email's.
- Produces (`compose.ts`): `composeForLead(batchId: string, leadId: string, offer: ServiceKey, o?: { key?: string | null; edit?: { subject: string; body: string } | null }): Promise<{ subject: string; body: string; label: string; key: string; senderEmail: string; senderName: string | null } | null>` — the loading `runner.ts` `sendFormForRow` does today (lead, batch, mailboxes, saved templates, picker, `emailFor`), moved here; the runner calls it with the row's saved `email`.
- Produces: `GET /api/brain/jobs/:id/email?leadId=&offer=&key=` → `{ subject, body, label }` (review status only; 404 for a lead not in the job; no AI call).
- Changes (`approve.ts`): the offer is the pick's when `operatorOffers(lead segment)` or `row.allowed_offers` contains it, else the row's; `emailKey` forces channels without `"call"`; `startEmails` receives `overrides`; `saveRow` gets `email: { key, subject, body }` when either is set (a "column email does not exist" error → saved again without it).
- Changes (job GET): adds `offers: { ready: { key, label }[]; saved: { key, label }[] }` (ready = `SERVICES` without `custom`; saved = the non-archived templates as `saved:<id>`), and each row's `operator_offers`.
- UI: Offer select with optgroups "Recommended" (`allowed_offers`), "Other offers" (`operator_offers` not recommended), "Saved templates"; an amber "!" with a title when the pick is not recommended. Email column: "View" (or "Edited") on a ticked row whose channels include email or form → `EmailWindow` (loads the preview, two fields, Save / Reset to the original / Close); changing the offer clears the edit.

- [ ] **Step 1:** Tests: `operatorOffers("has_website")` contains "website_build" and not "custom"; `operatorOffers("exhibitor")` = ["booth_build"]; `operatorOffers(null)` = []. `pickOffer` (saved → emailKey set, call dropped, email cleared; service → offer set, emailKey null). `approvePayload` includes `emailKey` / `email` only when set. `applyOverride` (no override → edited false, same email; body only → body replaced, subject kept, edited true). Run → FAIL. Implement the pure parts → PASS.
- [ ] **Step 2:** `approve.test.ts`: (a) a pick with `offer: "website_build"` on a has_website lead is kept (was replaced before); (b) `offer: "website_build"` on an exhibitor lead falls back to the row's offer; (c) a pick with `email` reaches `startEmails` as `overrides[leadId]` and `saveRow` gets `email`; (d) `emailKey` set → no call for that row. Run → FAIL. Implement `approve.ts`, `startBatchEmail` overrides, migration + schema. Run → PASS.
- [ ] **Step 3:** `compose.test.ts` with fakes for the loaders: an `edit` wins over the template; a deleted saved template falls back to the ready-made email. Move the runner's composing into `compose.ts`, runner uses it (with the row's `email`). `npx vitest run lib/brain lib/campaigns` → PASS.
- [ ] **Step 4:** The preview route, `offers` on the job GET, `EmailWindow`, the Offer select and Email column. `npm run typecheck`, `npm run lint` → clean.
- [ ] **Step 5:** Commit `feat(web): view and edit each lead's email on the autopilot plan`.

### Task 8: Docs, the assistant's guide, memory

**Files:**
- Modify: `workflows/run_brain_job.md`, `workflows/use_test_mode.md`, `CLAUDE.md`, `web/lib/assistant/knowledge.ts`, `docs/status/2026-W49.md` (create if missing), `db/schema.sql` note, memory `test-mode-operator-only.md`

- [ ] **Step 1:** Workflow first-class sections: "Autopilot (30 Nov 2026)" in `run_brain_job.md` (the flow, setup, AI checks off by default and what each off means, the plan table, per-lead email, offers); "The switch" in `use_test_mode.md` (chip, modal, up to a minute, still never switched by Claude). CLAUDE.md: one AUTOPILOT REDESIGN block, migration 082 note, latest = 082, the Test mode constraint reworded. knowledge.ts: Brain → Autopilot and the new steps.
- [ ] **Step 2:** Full checks: `npx vitest run`, `npm run typecheck`, `npm run lint`, `npm run build`. Expected: all green.
- [ ] **Step 3:** Commit `docs(docs): autopilot redesign`.
