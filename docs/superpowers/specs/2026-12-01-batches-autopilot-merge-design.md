# One place to find leads: Batches and Autopilot merged

Date: 1 Dec 2026 · Status: draft for the operator's approval · Asked by: the operator ("it's so cluttered, we can just
have an option to manual but also autopilot")

## Why

Today there are two doors to the same room. **Batches → New batch** finds businesses and leaves them for a person to
work. **Autopilot** finds businesses (it makes its own batch behind the scenes), then plans who to contact and sends
by itself. Both ask "what, where, how many, which AI checks", in two different forms with two different looks, and a
mission's batch shows up on Batches without saying it belongs to a mission. The operator finds it cluttered.

Goal: **one place to start, one list, one choice**: work the leads myself, or let Autopilot work them.

## Goals

1. One **Find leads** button and one form for every search.
2. At the end of the form, one choice: **I'll work them myself** or **Autopilot works them**.
3. One list (Batches) that shows both kinds; an Autopilot batch shows its stage (Setting up, Finding, Plan ready,
   Running, Done).
4. Opening an Autopilot batch shows the normal batch page plus its **Autopilot** tab (today's plan / running view).
5. A finished manual batch can be handed to Autopilot later: **Let Autopilot work this batch**.
6. The plain-words box stays, as a shortcut on Batches: "Describe it instead". It fills the same form for you.
7. Autopilot leaves the side menu; old `/brain` links still land in the right place.

## Not doing (non-goals)

- No change to what Autopilot decides, sends, spends or stops on (judge, rules, runner, sample sites, Test mode).
- No change to how a manual batch scrapes and checks leads, or to Daily batches and Email this batch.
- No new database tables. (One small optional column at most; see "Data".)
- No change to closure / exhibitor / review-site searches beyond where the button is.

## Anti-goals (would make it a failure even if it works)

- A form that is longer or harder than either of today's. The manual path must stay as quick as now.
- Anything sent or paid for without the operator pressing a button that says so, exactly as today.
- Losing a mission: every mission made before the change must still be reachable.

## The screens

### 1. Batches page

```
Pipeline operations
Batches                                                        [ + Find leads ]
12 batches · 1 running

┌─ Describe it instead ───────────────────────────────────────────────────────┐
│ e.g. "Get me 50 plumbers in Austin and work them"        [+]  [mic]  [ → ] │
└─────────────────────────────────────────────────────────────────────────────┘
Status: All ▾   Scraper: All ▾   Mode: All ▾  (All / Manual / Autopilot)

NICHE / CITY            MODE                    STATUS    SCRAPED→QUALIFIED  REPLIES  EST. COST
Plumber / Austin, TX    [Autopilot · Plan ready] RUNNING  42 → 31            0        $3.85
Dentists / Tampa, FL    Manual                  DONE      42 → 31            3        $1.21
```

- The button "New batch" becomes **Find leads** (the form's own title today).
- **Describe it instead**: the Autopilot composer, slimmed down (text, + for a list or a brief, mic, send). Sending
  does NOT start anything: the AI reads the words (as today, about 0.1¢) and opens the Find leads form filled in
  (trade, place, country, how many, Autopilot picked). Missing pieces are simply empty fields in the form, so the old
  "asking" back-and-forth goes away. A gap button ("Find by gap") sits under the box as today.
- A new **Mode** column: "Manual", or an "Autopilot · <stage>" chip (indigo). Stage words are today's mission pill:
  Setting up · Finding businesses · Picking the best leads · Ready for you · Running · Paused · Done · Cancelled ·
  Stopped. A **Mode** filter beside Status / Scraper.

### 2. The Find leads form (today's New batch window, one new section at the end)

```
Find leads                                                         ✕
What are you looking for?   [Local businesses] [Closing…] [Exhibitors] [Review sites] [My own list]
Category ▾   Niche ▾                       (unchanged)
Country ▾    City                           (unchanged)
How many: 50                                (unchanged)
AI checks:  ☑ Check websites with AI 1¢  ☑ AI Lookup 2–5¢  ☑ AI analysis 0.5¢   (one row, all three)
──────────────────────────────────────────────────────────────────
Then:  (•) I'll work them myself          ( ) Autopilot works them
       Leads land on the batch page;        It plans who to contact; you approve; it sends,
       you build, email and call.           fills forms and calls by itself.
  ── only when Autopilot is picked ──
  Budget  $ 10   [$10 min] [$20] [$50]   Enough for about 52 leads.
  ☐ Include EU / UK leads (email and contact form only, never called)
  Brief for the AI (optional): [ + attach a PDF / Word / image ]   (when given in the box)
──────────────────────────────────────────────────────────────────
Estimated cost  $1.40          (manual)   ·   ≈ $3.85 · stops at $10   (Autopilot)
                                             [Cancel]  [ Find leads ]  /  [ Find leads and plan ]
```

- **AI checks** become the same three ticks for both paths (today the batch form shows only "Run AI Lookup", and
  website check + score always run). Manual keeps today's behaviour by default: all three ticked. Autopilot keeps
  today's: all three unticked unless a gap needs the website check (ticked and locked, "needed for this mission").
  Unticking a check on a manual batch saves `batches.settings.ai_checks` exactly as Autopilot does today, so the
  scraper skips it (the code already reads it).
- **Autopilot works them** is offered for Local businesses and My own list only (what Autopilot can search today).
  For Closing / Exhibitors / Review sites the choice is hidden; those batches can be handed over later (screen 4)
  when the offers allow it.
- **My own list** is a new source card: the CSV / Excel upload that today only the Autopilot box takes. It always
  goes with Autopilot (as today: rows checked against our leads first).
- Picking Autopilot shows Budget and EU / UK (from today's Set up card). Leads ↔ budget follow each other as today.
  Channels, per day and follow-ups stay on the plan, as today.
- The primary button says what happens: **Find leads** (manual) or **Find leads and plan** (Autopilot). Either way
  nothing is sent: Autopilot still stops at "Ready for you" for Approve.

### 3. The batch page of an Autopilot batch

```
Batches / 7f3a21c0                                   ● RUNNING   [Export CSV] [Pause] [Cancel]
Plumber / Austin, TX      [Autopilot · Plan ready]
Describe ✓ ─ Set up ✓ ─ Find & check ✓ ─ (4) Review ─ Running          (the mission's stepper)

[ Autopilot (18 to approve) ]  [ All leads (31) ]  [ Needs email (4) ]  [ Dead (2) ]
──────────────────────────────────────────────────────────────────────────────────────
  today's mission view, unchanged inside: Plan line · Approve (18) · channel toggles ·
  follow-ups · plan table with reasons and steps · running counts · Pause / Resume / Cancel /
  Raise budget · Send now · needs-a-person boxes
```

- The mission's stepper and its stage chip sit under the title. Pause / Cancel in the header act on the mission
  (they already pause / cancel its batch while it searches).
- The **Autopilot** tab is first and open by default while the mission needs the operator (Ready for you, a held
  lead, a form that needs a person); otherwise All leads is open.
- While the search runs, the page shows today's live steps (Mission received → Find businesses → Check each
  business → Pick the best leads → Plan ready).

### 4. A manual batch, when done

A button beside **Email this batch**: **Let Autopilot work this batch**. It opens a small window with Budget and EU /
UK (the Set up card without leads and AI checks, as today's "work an existing batch" does), then **Plan it**. The batch
page then gains the Autopilot tab. Email this batch and Autopilot are not both allowed on one batch: whichever starts
first, the other button explains why it is off (today's rule: a batch already being emailed is refused).

### 5. Side menu and old links

- **Autopilot** leaves the Outreach group.
- `/brain` → redirects to `/batches`. `/brain?job=<id>` → that mission's batch page, Autopilot tab; a mission that
  never got a batch (made before the change, stopped while asking) → Batches with a one-line note "That mission
  stopped before it found any businesses."
- The Library goes away: the Batches list (Mode: Autopilot) is the library. Cancelled / stopped missions show as
  rows with their reason on hover, as the Library does today.
- Needs you's "Held by Autopilot" links to the batch page's Autopilot tab.

## Data

- No new table. A mission already points to its batch (`brain_jobs.batch_id`) and the batch back to it
  (`batches.brain_job_id`). The list reads the mission's status through that link.
- A mission started from the form is created with its search already filled in (intent find_and_work, niche,
  place, country, count) and started at once with the form's settings: no AI call to read words, and no "asking"
  state. A mission from a list: intent work_list with the rows, as today.
- Missions without a batch (old, stopped while asking) are listed in a fold at the bottom of Batches (see 7 below).

## What changes in code (for the plan, not decided here in detail)

- New: start a mission from a form in one step (create + start), and from a finished batch (work_batch + start).
- The New batch window gains the source "My own list", the three AI checks, the Then choice and the Autopilot
  fields; its submit goes to the batch route (manual) or the new mission route (Autopilot).
- The Autopilot box moves onto Batches and opens the form instead of creating a job.
- Batches list: Mode column + filter. Batch page: stepper, Autopilot tab (today's JobView body), handover button.
- Nav, redirects, Needs you link, the assistant's guide, CLAUDE.md, workflows (run_brain_job.md, run_a_batch).

## Left to the builder

- Exact copy of hints and empty states, within the words above.
- Whether the Autopilot tab reuses JobView whole or its pieces, as long as what is inside behaves as today.
- How the Describe box shows "reading…" while the AI reads the words.

## Settled after the builder's review (my calls, from the code; marked so the operator can check them)

1. **One status per row.** An Autopilot row's Status column shows the mission's stage (Setting up, Finding
   businesses, Picking the best leads, Ready for you, Running, Paused, Done, Cancelled, Stopped); the scrape is part
   of "Finding businesses". The Mode column then just says "Autopilot". The Status filter matches on that word, and
   the batch page's Pause / Cancel act on the mission (lib/brain/control.ts already pauses / cancels its batch while
   it searches). Manual rows: unchanged.
2. **Describe = today's createJob, then the form.** The box still sends the words (and any files) to the server,
   which makes the mission in its "asking" state exactly as today: briefs are read there, list rows are checked and
   held there (never sent to the browser). The form then opens pre-filled from what was read: trade (a word not in
   the list goes in Category "Custom (type your own)"), place (a state such as "Texas" goes in the City field, which
   already takes free text), country, how many, Autopilot picked, brief / list named as attached. Submitting the
   form starts that same mission (refine + start). Closing the form cancels the draft mission (nothing was paid but
   the reading). "Work the Austin dentists batch" (intent work_batch) opens that batch's handover window (screen 4)
   instead of the form.
3. **Gap buttons fill the form too:** Autopilot picked, the mission rule shown as one line in the Autopilot section
   ("Old website, busy: keeps only businesses whose website the AI check calls old, with 20+ Google reviews", with ×
   to drop it), the website check ticked and locked. Nothing starts from a gap button by itself.
4. **Handover rule:** the batch is done (not running, paused or cancelled), no mission is active on it (setting up,
   finding, picking, ready, running, paused), and no batch email runs on it (today's batchBusy). Any source is
   allowed: Autopilot's own rules already pick the right offer per lead (inventory, exhibition stand, reputation)
   and block what is not allowed (no calls on reputation leads). The button stays visible but greyed with the reason
   on hover when refused. A batch may have several missions over time (brain_jobs.batch_id, one-to-many); the
   Autopilot tab shows the latest, with "Earlier missions on this batch (n)" folded under it.
5. **Form options that clash:** with Autopilot picked, "Email this batch automatically" is hidden (Autopilot batches
   are never auto-emailed). Daily batches live on their own section and are untouched. Autopilot's cost line is
   today's Set up card's (search + AI checks + judging + forms), word for word ("≈ $3.85 · stops at $10").
6. **My own list:** picking it fixes Then to Autopilot (the choice shows as one line "Lists are worked by
   Autopilot"), hides How many and the AI checks Autopilot doesn't use for lists, and shows the row count and what
   was skipped (already contacted / opted out) once the file is read. Limits as today: 1,000 rows, 5 files, 4 MB.
7. **Finding missions:** through `brain_jobs.batch_id` (set on every mission that has a batch; `batches.brain_job_id`
   is only set on batches a mission made itself). Missions that never got a batch stay reachable in a fold at the
   bottom of Batches, "Missions that stopped before finding anyone (n)", each with its reason. Nothing is lost.
8. **Files from the box** live on the draft mission on the server (as today), so the form carries no file.

Two defaults, easy to flip: manual searches keep all three AI checks ticked by default (as today), Autopilot keeps
them off (as today); and the Describe box opens the form for a check rather than starting the mission straight away.
