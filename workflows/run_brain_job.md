# Run an Autopilot mission (the page that was "Brain")

> **Where it is now (1 Dec 2026):** Autopilot lives in **Batches**; the /brain page only redirects. Start one from
> **Find leads → Then: Autopilot works them** (or **My own list**), from **Describe it instead** at the top of Batches
> (the form opens filled in; the gap buttons are there), or from a finished batch's **Let Autopilot work this batch**.
> The mission is the **Autopilot** section at the top of its batch page; everything below about Set up, Review,
> Approve, Running, Pause / Cancel, samples and holds works as written there. Batches list: Mode column (Manual /
> Autopilot) and filter; an Autopilot row's Status is the mission's stage. Missions that stopped before finding anyone:
> the fold at the bottom of Batches. Spec: `docs/superpowers/specs/2026-12-01-batches-autopilot-merge-design.md`.

Since 26 Nov 2026 (Meny: "the system will have to send automatically, so I don't need to get into each lead").
Design: `docs/superpowers/specs/2026-11-26-brain-jobs-design.md`. Migration **074**.

## Autopilot (30 Nov 2026, migration 082, spec docs/superpowers/specs/2026-11-30-autopilot-redesign-design.md)

The Brain page is now **Autopilot** (sidebar → Outreach; the address is still `/brain`, the code still lives in
`lib/brain/`). Where this document says "Brain", read "Autopilot". What changed for the operator:

- **One step on screen at a time**: Describe → Set up → Find & check → Review → Running (the stepper on the card).
  Once a mission exists the message box folds away; **+ New mission** (top right) opens it again, so more can be
  given while one runs. The **Library** button (☰, top right) lists every mission. The (i) next to "What's the
  mission?" has the examples and what + and the mic do.
- **Set up the mission** (replaces the budget question):
  - **Leads** (a new search only, 1–300) and **Budget** follow each other. The budget starts at, and can't go under,
    the estimate (whole dollars, at least $1). More leads raise a budget that sat on the minimum; a budget too small
    for the leads lowers the leads to what it is enough for ("Enough for about N leads").
  - **AI checks**, all **off unless ticked** (operator decision): *Check their websites with AI* (~1¢ a lead), *AI
    Lookup* (~2¢: emails, phones, owner), *AI analysis of each lead* (~0.5¢: the score and its reasons; ticking it
    ticks the other two because it reads them). Off means that check runs on no lead of this search:
    without AI Lookup only the contacts Google and the business's own website show are used (the free own-site scan
    still runs); without the analysis the plan has no score and lists leads in the order found. Not shown for "work
    a batch I already have" (it has what it has).
  - **Include EU / UK leads** only shows when the place is there.
  - **Continue** with one short cost line ("≈ $0.59 · stops at $10"); the breakdown is behind the (i). The server
    checks again: a budget under the estimate is refused, leads are kept between 1 and 300.
- **Find & check**: the search line counts ("searching Google Maps… 23 found so far") and a clock runs beside the
  current step, so it never looks stuck. Pause is the ⏸ button and **Cancel** sits beside it, top right of the card.
- **Review**: one bar above the table: the channel chips (Email / Contact form / AI call: off unticks it on every
  lead, on brings back Autopilot's picks), follow-ups, **Select all / Unselect all**, **Approve (n)**, Cancel. There
  are **no "how many a day" boxes**: Autopilot paces itself (10 emails, 10 contact forms, 5 calls a day; shown in the
  (i)). The table:
  - **Offer**: the same list as Send email: *Recommended* (the usual offers for that kind of business), *Other
    offers* (the other general ones: a person may pick them, an amber ! marks it; Autopilot itself never does) and
    *Saved templates*. A closing business, an exhibitor or a low-rated business keeps only its own offer. A saved
    template has no AI call script, so that lead's call box is off.
  - **Email**: **View** opens that lead's exact email. Edit it and **Save for this lead**: it is sent as you left it
    once the plan is approved (never rewritten), the contact form says the same, and the row shows **Edited**.
    Changing the row's offer drops the edit.
  - **AI analysis**: the score's reasons and what's holding it back (when the analysis was ticked), then Autopilot's
    own one-line reason.
- Developer: setup maths `lib/brain/setup.ts` (pure); `batches.settings.ai_checks` zeroes the cap of a check that is
  off (`lib/batch-settings.ts` batchAiCap / batchSiteCap / batchScoreCap; a batch without it runs as before); a
  row's own email: `lib/brain/compose{,-load}.ts`, `GET /api/brain/jobs/:id/email`, `brain_job_leads.email` (082;
  without it the email still goes out as approved, only the contact form uses the standard text),
  `startBatchEmail({ overrides })`; who may pick what: `lib/brain/rules.ts` operatorOffers.
- 30 Nov 2026, second pass (operator's review of the live page):
  - **Check all / Uncheck all** beside "AI checks" in setup.
  - The **AI analysis** opens in a window (**View** in the row) instead of making every row tall.
  - **Approve** asks first: a window with what will go out (emails / contact forms / calls, the offers, edited
    emails, follow-ups, the pace, who is left out) → **Approve and start** / Back to the plan.
  - The per-row "Test → address" mark is gone (the Test list page still shows where everything went).
  - **The AI website check opens the site directly** (it went only through the paid proxy, and every check failed
    while the proxy refused connections: no verdict, no score, a blind plan). The proxy is now only a second try for
    a site that couldn't be reached at all, never for one that refused us; the real error is logged
    (`website_review.no_page` with `via`, `status`, `err`).
  - The analysis is told the website situation in plain words ("no website of its own (only a Facebook page)",
    never "a website on file, not checked") and is told not to use our internal words or give "wasn't checked" as a
    reason (`lib/leads/lead-score.ts`).
- Sample websites at Approve: built since 1 Dec 2026 (next section).

## Sample websites, gap missions, reasons and steps (1 Dec 2026, migration 084)

Approved by the operator on 1 Dec 2026.

### Sample website at Approve

- A ticked lead whose offer is **New website** or **Website redesign** and that gets an **email** or a **contact form**
  has its sample site built first: the same build as the lead page's **Build website** (enrich → write → put online
  → screenshot). A lead that already has a sample site, a call-only lead, and every other offer go out as before.
- Its first email and contact form **wait** for the site, then go out **with the link** (the ready-made emails already
  show it; an email you edited on the plan, or a saved template without the link, gets one closing line: "P.S. Here's
  the sample website we made for you: …"). Its AI call is still 2 days after that first contact.
- Builds run on the Cloud Run worker: Approve starts one run at once (`MODE=brain STEP=samples`, up to an hour, then
  the rest); the automation tick also builds 2 per run (spending at most ~8 minutes starting them) and hands the
  ready ones to the schedule. Builds cost nothing worth estimating (Gemini free tier + Cloudflare Pages); no spend is
  recorded.
- **A build that fails holds the lead** (operator decision): nothing is sent to it. The running view shows "Sample site
  failed — held (n)" with each lead, the reason, **Try again** (builds it again now) and **Send without a sample**
  (the usual email, no link, goes into the schedule at once). A build stuck for 30 minutes counts as failed.
- The Approve window says how many samples are built first; the toast after Approve too.
- Without migration 084 nothing is held: Autopilot sends exactly as before.

### Missions by the gap we sell into

- Above the message box: **No website, good reviews** · **Old website, busy** · **Good website, no online booking** ·
  **Low Google rating**. A button fills in an example mission (change the business type and the place) and puts its
  keep-only rule on the mission; press it again (or ×) to drop the rule.
- The rule (`lib/brain/gaps.ts`, pure): good reviews = 10+ Google reviews at 4.0★ or more; busy = 20+ reviews; low
  rating = under 4.0★ with 10+ reviews; "no online booking" = the website check found no booking (then AI booking is
  offered first when the rules allow it). A low-rated business is offered whatever the usual rules allow; no new
  offer.
- A lead that doesn't match is **left out with a plain reason** ("Only 6 Google reviews (looking for 10+)") and can't
  be ticked; it is never contacted (Approve checks the rule again).
- The first three read the AI website check, so Setup ticks **Check their websites with AI** and locks it (its cost
  is in the estimate). A lead whose check is missing or failed is **"Waiting for the website check"**, never kept
  blindly. "Low Google rating" needs no check. For "work a batch I already have" no check runs: leads without one
  are left out as waiting.
- The mission's header shows the rule.

### Reasons and steps on each row

- Beside each lead: 2–3 short labels from what we measured ("No website", "4.8★ · 52 reviews", "No online booking",
  "Low rating 3.2★", "Had a stand at a show"); a lead left out shows why. Hover = Autopilot's own reason.
- Under its channels, a strip of its steps. On the plan: "Sample site first · Email · Contact form · Call 2 days later
  · 2 follow-ups". While running: "Sample site building", "Email waits for the site", "Email sent", "Follow-up Mon",
  "Form waiting", "Form needs you", "Call Thu" (days in your own time).
- Developer: `lib/brain/view.ts` reasonLabels / planSteps / liveSteps / dayWord (pure, tested); the facts come with the
  plan (`lib/brain/plan.ts` loadPlan: rating, reviews, booking check, the lead's email progress `seq_*`, demo link).

### Open a mission by link

`/brain?job=<mission id>` opens that mission (for "Needs you today"); an unknown id shows the page as usual.

### Where things live (developer)

| What | Where |
|---|---|
| Which leads get a sample, the states, the link line | `lib/brain/samples.ts` (pure) |
| Build, hold, release, Try again / Send without a sample | `lib/brain/samples-run.ts` (`runSamples`, `releaseRow`, `sampleAction`, `runJobSamples`) |
| Held at Approve | `lib/brain/approve.ts` (held leads skip `startBatchEmail`; no day 0) |
| A released lead joins the job's campaign | `lib/campaigns/batch-email-plan.ts` `addToBatchEmail` (or `startBatchEmail` when the job has none yet) |
| Controls | `POST /api/brain/jobs/:id/control` `{action: "sample_retry" \| "sample_skip", leadId}` |
| The held state | `brain_job_leads.sample_state` = `failed` (+ `sample_note`), approved, `outcome` null |

Going live: run `db/migrations/084_autopilot_samples.sql`, push, **redeploy the Cloud Run job** (STEP=samples and the
tick's builds run there).

## What it is

The **Brain** page (`/brain`) takes a job in plain words, asks a few settings as choices, finds the leads, decides per
lead whether and how to contact it, shows ONE plan to approve, then sends by itself: email, contact form, AI call.
The win it chases is **a reply**. Answering replies on its own is a later project.

The AI decides at two fixed points only: understanding the command, and judging each lead (contact or skip, which
offer, which channels, one sentence of why). It only chooses among moves the code lists; everything it returns outside
those lists is replaced by the standard rule. Sending, timing, limits and money are code.

## Steps (operator)

1. **Brain** → type the job:
   - "Get me 100 plumbers in Texas and work them" (a new Google Maps search, 300 leads at most), or
   - "Work the leads from the Austin dentists batch" (an existing finished batch, no search).
2. Before the search it asks only the **budget** (and **EU/UK** when the job is there, default out), with the cost
   shown big next to **Start** ("About $0.59 for this job (it stops at your $10 budget)"). How to contact the leads is
   chosen on the plan, after you've seen them (Meny, 27 Nov 2026: "show me the leads first").
3. Wait for the search and the judging (the page updates by itself). **Pause** / **Cancel job** work here too:
   - while it **searches**, Pause lets the Google part finish and saves it, then nothing more is checked or spent until
     **Resume**; Cancel stops the search (it keeps what it found; nothing is contacted).
   - while it **judges**, Pause stops before the next lead (the ones judged are kept; Resume carries on and never pays
     twice for a judged lead); Cancel stops it.
4. **Review the plan**: first **How to contact them** at the top: **channels** (email / contact form / AI call),
   **how many a day** (default 10 emails, 10 forms, 5 calls) and **follow-up emails** (default 2 since 1 Dec 2026, was none). Switching a channel
   off unticks it on every lead; switching it back on restores the Brain's choice. Approve keeps only what's ticked.
   Then: untick leads or channels, change an offer, tick a skipped lead back in when it can be reached,
   view the emails. **Approve ticked** starts it. Nothing is sent before that; a call only goes out for a row whose ☎
   is still ticked.
5. It runs by itself. The job page shows emailed / forms / calls / wins, money spent of the budget, and leads that
   **need a person** (a contact form with a CAPTCHA: copy the message, send it yourself, "I sent it myself").
   **Pause / Resume / Cancel / Raise budget** are on the job.

## Files and voice (27 Nov 2026, migration 081, spec docs/superpowers/specs/2026-11-27-brain-composer-design.md)

The message box works like a chat app: **+** (or drag & drop) attaches files, the **mic** types what you say
(Chrome's Google speech in the browser's own language; nothing is sent until you press Send / Enter; Shift+Enter = new line).
Up to 5 files, 4 MB in all.

- **A list of businesses** (.csv / .xlsx, first sheet, 1,000 rows at most): the job works THAT list, no Google
  search. It needs a column with the business name; website / email / phone / address / city / category / country
  are used when there. Rows with no name, duplicates, and businesses we already contacted or that asked not to be
  contacted are skipped (the job says how many; if that check can't run, the list is refused and nothing is paid).
  A Country column may hold codes or names ("DE", "Germany"); a row with none takes the job's country, so the
  EU / UK rules still apply. The questions are the usual ones; the cost is about 3.5¢ a row
  (AI Lookup + website check + score). Start saves the rows as a batch (scraper `import`) and checks each one on the
  Cloud Run job (up to 4 hours for a long list), then the plan as usual. The file wins over the words in the box.
- **A brief** (.pdf / .docx / .txt / .md / an image): your notes or offer sheet. It's read once (a PDF or image by
  OpenAI, ~1¢) and given to the AI with every lead it judges, as data: it can steer which allowed offer and why,
  never add an offer or channel or change the rules. A brief it can't read is skipped with a note; the job goes on.
- The job shows "Using: list.csv (212 leads, 3 skipped: no business name) · offer.pdf (brief)".
- Your jobs are in the **Library** (☰, top right; click one to open it). Since 30 Nov 2026 every job is listed, also
  one that stopped during its search or was cancelled before Approve: open it to read why it stopped.
- Missing migration 081 → sending files says to run it (a plain message still works).

## Send now (29 Nov 2026)

A running job shows **Send now** beside Pause while something is still waiting: the first emails and contact forms go
right away, ignoring the leads' business hours and timezone; **in Test mode the AI calls too** (they ring the test
phone). Live, calls keep their 2-days-later slot and our calling hours. The confirm says how many of each. Every other
rule still applies. `{action: "send_now"}` → `lib/brain/send-now-run.ts` (rows due now, `settings.sendNowAt`, the email
tick and the automation tick run at once).

## Lead score (27 Nov 2026)

Each lead's OpenAI lead score (workflows/score_leads.md) goes into what the AI reads ("Lead score: 82/100 (Hot). Why:
…"), and the plan lists contact rows highest score first (unscored after). Emails go out highest score first when the
daily limit decides who goes first. The score never skips a lead by itself.

## Live progress (27 Nov 2026)

While the job searches and judges, the page shows the steps with ticks (Understand → Find businesses → Check each
business → Judge each lead → Plan ready) and one live line ("judging Joe's Plumbing… 5 of 30"). Saved by the worker
at most every 2 seconds (migration 079); without 079 the page shows the older one-line status.

## Replies read by the AI (27 Nov 2026)

With AI reply handling (`workflows/handle_replies_with_ai.md`), a reply labelled **Not interested** stops the lead
("Said not interested in their reply") instead of a win; a reply not labelled yet is waited for up to an hour.

## The order per lead

- Day 0: the first email (if ✉) and the contact form (if ticked; for a lead with no email it is the first touch).
- Day 2: the AI call (if ☎), unless they answered or were stopped.
- Day 4 / 8 / 12: follow-up emails, if chosen.

A human reply or an "interested" call is a **win**: everything else for that lead stops and it lands in the Inbox as
today. Unsubscribe, "not interested", do-not-call stop every channel. A bounce ends email only.

## Rules the Brain can't change

- Unsubscribed / do-not-call / not-interested leads are never contacted (re-checked before each form and call).
- CAPTCHAs are never solved. Never a second form submit, never a re-dial after a lost response.
- Never a website pitch to a business with a good website; never a call to a review-site lead or a GDPR country.
- Never past the job's budget: the next paid step that would cross it pauses the job. The budget covers the search,
  the AI checks, the judging (about 1 cent a lead) and contact forms (about 10 cents each). AI calls are limited by
  number (Voizo bills them, not this app).
- Mailbox warm-up caps, the email check, the kill switch (`EMAIL_SENDING_PAUSED_UNTIL`), Voizo's 100 calls a day and
  calling hours all still apply.
- A batch that is already being emailed can't be given to the Brain until that is paused or cancelled. A lead is in
  one Brain job at a time and is never re-emailed.
- Sample websites are built only for approved leads offered a new website or a redesign by email / form (since 1 Dec
  2026, above); a failed one holds its lead. The Brain sends the existing tested emails; it does not rewrite them
  (the only addition: the sample's link as one closing line when the wording lacks it).

## How it runs (developer)

| Step | Where |
|---|---|
| Command → questions | `POST /api/brain/jobs` → `lib/brain/jobs.ts` `createJob` (OpenAI `lib/services/openai-brain.ts`, model `OPENAI_BRAIN_MODEL`) |
| Start | `PATCH /api/brain/jobs/:id` → `startJob`: a tagged batch (`batches.brain_job_id`) on Cloud Run `MODE=batch`, or `MODE=brain STEP=plan` for an existing batch |
| Judging | `lib/brain/plan.ts` `buildPlan` (hook at the end of the batch run) → `brain_job_leads`, status `review` |
| Approve | `POST /api/brain/jobs/:id/approve` → `approvePlan`: `startBatchEmail({only})` + each lead's first-touch / call-due time |
| Run | automation tick part `brainJobs` → `lib/brain/runner.ts`: contact forms (`contact_form_runs.source='brain'`), calls via `queueQuickCall`, stops / wins, done |
| Control | `POST /api/brain/jobs/:id/control` → `lib/brain/control.ts` |

Pure rules with tests: `lib/brain/{rules,command,judge,schedule,due,view}.ts`.

## Going live

1. Run `db/migrations/074_brain_jobs.sql`, push, redeploy the Cloud Run job.
2. Emails go without anything new (`email-sequence-tick` runs). **Contact forms and calls need the Cloud Scheduler job
   "automation-tick"**, which is created only when the operator says so. Before creating it, check nothing else would
   start with it: no batch waiting to auto-email, no active Daily batches row, no batch email with contact forms on.

## When it fails

- "The Brain needs database update 074" → run the migration.
- The plan says "AI wasn't available, so this plan uses the standard rules" → OpenAI key / credit; the plan is still
  usable (the usual offer per lead, every available channel).
- A job paused with "Budget reached" → Raise budget, then Resume.
- A mission that ends **Stopped** a minute after Continue, with "The search couldn't run: the Google Maps search
  service (Apify) refused our key, so it needs a new one" → the Apify token is no longer accepted (30 Nov 2026: every
  search failed with Apify 401 `user-or-token-not-found`). Make a new token in the Apify console (Settings → API &
  Integrations), put it in the repo-root `.env` as `APIFY_TOKEN` (and in Vercel), redeploy the Cloud Run job. "…is
  out of credit" → top up the Apify account. Any other failure says only "The search didn't finish": the raw error
  is on the batch (`batches.last_error`, shown on the batch page). Wording: `lib/brain/search-stop.ts` (pure).
  The mission is closed the moment its search fails (`lib/pipeline/orchestrator.ts` calls `planJobForBatch(…,
  "failed")`); before 30 Nov it sat on "search paused" until the automation tick noticed. Its step row stays on
  "Find & check" (`lib/brain/view.ts` stepOf).
- Forms / calls not going out → is "automation-tick" created? Is the job running (not paused)? Inside Mon–Fri 9–17?
- A website lead stays on "Sample site waiting" → the STEP=samples run didn't start (Cloud Run / OIDC; logged as
  `brain.samples_trigger_failed`) and "automation-tick" isn't created to pick it up: check Cloud Run, or create the
  tick (with the operator's word). "Sample site failed — held" → read the reason (the lead page's last error has the
  raw one), then Try again or Send without a sample.
