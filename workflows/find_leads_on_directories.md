# Find leads on directories (Yelp, Angi, Booking.com)

Local businesses listed on Yelp (later Angi, Booking.com), found through Apify robots. They are ordinary leads: the
same checks (AI Lookup, website check, lead score), the same offers and the same outreach as a Google Maps search.
They bring businesses Google Maps misses. Decided 2 Dec 2026 after a paid test (10 HVAC companies in Knoxville, TN per
robot, $0.18 in all).

## Yelp

- Robot: `tri_angle~yelp-scraper` (96% of 25,000 runs succeeded in 30 days; the test's phones matched Google's).
  Rejected: `beatanalytics~yelp-business-scraper` (call-tracking numbers instead of the real ones),
  `rbbscrap~yelp-scraper` (made-up businesses, 19 Nov).
- Price: about $0.005 a business + $0.001 a run (`YELP_USD_PER_BUSINESS`, `YELP_RUN_USD` in `lib/pricing.ts`),
  plus the usual AI checks. Each run has a spending cap of 1.5× that (`robotCapUsd("yelp")`).
- How: Find leads → Local businesses → Search → Data provider → **Yelp**. A city is required ("Knoxville, TN").
  "Any" niche sends every trade in one run.
- Leads: `place_id` = `yelp:/biz/<slug>`, photos = the listing's photo, no email (AI Lookup / the site crawl finds it).
  A listing with no street is a service-area business. The search page notes what the robot found and charged.
- Code: `lib/services/yelp.ts` (+ test, fixture from the test run), `lib/pipeline/stage-1-scrape.ts` (scraper
  `yelp`), migration `086_directory_sources.sql` (must be run before the first Yelp search).

## Angi

- Robot: `igolaizola~angi-scraper` (97% of runs succeeded; real Knoxville plumbers with phone + street in the test).
  Rejected: `solidcode~angi-scraper` (no email, website or rating).
- Price: about $0.002 a pro (+5 extra asked: Angi's national "corporate accounts" are left out) + $0.001 a run.
- How: Find leads → Local businesses → Data provider → **Angi**. US only, a city with its state ("Knoxville, TN"), ONE
  trade: the niche is turned into Angi's trade (`lib/angi-trades.ts`: plumber → plumbing, HVAC → hvac…); Find leads
  says before Start when Angi has no such trade. The city becomes its first 5 ZIP codes (free Zippopotam.us lookup,
  `lib/services/zip-codes.ts`).
- Angi shows no website or email: the business's own site is looked for first (free domain guess, checked against the
  name); not found = no website (AI Lookup's website shows in the Google vs AI box for a Verify). Phones are
  formatted "(865) 213-5072"; a pro whose street is hidden ("Located In:") is a service-area business.
- Code: `lib/services/angi.ts` (+ test, fixture), stage 1 scraper `angi`.

## Booking.com

- Robot: `voyager~booking-scraper` (98% of 320,000 runs succeeded) with `extractAdditionalHotelData` (the email +
  phone each place publishes on Booking.com). About $0.01 a place; asked for 3x the limit.
- Only small independent places: `lib/booking-types.ts` isIndependent drops chains (by name, company or email domain:
  Marriott, Hilton… came back in the test with head-office emails) and management companies (a host with 5+ listings,
  e.g. Evolve). The niche is the property type (`bookingType`: "B&B" → Bed and breakfasts, "vacation rentals" →
  Holiday homes, "guest house", "hotel", "motel"…); Find leads says before Start when it can't tell. A city is needed
  ("Knoxville, TN" is sent as "Knoxville, Tennessee").
- Booking's 0–10 score is stored as stars (÷2). Its own website is looked for like Angi's (free domain guess).
- Offer: **Direct booking website** (`direct_booking`, the default for `place_id` "booking:…" via
  `defaultServiceFor`): their own booking page so guests book them without Booking's commission. Never claims numbers
  we don't know. Listed for any lead in Send email / Autopilot (GENERAL_OFFERS). No Voizo script yet: no AI calls on it.
- Code: `lib/services/booking.ts` (+ test, fixture), stage 1 scraper `booking`.

## Not a source

- Facebook search (`apify~facebook-search-scraper`): it ignored the city and returned personal profiles.
- Instagram search: runs fail a quarter of the time and profiles rarely say the city.

## Rules

- Never a paid run without the operator's OK; the estimate is shown before Start.
- A robot whose data can't be matched to real businesses is never used, however often its runs "succeed".
