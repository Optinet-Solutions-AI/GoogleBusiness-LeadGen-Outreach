# Track sample sites (the "made for you" bar, visits, "Yes, I want it", the compare page)

Since 1 Dec 2026 · competitor review items 5, 6 and 7 · no database update needed

## What the business sees

Every sample website we build has a slim dark bar at the bottom:

> This sample was made for **Joe's Plumbing**. Want it live on your own address? **[Yes, I want it]** Reply by email

- **Yes, I want it** tells us at once (see below). The bar then says "Thanks, we'll be in touch today."
- **Reply by email** opens an email to the mailbox that emailed them (else our first active mailbox).
- No price anywhere (operator decision).
- They can hide the bar with the ×. It sits at the bottom and the page gets extra space below, so it never covers the
  page's own content.
- The bar shows only on the sample's own address (`<name>.pages.dev`). After handover (their domain attached), after
  Improve, or once a lead is won, the bar is left out.

## What we see

| They do | We get |
|---|---|
| Open their sample and stay ~10 seconds, or scroll | "Opened their sample site" on the lead's timeline and in Recent activity; a team alert (Telegram + team email), at most one a day per business |
| Click **Yes, I want it** | "Said yes on their sample site" on the timeline; the lead goes to **Needs reply** in the Inbox (any email sequence stops); a team alert "… wants their sample site" |

The alert says **[TEST]** while Test mode is on. Nothing is ever sent to the business.

### Who is never counted

- **Us.** Every "Open demo website" link in the app (lead page, Leads list, batch page, CRM panel) opens the sample with
  `#rateup-preview`. That browser is remembered by the sample and never counted again, even when opened later without
  it. The button there says "Preview: … Nothing was sent."
- **Our own robots:** the demo screenshot and the website check (they never even see the bar).
- **Email programs that pre-open links:** they don't stay 10 seconds or scroll with a real touch / wheel / key, and
  known robots and link scanners are refused by the server.
- **Opted-out businesses** (unsubscribed / do not call): their visits aren't recorded. A "Yes, I want it" from them is
  still recorded (they asked us), with a warning in the alert to check before contacting them.
- One record per business per 10 minutes.

Each sample carries a token made from its lead, so nobody can report visits for another business.

## The compare page (their site beside our sample)

When a lead has a sample **and** an AI website check with a screenshot from the last 90 days, the sample also gets
`<name>.pages.dev/compare`: their homepage today on the left, our sample on the right (stacked on phones), and below
only what we **measured** as bad (not secure, doesn't fit a phone, slow, old year, no contact form, no online booking).
Never the AI's opinion.

- The lead page's Website check box links it: **Their site beside our sample**.
- The **Website redesign** ready-made email's first follow-up links it ("I also put it side by side with your current
  site, so you can compare: …") instead of asking "Would it be useful to see it side by side…?". Without a compare page
  (or with the demo link switched off) the email is exactly as before.
- A new website check (or a changed website) drops the link; the next build or republish makes a fresh page.

## Setup (once)

1. **Vercel env:** `PUBLIC_BASE_URL` must be the app's real address (the samples call `<PUBLIC_BASE_URL>/api/sites/*`).
   Optional: `SITE_BEACON_SECRET` (any long random text, the same on Vercel and Cloud Run). Without it the secret is
   derived from the Supabase service key, which works as long as both have the same key. Changing it later means
   republishing the samples.
2. **Cloud Run job:** set the same `PUBLIC_BASE_URL` (and `SITE_BEACON_SECRET` if used), then redeploy the job
   (`bash scripts/deploy-cloud-run-job.sh`) so new builds carry the bar.
3. **Existing samples** (built before 1 Dec 2026) have no bar until they are republished. This copies each live sample
   exactly as it is (no new AI text, nothing paid), adds the bar (+ compare page) and deploys it to the same address:

   ```bash
   cd web
   npx tsx scripts/republish-samples.ts                    # dry run: lists what would be republished
   npx tsx scripts/republish-samples.ts --lead=<id> --yes  # one sample first, then open it and check
   npx tsx scripts/republish-samples.ts --limit=500 --yes  # the rest
   ```

   Needs `wrangler` on the computer and the Cloudflare keys in `.env`. Or run it on the Cloud Run job:
   `MODE=republish-samples` (optional `LEAD_ID`, `REPUBLISH_LIMIT`, default 25). Each republish counts as one deploy
   of that sample (Cloudflare allows 500 a month per sample).

## If something's wrong

| You see | Do |
|---|---|
| No bar on a new sample | Check `PUBLIC_BASE_URL` on Cloud Run and that the job was redeployed; the build log says `sample_publish.prepare_failed` with the reason |
| Bar shows, but visits never arrive | `PUBLIC_BASE_URL` on Cloud Run points somewhere else than the app, or `SITE_BEACON_SECRET` differs between Vercel and Cloud Run (republish after fixing) |
| Your own visits counted | Open samples from the app (the links carry the preview mark) once per browser |
| Republish says "the sample has more than 400 files" | That sample is unusually big: rebuild it instead (Build, costs a Gemini call) |

## Views before we contact them

A view or "Yes, I want it" on a sample whose business has not been sent anything yet (no email, contact form, text or social message) is not recorded and sends no alert: only our team has the link at that point (1 Dec 2026, two false "looking at their sample" alerts came from our own phone right after Autopilot built the samples).
