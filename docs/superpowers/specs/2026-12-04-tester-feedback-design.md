# Tester feedback fixes, the rest — design (4 Dec 2026)

Source: Ramona's first pass ("Outreach Platform - Feedback", 10 points), Chris's 4 Dec update (what he shipped and
what is left), and the layout bugs the visual check found (the Find leads window squeezed into a small box, and
menus off the edge on phones and tablets).

## Intent

A tester or operator should be able to trust what the dashboard and the lead page say: a funnel that matches what
happened on every channel, AI Lookup that doesn't call things "New" when we already have them, the next step easy to
see and one click away, and every window drawn properly on every screen size. Every change goes to Chris as a pull
request; nothing reaches main without his review.

## Already done by Chris (4 Dec 2026, on main)

Short business names (`lib/business-name.ts`); website check and lead score side by side at the top of the lead page;
the score names its offer; a warning before building for a good site (a confirm, not a block: Chris's call, it
replaces the earlier "Block" idea); the niche lead count; AI calls to Australia held (`contact-readiness.ts`).

## Goals

- The funnel counts every outreach channel: **Found → Contacted → Replied → Interested → Won** (Chris's steps).
- AI Lookup marks what we already have as **Matches**, labels an area-only address as a **Service area**, and has
  **Verify all**.
- A **Next step** line under the business name, with a **Draft email** button that opens Send email on the right
  offer.
- Every window and menu is drawn correctly at phone, tablet, laptop and wide widths.
- SEO score: a short plan Chris agrees to before anything is built.

## Non-goals

- Building the SEO score (plan only, see the last part).
- Old data: the postal address (a setting the operator gives), the test phone on one lead, and Voizo's status check
  are listed for the operator in the PRs, not changed here.

## Anti-goals (a failure even if it works)

- Any new paid call, or a paid call run twice.
- Anything shown as a fact that we didn't measure.
- A database migration.
- Test data counted in a number the operator reads as real (1 Dec 2026 rule).
- Verify all replacing something we already have.

## Approaches (decisions)

| Question | Options | Decision |
|---|---|---|
| Funnel shape | One funnel per channel · **One funnel, every channel, with a by-channel line** | One funnel (my call: one picture, still shows the mix) |
| Funnel steps | Leads → Contacted → Replied → Meeting → Won · **Found → Contacted → Replied → Interested → Won** | **Chris's steps** |
| Verify all | Everything · **Only what fills a gap or marks a detail checked** | Never emails / phones / website, never replaces a value we have (my call: those change who we contact or what we pitch) |
| Squeezed Find leads window | Remove the strip's `scale-90` · **Render windows in a portal** | Portal (my call: no future transform can trap them; `ConfirmModal` already does this) |

## PR A — funnel counts every channel

- `lib/analytics.ts` `computeAnalytics` counts only text messages today (texting is dormant, so the funnel shows 0).
- Steps (each lead counts once per step; a lead in a later step also counts in every earlier one, so the funnel never
  widens):
  - **Found** = qualified leads.
  - **Contacted** = any of `email_sent`, `contact_form_sent`, `call_placed`, `dm_sent`, `sms_sent`.
  - **Replied** = any of `email_reply`, `call_qualified`, `call_declined`, `sample_claimed`, `form_submitted`, or
    stage `replied` or later.
  - **Interested** = reply labelled `interested`, `call_qualified`, `sample_claimed`, or stage `meeting_booked` or
    later.
  - **Won** = stage `closed_won`.
- Under the funnel: "Contacted by: Email n · Contact form n · AI call n · DM n" (+ "Text n" only when above 0).
- Today and Analytics leave test leads out (the 1 Dec rule; Today's other numbers already do). A search's page and a
  campaign's page count their own leads, test or not.
- Analytics page headline cards and rates follow the new steps (Contacted, Replied, Won; reply rate, interested
  rate, win rate); campaign page cards: Found / Contacted / Replied / Won.

## PR B — AI Lookup: matches, service area, Verify all

- `lib/leads/research-review.ts` `reviewRows` gets the lead's website, contact page, address and review count:
  - Website: **Matches** when it is the lead's website.
  - Contact page: **Matches** when it is ours, and when AI only found the homepage of a lead that already has a
    contact page.
  - Reviews: **Matches** when the text has the lead's review count.
  - Address: **Matches** when it is the lead's address; an address with no street number ("Greater Brisbane, QLD",
    "Serving the Gold Coast") is labelled **Service area**.
- **Verify all** (`POST /api/leads/:id/ai-profile/decide {all: true}`): marks every remaining New detail checked, and
  saves owner / contact page only where the lead has none. Emails, phones and the website stay one at a time.

## PR C — next step under the business name

- One line under the name on the lead page: `nextStep` (lead-tags) for a contacted lead; for a lead not contacted
  yet, "Not contacted: email them about <recommended offer>" (or the way in when there is no usable email: contact
  page / phone / Facebook / "Run AI Lookup").
- **Draft email** button beside it (when the lead can be emailed and isn't opted out / closed) opens the Send email
  window, which already starts on the recommended offer. A reply waiting shows **Open in Inbox** instead.

## PR D — windows drawn on every screen

- `NewBatchModal` and `ui/SidePanel` render through `createPortal(…, document.body)`.
- Notifications on a phone: pinned to the screen edges. Top menus (Outreach at tablet width): kept inside the screen.
- Plus every quick, safe fix the full visual check (all pages, four widths) finds; bigger ones listed as open.

## SEO score — plan for Chris to agree (not built)

Feedback point 9. Two parts, Warm / Hot leads only (score 40+), never automatic on a whole search:
1. **Website SEO (free):** Google PageSpeed Insights API v5 (`runPagespeed`, `category=SEO` + `PERFORMANCE`,
   `strategy=mobile`): SEO score, speed score, the failed SEO checks (title, meta description, tap targets, …). Free
   with an API key; one call per lead, ~10–30 s, run on Cloud Run with the website check.
2. **Local / Google Maps SEO (paid, optional):** where they appear for "<niche> in <city>". Cheapest first: the
   search's own result order if the Apify actor reports it (free, to check); else one Google Places text search per
   lead (~3¢). Shows "Position 14 for plumber in Austin; the top 3 have 120+ reviews".
- Shown as an "SEO" box beside the website check, and as the measured fact behind the SEO / Google Maps offers.
- Questions for Chris: is part 2 wanted now; is PageSpeed's own score enough or do we want our own 0–100; which
  leads (Warm + Hot, or Hot only).

## How each PR is checked

- Pure logic gets vitest tests, written first and seen failing (funnel steps, lookup matching, Verify all choice,
  next-step line).
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all pass.
- Visual check (`.claude/skills/ui-visual`) on every page the PR touches at phone + laptop (all four for PR D), before
  and after, screenshots looked at; click check on the same pages.
- Built by a developer, double-checked by the vice developer, approved by QA, then committed.
- Branches start from the latest main; one PR each, Chris as reviewer, never merged by us.
