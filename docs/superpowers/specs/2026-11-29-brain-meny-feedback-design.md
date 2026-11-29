# Brain: Meny's demo feedback (27 Nov 2026) — design

Date: 29 Nov 2026 · Status: draft for the operator's approval (builder check done; answers folded in) · Source: the 27 Nov demo recording (lead-gen part)

## Why

Meny watched the Brain demo and pushed back on four things. The operator chose to build all four (29 Nov 2026):

1. **"Show me the leads first."** The Brain asks how to contact the leads (channels, how many a day, follow-ups)
   before it has found any. Meny: "why are you asking me what I want to do with the leads before I saw them?"
2. **"Ugly website but you still gave him a good score."** A lead was scored (100/100 in the demo; the Stand Builders
   Berlin lead is at 78) although its AI website check had failed ("their website didn't load") — the site loads fine
   in a browser.
3. **"You're going to send nine emails to me… you'll kill the domain."** Since 28 Nov, Test mode sends every email to
   the test list instead of the business — so a 50-lead job would put 50 emails in one tester's inbox in a day.
4. **"What call volume? How is it related?"** The score's reasons guessed things we don't know ("we don't know how much
   call volume or missed calls they have").

## Goals

1. The Brain asks only what it needs to search (the budget, and the EU/UK question when the place is in the EU), with
   the cost shown big next to Start. How to contact the leads is chosen on the plan, after the leads are shown.
2. No lead score is shown or saved for a lead with a website the AI hasn't checked.
3. In Test mode no test inbox gets more than a few emails a day.
4. Score and plan reasons only state facts we have.

## Non-goals

- No change to what the Brain judges or the rules it must follow (allowed offers / channels, EU, suppression).
- No change to live sending.
- No migration.

## Anti-goals

- A real business contacted because of any of this.
- A job that starts sending with channels the operator never saw (the plan must show the channels before Approve).
- Paying twice for a website check or a score.

## The design (my calls marked *call*)

### 1. Leads first, channels later

- **Before Start:** the budget question (with the cost line) and, only when the place is in the EU/UK, the EU/UK
  question (it decides which leads are judged and paid for, so it stays before the search). *call:* the channel,
  per-day and follow-up questions are removed from here.
- **Cost:** a line next to Start in larger type: "About $0.59 for this job (it stops at your $10 budget)".
- **Judging:** the AI plans with every channel that's available (email, contact form, AI call when Voizo is connected),
  exactly as with today's defaults.
- **On the plan (review), above the table — "How to contact them":** the same controls as before — channels
  (email / contact form / AI call), how many a day (emails, forms, calls), follow-up emails — with today's defaults
  (every channel, 10 / 10 / 5, no follow-ups). Unticking a channel there unticks it on every row in the table at once
  (and ticking it back restores the rows the AI chose it for); the totals line updates.
- **Approve** sends these settings with the rows; the server checks them (the same zod / `cleanSettings` rules), saves
  them on the job, then starts exactly as today (budget check, Test mode gap, emails, forms, calls).
- *call:* a job created before this change (its questions already answered) still works: its saved settings are the
  plan's starting values. A job still in "asking" gets the new short questions (they are built when the job is read).
- *call:* Approve **clamps**, never re-judges: each row keeps only the channels that are both ticked on the row and
  switched on in the plan's settings (and still allowed for that lead). The page keeps the AI's original channels per row
  so ticking a channel back restores them. Per-day numbers and follow-ups only affect scheduling, not the judging.
- *call:* the cost line is today's estimate ("if everything goes out": search + checks, judging, contact forms); it has
  no channel input, so it stays right when channels are chosen later.

### 2. No score until the website is checked

- *call:* rule `scoreReady(lead)`: a lead with no real website (`website_kind` isn't "real", or no `website_url`) → ready
  (nothing to check); a lead with a real website → ready only once `website_review.verdict` is set (an `error` with no
  verdict = the check failed = not ready). A site that is really down stays unscored with "Website check failed — Check
  website again" (Meny: no score for a site the AI hasn't seen).
- **During scraping:** a website check that fails is retried once in the same run; the score is only asked for when
  `scoreReady` (otherwise nothing is paid for it).
- **Score this batch / Score again:** skip / refuse leads that aren't ready, with a plain reason ("Check the website
  first: the score needs the website check").
- **Lists and the lead page:** a lead with a website but no check shows "Waiting for the website check" (or "Website
  check failed — Check website again") instead of a number. *call:* an existing score saved before the check is hidden
  the same way (not deleted) — everywhere it's read: the lists and their Score sort (as no score), the lead page, and the
  ordering by score in the Brain and batch email.

### 3. A daily cap per test inbox

- *call:* `TEST_INBOX_DAILY_CAP` (default **5**): in Test mode, a redirected email to a test address that already got 5
  emails in the last 24 hours is not sent. Counted from `email_messages` (outbound, `to_addr` = that test address, sent
  in the last 24 hours, rolling); held / refused sends don't count. Email only (contact forms and calls aren't capped).
- *call:* when the business's usual test inbox is full, the email goes to another test inbox that is under its cap; it
  waits only when every test inbox is full. (Replies still match: the "[TEST → real]" tag names the business.)
- Where: `sendOutreachEmail` checks before sending and holds (the same "paused" path as the kill switch: the step and its
  state are untouched, the next tick tries again); `sendFromAccount` refuses for a hand send.
  - Automatic emails (follow-ups, batch emails, the Brain) **wait** and go the next day (held like the kill switch;
    never failed, never stopped).
  - A hand send (Send email, Inbox reply / compose) is refused with "Test mode: <address> already got 5 test emails
    today, so this one wasn't sent. Try tomorrow, or add another test address."
  - An email to a lead whose own address is on the test list (a QA test lead, not redirected) is not capped.
- The Brain plan and the batch email preview say: "Test mode: each test inbox gets at most 5 emails a day; the rest wait."

### 4. Plain, factual reasons

- The lead score's and the Brain judge's instructions get one more rule: reasons may only use facts given (rating,
  reviews, the contacts found, the website check's verdict and reasons, the research summary); never guess what isn't
  there (call volume, missed calls, revenue, staff, how busy they are).
- *call:* a website that wasn't checked is not a reason (with #2 such a lead isn't scored at all).

## What's left to the builder

- Exact wording of the plan panel, the cost line and the waiting text (short, plain).
- Where the pure rules live (`lib/brain/view.ts` / `rules.ts`, `lib/leads/lead-score.ts`, `lib/test-mode-rules.ts`).
- Docs: `workflows/run_brain_job.md`, `workflows/score_leads.md`, `workflows/use_test_mode.md`, CLAUDE.md,
  `lib/assistant/knowledge.ts`.
