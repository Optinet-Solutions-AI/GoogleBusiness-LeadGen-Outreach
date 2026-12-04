# Tester feedback fixes — design (4 Dec 2026)

Source: a new tester's first pass ("Outreach Platform - Feedback", 10 points) on a window-cleaning lead in a test
search, plus a layout bug the operator found (the Find leads window squeezed into a small box).

## Intent

A tester or operator should be able to trust what the dashboard and the lead page say: numbers that match what
happened, no website built for a business whose site is already good, no "new" findings we already had, the next
step easy to see, and every window drawn properly on every screen size. Every change goes to Chris as a pull
request; nothing reaches main without his review.

## Goals

- The funnel counts every outreach channel.
- Build is blocked when our own website check rated the site Good.
- The lead score says which offer it scored.
- AI Lookup marks what we already have, labels a region as a service area, and can verify all details at once.
- The lead page shows the short business name, and flags a keyword-stuffed Google name as a sales angle.
- The "No dedicated design" note says how many leads are in that niche.
- The top of the lead page says what to do next, with the website check and lead score beside each other.
- AI calls to Australian leads need an explicit check first.
- The Find leads window (and every other window) is drawn correctly at phone, tablet, laptop and wide widths.

## Non-goals

- The SEO score (feedback point 9). It is its own project with paid lookups; it gets its own design after these.
- Fixing old demo sites or old data. New builds and new scores only.
- Legal advice on Australian rules. We add a safeguard; Chris or a lawyer decides the policy.

## Anti-goals (a failure even if it works)

- Any new paid call, or a paid call run twice.
- Anything shown as a fact that we didn't measure.
- A database migration (all new values live in existing jsonb fields).
- A change to a deployed demo's address (the Cloudflare project name stays as it is).
- Test data counted in a number the operator reads as real (operator rule, 1 Dec 2026).

## Approaches (operator decisions in bold)

| Question | Options | Decision |
|---|---|---|
| Build on a lead whose website check says Good | Warn (confirm, Build stays) · **Block (no Build button; a deliberate "Build anyway")** | **Block** (operator, 4 Dec 2026) |
| Lead score per offer | **Show the offer it was scored for (no extra cost)** · Score two offers (double the AI cost) | **Show the offer** (operator, 4 Dec 2026) |
| Funnel | One funnel per channel · One funnel counting every channel with a per-channel line | One funnel + channel line (my call: one picture, still shows the mix) |
| Squeezed Find leads window | Remove the strip's `scale-90` · Render the window in a portal | Portal (my call: any future transform on an ancestor can't trap it again; ConfirmModal already does this) |

## PR 1 — fixes

### 1.1 Funnel counts every channel
- Today `lib/analytics.ts` `computeAnalytics` counts only text messages (`sms_sent`, `form_link_opened`,
  `form_submitted`); texting is dormant, so the home page, Analytics, a search's page and a campaign's page show 0.
- New steps: **Leads → Contacted → Replied → Meeting → Won.**
  - Contacted = any of `email_sent`, `contact_form_sent`, `call_placed`, `sms_sent`.
  - Replied = any of `email_reply`, `form_submitted`, `call_qualified`, `sample_claimed`, or stage `replied` or later.
  - Meeting = stage `meeting_booked` or later (`meeting_done`, `improved`, `handed_over`, `closed_won`).
  - Won = stage `closed_won`.
- Under Contacted, one line by channel: "Email n · Contact form n · AI call n · Text n".
- Campaign page cards: Leads / Contacted / Replied / Won (was Leads / Texted / Clicked / Finished).
- Test data (my call): the home page and Analytics leave test leads out (the 1 Dec rule) and say so in one line
  ("Test leads not counted: N"); a search's page and a campaign's page count their own leads, test or not, because
  that view is about that search.

### 1.2 Build blocked for a Good website
- When `website_review.verdict === "good_website"`, the Build box shows: "Their website was rated Good (91/100),
  so building is off. Pitch AI services instead." with no Build button, and a small "Build anyway" link that asks
  for confirmation.
- The server enforces it: `POST /api/leads/:id/build` answers 409 with that sentence unless the body has
  `{ override: true }`. The (hidden) NextStepPill build call gets the same treatment.
- Leads without a check, or with a No / Old verdict, are unchanged. Autopilot already builds only for New website /
  Website redesign offers.

### 1.3 Lead score names its offer
- The score already rates the offer we'd pitch. Save it: `lead_score_detail.offer` (key) and `.offer_label`.
- Show "77 Hot · for AI services" in the lead page's Lead score box, and the offer in the score's hover text on the
  Leads list and a search's table. Older scores without it show as before.

### 1.4 AI Lookup: matches, service area, Verify all
- Website: "Matches" when it is the lead's website (today it is always "New").
- Contact page: "Matches" when the same as ours, and also when AI only found the homepage while we already have a
  contact page (not new information).
- Reviews: "Matches" when the text has the lead's review count.
- Address: "Matches" when the same; a region without a street ("Greater Brisbane, QLD", "Serving …") is labelled
  **Service area**.
- "Verify all details" verifies every remaining new item **except emails and phones** (my call: verifying those
  changes who we contact, so they stay one at a time). Server: `POST /api/leads/:id/ai-profile/decide {all: true}`.

### 1.5 Short business name
- Pure `displayName(name)`: the part before the first " | " (only when what's left is a real name).
- Lead page header: short name, full Google name small underneath when different. Lists: short name, full name on
  hover.
- Sample sites built from now on use the short name in the page title, header and copy. The demo's address (Cloudflare
  project slug) is unchanged (my call: a rebuild must find the same project).
- Sales angle: a "Keyword-stuffed Google name" gap chip on lists, and one line under the name on the lead page:
  "Their Google name has extra keywords, which Google's rules forbid and can get the listing suspended. Pitch
  Google Maps optimization." (A measured fact: the name contains " | " plus words.)

### 1.6 Niche count
- Beside "No dedicated design for this niche": "N leads in this niche so far" (real leads; "+M test" when there are
  test ones), counted case-insensitively on the category.

### 1.7 Windows drawn correctly
- `NewBatchModal` and `ui/SidePanel` (the ✨ "Describe it" panel, trapped the same way) render through
  `createPortal(…, document.body)`, so the strip's `scale-90` can't trap them.
- Found by the visual check on the CRM page (4 Dec 2026, screenshots confirmed):
  - Phone (375px): the Notifications list starts 70px past the left edge (it's aligned to the bell's right edge,
    `NotificationsBell.tsx`). On phones, pin it to the screen edges.
  - Tablet (768px): the Outreach menu (up to 560px wide, anchored at its button, `TopNav.tsx`) runs 70px past the
    right edge. Keep every top menu inside the screen.
- Plus every bug the full visual check (all pages, four widths) finds that is a quick, safe fix. Anything bigger is
  listed in the PR as open.

## PR 2 — top of the lead page

- One line under the business name:
  - Not contacted yet: "Next: <channel> <owner's first name, else "them"> about <recommended offer>. <reason>"
    with a **Draft email** button that opens the Send email window with that offer picked (Contact page / Call with
    AI buttons when that is the channel). Channel by the existing contact rules: email if usable, else contact
    page, else AI call (when allowed), else Facebook / Instagram, else "Run AI Lookup".
  - Reason from what we measured: "Site rated Good (91)" / "No website" / "Old website (48)".
  - Contacted already: the lead's existing "what happens next" label (lead-tags `nextStep`) with Inbox when it is a
    reply.
  - "Holding it back" is shown as "Find out: <holding-back point>" next to it, **not** put into the email (my call:
    it is what we don't know about them, not something to tell them).
- Website check and Lead score sit side by side right under that line (stacked on a phone), above the contact card
  and AI Lookup.

## PR 3 — Australian AI calls

- Call with AI on an Australian lead (country `au`) shows a warning and a required tick: "I checked this number is
  not on the Do Not Call Register, and it is within calling hours." Queue stays greyed until ticked. The server
  refuses an AU quick call without it (409).
- Automatic AI calls (campaigns, Autopilot) skip Australian leads until Chris decides (my call: the tick can't be
  given for a batch, and the tester asked to check the rules before AI calls go out to AU leads).
- The PR lists the open policy questions for Chris: Do Not Call Register checking, saying it's an AI, and the empty
  postal address in the email footer (`MAIL_POSTAL_ADDRESS`, a setting, not code).

## PR 4 — SEO score

Separate design after PRs 1–3 (free PageSpeed part vs paid competitor comparison, Warm/Hot only).

## How each PR is checked

- Pure logic gets vitest tests, written first and seen failing (funnel steps, build rule, displayName, lookup
  matching, niche count, next-step line, AU rule).
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all pass.
- Visual check (`.claude/skills/ui-visual`) on every page the PR touches, at phone and laptop (all four for PR 2),
  before and after; click check on the same pages.
- Each fix: built by a developer agent, double-checked by the vice developer, approved by QA, then committed.
- Branches start from the latest main; one PR per section above, Chris as reviewer, never merged by us.
