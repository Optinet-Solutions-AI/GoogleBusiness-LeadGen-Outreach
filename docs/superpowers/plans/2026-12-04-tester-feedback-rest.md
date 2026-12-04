# Tester Feedback, the Rest — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four pull requests for Chris: a funnel that counts every channel, AI Lookup that marks matches and verifies all, a next-step line with Draft email, and windows drawn right on every screen.

**Architecture:** Pure rules in `web/lib/` with vitest tests; server pages read and pass data; client components only display and fire actions. Each PR is its own branch from the latest `origin/main`.

**Tech Stack:** Next.js 14 App Router, TypeScript strict, Tailwind, Supabase, vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-tester-feedback-design.md`

## Global Constraints

- No new paid call; no database migration; no new dependency.
- Test data is left out of every number on Today and Analytics (`lib/test-data.ts` `testLabelReady` + `realOnly`).
- Every TS file keeps the required 4-line header (`<file> — purpose`, Inputs, Outputs, Used by); update "Used by" when callers change.
- Client components never import `lib/db.ts` / `lib/services/*`; route handlers stay thin (zod → lib → `{ success, data | error }`).
- UI words are plain English, no em dashes in new copy.
- Repo is public: no real business names, emails or phones in tests, fixtures, commits or PR bodies.
- Commits: Conventional Commits, scope `web`, end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Checks per PR from `web/`: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` (dev server stopped first), plus the visual check on touched pages at phone + laptop.

## Review Focus

1. A lead with events on two channels (email and a call) counts once in Contacted, and once in each channel of the by-channel line. (Task A1 test.)
2. A won lead with no recorded outreach event still counts in Found, Contacted, Replied and Interested, so the funnel never widens. (Task A1 test.)
3. AI Lookup's address "12 Smith Street, Brisbane QLD 4000, Australia" against the lead's "12 Smith St, Brisbane QLD 4000" is a match, not New. (Task B1 test.)
4. Verify all on a lead that already has an owner name does not overwrite it. (Task B1 test.)
5. An opted-out lead shows "Opted out" and no Draft email button. (Task C1 test.)

---

## PR A — funnel counts every channel (branch `fix/funnel-every-channel`)

### Task A1: funnel steps in `computeAnalytics`

**Files:**
- Modify: `web/lib/analytics.ts`
- Create: `web/lib/analytics.test.ts`

**Interfaces:**
- Produces: `computeAnalytics(leads: LeadRow[], events: EventRow[], estimatedUsd: number): CampaignAnalytics` where
  - `LeadRow` adds `stage: string | null; reply_category: string | null`.
  - `funnel` keys in order: `found`, `contacted`, `replied`, `interested`, `won`; labels `Found`, `Contacted`, `Replied`, `Interested`, `Won`.
  - `by_channel: { key: "email" | "form" | "call" | "dm" | "sms"; label: string; count: number }[]` (labels `Email`, `Contact form`, `AI call`, `DM`, `Text`), always all five.
  - `rates: { reply: number | null /* replied ÷ contacted */; interested: number | null /* interested ÷ replied */; win: number | null /* won ÷ found */ }`.
  - `by_offer: { offer; label; replied: number; won: number }[]`.
  - `is_empty: boolean` = contacted is 0.
  - `cost.cost_per_reply_usd: number | null` (estimated ÷ replied; null when replied is 0) replaces `cost_per_finished_usd`.
- Exported constants (reused by tests): `CONTACT_KINDS = { email: ["email_sent"], form: ["contact_form_sent"], call: ["call_placed"], dm: ["dm_sent"], sms: ["sms_sent"] }`, `REPLY_KINDS = ["email_reply", "call_qualified", "call_declined", "sample_claimed", "form_submitted"]`, `INTERESTED_KINDS = ["call_qualified", "sample_claimed"]`, stage sets `REPLIED_STAGES = ["replied", "meeting_booked", "meeting_done", "improved", "handed_over", "closed_won"]`, `INTERESTED_STAGES = ["meeting_booked", "meeting_done", "improved", "handed_over", "closed_won"]`.
- Rule: won ⊆ interested ⊆ replied ⊆ contacted (each set is unioned with every later one before counting); interested also includes `reply_category === "interested"`.

- [ ] **Step 1: Write the failing tests** in `web/lib/analytics.test.ts`:
  - `counts a lead once in Contacted even with two channels`: lead L1 with `email_sent` + `call_placed` → `contacted` 1, `by_channel` email 1, call 1.
  - `counts every channel`: L1 email_sent, L2 contact_form_sent, L3 call_placed, L4 dm_sent → contacted 4; each channel 1; sms 0.
  - `a reply labelled interested counts as Interested`: L1 email_sent + email_reply, `reply_category: "interested"` → replied 1, interested 1, won 0.
  - `never widens`: L1 stage `closed_won`, no events → found 1, contacted 1, replied 1, interested 1, won 1.
  - `call declined is a reply, not interest`: L1 call_placed + call_declined → replied 1, interested 0.
  - `skips unqualified leads`: `qualified: false` lead with email_sent → found 0, contacted 0.
  - `rates`: 4 contacted, 2 replied, 1 interested, 1 won of 10 found → `reply` 50, `interested` 50, `win` 10.
- [ ] **Step 2:** `cd web && npx vitest run lib/analytics.test.ts` → FAIL (keys `found` / `contacted` missing).
- [ ] **Step 3: Implement** the new `computeAnalytics` and types in `web/lib/analytics.ts`; update the header (no longer "SMS campaign metrics"). Loaders select `id,qualified,lifecycle_stage,primary_offer,stage,reply_category`.
- [ ] **Step 4:** `npx vitest run lib/analytics.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(web): funnel counts email, contact form, AI call and DM`.

### Task A2: test leads out of Today / Analytics, pages follow the new steps

**Files:**
- Modify: `web/lib/analytics.ts` (`loadAnalytics`), `web/app/(dashboard)/page.tsx`, `web/app/(dashboard)/analytics/page.tsx`, `web/app/(dashboard)/batches/[id]/page.tsx`, `web/app/(dashboard)/campaigns/[id]/page.tsx`, `web/app/api/batches/[id]/metrics/route.ts` (header text only), `web/public/openapi.json` (metrics description: "Found → Contacted → Replied → Interested → Won")
- Create: `web/components/analytics/ChannelLine.tsx` (server-safe, dumb: renders "Contacted by: Email n · Contact form n · AI call n · DM n", plus "· Text n" only when its count > 0)

**Interfaces:**
- Consumes: Task A1's `CampaignAnalytics`.
- Produces: `loadAnalytics(opts?: { batchId?: string; realOnly?: boolean }): Promise<CampaignAnalytics>`; when `realOnly` and `await testLabelReady()` → leads query wrapped with `realOnly(…, true)` and batches too. Update both callers (batch page passes `{ batchId }`, metrics route `{ batchId }`, Today and Analytics `{ realOnly: true }`).

- [ ] **Step 1:** Today (`page.tsx`): funnel keys `found→/leads`, `contacted→/leads`, `replied→/inbox`, `interested→/inbox`, `won→/leads?stage=closed_won`; `<ChannelLine>` under the chart; caption `"<found> leads found"`; replace the `finished` metric read with `won`; header comment updated.
- [ ] **Step 2:** Analytics page: Hero cards `Contacted`, `Replied` (sub "email, call or sample site", tone positive, emphasis), `Cost / reply` (from `cost.cost_per_reply_usd`, sub "← the go / stop number"); empty-state copy says "No outreach yet: emails, contact forms, AI calls and messages are counted the moment the first one goes out."; rates cards `Reply rate` (contacted → replied), `Interested rate` (replied → interested), `Win rate` (found → won); by-offer table columns `Replied`, `Won`; "Actual spend" hint `"not tracked yet"`; `CHART_KEYS` = the five new keys; `<ChannelLine>` under the chart.
- [ ] **Step 3:** Batch page funnel keys → the five new keys; caption `${rates.win ?? 0}% found → won`. Campaign page StatCards `Found` / `Contacted` (hint "% of leads") / `Replied` / `Won`; funnel keys the five; caption `${rates.reply ?? 0}% replied`.
- [ ] **Step 4:** `npm run typecheck && npm run lint && npx vitest run lib/analytics.test.ts` → all pass.
- [ ] **Step 5:** Visual check: `node .claude/skills/ui-visual/visual-check.mjs --page "" --page analytics --page batches/[id] --page campaigns/[id] --widths phone,laptop --max-clicks 0 --out .qa/visual-funnel`; open every `shots/` image; funnel shows five bars and the channel line, nothing cut off.
- [ ] **Step 6: Commit** `fix(web): today and analytics funnel leave out test leads`.

---

## PR B — AI Lookup: matches, service area, Verify all (branch `fix/ai-lookup-matches`)

### Task B1: matching rules and the Verify all choice

**Files:**
- Modify: `web/lib/leads/research-review.ts`
- Test: `web/lib/leads/research-review.test.ts` (create if missing; else add)

**Interfaces:**
- Produces:
  - `ReviewState = "in_use" | "matches" | "verified" | "new"`.
  - `CurrentContact` adds optional `website_url?: string | null; address?: string | null; review_count?: number | null`.
  - `sameSite(a, b): boolean` (hostnames equal without `www.`), `sameAddress(a, b): boolean`, `isServiceArea(text): boolean`, `verifyAllKeys(rows: ReviewRow[], lead: CurrentContact): string[]`.
  - `reviewRows` changes: website row → `matches` when `sameSite(p.website, lead.website_url)`; contact page row → `in_use` when same URL (as today), `matches` when AI's URL is a homepage (path empty or `/`) on the same host as `lead.contact_page_url` or `lead.website_url`; address row → `matches` when `sameAddress`, and label `"Service area"` when `isServiceArea`; reviews row → `matches` when `lead.review_count > 0` and the text's numbers (commas removed) include it.
- Rules:
  - `sameAddress`: lowercase, every non-alphanumeric → space, abbreviate `street→st, road→rd, avenue→ave, drive→dr, boulevard→blvd, suite→ste, highway→hwy, lane→ln, court→ct, place→pl`, drop trailing country words (`usa`, `united states`, `australia`, `uk`, `united kingdom`, `canada`); match when every token of the shorter is in the longer, the shorter has 3+ tokens and contains a digit.
  - `isServiceArea`: starts with `serving` / `servicing` / `service area`, or starts with `greater` / `metro`, or has no digit at all.
  - `verifyAllKeys`: rows with state `new` and (kind `detail` and key ≠ `website`) or (kind `owner` and lead has no `contact_owner_name`) or (kind `contact_page` and lead has no `contact_page_url`). Never email / phone / website.

- [ ] **Step 1: Write the failing tests:**
  - `website matches the lead's site`: p.website `https://www.joes.example/home`, lead `https://joes.example` → website row state `matches`.
  - `homepage as contact page matches when we have a contact page`: p.contact_url `https://joes.example/`, lead contact_page_url `https://joes.example/contact` → `matches`.
  - `address matches across abbreviations`: p.address `12 Smith Street, Brisbane QLD 4000, Australia`, lead `12 Smith St, Brisbane QLD 4000` → `matches`, label `Address`.
  - `area-only address is a service area`: `Greater Brisbane, QLD` → label `Service area`, state `new`.
  - `reviews match the review count`: p.reviews `4.8 stars from 1,204 Google reviews`, lead review_count 1204 → `matches`.
  - `verify all skips emails, phones, website and filled fields`: rows include email, phone, website (new), owner (lead has owner), hours (new), services (new) → `["hours", "services"]`.
  - `verify all fills an empty owner`: same, lead owner null → includes `owner`.
- [ ] **Step 2:** `npx vitest run lib/leads/research-review.test.ts` → FAIL.
- [ ] **Step 3: Implement** in `research-review.ts`.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat(web): ai lookup marks what we already have as matches`.

### Task B2: Verify all on the server and in the panel

**Files:**
- Modify: `web/lib/leads/research-decide.ts`, `web/app/api/leads/[id]/ai-profile/decide/route.ts`, `web/components/leads/ResearchPanel.tsx`, `web/components/leads/ContactCard.tsx` (pass the new `CurrentContact` fields if it builds one)
- Test: `web/lib/leads/research-decide.test.ts` only if one exists already; otherwise the pure choice is covered by B1.

**Interfaces:**
- Consumes: B1's `verifyAllKeys`, `ReviewState`.
- Produces: `DecideInput` adds `{ all: true }`; zod union adds `z.object({ all: z.literal(true) })`. `decideResearch(leadId, { all: true })` selects the lead with `website_url,address,review_count` too, applies the existing verify branch for each key from `verifyAllKeys` in ONE update (owner → `contact_owner_name`/`_role`, contact page → `contact_page_url`, detail → decision only), returns `{ message: "Checked N details." }` (`"Checked 1 detail."`); none left → throws `"Nothing left to verify."` (route maps to 409).
- Panel: chip `matches: { text: "Matches", cls: "bg-positive-soft text-positive" }`; Matches rows have no Verify button (Remove stays); a **Verify all** button in the panel header, shown when `verifyAllKeys(rows, current).length > 0`, title "Marks every new detail checked. Emails, phones and the website stay one at a time.", posts `{ all: true }` then `router.refresh()`.

- [ ] **Step 1:** Implement the server part (refactor the single-row verify into a helper both paths use; no duplicated branches).
- [ ] **Step 2:** Implement the panel part; `current` passed to `reviewRows` gets `website_url`, `address`, `review_count` from the lead page (add to the props the page already passes).
- [ ] **Step 3:** `npm run typecheck && npm run lint && npm test` → pass.
- [ ] **Step 4:** Visual + click check on a lead that has AI Lookup results: `--page leads/[id] --widths phone,laptop`; screenshot shows Matches chips and Verify all; the click check reports `wired-blocked` for Verify all (write blocked = reached the server).
- [ ] **Step 5: Commit** `feat(web): verify all ai lookup details at once`.

---

## PR C — next step under the business name (branch `feat/lead-next-step`)

### Task C1: the next-step line rule

**Files:**
- Create: `web/lib/leads/next-step-line.ts`, `web/lib/leads/next-step-line.test.ts`

**Interfaces:**
- Consumes: `nextStep`, `NextLead`, `ReachKey` from `lib/leads/lead-tags.ts`.
- Produces: `nextStepLine(i: { next: NextLead; reach: ReachKey; socialLabel: string | null; offerLabel: string | null }, now?: Date): { text: string; action: "draft_email" | "inbox" | null }`.
- Copy (exact):
  - not contacted + reach `email` / `email_unchecked`: `Not contacted: email them about <offerLabel>` (no offer → `Not contacted: email them`), action `draft_email`.
  - not contacted + `form`: `Not contacted: send the offer through their contact page`, null.
  - not contacted + `phone`: `Not contacted: phone only. Call with AI, or run AI Lookup to find an email`, null.
  - not contacted + `social`: `Not contacted: message them on <socialLabel>`, null.
  - not contacted + `none`: `Not contacted: no way to reach them yet. Run AI Lookup`, null.
  - step key `replied`: the step label, action `inbox`.
  - step key `closed` / `won` / `meeting`: the step label, null.
  - step key `contacted` / `follow_up` / `due`: the step label, action `draft_email` when reach is `email` / `email_unchecked`, else null.

- [ ] **Step 1: Write the failing tests** (one per copy line above, plus `opted out shows no button`: `lifecycle_stage: "unsubscribed"`, reach `email` → `{ text: "Opted out", action: null }`).
- [ ] **Step 2:** `npx vitest run lib/leads/next-step-line.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat(web): next step line rule for the lead page`.

### Task C2: the line and Draft email on the lead page

**Files:**
- Create: `web/components/leads/NextStepLine.tsx` (client; props `{ leadId: string; text: string; action: "draft_email" | "inbox" | null }`; Draft email opens `SimpleEmailModal` and `router.refresh()` on done; inbox action = link `/inbox/<leadId>` "Open in Inbox")
- Modify: `web/app/(dashboard)/leads/[id]/page.tsx` (add `reply_category,inbox_status,next_follow_up_at` to `LEAD_COLS` if missing; `fetchOutreachMarks([lead.id])`; build `NextLead` the same way `components/LeadsTable.tsx` `nextLead` does; reach from `reachTag` with the lead's `TagLead` fields; `offerLabel` = the page's existing `scoreOfferLabel`; render `<NextStepLine>` in `IdentityCard` directly under the name / full-name line)

- [ ] **Step 1:** Implement; no new query when the data is already loaded.
- [ ] **Step 2:** `npm run typecheck && npm run lint && npm test` → pass.
- [ ] **Step 3:** Visual check `--page leads/[id] --widths phone,tablet,laptop,wide`; the line sits under the name, wraps on a phone, the button never leaves the card; click check: Draft email → `opened-dialog`, and the opened screenshot shows the Send email window on the recommended offer.
- [ ] **Step 4: Commit** `feat(web): next step and draft email under the business name`.

---

## PR D — windows drawn on every screen (branch `fix/windows-every-screen`)

### Task D1: portals and menu edges

**Files:**
- Modify: `web/components/NewBatchModal.tsx` (overlay `fixed inset-0 …` returned through `createPortal(…, document.body)`, mounted-guard like `components/ui/ConfirmModal.tsx`), `web/components/ui/SidePanel.tsx` (same), `web/components/NotificationsBell.tsx` (below `sm`: the list is `fixed left-2 right-2 top-14` instead of right-aligned to the bell), `web/components/TopNav.tsx` (a group's menu never passes the screen's right edge: `max-w-[calc(100vw-1rem)]` and right-aligned for the last groups)

- [ ] **Step 1 (RED):** with the dev server on this branch, `node .claude/skills/ui-visual/visual-check.mjs --page crm --page inbox --widths phone,tablet,laptop --out .qa/visual-windows-before` → summary lists `trapped-layer` (Find leads) and `off-screen` (Notifications phone, Outreach tablet).
- [ ] **Step 2:** Implement the four changes.
- [ ] **Step 3 (GREEN):** same command with `--out .qa/visual-windows-after` → those flags gone; open each `opened/` shot of Find leads, ✨ Describe it, Notifications and Outreach: full-screen window / menu inside the screen.
- [ ] **Step 4:** `npm run typecheck && npm run lint && npm test` → pass.
- [ ] **Step 5: Commit** `fix(web): windows and menus stay on screen at every width`.

### Task D2: quick fixes from the full visual check

**Files:** whatever the full run (`--out .qa/visual`, all pages, four widths) flags as a bug with a one-component fix.

- [ ] **Step 1:** Read `.qa/visual/summary.md` and the phone + laptop shots of every page; write a bug card per real problem (format in `.claude/skills/ui-visual/SKILL.md`).
- [ ] **Step 2:** For each card that is a small, safe change: fix → re-run the check on that page → flag gone and shot looks right → commit `fix(web): <what the person sees now>`. Anything bigger goes in the PR body under "Open".
- [ ] **Step 3:** `npm run typecheck && npm run lint && npm test` → pass.

---

## Hand-off per PR

From `web/` with the dev server stopped: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`. Push the branch, `gh pr create --base main --reviewer ChrisOptinet`, body = what changed in plain words, checks run (each command + result line, `Visual check: <pages> at <widths>: <result>`), not tested, and the open items (postal address, the test phone on one lead, Voizo's status check). Never merge.
