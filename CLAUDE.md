# CLAUDE.md — Local Lead-Gen & Auto-Site Pipeline

> Source of truth for this project. Loaded into every Claude Code session.
> Keep concise. Update when reality drifts.

---

## Project Overview

End-to-end pipeline that turns a city + niche into paying website-hosting clients.
Scrape Google Maps for local businesses **without (or with a weak) website**, auto-generate a personalized demo site for each, deploy it to a unique subdomain, capture a screenshot of it, and run a **screenshot-first cold-email sequence** (plain text → screenshot → link → soft close, 4 days apart). Charge a setup fee + monthly hosting on close. **Brand: RateUp** (rateupdigital.com).

**Business purpose:** Recurring revenue from local SMBs. Generation cost ~$0.05/site; close price hundreds-to-thousands.

- **Stack:** TypeScript + Next.js 14 (App Router) + Tailwind CSS — single app for frontend, API, and pipeline
- **Pipeline runtime:** Node 20+ (CLI script `web/scripts/run-batch.ts`)
- **Database:** Supabase (Postgres) — free tier
- **Site templates:** Astro + Tailwind (static HTML output, separate folder per niche)
- **Hosting / CDN:** Cloudflare Pages (one project per generated site, unlimited free)
- **External services:** Apify *or* Google Places API *or* Outscraper (scraping — toggleable per batch), **Google Gemini API** (site copy, free-tier), Cloudflare Pages (hosting), **Ongage** (sends ALL outbound email, from the connected mailboxes' addresses) + **connected mailboxes** (GoDaddy cPanel on the Ongage subdomains since 16 Nov 2026: grace@rp.rateupdigital.com, ethan@rp.optiratessolutions.com, lily@rp.optiratesolutions.net — the From/Reply-To address, and the inbox replies are read from over IMAP; managed in the dashboard `email_accounts`. Titan is gone: the old lucas@/nathan@/sophia@rateupdigital.com mailboxes were removed and rateupdigital.com itself has no MX), email verification (ZeroBounce + Hunter), **Voizo** (AI voice-agent calls — the "AI call" campaign channel), Mobivate (SMS — built but dormant), Stripe (billing — later). **Instantly.ai is deprecated** (kept only so historical webhook data still type-checks).
- **Default scraper:** `apify` (Google Maps scraper; safety cap 300/query). A US "City, ST" search rejects leads whose address is in another state (`wrong_state`, lib/geo-check.ts isWrongState: "locksmith in Mobile, AL" returned mobile locksmiths in MA/NY/CT), like `wrong_country`. **"Any" niche** (New batch form, 16 Nov 2026): `batches.settings.niches` = every niche of the chosen category, `niche` = "Any <category>"; stage 1 runs one search per niche with the limit shared (Apify: one actor run via `searchStringsArray`), dedupes by place, skips the off-niche flag. Alternatives: `google_places` (cap 60) and `outscraper` (cap 500). **`warn`** (free, cap 500) is not Google Maps: US WARN Act closure/layoff notices from the WARN Feed (CC BY 4.0) — niche = `closures`|`closures_layoffs`, city = 2-letter state or `US`, `batches.settings` = `{window_days, min_employees}`. **`sec`** (free, cap 500) reads SEC EDGAR 8-K filings: Item 1.03 bankruptcy and Item 2.05 exit/disposal (facility closure) — niche = `bankruptcy`|`bankruptcy_closures`, city = state or `US`, window capped at 30 days, declared `SEC_USER_AGENT`. Both: see `workflows/run_liquidation_batch.md`. **`exhibitors`** (cents, cap 500): companies with a stand at conferences in Europe — niche = category (`igaming`, `gaming`, `technology`, `fintech`, `food`, `marketing`, `health`, `real_estate`, `any`), city = country code or `eu`, `batches.settings` = `{event_urls, year}`; shows found by OpenAI web search (or pasted links), exhibitors read from ExpoFP floor plans (`<event>.expofp.com/data/data.js`, public) or the exhibitors page via Gemini; bot-walled sites are skipped, never bypassed; leads carry `signal_type='exhibitor'` and the `booth_build` offer. See `workflows/run_exhibitor_batch.md`. **`trustpilot`** / **`tripadvisor`** (19 Nov 2026, part 1 of merging John's lead-gen tool): low-rated businesses on review sites via Apify robots (`scrapersdelight~trustpilot-business-leads-scraper` ~$0.18/1k; `clearpath~tripadvisor-scraper` ~$2/1k), `lib/services/apify-run.ts` runs each with a spending cap (`robotCapUsd`). Trustpilot: niche = Trustpilot category id, `country_code` = country, city optional; TripAdvisor: niche = `restaurants`|`hotels`|`attractions`, city required (sent as the name only). `batches.settings` = `{min_rating, max_rating, min_reviews}` (default 1–3.5★, 5). Leads carry `signal_type='review_site'` (`signal_meta` = platform, rating, review_count, profile_url), segment `reputation`, offer `reputation_mgmt` (OptiRate); a profile already on a lead from an earlier batch only refreshes its rating (`lib/pipeline/refound.ts`). Never built, not in the screenshot sequence, **AI calls blocked** (no Voizo reputation script); Send email defaults to an OptiRate mailbox. Yelp deferred: one robot blocked, `rbbscrap~yelp-scraper` returns fabricated data — never use. See `workflows/run_review_site_batch.md`.
- **Voice / phone calling:** the AI agent itself lives in the separate **Voizo** app. This app hands Voizo one number at a time through its Dial API (`lib/services/voizo.ts`) and owns the queue, retries and follow-up (`lib/pipeline/call-scheduler.ts`, workflow `workflows/call_leads_voizo.md`). The old `VAPI_*` / manual-call code paths stay inert.

---

## How the App Works

```
1. Operator picks niche + city + scraper, clicks "Run batch"
   ↓
2. POST /api/batches → batch row + cost estimate. Cloud Run job (or CLI) runs
   STAGE 1 ONLY: scrape → leads land at stage='scraped' for operator review.
   ↓
3. Operator clicks "Build" on a lead → stages 2→4 (+4b) on the Cloud Run job
   (filesystem + minutes — too long for a Vercel Route Handler):
     stage-2-enrich      → brand color, logo, website audit, email lookup
     stage-3-generate    → niche template (single-file HTML token-swap / Astro) + Gemini copy
     stage-4-deploy      → Cloudflare Pages → demo_url on <slug>.pages.dev
     stage-4b-screenshot → Playwright shot of the live demo → Supabase Storage (public)
   ↓
4. Operator "Enrolls" a built lead → the screenshot-first EMAIL SEQUENCE:
     Day 0  plain text (no image/link)   Day 4  + inline screenshot
     Day 8  + live link                  Day 12 soft "take it down?" close
   NO DEMO BUILT YET (12 Nov 2026): Send email still works from the preview — no_website/old_website leads get a
   2-step "want a free sample site?" version (day 0 + day 4, no screenshot/link, never claims a demo exists;
   sequence-templates NO_DEMO_COPY). Build mid-sequence → the next step switches to the 4-step version.
   Campaign launches still require a built demo (enrollRefusal allowNoDemo only on the preview route).
   Sent via connected SMTP mailboxes, verification-gated + warmup-capped. Driven by
   sequence-scheduler (Cloud Run MODE=sequence, Cloud Scheduler ~every 15 min).
   stage-6-sms (Mobivate one-time link) is the no-website/SMS path — built, dormant.
   AI CALL campaigns (channel 'call'): Activate → call-scheduler (Cloud Run MODE=call,
   ~every 15 min) dials members ONE AT A TIME via Voizo (100/day). goalReached → lead
   call_status='qualified' + Inbox needs_reply (human follows up); no / wrong number → never re-called.
   "SEND EMAIL" WINDOW (13 Nov 2026; Contact card, Next step banner, Leads-list row) = SimpleEmailModal → GET/POST
   /api/leads/:id/send-email → lib/email/{compose-context,send-simple}.ts. "What are you offering?" list (website,
   redesign, AI voice agent, AI booking, SEO, inventory, exhibition stand, write my own; lib/email/service-templates.ts,
   pure) fills a ready-made email; 1–3 follow-ups (a switch, ON with 2 by default since 1 Dec 2026; day 4/8/12,
   each with its own subject, empty = "Re: subject", same mailbox; need the email-sequence-tick scheduler running) are handed to the
   sequence tick via seq_copy_overrides + seq_max_step (migration 060), any lead type, no screenshot/translation.
   First email sent now; same kill switch / suppression / verification gate; recorded in email_messages +
   email_sent {manual:true}. "Send outreach" / "Enroll in sequence" buttons, SignalOfferCard, and the Rebuild /
   Improve / Hand over panels were REMOVED from the lead page (APIs kept). Bulk "Email selected" = classic preview.
   CALL WITH AI test number (13 Nov 2026): the preview's number is editable; a changed number is saved on the queue
   entry only (campaign_leads.call_phone, 060) and dialled instead of the lead's phone; all other gates apply.
   ONE-LEAD SHORTCUTS (Leads list "Reach out" column, 11 Nov 2026): Send email = the window above;
   Call with AI = POST /api/leads/:id/call (standing "Quick calls (AI) · <CC>" campaign, lib/calls/quick-call.ts);
   BOTH open a preview first (12 Nov 2026, components/outreach/): the email preview shows to/from/when + the exact
   first email (editable, saved as leads.seq_copy_overrides and sent as approved, never re-translated) + follow-ups;
   the call preview shows the number (no greeting name since 25 Nov 2026: the agents never say the person's name;
   call_name stays null). Per lead Voizo gets business / category / offer + `talkingPoints` (25 Nov 2026: the email
   for the call's offer, the one the lead got or the ready-made one, ≤500 chars of prose, background only, never read
   out; lib/calls/talking-points{,-load}.ts). The script itself is fixed on the Voizo campaign.
   RESEARCH BUSINESS (15 Nov 2026; replaced "Find contacts (AI)" + "AI profile" in the UI) = Contact card / Leads
   list → POST /api/leads/:id/ai-profile → lib/leads/ai-profile.ts: OpenAI web search (lib/services/openai-profile.ts,
   ~2–5¢) + free own-site scan in parallel (site email wins) → sourced summary + details; fills EMPTY contact fields
   only; saved in leads.ai_profile (061) + a lead_notes note. ResearchPanel (under the Contact card) shows each detail
   (lib/leads/research-review.ts, pure) with Verify / Remove → POST /ai-profile/decide (lib/leads/research-decide.ts):
   Verify email/phone = make it main, the old one moves to leads.other_emails / other_phones (062, never deleted;
   "Use this" swaps back); owner / contact page = save; else mark checked. Decisions live in ai_profile.decisions and
   carry over on re-run. /api/leads/:id/contacts + lib/leads/research-contact.ts stay (batch pipeline / API only).
   Rules: lib/leads/contact-readiness.ts.
   GOOGLE VS AI LOOKUP (20 Nov 2026): scraping runs AI Lookup on every qualified lead (same cost/cap as the old contact
   search); the panel shows a box where Google's website / phone / address disagree with AI's; Verify on the AI website
   makes it the lead's website (lib/leads/google-vs-ai.ts websiteVerifyPatch).
   AI Lookup asks "who can I email at this company for business?" (20 Nov 2026): regional office / parent company /
   named agency / organiser emails count, each labelled with who it reaches (ai_profile.email_notes); the show goes in
   as "Seen at"; no-reply dropped; owner = a person only; a social homepage or dead business.site is never the website.
   QA FOLLOW-UPS (23 Nov 2026, operator decisions): each AI email carries a scope (ai_profile.email_scope: own /
   head_office / agency; older results fall back to the label) and on a LOCAL business a head-office / franchisor /
   agency inbox never becomes the main email by itself (lib/leads/email-reach.ts; listed, Verify to use). AI Lookup
   now runs during scraping on closing businesses too (WARN / SEC; the notice goes in as "Public notice", 2¢ each in
   the estimate). AI Lookup refuses a second run on a lead within 2 minutes (429, nothing paid). Contact card: pencils
   for phone / website / contact page (lib/leads/contact-edit.ts; a new website clears the old site's check) and a
   warning when the email isn't on the website's domain (lib/leads/email-site.ts).
   AI WEBSITE CHECK (25 Nov 2026, migration 069, workflow check_websites_with_ai.md): during scraping OpenAI looks at a
   screenshot of each lead's homepage + what we measured → No / Old / Good website, score, reasons, how it looks, what
   to pitch and why, technical checks (leads.website_review; ~1¢, WEBSITE_AI_MAX_PER_BATCH, in the estimate). The
   verdict decides the pitch: John's manual Good / Old / No website dropdown (SegmentOverride) is REMOVED; the lead
   page's Website check box has "Check website again" (Cloud Run MODE=website-review). lib/leads/website-review.ts
   (pure), lib/services/website-review.ts, lib/leads/website-recheck{,-run}.ts. Leads + batch tables: the website
   badge shows the AI verdict + score with why / what to pitch on hover (lib/leads/website-verdicts.ts, LeadBadges).
   TEMPLATES + VOICE AGENTS (19 Nov 2026, migration 064): Outreach → Templates = saved email templates with {{placeholders}}
   and a full version history (every save = new version, restore, archive; lib/email/template-library.ts, pure
   template-render.ts). Send email lists Ready-made + Saved templates, "Save as template" (lead details → placeholders),
   "Regenerate" (Gemini rewrite, refused if it drops a link / uses spam words; lib/email/regenerate-copy.ts) and an
   "Include the demo website link" switch for website emails. Outreach → Voice agents = the Voizo scripts (built/tested
   in Voizo's Script Builder) by name + Voizo campaign id (not the script id) + Script Builder link (browser test call), one default; Call with AI picks one → campaign_leads.voizo_campaign_id
   → Voizo `campaignId`. Workflows: manage_email_templates.md, call_leads_voizo.md.
   RESULTS + WORDING TESTS (24 Nov 2026, migration 066): every Send email records which email it used in
   outreach_events.meta.email_used ({key: service:<offer>|saved:<id>, label, version, edited, test_id?, variant?};
   lib/email/email-used.ts). Templates page → Results = per email: sent / replies / reply rate / edited /
   unsubscribed / bounced (a response counts for the last email sent to the lead before it; lib/email/email-results.ts).
   Wording test (table email_tests) = version A (ready-made or saved) vs B (saved) for one offer: Send email fills
   whichever has fewer sends; the operator ends it with Keep A / Keep B (no automatic winner; a kept saved template
   becomes that offer's starting email). lib/email/{wording-test,email-tests}.ts, /api/email-results, /api/email-tests.
   EMAIL THIS BATCH (24 Nov 2026, migration 067, workflow email_a_batch.md): finished batch page → preview (who /
   skipped why / the email per offer + a sample) → Start sending = an email campaign (call_campaigns email_mode
   'offers', daily_limit, follow_ups, include_eu, email_choice) + per lead a written plan (seq_copy_overrides + seq_max_step,
   the Send-email plan format; step 1 carries campaign_id, daily_limit, used). The tick sends step 1 too: checks a
   never-checked address first, holds a campaign's first emails over its daily limit (24 h), labels meta.email_used /
   campaign_id. Defaults: 10 a day, Mon–Fri 9–17 batch country time, 2 follow-ups (1 Dec 2026), EU/EEA/UK out, head-office emails out.
   OPENING FACT + FOLLOW-UPS ON (1 Dec 2026, from the competitor review in video_demo/): New website / Website redesign /
   AI booking ready-made first emails open with one MEASURED fact (Google reviews ≥5, or the website check's first
   problem: no phone layout, not https, >6 s load, newest year 3+ back, no booking on the homepage; never the AI's
   opinion, never a check >90 days old; lib/email/opening-fact.ts, TemplateLead.opening). Send email shows it with a
   switch; batch email / Autopilot / auto contact forms use it too (emailFor). DEFAULT_FOLLOW_UPS = 2 everywhere
   (Send email, batch email, auto-email, Autopilot DEFAULT_SETTINGS).
   "THEY SAID YES" ALERT + NEEDS YOU (1 Dec 2026, workflows alert_the_team.md / work_the_needs_you_list.md): an
   Interested / Question reply (reply-ai-run), an AI call ending interested (call-scheduler applyRoute) or a sample-site
   claim / view → notifyTeam (lib/alerts/notify.ts): Telegram (TELEGRAM_BOT_TOKEN / _CHAT_ID) + team email
   (TEAM_ALERT_EMAIL, sendEmailOngage directly: never Test-mode redirected, never an outreach email), once per event
   (outreach_events team_alert, meta.key; views once a day per lead). Red strip on every page (YesWaitingBanner:
   alerted leads still inbox needs_reply). /today "Needs you" (lib/today/*): said yes, sample opens (72 h), interested
   calls, Autopilot holds, CAPTCHA forms, follow-ups due, paused mailboxes. Reply drafts ask for a day/time
   (BOOKING_URL empty; set = offer that link). Wording test version B may be the ready-made "ask first" email
   (key service:<offer>:ask, New website / Website redesign with a built sample; readServiceKey / serviceKeyLabel).
   EMAIL FOOTER (1 Dec 2026, CAN-SPAM): sendFromAccount appends lib/email/footer.ts withFooter: MAIL_POSTAL_ADDRESS
   (empty until the operator gives it) + 'Not interested? Reply "no"…' (no unsubscribe link), once; skipped on Inbox
   answers (inReplyTo) and when the email already has a reply-"no" line. A reply that only says no ("No", "No thanks",
   "Nope", "Not interested", + a name / phone signature) is an opt-out (auto-reply-detector isBareNo).
   REVIEW FIXES (1 Dec 2026): Test mode sample clicks are kept as sample_viewed_test / sample_claimed_test (never touch
   the lead; alert key ":test"); the banner uses each lead's latest alert and drops it once we emailed after it
   (pickWaiting); no compare page / opening fact from a check whose verdict is no_website; no bar unless
   PUBLIC_BASE_URL is public https; ask-first emails never get the released P.S. link (releasedEmailBody); Send email
   starts with 0 follow-ups while the lead already has some running (startingFollowUps).
   MESSAGE ON FACEBOOK / INSTAGRAM (1 Dec 2026, workflow message_on_social.md): a lead with no usable email and no own
   website / contact page but a known FB/IG page (web address, contact page, AI Lookup socials, sources) gets the
   copy-and-open helper under the Contact card + a Reach out button on the Leads list: the offer's ready-made email as
   plain text, Open their page, Mark as sent (POST /api/leads/:id/dm). Never automated. lib/leads/social-handoff{,-load}.ts.
   CALL BACK BRIEF (1 Dec 2026, workflow review_call_recordings.md): an interested AI call → one OpenAI call
   (OPENAI_CALL_BRIEF_MODEL, ~1¢, CALL_BRIEF_MAX_PER_RUN 10) → call_attempts.meta.brief {quote (word for word or null),
   questions, 3 openers}; written before the team alert (summary = the quote). Lead page "Call back brief" box ("Write
   the brief", 2-min cooldown, fetches a missing transcript from Voizo) + Call logs viewer + Needs you ring-back lines.
   lib/calls/call-brief{,-run}.ts.
   SAMPLE SITES (1 Dec 2026, workflow track_sample_sites.md, no migration): every sample gets a bottom bar at deploy
   (lib/pipeline/sample-publish.ts, lib/sample-site/bar.ts): "Yes, I want it" → POST /api/sites/claim (outreach_events
   sample_claimed, inbox needs_reply, notifyTeam) + "Reply by email" (seq_sender_email / first mailbox), no price, only
   on *.pages.dev, never after Improve / handover. Real visits → POST /api/sites/visit (sample_viewed + notifyTeam; 10 s
   or scroll after input; never webdriver / frames / #rateup-preview browsers / opted-out / before the lead was sent anything (only we have the link then); 1 per lead per 10 min; HMAC
   token SITE_BEACON_SECRET). Leads with a website check under 90 days get <slug>.pages.dev/compare (their site beside
   ours + measured problems only; website_review.compare_url), linked by the redesign follow-up. Existing samples:
   scripts/republish-samples.ts or MODE=republish-samples (copy the live site + redeploy, no Gemini).
   LEAD LABELS (1 Dec 2026, from the competitor review): under each lead's name in Leads and on a search's lead table,
   a "what happens next" chip (lead-tags.ts nextStep: Opted out / Not interested / Won / Lost / Meeting booked /
   Interested: answer them / Asked a question / Replied: answer them / Interested on the call: call back / Not now /
   Follow-up due / Follow-up 3 Dec / Emailed 28 Nov / Form sent / Called / Not contacted; from stage, replies,
   sequence + CRM follow-up dates, outreach marks), a reach chip (Email ready / Email not checked / Contact form / Phone only / Facebook only / No way to reach), a gap
   chip when the website badge doesn't already say it (No online booking / Low rating 10+ reviews under 4.0★ /
   Closing down / Exhibitor) and one "why" line ("No website · 52 reviews at 4.8★", "<website check's first finding> ·
   31 reviews at 4.5★"). Pure lib/leads/lead-tags.ts, components/leads/LeadTags.tsx; the verdict query
   (lib/leads/website-verdicts.ts) also reads checks.has_booking and reasons[0]. Nothing paid; nothing claimed that
   wasn't measured (an unchecked website gets no gap).
   RAMONA'S REVIEW, PART 1 (4 Dec 2026): lead page top = identity card (+ "N leads in this niche so far" beside "no
   dedicated design") then Website check | Lead score side by side, full width; the right column (Build box) hides
   when empty. The score names its offer ("How likely they are to reply and buy AI voice agent"). Build asks first when
   the website check says good_website or score >= 75. AI calls to Australia are blocked (contact-readiness
   CALL_REVIEW_COUNTRIES 'au', callBlock + call-scheduler gate) until the calling rules are checked; AU emails go out.
   BUSINESS NAME (4 Dec 2026, operator): lib/business-name.ts displayName drops the Google keyword tail after "|"
   ("Clearly Dirty | Window Cleaning Brisbane" → "Clearly Dirty"; dashes are kept). Used in every email (service +
   sequence + saved templates, greeting), the AI call's business name, sample sites (name + AI copy; the pages.dev
   address is unchanged) and the compare page; screens show the short name with the full Google name small under it
   (lead page, Leads list) or on hover (a search's table). leads.business_name keeps the full name.
   ACCOUNTS + SIGN-IN (3 Dec 2026, operator, workflow manage_accounts.md): Supabase Auth email + password; /login,
   profile menu (name, Profile, Sign out), /profile (own name / email / password, current password required). Signed
   cookie lg_session (lib/auth/session.ts, HMAC, 14 days; AUTH_SECRET or derived from the service key). middleware.ts
   locks the dashboard + API only when Vercel env AUTH_REQUIRED=on (OFF until every team member has an account);
   lib/auth/public-paths.ts keeps sign-in, sample-site calls, forms, provider webhooks and /api/health open. Accounts:
   scripts/add-user.ts (password from NEW_USER_PASSWORD or --generate, never in a file). First: Ramona (test@leadgen.com).
   YELP SOURCE (2 Dec 2026, migration 086, workflow find_leads_on_directories.md): Find leads → Data provider → Yelp
   (scraper 'yelp', Apify tri_angle~yelp-scraper, ~$5/1,000 + the usual AI checks, city required, spending cap
   robotCapUsd). Yelp leads are ordinary leads (no signal): same checks, offers and outreach as Google Maps; place_id
   'yelp:/biz/<slug>' (never sent to Google). ANGI (same day): Data provider → Angi (scraper 'angi', igolaizola~angi-scraper,
   ~$2/1,000, US, one trade: lib/angi-trades.ts angiTrade; city → 5 ZIPs via lib/services/zip-codes.ts; corporate
   accounts dropped; own site found by free domain guess). BOOKING.COM (same day): Data provider → Booking.com (scraper
   'booking', voyager~booking-scraper with the places' published email/phone, ~$0.01 a place, 3x asked; niche = property
   type via lib/booking-types.ts bookingType; chains + management companies dropped by isIndependent). New offer
   `direct_booking` ("Direct booking website": their own booking page, no Booking.com fee) = the default for
   place_id 'booking:…' (service-templates defaultServiceFor, used by Send email, batch email, the Leads list).
   Facebook / Instagram search are not sources (test: ignored the city / unreliable).
   SAMPLE-SITE PICTURES (2 Dec 2026, operator: "some of the images don't fit"): lib/services/photo-selector.ts measures
   every picture (≤12, free; lib/sample-site/image-dims.ts) and ONE Gemini call (judgeSitePhotos) labels each (work / team /
   van / shop / logo / sign / "Now hiring" graphic / award / screenshot) + checks the logo is the business's own.
   lib/sample-site/photo-pick.ts (pure): only real photos go on the site, the top picture must be wide + ≥1000 px (none =
   the slot is left out, leads.hero_photo_url 'none'), no tiny pictures / banner strips, no repeats (gallery skips the top
   picture). A logo that isn't theirs (a brand they sell) → leads.logo_url cleared, name shown as text. Logos are never
   cropped into a square. Dry run: scripts/try-photo-picker.ts. Rebuild with ?refresh-photos=1 to re-pick.
   BATCHES → "LEAD FINDER" (1 Dec 2026, operator): the menu item and page are "Lead Finder" and one run is "a search"
   in every word people read (nav, pages, buttons, messages, the assistant). URLs (/batches), tables (batches,
   batch_id), code names and MODE=batch are unchanged. Outreach "Campaigns" keeps its name.
   TEST LABEL + CLEAN START (1 Dec 2026, migration 085, workflow use_test_mode.md): before going live every old batch,
   lead, campaign and mission (all test data) was deleted after a full backup (operator: "clean everything");
   clients, templates, mailboxes and settings were kept. batches.is_test / leads.is_test: the database labels a new
   batch with Test mode's state, a lead with its batch's label, and switching a batch (the Test switch on its page,
   POST /api/batches/:id/test, lib/test-data.ts setBatchTest) switches its leads. Test rows stay in Batches / Leads
   with a "Test" tag and are left out of every number: Today, Analytics (kpis-load, cost per reply), Revenue, Status,
   CRM (realOnly / realEvents). Without 085 nothing is labelled and numbers count everything.
   EMERGENCY STOP + WATCHDOG + BELL (1 Dec 2026, workflow stop_outreach.md, no migration): the Stop is a plain icon in
   Lead Finder's toolbar (operator: not in the top bar, not a red button), greyed out while nothing is set to go out
   (lib/outreach-activity.ts: email series, campaign members, Autopilot sending, auto-email searches, Daily searches;
   a read error = not greyed); while stopped it is Resume
   (components/EmergencyStop{,Status}.tsx, POST /api/outreach-stop) sets app_settings 'outreach_stop'; every send point
   reads it (lib/outreach-stop.ts: sendFromAccount, sendOutreachEmail [held], voizo placeCall, call tick + quick-call,
   contact-form request AND right before the Send click, send-simple, Autopilot runner, auto forms, sequence tick, SMS,
   Inbox / test-send routes); unreadable = stopped (fail closed); the older EMAIL_SENDING_PAUSED_UNTIL still works
   (outreachPaused). Red strip on every page while on. Watchdog (lib/watchdog/{rules,ai-review,run}.ts, before the
   sequence / automation / call ticks, ≤ every 10 min, state in app_settings 'outreach_watchdog'): fixed rules (leftover
   template text, same lead emailed twice in 12 h or after opt-out, bounce storm, 2 complaints, failing sends, volume,
   repeat calls, duplicate forms) + OpenAI reads ≤ WATCHDOG_AI_MAX_PER_RUN new messages (OPENAI_WATCHDOG_MODEL, ~1¢);
   an AI finding stops only when its quote is really in the message (else a warning). A stop finding presses the stop
   (by "watchdog"); in Test mode it only reports; after Resume it looks only at what went out since. The bell
   (components/NotificationsBell.tsx, GET /api/notifications, lib/notifications/*) lists team alerts, stops / resumes,
   watchdog findings, paused mailboxes and set-up missing (postal address), all derived, "seen" per browser.
   MINIMAL BATCHES + FIND LEADS SCREENS (1 Dec 2026, operator: "too many text… I want a minimal design"): Batches =
   title, count, icons beside Find leads (components/batches/BatchesToolbar.tsx: search, filters, sort, Daily batches
   + stopped missions in a right-hand SidePanel), the table. "Describe it" = the ✨ joined to Find leads (side panel,
   gap buttons under "Ready-made missions"). Find leads (NewBatchModal) = four screens, Source → Search → AI & next
   step → Start (lib/find-leads/steps.ts, pure), sliding animations (globals.css fl-*, `backwards` fill only); a click
   outside / Esc asks "Close Find leads?" once anything was picked, typed or read (wouldLoseWork); X / Cancel close.
   LEAD PAGE CALL (1 Dec 2026, operator): the Contact card's "Test voice agent" (browser test) is replaced by a real
   "Call with AI" (CallPreviewModal: number + agent first, nothing dialled before Queue; greyed with the reason when
   callBlock says no, e.g. EU / GDPR). Since 4 Dec 2026 (Meny) "Test voice agent" (VoiceTestModal, browser call,
   nothing dialled, no country rule) is back beside it.
   EMAILS CHECKED BY THEMSELVES (1 Dec 2026, operator: "check the emails, no need to do it manually"): at the end of
   every search (and of a resumed one) lib/verify/free-check.ts checks each new email with the FREE steps only
   (syntax, junk / typo / no-reply filters, domain takes mail) → "likely" (sendable) or "invalid"; never Hunter /
   ZeroBounce / MillionVerifier (those stay on the Verify emails button). scripts/check-lead-emails.ts does the same
   for leads already saved (run once on 1 Dec: 45 checked, 42 OK, 3 bad).
   TOP MENU (1 Dec 2026, operator: "put the sidebar navigation to top nav so the progress can take the sidebar"): the
   main menu is in the top bar (components/TopNav.tsx: Overview / Pipeline / Outreach dropdowns with one line per page,
   Clients a plain link), then the bell, the settings gear (SettingsMenu: Test mode switch, Test list, help) and the
   profile icon (ProfileMenu: John · RateUp · Test mode/Live; Profile / Sign in / Sign up "soon": there is no login
   yet; since 3 Dec 2026 real accounts: Profile / Sign out). The left side shows only "Running now" (components/running/RunningShell.tsx) while something works, else the
   page is full width. SideNav.tsx is gone; the phone menu (MobileNav) still lists the pages. The tour points at
   data-tour "nav-pipeline" / "nav-outreach".
   RUNNING NOW (was SIDEBAR; 1 Dec 2026, workflow watch_running_work.md): sidebar sections were an accordion, ONE open at a
   time (the current page's; a pick lasts until you move; tour = all open; lib/running/running.ts foldedGroups, the
   phone menu too); the gear by the user's name is Settings (components/SettingsMenu.tsx, carries
   data-tour="resources"): the Test mode switch (TestModeBanner placement "nav"), Test list (out of the sidebar, page
   still at /test-list), User manual / API docs / Support / Take the tour; "Test mode" / "Live" shows as a word under
   the user's name (placement "word"); the phone menu has the same at its bottom; ConfirmModal is drawn at the top of
   the page (portal), so it works from inside a menu; the top-bar weekly cost
   chip is gone (operator: "not SaaS for now"). On every
   page "Running now" (components/running/RunningPanel.tsx) lists batches / Autopilot missions + (4 Dec 2026, Meny) one-lead jobs (website builds, contact forms, website re-checks; lib/running taskItems; also on the Today card, which says "Nothing pending" only when nothing works) at work (steps, live
   line, clock), paused or plan ready (≤1 day), or finished in the last 10 min. A minimize button folds it to a thin strip (spinner + count; remembered per browser, RunningShell). GET /api/running (read only) →
   lib/running/running{,-load}.ts (pure: runningItems, foldedGroups); 4 s / 20 s polls, pokeRunning on start.
   ONE FIND-LEADS PLACE (1 Dec 2026, spec docs/superpowers/specs/2026-12-01-batches-autopilot-merge-design.md): Autopilot
   left the sidebar and lives in Batches. Find leads (NewBatchModal) = three AI checks in one row (manual all ticked,
   Autopilot none unless the gap needs the website check), source "My own list" (draft list mission), and "Then: I'll
   work them myself / Autopilot works them" (Budget, EU / UK → POST /api/brain/jobs {form, settings} = createFormJob,
   or PATCH {action: form} over a Describe draft = startDraftWithForm; closing cancels the draft, cancel_draft).
   "Describe it instead" (components/batches/DescribeBox.tsx) = createJob then the form prefilled (merge.ts
   prefillFromAsk); work_batch → /batches/<id>?handover=1. Batches list: Mode column + filter (via brain_jobs.batch_id,
   one batch → many missions; lib/brain/batch-missions.ts), Autopilot rows show missionStage as Status, a fold for
   missions with no batch. Batch page: AutopilotTab (JobView unchanged) + "Let Autopilot work this batch"
   (HandOverButton → POST /api/batches/:id/autopilot = createBatchJob, merge.ts handOverRefusal). /brain redirects
   (brainRedirect). GET /api/brain/prices feeds the form's estimate. Engine unchanged.
   Review fixes: a list draft never runs as a search (startDraftWithForm refuses a form over work_list); the form
   cancels every draft it knows on any exit; cancelled drafts / refused hand-overs let go of their batch (batch_id null)
   and missions cancelled with $0 spent never mark a batch Autopilot; the fold lists failed, cancelled-after-spending
   and setups stuck > 1 day (batch-missions.ts isStranded); hand-over reads the batch by id (batchById).
   AUTOPILOT SAMPLES + GAPS (1 Dec 2026, migration 084, workflow run_brain_job.md): Approve holds New website / Website
   redesign leads with email or form (brain_job_leads.sample_state waiting→building→built|failed|skipped), builds their
   sample site on Cloud Run (MODE=brain STEP=samples + 2 per automation tick, lib/brain/samples{,-run}.ts), then sends
   with the link (addToBatchEmail); failed = HELD (sample_note) until Try again / Send without a sample, listed on Needs
   you. Gap missions (lib/brain/gaps.ts, settings.gap): No website + good reviews (10+ at 4.0★), Old website + busy
   (20+), Good website + no booking, Low rating (<4.0★, 10+); website gaps lock the AI website check. Plan rows: reason
   labels + steps strip (view.ts). /brain?job=<id> opens a mission. Without 084 Autopilot sends as before.
   lib/campaigns/batch-email{,-plan}.ts, /api/batches/:id/email.
   LEAD SCORE (27 Nov 2026, migration 076, workflow score_leads.md): during scraping, after AI Lookup and the website
   check, OpenAI scores each lead AI Lookup ran on 0–100 (how likely to reply AND buy the offer we'd pitch; Hot 70+ /
   Warm 40–69 / Cold) with 2–3 reasons + what's holding it back, from facts only (never the email / phone itself;
   lib/leads/lead-score.ts pure, lead-score-run.ts; ~0.5¢, LEAD_SCORE_MAX_PER_BATCH, in the estimate). Leads list Score
   column (sortable), batch table, lead page Lead score box + Score again (2-min cooldown); Score this batch on older
   batches (Cloud Run MODE=lead-score, cost shown first). Ordering only: the Brain and batch email work high scores
   first; the score never skips or contacts a lead. Since 29 Nov 2026 (Meny's demo feedback, spec
   docs/superpowers/specs/2026-11-29-brain-meny-feedback-design.md): no score until the AI website check has a verdict
   (`scoreReady`; a failed check is retried once in scraping; lists say "Waiting for the website check"; Score again 409;
   earlier scores hidden, `fetchLeadScores` returns `score: null, waiting`); reasons never guess (call volume etc.).
   The Brain asks only budget (+EU/UK) before Start (cost line next to Start); channels / per day / follow-ups are chosen
   on the plan ("How to contact them", `switchChannel`) and sent with Approve (`approveBody.settings`, clamped by
   allowedMoves). Test mode caps each test inbox at `TEST_INBOX_DAILY_CAP` (5) emails / 24 h (`testInbox`: another
   inbox under the cap, else automatic sends wait / hand sends refused).
   SEND NOW + TEST VISIBILITY (29 Nov 2026, spec docs/superpowers/specs/2026-11-29-send-now-and-test-visibility-design.md):
   "Send now" on a running Brain job (`{action: send_now}`, lib/brain/send-now{,-run}.ts) and a running batch email
   (`POST /api/campaigns/:id/send-now`) releases first emails (+ Brain contact forms; + AI calls in Test mode only) now,
   ignoring business hours (`ignore_window` on the first email's plan, `settings.sendNowAt`), and starts the email /
   automation ticks at once. Test list page "Sent in Test mode" (lib/test-mode-activity{,-load}.ts).
   Least-used mailbox first for batch / Brain emails and Send email (lib/email/mailbox-pick.ts, mailbox-usage.ts).
   AI text always English (reply drafts follow their language). Our own calling hours for live AI calls: Mon–Fri
   CALL_START_HOUR–CALL_END_HOUR (9–17) in the lead's local time (lib/calls/lead-hours.ts); Voizo dials shadow calls 24/7.
   ONE SLOW BUSINESS (1 Dec 2026): each lead's checks in a search get 5 minutes (stage-1 withinTime /
   LEAD_ENRICH_TIMEOUT_MS); past that the search moves on and the lead stays "found, not checked" (a hung website had
   held a whole search until Cloud Run's 30-minute limit). Outscraper is hidden from Find leads and the Lead Finder filter.
   RESULTS FILL IN + DEAD LINKS (27 Nov 2026, from the Explee walkthrough, migration 080): each lead is saved as soon
   as it's checked and the batch page reloads its table every ~10 s while running; the Brain plan saves its decisions
   every 5 leads and shows them (read-only) while judging. During scraping one free request checks the contact page
   opens (leads.link_checks; lib/leads/link-check.ts rules, lib/services/link-check.ts): only 404 / 410 / no such
   address = dead, a block or timeout = unknown; social pages are never fetched (they block automated checks). The
   Contact card shows a note under a link that doesn't open, or that a social page can't be checked.
   LIVE PROGRESS (27 Nov 2026, migration 079, from the Explee walkthrough): a running batch and a working Brain job show a
   step list with ticks and one live line ("checking websites and researching contacts… 12 of 42 (Joe's Plumbing)",
   "judging Joe's Plumbing… 5 of 30"). The worker saves batches.progress / brain_jobs.progress at most every 2 s
   (lib/progress.ts ProgressWriter, RunControl.report in stage 1, buildPlan); components/ProgressSteps.tsx on the batch
   page (BatchProgressPoller) and the Brain page (GET /api/brain/jobs/:id `progress`). Missing 079 = the old one-liner.
   AI REPLY HANDLING (27 Nov 2026, migration 078, workflow handle_replies_with_ai.md): the inbox reader marks each human
   reply ai_state 'pending'; the inbox tick (Cloud Run MODE=inbox, runInboxSync({draft:true}); the manual Sync doesn't
   draft) asks OpenAI (OPENAI_REPLY_MODEL, ~1¢, REPLY_AI_MAX_PER_RUN 30, 8 min, 3 tries) for one label (interested /
   question / not_now / wrong_person / not_interested / stop / other), a summary and a DRAFT a person sends from the
   Inbox (pre-filled reply box, Redraft = POST /api/leads/:id/reply-draft). The AI never sends. Facts allowed = the
   offer's ready-made email + our last email. stop = the unsubscribe path; not_now = follow-up +30 d; the Brain stops on
   not_interested and waits ≤1 h for a label before a win. Inbox: label chips, Interested / Question first, filter.
   A "remove me" the reader catches by itself is labelled the same as an AI stop (keywordOptOut: Asked to stop, closed,
   follow-up dropped), and a reply read after an opt-out never relabels the lead. lib/email/reply-ai{,-run}.ts.
   MAILBOX AUTO-PAUSE (27 Nov 2026, migration 077, workflow watch_mailbox_health.md): the automation tick's first part
   checks each active mailbox's last 7 days (or since its last Resume): 2+ spam complaints, or 20+ sends with 5%+ and
   2+ hard bounces → status 'paused', paused_by 'auto', paused_reason. Stays paused until the operator presses Resume
   (Email accounts; Pause too). A bounce / complaint belongs to the mailbox that sent the lead's last email before it.
   Paused: pinned follow-ups wait (sendOutreachEmail holds, no more fake no-op sends), replies are still read
   (inbox-sync reads paused mailboxes), warning strip on every page; Send email lists a paused mailbox greyed out
   "(paused)" and never starts on it (GET /api/email-accounts?paused=1, lib/email/mailbox-pick.ts). lib/email/mailbox-health{,-run}.ts,
   mailbox-control.ts.
   COST PER REPLY (27 Nov 2026, workflow read_cost_per_reply.md): /analytics section, per niche / city / offer over
   30 / 90 days / all (by batch date): leads found, contacted, emails, replies, reply rate, interested calls, spend
   (batch estimate shared over its leads + contact form costs) and cost per reply. Activity while Test mode was on is
   left out (app_settings.test_mode.history, kept by setTestMode). lib/analytics/cost-per-reply{,-load}.ts.
   BRAIN FILES + VOICE (27 Nov 2026, migration 081, spec docs/superpowers/specs/2026-11-27-brain-composer-design.md): the
   Brain's box is a chat-style composer (components/brain/Composer.tsx): + / drag & drop files (≤5, 4 MB), mic = useSpeech
   (the browser's language, no switch); the jobs sit folded under it as "Logs" (now the Library; since 30 Nov 2026 it
   lists every job, stopped and cancelled ones too). A list (.csv/.xlsx, ≤1,000 rows; lib/brain/attachments.ts rowsFromTable, read-files.ts) → intent work_list:
   known / opted-out rows skipped, rows held in brain_jobs.import_rows (never sent to the browser: forBrowser) until
   Start → a batch with scraper 'import' (leads inserted at scraped, resume_from enrich, every row checked, 4 h job,
   ~3.5¢/row). A brief (.pdf/.docx/.txt/.md/image; PDF + image read once by OpenAI readBriefFile) → brain_jobs.brief,
   given to the judge as data ("OPERATOR'S BRIEF"). brain_jobs.attachments → "Using: …" on the job.
   AUTOPILOT REDESIGN (30 Nov 2026, migration 082, spec docs/superpowers/specs/2026-11-30-autopilot-redesign-design.md):
   the Brain page is called **Autopilot** everywhere people read it (URL `/brain`, `lib/brain/`, tables unchanged).
   One step on screen: Describe → Set up → Find & check → Review → Running (components/brain/{Stepper,SetupCard,
   Library,EmailWindow}.tsx; the message box folds to "+ New mission", the jobs list is the Library drawer). Setup
   (lib/brain/setup.ts, pure): leads ↔ budget follow each other, budget never under the estimate, three AI checks
   OFF unless ticked (website check / AI Lookup / AI analysis = score; `batches.settings.ai_checks` → batchAiCap /
   batchSiteCap / batchScoreCap return 0 for a check that is off; a batch without it runs as before). The search line
   counts what Apify has found (free dataset read) and a clock runs. Plan: Select all, no "how many a day" boxes
   (the job's own 10 / 10 / 5), Offer box = Send email's list (recommended, the other GENERAL offers a person may
   pick: rules.ts operatorOffers, saved templates = no AI call), Email column = that lead's exact email, editable,
   sent as approved and used by its contact form (lib/brain/compose{,-load}.ts, `brain_job_leads.email`,
   startBatchEmail `overrides`), "AI analysis" column. TEST MODE SWITCH: the blue strip is now a small chip with a
   switch + (i) on every page (components/TestModeChip.tsx, `POST /api/test-mode {action: set, on}`), a confirm
   window before either direction (operator decision). Second pass the same day: Check all / Uncheck all on the AI
   checks, the AI analysis and the Approve summary in windows (components/brain/AnalysisWindow.tsx, view.ts
   approveSummary), no per-row "Test →" mark. AI WEBSITE CHECK FIX: it opens the site DIRECTLY now; the proxy is
   only a second try for a site that couldn't be reached at all (lib/leads/website-review.ts retryThroughProxy);
   through the proxy only, every check had failed for days (no verdict → no score). The score is told the website
   situation in plain words (lead-score.ts websiteLine / SITUATION). Next: Autopilot builds a sample website at
   Approve for "New website" and "Website redesign" leads; a failed build holds the lead (operator decisions).
   THE BRAIN (26 Nov 2026, migration 074, workflow run_brain_job.md, spec docs/superpowers/specs/2026-11-26-brain-jobs-design.md):
   `/brain` = give a job in plain words ("get me 100 plumbers in Texas and work them" → a new Apify search, ≤300; or
   "work the Austin dentists batch") → OpenAI reads it (lib/services/openai-brain.ts, OPENAI_BRAIN_MODEL) → questions as
   choices (budget, channels email/form/call, per day 10/10/5, follow-ups, EU/UK) → search (a batch tagged
   batches.brain_job_id, never auto-emailed) → the AI judges each lead ONLY among the offers/channels the code allows
   (lib/brain/rules.ts allowedMoves / validateDecision; anything else → the standard rule; ~1¢ a lead) → ONE plan to
   approve (brain_job_leads; a call only for a ticked ☎) → approve = startBatchEmail({only}) + each lead's day 0 / call
   day (+2) → the automation tick part `brainJobs` (lib/brain/runner.ts) sends due contact forms
   (contact_form_runs.source 'brain') and queues due calls (queueQuickCall with the offer's Voizo script), stops on
   reply / unsubscribe / not interested, pauses at the job's budget, marks done. Pause / Resume / Cancel / Raise budget
   (lib/brain/control.ts); since 27 Nov 2026 also while it searches (pauses / cancels its batch) or judges (plan.ts
   stops before the next AI call; Resume reuses saved AI answers, never paid twice; view.ts earlyControl). Pure rules + tests: lib/brain/{rules,command,judge,schedule,due,view}.ts. Emails need no new
   scheduler; forms + calls need "automation-tick" (operator's word). Project 2 = AI reply handling below (drafts only).
   AUTOMATION (24 Nov 2026, migration 068, workflow run_automation.md): Cloud Run MODE=automation, Cloud Scheduler
   "automation-tick" every 15 min (lib/automation/tick.ts): (1) a batch made with settings.auto_email (New batch form,
   OFF by default while QA tests; always for scheduled batches) starts its batch email 24 h after it finishes (batches.auto_email_* state;
   Cancel on the batch page); (2) batch emails with contact_forms send the offer through the own-site contact form of
   leads with NO email: 10 a day in all (contact_form_runs.source='auto'), 2 per run, campaign hours, each lead once,
   CAPTCHA never solved; (3) Daily batches (table batch_schedules, Batches page): one 100-lead Apify batch each weekday
   from 06:00 NY, $40/month cap on the search + AI Lookup estimate. CAPTCHA hand-off: blocked form → copy message +
   open page + "I sent it myself" (contact-form action 'manual', markSentByHand). Rules: lib/automation/rules.ts.
   CALLS MOVE THE STAGE (15 Nov 2026): answered call → outreached, interested → replied (stageAfterCall in
   lib/calls/route-result.ts; never backwards). A human email reply → replied too (stageAfterReply in
   lib/crm/board.ts, applied by lib/pipeline/inbox-sync.ts, 16 Nov 2026). CRM board hides "Not contacted" unless /crm?all=1.
   CONTACT FORM (20 Nov 2026, migration 065, workflow send_contact_form.md): Contact card → "Contact page" (one button since 24 Nov 2026, merged with the page link; lead has a
   website or contact page) → Cloud Run MODE=contact-form STEP=look screenshots their form (free, own site only, a 24 h
   look is reused) → operator writes the message with the Send email offers/templates (shared useEmailCompose +
   ComposeFields) → STEP=send: OpenAI computer-use (OPENAI_FORM_MODEL, default gpt-6.1-sol) fills it with the mailbox's
   name + address and clicks Send ONCE (lib/services/contact-form-browser.ts; non-GET blocked while filling, never a
   CAPTCHA, never invented data) → before/after screenshots. contact_form_runs keeps each attempt; sent → event
   contact_form_sent + stage outreached. Kill switch + suppression apply, no country block. A send stuck 10+ min =
   "unknown" (check their page), never retried automatically. lib/contact-form/{rules,runs,request}.ts.
   TRAIN A VOICE AGENT (23 Nov 2026, workflow train_voice_agent.md): Test voice agent → "Train this agent", or
   Voice agents → "Train an agent" = TrainAgentModal: one box, typed or spoken (useSpeech, EN/Hebrew) → POST
   /api/voice-training {ask} → Voizo POST /api/v1/scripts/:campaignId/train PROPOSES wording changes (now → new) →
   "Save change" = …/train/:proposalId/apply (live next call) → Undo = …/changes/:id/undo. Wording of existing lines
   only; the script + history live in Voizo (nothing stored here); Voizo enforces tokens / shared-line rules.
   lib/calls/train-agent{,-view}.ts. Live in Voizo since 23 Nov 2026 (all eight offers `trainable`). The standing
   answers (who's calling, not interested, do-not-call, scam) are ONE set shared by all eight offers: changing one
   changes all, Voizo's reply says "Heads up: …" and the window shows it as a warning. Lines shared with campaigns
   outside the set are refused (an offer's own closing line is NOT one of them: it can be reworded). 40 asks per offer
   per day; a suggestion lasts 30 minutes.
   ↓
   SEO + GOOGLE MAPS (1 Dec 2026, operator): new offer `google_maps` (Google Maps optimization: profile, photos, posts,
   reviews; ready-made email opens with the measured Google reviews fact). Allowed (lib/brain/rules.ts): no_website →
   website_build, google_maps, AI…; old_website → redesign, seo, google_maps, AI…; has_website → AI…, seo, google_maps.
   The judge and the AI website check's pitch consider SEO / Maps. Find leads defaults to 5 leads; Leads has Find leads.
   OFFER LISTS (1 Dec 2026, operator): Send email / Contact page / Call with AI list "Recommended for this lead" first
   (lib/email/offer-menu.ts offerMenu / callOfferMenu; recommended = the default offer + the segment's allowed offers).
   Call with AI has "What are you offering?" (offers with a Voizo script that can dial; the offer's script calls unless a
   voice agent is picked; none recommended callable = no offer, the agent's own script). Leads list shows "Offers: …"
   under Reach out (rowOffer). Inbox thread: business name / "Lead page" open the lead, "Send email" opens the Send
   email window (follow-up or another offer). Contact page window: a send that stopped before filling shows their page.
   FASTER NAVIGATION + INBOX REPLIES (2 Dec 2026, Meny): every page has a strip under the top bar
   (components/NavStrip.tsx): breadcrumbs (lib/nav.ts crumbsFor) + one-click Lead Finder / Leads / Inbox / Find leads.
   Inbox: the business name in a row opens the lead page; the reply box has "Use a template" (ready-made offers,
   recommended first, + saved templates; components/inbox/ReplyTemplatePicker.tsx reuses useEmailCompose).
   INBOX VS SENT (1 Dec 2026, operator): a thread is in Inbox only once the business wrote to us (an inbound email,
   needs_reply or stage replied; lib/inbox/folders.ts); what we only sent (emails, contact forms) is in the Sent folder
   and is never unread; the unread badge counts replies only.
5. Replies pulled via IMAP (POST /api/email/sync): a human reply, an unsubscribe,
   or a BOUNCE all STOP the sequence — we never follow up a bad/blocked address.
   ↓
6. Post-reply operator workflow:
     replied → meeting_booked → meeting_done
            → improve   (rebuild w/ customer's real photos + copy)
            → handover  (attach their custom domain to our Pages project)
            → closed_won  / closed_lost / dead
7. Clients / Brand Brain (HIDDEN since 1 Dec 2026 by the operator: Clients is out of the menu and the lead page's
   "Make client" box is off (SHOW_BRAND_BRAIN); pages + APIs stay; separate from the lead pipeline; workflow `workflows/build_brand_brain.md`):
     "Make client" on a lead (or New client) → attach sources (website, demo site, FB/IG,
     Google Maps, operator intake) → "Build Brand Brain" on the Cloud Run job (MODE=brand-brain,
     <=3 Gemini calls) → a sourced, versioned profile. First build = current; later builds are
     pending_review drafts the operator accepts/merges/discards. Products (<=10 featured) + assets too.
8. Creative Studio (social posts from the Brand Brain; workflow `workflows/create_social_posts.md`):
     client page → Posts tab → "Plan a month" (platforms, posts/week, products, AI backgrounds) →
     Gemini proposes concepts → operator edits → confirm the estimate → Cloud Run (MODE=content-plan)
     writes copy (Gemini) + optional OpenAI backgrounds + renders 1:1/4:5/9:16 PNGs per post →
     every claim is grounded against the Brand Brain (blockers stop approval) → operator edits/approves →
     "Download pack" = approved PNGs + captions.csv. Budget cap min(estimate x1.25, $5).
     Reels (workflow `workflows/create_reels.md`): "Make a Reel" strings 2–12 approved posts' 9:16 frames into one
     1080x1920 MP4 (intro card, zoom, crossfades, progress bar; no audio yet) — Remotion on Cloud Run (MODE=reel), free.
9. CRM board (`/crm`, workflow `workflows/manage_crm.md`): every lead as a card in one column per sales stage; drag to
   move (writes leads.stage + lead_stage_events), side panel with the merged timeline (emails, calls, stage changes,
   notes), next follow-up, owner, tags (migration 054). Overdue / today / this-week follow-ups in the strip on top.
10. Ad Library (`/ads`, HIDDEN from the sidebar since 1 Dec 2026 by the operator, the page and APIs stay; workflow `workflows/build_ad_library.md`): pull competitors' image/video ads from the Meta Ad
    Library (Apify `apify/facebook-ads-scraper`, ≈$0.006/ad, Cloud Run MODE=ad-pull), browse / save (saving copies the
    media into Storage — Meta CDN links expire), then "Make our version": Gemini analyses the ad against the client's
    Brand Brain and creates a draft Creative Studio post + a video script. Never reuses the competitor's media or words.
11a. Call logs (`/call-logs`, workflow `workflows/review_call_recordings.md`, 19 Nov 2026): every AI call we placed, with
    recording (copied from Vapi by the call worker into private Storage, `VAPI_API_KEY`; Vapi keeps 14 days) + transcript,
    play / read / download; same viewer from the CRM panel's call rows. Our calls never go into Voizo's dashboard/reports.
11. App assistant ("Ask how"; SWITCHED OFF 1 Dec 2026 by the operator: the widget is out of the dashboard layout and the
    tour, code + /api/assistant kept; workflow `workflows/use_app_assistant.md`): operator asks how to do
    something (typed, or spoken in English/Hebrew via Chrome's Google speech) → POST /api/assistant → OpenAI (no tools)
    answers from `lib/assistant/knowledge.ts` only, always in English; off-topic → fixed reply. Keep knowledge.ts current.
```

Each stage is **idempotent** — safe to re-run for any lead; status lives on the lead row.

Long work (scrape, build, screenshot, the sequence tick) runs on the **Cloud Run job** `lead-batch-runner` (`MODE=batch|queue|build|regenerate|improve|screenshot|sequence|call|brand-brain|creative|content-plan|reel|ad-pull|contact-form|website-review|lead-score|automation|brain|republish-samples`), NOT in a Vercel Route Handler (60s cap). Stages 2–6 are **per-lead, operator-triggered** (the Build / Enroll buttons) — only stage-1 auto-runs across a batch. The HTTP `POST /api/batches/:id/run` exists for tiny ad-hoc re-runs, not production.

---

## Architecture

```
┌──────────────────────────────────────┐
│  Next.js App  (web/)                 │  one app, server + client
│                                      │
│  app/                                │
│   ├─ Operator dashboard pages        │  React server + client components
│   └─ api/  (Route Handlers)          │  thin: validate → call lib/
│                                      │
│  lib/                                │
│   ├─ services/  (external APIs)      │  one file per provider
│   ├─ pipeline/  (atomic stages +     │  the brain
│   │              sequence scheduler)  │
│   └─ pricing/db/config/...           │  shared helpers
│                                      │
│  scripts/run-batch.ts                │  CLI runner for long batches
└─────────────┬────────────────────────┘
              │
              ▼
┌──────────────────────────────────────┐
│  Supabase (Postgres)                 │  source of truth
└──────────────────────────────────────┘
```

### Golden Rules

1. **Client components are DUMB** — display data, fire actions. Zero business logic. Never import from `lib/db.ts` or `lib/services/*` (server-only — `import "server-only"` enforces this).
2. **Route Handlers are THIN** — validate input (zod), call into `lib/`, return `{ success, data | error }`. No business logic inline.
3. **`lib/` is the BRAIN** — all orchestration, all external calls, all rules.
4. **DB is the MEMORY** — `leads` and `batches` are the source of truth; no client-side state duplication.
5. **Each pipeline stage is ATOMIC** — one file = one stage = one responsibility. Idempotent.
6. **Templates are built ONCE per niche** — sites are personalized via data injection + AI copy, never re-generated from scratch.
7. **Never burn paid API calls without confirmation** — Apify / Google Places / Outscraper / Gemini / verification (ZeroBounce, Hunter) / real email sends all cost money or sender reputation. If a stage fails, fix and ask before re-running.

---

## Directory Structure

```
SCRAPING BUSINESS GOOGLE MAP/
│
├── CLAUDE.md                       ← THIS FILE — source of truth
├── README.md                       ← Human setup instructions
├── .env.example                    ← Template for .env (no secrets)
├── .env                            ← Real secrets (gitignored)
├── .gitignore
│
├── web/                            ← Next.js app (frontend + API + pipeline)
│   ├── README.md                   ← Stack-specific docs + dashboard UX
│   ├── package.json
│   ├── tsconfig.json
│   ├── next.config.mjs
│   ├── tailwind.config.ts
│   ├── postcss.config.mjs
│   │
│   ├── app/                        ← App Router
│   │   ├── layout.tsx
│   │   ├── page.tsx                ← placeholder; user builds dashboard
│   │   ├── globals.css
│   │   ├── (dashboard)/clients     ← Clients list + /clients/[id] (Brand Brain tabs)
│   │   └── api/                    ← thin route handlers (validate → lib/)
│   │       ├── health · pricing/{estimate,compare}
│   │       ├── batches/[id]/{route,run}
│   │       ├── leads/[id]/{route, build, email, sequence, regenerate,
│   │       │                meeting, improve, handover}
│   │       ├── email/sync          ← IMAP reply/bounce pull
│   │       ├── email-accounts/{route, bluehost, test, [id]}  ← connect/test/remove mailbox
│   │       ├── clients/… · leads/[id]/client  ← clients, sources, intake, brain, products, assets
│   │       ├── clients/[id]/{plans,creatives,pack} · pricing/creatives  ← Creative Studio
│   │       ├── campaigns/… · social/… · verify/sync · sites/[lead_id]
│   │       └── webhooks/{instantly [historical], stripe [stub]}
│   │
│   ├── lib/                        ← Server-side TS modules
│   │   ├── config.ts               ← zod-parsed env → `env` singleton
│   │   ├── db.ts                   ← Supabase service-role client (server-only)
│   │   ├── logger.ts               ← pino structured logger
│   │   ├── retry.ts                ← exponential backoff wrapper
│   │   ├── slugify.ts
│   │   ├── filters.ts              ← lead qualification rules
│   │   ├── pricing.ts              ← per-scraper cost estimator
│   │   ├── creatives/              ← Creative Studio: plans · generate · render · grounding · edit · state · cost · pack · templates/ · video/ (Reels)
│   │   ├── crm/                    ← CRM board: columns + follow-up buckets (pure) · timeline merge (pure) · timeline load
│   │   ├── ads/                    ← Ad Library: pulls (Apify) · library (save/tags) · media (Storage copies) · remake (Gemini → creative)
│   ├── remotion/                   ← Remotion compositions (Reel) bundled by the Cloud Run job, not by Next.js
│   │   ├── clients/                ← clients · sources · profile · products · assets · facts · crawl/ · extract/ · build-brain
│   │   ├── response.ts             ← uniform { success, data | error }
│   │   ├── services/             ← one file per provider:
│   │   │     apify · google-places · outscraper · gemini · cloudflare-pages
│   │   │     email-sender · ongage · email-reader · auto-reply-detector
│   │   │     screenshot · mobivate · voizo · gemini-brand · website-auditor · social-search · cloud-run
│   │   │     expofp · exhibitor-pages · openai-events · exhibitors (conference exhibitor source)
│   │   │     openai-assistant (the "Ask how" assistant; its guide is lib/assistant/knowledge.ts)
│   │   │     email-validator/ (zerobounce, hunter, …) · instantly [deprecated] …
│   │   └── pipeline/
│   │       ├── orchestrator.ts        ← stage-1 batch driver
│   │       ├── stage-1-scrape.ts
│   │       ├── stage-2-enrich.ts
│   │       ├── stage-3-generate.ts    (+ html-template-render.ts)
│   │       ├── stage-4-deploy.ts
│   │       ├── stage-4b-screenshot.ts ← demo screenshot → Supabase Storage
│   │       ├── stage-5-email.ts       ← single cold email (has-website leads)
│   │       ├── stage-6-sms.ts         ← Mobivate one-time link (dormant)
│   │       ├── sequence-scheduler.ts  ← the 4-step screenshot-first ladder
│   │       ├── call-scheduler.ts      ← Voizo AI-call worker (MODE=call; rules in lib/calls/)
│   │       ├── build-lead.ts · build-gate.ts · improve.ts · handover.ts
│   │       └── stage-5-outreach.ts    ← DEPRECATED (Instantly; historical only)
│   │
│   └── scripts/
│       └── run-batch.ts            ← CLI: npm run run:batch -- <id>
│
├── db/                             ← DB schema + migrations (language-agnostic)
│   ├── schema.sql                  ← Authoritative table definitions
│   └── migrations/
│       ├── 001_initial.sql
│       └── 002_add_scraper.sql
│
├── templates/                      ← Site templates (one per vertical)
│   ├── README.md
│   ├── premium-trades/ · trades/ · dental-site/ · chiropractic-site/
│   └── restaurant-site/ · auto-site/   ← niche single-file HTML (token-swap) + Astro
│
├── workflows/                      ← WAT SOPs (markdown, one per task)
├── skills/                         ← Project-scoped Claude Code skills
└── docs/                           ← Architecture, ADRs, weekly status
    ├── architecture.md
    ├── data_model.md
    ├── stage_specs.md
    ├── deployment.md
    ├── decisions/
    └── status/                     ← YYYY-Www.md per ISO week
```

### File-naming conventions (so you can find anything fast)

- Pipeline stages: `stage-<N>-<verb>.ts` — number = run order, verb = what it does.
- External-API clients: `lib/services/<provider>.ts` — one provider per file.
- Route Handlers: `app/api/<resource>/[<param>/]route.ts` — REST resource = folder.
- Workflows: `workflows/<verb>_<object>.md` — imperative.
- Skills: `skills/<kebab-name>/SKILL.md`.
- Status logs: `docs/status/YYYY-Www.md` (ISO week).

### Required header on every TS file

```typescript
/**
 * <filename> — <one-line purpose>
 *
 * Inputs:  <what it reads>
 * Outputs: <what it writes>
 * Used by: <who calls this>
 */
```

This is non-negotiable. The point is: open any file, read 4 lines, know what it does and how it fits.

---

## Environment Variables

| Variable | Purpose | Required |
|----------|---------|----------|
| `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` | Postgres + server writes (service role); also Storage (screenshots) | yes |
| `APIFY_TOKEN` | Default scraper (Apify Google-Maps actor) | one-of scrapers |
| `GOOGLE_PLACES_API_KEY` | Google Places scraper (cap 60/query) | one-of scrapers |
| `OUTSCRAPER_API_KEY` | Outscraper scraper (cap 500/query) | one-of scrapers |
| `GOOGLE_GENAI_API_KEY` / `GOOGLE_GENAI_MODEL` | Gemini site copy (free ≈1,500/day; default `gemini-2.5-flash`) | yes |
| `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` | Pages deploy | yes |
| `HUNTER_API_KEY` / `ZEROBOUNCE_API_KEY` / `MILLIONVERIFIER_API_KEY` | OPTIONAL paid second opinion in the verification ladder: Hunter first, then ZeroBounce, then MillionVerifier. Sending never depends on them (18 Nov 2026): the free built-in check always runs (`basic-check.ts` junk/typo/throwaway/placeholder/no-reply + `dns-check.ts` domain exists with MX) and an address that passes it with no paid verdict gets status **`likely`** ("Looks OK"), which sends. Master switch `EMAIL_CHECK_ON` in `lib/services/email-validator/index.ts` | no |
| `SMTP_PROBE_HELO` / `SMTP_PROBE_FROM` | Verification-probe identity (default `rateupdigital.com`) | no |
| `MOBIVATE_API_BASE` / `_API_KEY` / `_SENDER_ID` | SMS (dormant — soft no-op when unset) | no |
| `VOIZO_API_KEY` (+ `VOIZO_API_BASE` / `VOIZO_MAX_ATTEMPTS` / `VOIZO_RETRY_HOURS` / `CALL_TICK_BUDGET_MINUTES`) | AI calls via Voizo (server-only; empty = calling off) | no |
| `VAPI_API_KEY` | Read-only Vapi private key (Voizo's `VAPI_PRIVATE_KEY`): the call worker copies each AI call's recording into the private bucket `call-recordings` (Call logs). Cloud Run only, never `NEXT_PUBLIC_`; empty = recordings off | no |
| `GCP_PROJECT_ID` / `GCP_REGION` / `CLOUD_RUN_JOB_NAME` / `GCP_WORKLOAD_IDENTITY_PROVIDER` / `GCP_SERVICE_ACCOUNT_EMAIL` | Trigger the Cloud Run job from Vercel (WIF, no keys) | yes (prod) |
| `PROXY_SERVER` / `_USERNAME_TEMPLATE` / `_PASSWORD` | Residential proxy for FB/IG fetches | no |
| `BRANDFETCH_API_KEY` · `SCRAPINGBEE_API_KEY` · `GOOGLE_CSE_API_KEY`/`_CSE_ID` | logo / SERP / social-URL discovery (graceful no-op) | no |
| `OPENAI_API_KEY` / `OPENAI_IMAGE_MODEL` / `OPENAI_IMAGE_QUALITY` / `OPENAI_IMAGE_USD_PER_IMAGE` | Creative Studio AI backgrounds (default `gpt-image-2` / `medium` / `0.053`; key empty = backgrounds skipped) | no |
| `CREATIVE_MAX_PER_PLAN` / `CREATIVE_PLAN_BUDGET_USD` | Most posts per month plan (20) / hard cap of AI spend per plan (5) | no |
| `BRAND_BRAIN_MAX_PAGES` / `BRAND_BRAIN_TEXT_BUDGET` | Brand Brain crawl pages per source (25) / chars of page text sent to Gemini (60000) | no |
| `BRAND_BRAIN_CRAWLER_TOKEN` | Secret `x-rateup-crawler` header sent only to a client's own site; match it in a Cloudflare WAF Skip rule `(http.request.headers["x-rateup-crawler"][0] eq "<token>")`. Generate: `node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"`. Empty = no header | no |
| `OPENAI_FORM_MODEL` / `OPENAI_FORM_USD_PER_MTOK_IN`/`_OUT` / `OPENAI_FORM_USD_ESTIMATE` | Contact form send (OpenAI computer-use): model (default `gpt-6.1-sol`), price per million tokens (default 2 / 10, used for the saved cost), the "about N¢" shown before Send (default 0.10). Uses `OPENAI_API_KEY` on Cloud Run | no |
| `OPENAI_CONTACT_MODEL` / `OPENAI_CONTACT_USD_PER_MTOK_IN`/`_OUT` / `OPENAI_CONTACT_USD_PER_SEARCH` / `CONTACT_AI_MAX_PER_BATCH` | AI research during scraping: since 20 Nov 2026 the **full AI Lookup** (`profileWithAI`, `lib/pipeline/batch-ai-lookup.ts`; default model `gpt-5.4-mini`) runs **first** on each qualified lead — fills email, phone, contact page, owner as before and keeps the whole result in `leads.ai_profile`, so the research panel and its **"Google vs AI Lookup" box** (`lib/leads/google-vs-ai.ts`: website / phone / address disagreements) are ready without a click; an AI website is applied only when the operator presses Verify (normal leads then move to the has_website / AI-services pitch) — then the free own-site crawl fills gaps (its email wins). Cap 100/batch (0 = off), priced into the batch estimate. OpenAI unavailable → crawl only + a visible warning (banner, New batch form, `batches.notices`); see `lib/services/openai-health.ts` | no |
| `OPENAI_WEBSITE_MODEL` / `WEBSITE_AI_MAX_PER_BATCH` | AI website check (screenshot → No / Old / Good website): model (default `gpt-5.4-mini`, priced with the `OPENAI_CONTACT_USD_PER_MTOK_*` rates) / most checks per scrape batch (100; 0 = free check only). Cloud Run | no |
| `OPENAI_SCORE_MODEL` / `LEAD_SCORE_MAX_PER_BATCH` | Lead score (workflow score_leads.md): model (default `gpt-5.4-mini`, priced with the `OPENAI_CONTACT_USD_PER_MTOK_*` rates, ~0.5¢ a lead) / most leads scored per scrape batch or "Score this batch" run (100; 0 = off). Uses `OPENAI_API_KEY` (Cloud Run for scraping / batches, Vercel for Score again) | no |
| `OPENAI_REPLY_MODEL` / `REPLY_AI_MAX_PER_RUN` | AI reply handling (workflow handle_replies_with_ai.md): model (default `gpt-5.4-mini`, priced with the `OPENAI_CONTACT_USD_PER_MTOK_*` rates, ~1¢ a reply) / most replies drafted per inbox-tick run (30). Cloud Run for the tick, Vercel for Redraft | no |
| `OPENAI_BRAIN_MODEL` | The Brain's model (default `gpt-5.4-mini`): reads the job typed on `/brain` (Vercel) and judges each lead (Cloud Run), ~1¢ a lead, priced with the `OPENAI_CONTACT_USD_PER_MTOK_*` rates. Uses `OPENAI_API_KEY` | no |
| `OPENAI_WATCHDOG_MODEL` / `WATCHDOG_AI_MAX_PER_RUN` | Outreach watchdog's AI part (workflow stop_outreach.md): model (default gpt-5.4-mini, priced with `OPENAI_CONTACT_USD_PER_MTOK_*`, ~1¢ a run) / most messages read per run (8; 0 = fixed rules only). Cloud Run | no |
| `OPENAI_CALL_BRIEF_MODEL` / `CALL_BRIEF_MAX_PER_RUN` | Call back brief: model (default gpt-5.4-mini, priced with `OPENAI_CONTACT_USD_PER_MTOK_*`) / most briefs per call tick (10; 0 = button only). Cloud Run + Vercel | no |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` / `TEAM_ALERT_EMAIL` / `BOOKING_URL` / `MAIL_POSTAL_ADDRESS` | "They said yes" alert channels (empty = off; workflow alert_the_team.md) / a booking page for reply drafts (empty = ask for a time) / our postal address in every cold email's footer. Cloud Run + Vercel | no |
| `SITE_BEACON_SECRET` | Sample-site token secret, same on Vercel + Cloud Run (empty = derived from the service key) | no |
| `OPENAI_ASSISTANT_MODEL` | In-app assistant model (default `gpt-5.4-mini`); uses `OPENAI_API_KEY`, which must also be in **Vercel** (empty = panel says "not switched on") | no |
| `APIFY_ADS_USD_PER_AD` / `ADS_MAX_PER_PULL` | Ad Library: pay-per-result price of the Meta Ad Library actor (0.0058) / most ads per pull (200) | no |
| `SEC_USER_AGENT` | Declared identity for SEC EDGAR requests (`"Company contact@email"`; default RateUp ops address) | no |
| `EMAIL_SENDING_PAUSED_UNTIL` | Global kill switch — halts ALL sends while in the future | no |
| `ONGAGE_API_KEY` / `ONGAGE_TRANSACTIONAL_CAMPAIGN_ID` (+ optional `ONGAGE_LIST_ID`, `ONGAGE_SENDING_CONNECTION_ID`, `ONGAGE_API_BASE`, `ONGAGE_WEBHOOK_SECRET` = token in the bounce-webhook URL, empty = off) | Ongage sends ALL outbound email (unset = every send is held). The key works only on api.ongage.com (shared Hollycorn NV account) | yes |
| `PMS_BASE_URL` / `PMS_PROJECT_ID` / `PMS_SESSION_COOKIE` | External PMS sync (see PMS section) | no |
| `INSTANTLY_API_KEY` | DEPRECATED (historical webhook only) | no |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | Billing (later — webhook is a stub) | later |
| `APP_ENV` · `PORT` · `LOG_LEVEL` | runtime | yes/no |

> **Outbound mailboxes are NOT env vars** — they're rows in `email_accounts` (GoDaddy cPanel mailboxes on the rp.* subdomains, host `sxb1plzcpnl507854.prod.sxb1.secureserver.net` 465/993; the address Ongage sends from + the IMAP inbox replies are read from), connected/removed in the dashboard. `VAPI_*` / `ELEVENLABS_*` may linger in `.env` from the removed voice feature — inert here.

See `.env.example` for the canonical list. The `.env` file lives at **the repo root** (not inside `web/`) — Next.js, the CLI script, and the Cloud Run deploy all load from there.

---

## Database Schema (essentials)

Authoritative SQL: `db/schema.sql`. Summary:

### `batches`
| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid PK | |
| `niche` | text | e.g. `plumbers`, `salons` |
| `city` | text | e.g. `Austin, TX` |
| `template_slug` | text | which template to use |
| `scraper` | text | `google_places` (default) or `outscraper` — picks stage-1 provider |
| `limit` | int | requested cap; per-scraper cap may truncate (Places=60, Outscraper=500) |
| `estimated_cost_usd` | numeric | populated at create-time from `lib/pricing.ts` |
| `status` | text | `queued` / `running` / `done` / `failed` / `paused` / `cancelled` — operator Pause/Resume/Cancel (`POST /api/batches/:id/control`; a running batch reads `stop_requested` with its heartbeat: Cancel aborts the Apify run and keeps what it found, Pause waits for the scrape then holds before enrichment; `resume_from='enrich'` = Resume never re-scrapes) |
| `created_at` | timestamptz | |

### `leads`
| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid PK | |
| `batch_id` | uuid FK → batches | |
| `business_name` | text | |
| `phone` | text | |
| `address` | text | |
| `category` | text | Google Maps category |
| `rating` | numeric | |
| `review_count` | int | |
| `has_website` | bool | scraped value — `false` is our target |
| `email` | text | enriched, may be null |
| `brand_color` | text | hex extracted from logo/photo |
| `photos` | jsonb | array of URLs / Places photo names |
| `reviews` | jsonb | sample of top reviews (Places Pro tier returns empty) |
| `service_areas` | jsonb | array of city names (post-improve, customer-supplied) |
| `business_hours` | jsonb | `{ mon: "8am-5pm", ... }` (post-improve) |
| `stage` | text | see lifecycle below |
| `demo_url` | text | live Cloudflare Pages URL (`<slug>.pages.dev`) |
| `custom_domain` | text | attached at handover (e.g. `joesplumbing.com`) |
| `handover_mode` | text | `attach` or `transfer` |
| `notes` | text | operator scratch — meeting notes etc. |
| `last_error` | text | from last failed stage, if any |
| `screenshot_url` / `screenshot_captured_at` | text/ts | demo screenshot (Supabase Storage); embedded in email step 2+ |
| `seq_status` / `seq_step` / `seq_next_step_at` / `seq_sender_email` | — | screenshot-first sequence state (migration 034) |
| `verification_status` | text | `valid`/`invalid`/`catch-all`/`likely`/`unknown` — gates email send (`likely` = passed the free checks only, sendable) |
| `call_segment` / `primary_offer` / `secondary_offer` | text | routing by segment (see **Offer strategy** below): no_website→build website, old_website→improve website, has_website→AI services (booking/receptionist). `voice_agent` offer value = parked/inert. |
| `signal_type` / `signal_date` / `signal_source_url` / `signal_meta` | — | closure-signal leads (migration 049): `closure`/`layoff`/`unspecified`/`bankruptcy`/`listing`, effective date, source link, notice details. Null for Google leads. |
| `website_score` / `needs_improvement` / `website_url` / `website_kind` / `website_status` | — | website-audit signals |
| `lifecycle_stage` / `inbox_status` | text | suppression (`unsubscribed`/`dnc`) + inbox triage |
| `created_at` / `updated_at` | timestamptz | |

> Authoritative + complete column list: `db/schema.sql` (migrations through **086**; 083 unused).
> DIRECTORY SOURCES (086, 2 Dec 2026): batches.scraper adds 'yelp', 'angi', 'booking' (check constraint only).
> TEST LABEL (085, 1 Dec 2026): `batches.is_test`, `leads.is_test` (kept in step by triggers: new batch = Test mode's state, new lead = its batch, switching a batch switches its leads); `lead_stage_events` now follows its lead on delete. Code tolerates it missing.
> AUTOPILOT SAMPLES (084, 1 Dec 2026): `brain_job_leads.sample_state` ('waiting'|'building'|'built'|'failed'|'skipped'), `.sample_note`, `.sample_at`. Code tolerates them missing.
> AUTOPILOT ROW EMAIL (082, 30 Nov 2026): `brain_job_leads.email` (jsonb `{key, subject, body}`: the lead's own saved template / edited wording from the plan, so its contact form says the same). Code tolerates it missing.
> BRAIN FILES (081, 27 Nov 2026): `brain_jobs.brief` (text), `.attachments` (jsonb, what each file gave), `.import_rows` (jsonb, an attached list until Start / Cancel); batches scraper adds `import`. Only sending files needs it.
> LINK CHECKS (080, 27 Nov 2026): `leads.link_checks` (jsonb, the contact page's check). Code tolerates it missing.
> LIVE PROGRESS (079, 27 Nov 2026): `batches.progress`, `brain_jobs.progress` (jsonb: steps, current, line, done, total, at). Code tolerates them missing.
> AI REPLY HANDLING (078, 27 Nov 2026): `email_messages.ai_state` ('pending'|'done'|'failed'), `ai_category`, `ai_summary`, `ai_draft_body`, `ai_referral`, `ai_at`, `ai_usd`, `ai_error`, `ai_attempts`; `leads.reply_category`, `leads.last_reply_at`. Code tolerates them missing.
> MAILBOX AUTO-PAUSE (077, 27 Nov 2026): `email_accounts.paused_reason`, `paused_at`, `paused_by` ('auto' | 'operator'), `resumed_at`. Code tolerates them missing (the check skips).
> LEAD SCORE (076, 27 Nov 2026): `leads.lead_score` (int, sortable), `leads.lead_score_detail` (band, reasons, holding_back, model, usd, scored_at), `leads.lead_scored_at`. Code tolerates them missing.
> TEST MODE (075, 26 Nov 2026, workflow use_test_mode.md): `app_settings` key `test_mode` {on, emails, phones, hosts}. While on (the default; fail-closed when unreadable) every send goes to the test list INSTEAD of the business (redirect since 28 Nov 2026, spec docs/superpowers/specs/2026-11-28-test-mode-redirect-design.md; `testRecipient` = a stable test contact per real address): email at `sendFromAccount` (subject `[TEST → real]`, `to_addr` = the test address), contact forms at `runs.ts` `formTarget` (`PUBLIC_BASE_URL`/test-form), calls at `quick-call` / call-scheduler / `placeCall`, SMS; Brain Approve only checks `testModeGap`. Replies from a test inbox match via `replyCandidates`; a tester never opts a business out (`isTestSender`); Ongage reports for test addresses are ignored; Results / cost per reply leave test periods out. Same live rules decide whether to send; leads used in testing count as contacted. Blue banner on every page. QA adds / removes their own email + phone on `/test-list` (`/api/test-mode`, `editTestList`). Only the operator turns it off, by asking: `web/scripts/test-mode.ts --off` (no switch in the app). Test addresses live in the DB only (private). lib/test-mode{,-rules}.ts.
> The Brain (074): `brain_jobs` (command, status asking→searching→planning→review→running/paused→done, settings, spent_usd), `brain_job_leads` (decision, offer, channels, allowed lists, approved, first_touch_at, form_state, call_due_at, call_state, outcome), `batches.brain_job_id`, `contact_form_runs.source` adds `brain`. The Brain page says to run 074 when missing.
> OPERATOR ITEMS (26 Nov 2026): ready-made emails close "Best regards,\n{sender}"; Build website shows at ANY stage while there is no demo (lib/lead-offer.ts canBuildWebsite) and a build keeps a contacted lead's stage (stageToKeepAfterBuild in build-lead.ts); contact form: waits for their thank-you before the "after" screenshot (waitForConfirmation), **Cancel** (`{action: "cancel"}`, status `cancelled`, migration 073, honoured until the Send click) and progress outside the window (lead page ContactFormStatus line + Leads list marks); Leads list shows "Emailed <date>" / the contact form's state under Reach out (lib/leads/outreach-marks{,-load}.ts).
> Template follow-ups (070): `email_templates` / `email_template_versions` `.follow_up_3` + `.follow_up_subject_1..3` ('' = "Re: subject"). Code tolerates them missing.
> Test form (071): `test_form_messages` — what the RateUp test contact page `/test-form` received (`/test-form-received`).
> MEETING FOLLOW-UPS (25 Nov 2026, Meny): Send email "Send to: Email / Contact page / Both" (lib/email/send-targets.ts; contact-form action `look_send` → Cloud Run STEP=look_send = look + send once); a CAPTCHA that pops up after Send now marks the run blocked (was "unknown"). ready-made emails open "Hi there," (no name); Send email's Greeting choice = no name / "Hey {business} team," / contact first name (greetingLine in service-templates). Templates: Delete = hide (archived) + "Show deleted" / Bring back; Send email "Delete this template". "New subject line" = AI subject only.
> AI website check (069): `leads.website_review` (verdict, reasons, pitch, checks, screenshot; `pending_at` / `error` during a re-check) + `leads.website_reviewed_at`.
> Automation (068): `batches.auto_email_at/_state/_note/_campaign_id`, `batches.schedule_id`, `call_campaigns.contact_forms`, `contact_form_runs.source`, table `batch_schedules`.
> Batch email (067): `call_campaigns.email_mode` / `daily_limit` / `follow_ups` / `include_eu` / `email_choice`. Only "Start sending" needs it.
> Wording tests (066): `email_tests` (two versions of one offer's email). Code tolerates it missing (the Templates page says to run 066).
> Contact forms (065): `contact_form_runs` (each look / send: status, screenshots, fields, cost). Code tolerates it missing (the window says to run 065).
> Templates + agents (064): `email_templates`, `email_template_versions`, `voice_agents`, `campaign_leads.voizo_campaign_id`. Code tolerates all missing. The table above is a summary.
> Exhibitors (057): scraper `exhibitors`, signal type `exhibitor`, offer `booth_build` (check constraints only).
> Review sites (063): scrapers `trustpilot`/`tripadvisor`, signal type `review_site`, offer `reputation_mgmt`, call_segment adds `exhibitor` (missing since 057) + `reputation` (check constraints only).
> AI notices (058): `batches.notices` (operator-visible warnings, e.g. AI research was off) + table `service_health` (last OpenAI outcome, for the banner).
> Outreach previews (059): `leads.seq_copy_overrides` (approved email wording by step) + `campaign_leads.call_name` (AI greeting name). Code tolerates both missing.
> AI Lookup (061): `leads.ai_profile` (last findings + `decisions`) + `leads.ai_profile_at`. Extra contacts (062): `leads.other_emails` / `other_phones` (`[{value,source,added_at}]`). Code tolerates all missing.
> Follow-ups + test numbers (060): `leads.seq_max_step` (emails in a Send-email follow-up plan; null = classic sequence) + `campaign_leads.call_phone` (test number for one queued AI call). Code tolerates both missing.
> CRM (migration 054): `leads.tags`, `leads.next_follow_up_at`, `leads.assigned_to`, table `lead_notes`. Reels (055): `creative_videos`. Ad Library (056): `ad_pulls`, `competitor_ads`.
> Clients / Brand Brain tables (migration 046): `clients`, `client_sources`, `source_pages`, `brand_profiles`, `brand_products`, `brand_assets`, `generation_jobs`.
> Creative Studio (migration 047): content plans, creatives and versions; renders are `brand_assets` with `origin='render'`.

**Lifecycle (`leads.stage`):**
`scraped` → `enriched` → `generated` → `deployed` → `outreached` → (webhook) `replied` → `meeting_booked` → `meeting_done` → `improved` → `handed_over` → `closed_won` / `closed_lost` / `dead`. `needs_email` is a side-state when stage 5 has no email.

### Offer strategy by segment (IMPORTANT)

The website builder is only for businesses that NEED a site. **Never pitch a website to a business that already has a good one** — offer a different service.

- **no_website** (no real site) → **Build** a demo website; run the screenshot-first sequence.
- **old_website** (real but weak/dated — `needs_improvement=true`) → **Improve**: pitch a modern rebuild demo.
- **has_website** (real + healthy site, e.g. an established restaurant) → **DO NOT build or pitch a website.** Offer **AI services** instead — AI booking/reservations, AI receptionist/phone, AI chat/lead-capture, etc.
- **liquidation** (`signal_type` set — WARN closure leads) → **never** build or pitch a website. Offer **`buy_inventory`**: the plain-text "we buy your remaining inventory" email (stage 5) or an AI-call campaign. Leads are enriched in stage 1 (AI Lookup with the notice since 23 Nov 2026, then company site by domain guess → email + phone); Build and the screenshot sequence are unavailable.
- **reputation** (`signal_type='review_site'` — low rating on Trustpilot / TripAdvisor) → **never** build or pitch a website. Offer **`reputation_mgmt`** (OptiRate): the Send email "Reputation management" template (names the site, rating, review count), default sender Ethan/Lily. No AI calls, no screenshot sequence.
- **exhibitor** (`signal_type='exhibitor'` — had a stand at a conference) → **never** build or pitch a website. Offer **`booth_build`**: the plain-text "we design and build exhibition stands" email (stage 5, names the show + stand) or an AI-call campaign. Enriched in stage 1 like a normal lead (site from the list or by name → contacts → OpenAI contact finder), no website audit, no staleness gate.

The classifier already segments these correctly (`deriveSegment` in `lib/segment.ts` → `routeOffer` in `lib/offers.ts`); the only gap is the offer attached to `has_website` — the legacy `voice_agent` value is parked, so treat the has_website offer as **"AI services"** going forward.

**Build is always available manually (operator decision, 6 Nov 2026):** the Build website button shows on every normal lead regardless of niche or whether it has a site — `resolveBuildTemplate` returns a dedicated template for the five design-ready niches (trades, dental, chiropractic, restaurant, auto) and the general `premium-trades` template for everything else (`hasDedicatedTemplate` tells the UI which). Only closure / exhibitor leads never build. The segments above govern what the *automated outreach pitches*, not whether the operator may build.

### `outreach_events`
| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid PK | |
| `lead_id` | uuid FK → leads | |
| `kind` | text | `email_sent`(meta.step) / `email_reply` / `email_bounced` / `email_send_failed` / `email_unsubscribe` / `email_auto_reply` / `sms_sent` / `contact_form_filled` · `contact_form_blocked` (contact-form dry run, `meta.sent=false`) / `call_placed` · `call_qualified` · `call_declined` · `call_unreached` · `call_completed` · `call_bad_number` · `call_dnc` (Voizo AI calls; system of record `call_attempts`) … |
| `meta` | jsonb | provider payload |
| `created_at` | timestamptz | |

---

## API Routes

| Route | Method | Purpose |
|-------|--------|---------|
| `/api/health` | GET | Liveness check |
| `/api/batches` | POST | Create + queue a new batch (returns cost preview) |
| `/api/batches` | GET | List batches with status |
| `/api/batches/:id` | GET | Batch detail + lead counts per stage |
| `/api/batches/:id/run` | POST | Re-trigger pipeline (small batches; use CLI for big ones); refuses a paused batch |
| `/api/batches/:id/control` | POST | `{action: pause \| resume \| cancel}` a batch (resume → then `/run`) |
| `/api/batches/:id/auto-email` · `/api/batch-schedules` · `/:id` | POST · GET/POST · PATCH/DELETE | Automation: cancel a batch's auto-start `{action: cancel}`; Daily batches list + spend / add `{niche, city, country_code}`; pause `{active}` / remove a row |
| `/api/batches/:id/email` | GET · POST | Email this batch: preview `?eu=1&choices=` (free) · start `{dailyLimit, followUps, includeEu, choices}` → a batch email campaign (nothing sent now; 409 / 503 + plain reason) |
| `/api/leads` | GET | List with filters: batch, stage |
| `/api/leads/:id` | GET / PATCH | Inspect / hand-edit a lead |
| `/api/leads/:id/build` | POST | Build the demo site (Cloud Run: stages 2→4b) |
| `/api/leads/:id/email` | POST | Closure / exhibitor offer email (stage 5; no UI button since 13 Nov 2026 — Send email covers it) |
| `/api/leads/:id/send-email` | GET · POST | Send email window: compose context (to, status, template details, default service) · `{subject, body, senderEmail?, followUps?[≤2]}` → first email now + scheduled follow-ups (409 + plain reason when blocked) |
| `/api/leads/:id/sequence` | POST | `{action: enroll \| stop \| recapture, copy?, edited?}` the screenshot sequence (enroll verifies a never-checked address first; `copy` = the approved first email, sent as-is) |
| `/api/leads/:id/sequence/preview` · `/translate` | GET · POST | Send email preview: to/from/when/pitch + each step's exact wording (no paid calls) · translate the first email (one Gemini call) |
| `/api/leads/:id/contacts` | POST | Legacy "Find contacts (AI)" (no UI button since 15 Nov 2026 — AI Lookup covers it) |
| `/api/leads/:id/call` | POST | "Call with AI" for one lead: `{greeting_name?, test_phone?, agent_id?}` (agent_id = the voice agent picked; none = Voizo's default) → adds it to the standing active `Quick calls (AI) · <CC>` call campaign; `test_phone` dials that number for this call only (409 + plain reason when blocked) |
| `/api/leads/:id/ai-profile` | GET · POST | AI Lookup: last saved findings (free) · OpenAI web search + own-site scan (~2–5¢) → summary + details + sources; fills empty email/phone/owner/contact page, adds a CRM note |
| `/api/leads/:id/lead-score` | GET · POST | Lead score: the saved score (free) · Score again (one OpenAI call, ~0.5¢; 429 within 2 minutes of the last score) |
| `/api/batches/:id/lead-score` | GET · POST | Score this batch: unscored count + cost (free) · `{confirm: true}` → Cloud Run MODE=lead-score (409 when all scored) |
| `/api/leads/:id/reply-draft` | POST | Inbox "Draft with AI" / "Redraft": the AI's label + draft for the lead's latest reply (~1¢; 429 within a minute; nothing sent) |
| `/api/leads/:id/website-review` | GET · POST | AI website check: the last check (free, polled by the button) · "Check website again" → Cloud Run MODE=website-review (~1¢; 409 + plain reason when refused) |
| `/api/leads/:id/ai-profile/decide` | POST | `{key, action: verify\|remove}` on one finding, or `{use: {kind: email\|phone, value}}` → swap the main email/phone (old one kept in other_emails/other_phones) |
| `/api/email-templates` · `/:id` · `/:id/versions` · `/:id/restore` | GET/POST · GET/PATCH · GET · POST | Saved email templates: list / create; read / edit (new version) or `{archived}`; version history; restore a version (saved as the next one) |
| `/api/email-results?days=30\|90\|all` | GET | Templates page Results: per email used, sent / replies / rate / edited / unsubscribed / bounced, + each wording test's A vs B (free, reads only) |
| `/api/email-tests` · `/:id` | GET/POST · PATCH | Wording tests: list / start `{service_key, a_key, b_key}` (409 + plain reason when refused); end `{winner: A\|B}` |
| `/api/leads/:id/send-email/regenerate` | POST | `{subject, body, followUps?}` → a fresh Gemini wording (same offer, facts, links, language); nothing sent |
| `/api/voice-agents` · `/:id` | GET/POST · PATCH | Voice agents (Voizo scripts): list / add; edit, make default, archive |
| `/api/leads/:id/contact-form` | GET · POST | Contact form window: latest attempt (plain status, screenshots) + cost estimate · `{action: look, force?}` (free screenshot of their form) or `{action: send, runId, senderEmail?, subject, message, offerKey?}` (AI fills + sends once) or `{action: look_send, senderEmail?, subject, message, offerKey?}` (Send email → Contact page / Both: look + send in one run); all start Cloud Run MODE=contact-form; `{action: cancel}` stops the attempt in progress (before the Send click, no worker call); 409 + plain reason when refused |
| `/api/test-form` | POST | The RateUp test contact page's submit `{name, email, phone?, subject?, message}` → `test_form_messages` (public; nothing sent anywhere) |
| `/api/voice-training` | GET · POST | Train a voice agent: trainable agents (Voizo scripts per offer), or `?campaignId=` → recent saved changes · `{action: ask, campaignId, message, history?}` → `{reply, proposal\|null}` (nothing changes), `{action: apply, campaignId, proposalId}`, `{action: undo, campaignId, changeId}`; 409 / 503 + plain reason when Voizo refuses |
| `/api/leads/:id/call/preview` | GET | Call preview: number dialled, Voizo script name/hours/quota (Voizo GET /status, free), queue, retries |
| `/api/leads/:id/voice-test` | GET · POST | Test voice agent (browser call, nothing dialled): what the agent is told + script tokens this lead can't fill (Voizo GET /status `scriptVariables`, free) · a Voizo test session (`POST /api/v1/test-calls`, valid 30 min, 50/day) handed to `@vapi-ai/web` unchanged |
| `/api/leads/:id/voice-test/log` | POST | Save a finished browser test call into Call logs (`call_attempts`, provider voizo, `meta.call_type='browser_test'`, done, no campaign/phone/stage change); the recording sweep copies its Vapi recording |
| `/api/calls` · `/:id` · `/:id/recording` | GET · GET · GET | Call logs: our AI calls — real phone calls and browser test calls, labelled — with filters (`agent,result,from,to,test,type=test|real,page`); one call + transcript; a 1-hour signed link to its stored recording (`?download=1` = named file) |
| `/api/leads/:id/regenerate` | POST | Force re-run from a given stage |
| `/api/email/sync` | POST | Pull IMAP replies/bounces; stops sequences on reply/bounce/unsub |
| `/api/email-accounts` + `/bluehost` `/test` `/:id` | GET/POST/PATCH/DELETE | List / connect / test / remove a sending mailbox; PATCH `/:id` `{daily_cap}` or `{action: pause\|resume}` (Resume is the only way back after an auto-pause) |
| `/api/leads/:id/meeting` | POST | Mark meeting `booked` / `done` + append notes |
| `/api/leads/:id/improve` | POST | Re-generate site with customer-supplied photos / copy / hours |
| `/api/leads/:id/handover` | POST | Attach custom domain (`mode: attach`) or record transfer |
| `/api/sites/:lead_id` | GET | Demo-site URL + deploy status |
| `/api/clients…` | GET/POST/PUT/PATCH/DELETE | Clients + Brand Brain: list/create a client, `/:id` detail, `/sources`, `/intake`, `/brain` (save, `/build`, `/draft` accept/merge/discard, `/versions` + restore), `/products`, `/assets` (signed uploads, logo) |
| `/api/clients/:id/plans…` | GET/POST/PATCH | Creative Studio plans: list/create a month plan, `/:pid` detail/edit concepts, `/:pid/concepts` (propose), `/:pid/generate` (confirmed estimate) |
| `/api/clients/:id/creatives…` | GET/POST/PATCH | Creatives: list/make one, `/:cid` detail, `/versions` (save edit), `/regenerate` (render/copy/background), `/review` (approve/reject/request changes) |
| `/api/clients/:id/pack?month=YYYY-MM` | GET | Zip of approved PNGs + `captions.csv` |
| `/api/clients/:id/reels?month=` · `/:rid` | GET/POST · GET/DELETE | Reels: list + eligible posts, queue a render (Cloud Run MODE=reel), poll / delete one |
| `/api/leads/:id/timeline` · `/api/leads/:id/notes` | GET · POST | CRM side panel: merged history; append a note. `PATCH /api/leads/:id` also takes `tags`, `next_follow_up_at`, `assigned_to` |
| `/api/ads` · `/api/ads/pulls` · `/api/ads/:id` · `/api/ads/:id/remake` | GET · GET/POST · PATCH/DELETE · POST | Ad Library: list with filters; list / start a paid pull (Cloud Run MODE=ad-pull); save / tag / note / delete an ad; make our version (Gemini → draft creative) |
| `/api/health/openai` | GET | Is AI research available? `{state: ok\|missing\|key_invalid\|no_credit\|unreachable, reason, message}` (free key check + last real outcome) |
| `/api/brain/jobs` · `/:id` · `/:id/approve` · `/:id/control` | GET/POST · GET/PATCH · POST · POST | The Brain: list / give a job `{command}` as JSON or multipart (command + `files`: a list and/or briefs, ≤5, 4 MB; 400 + plain reason for files it can't take, 503 without 081) (a reply, or a job in "asking" with its questions); read a job + its plan rows / `{action: refine, missing?\|batchId?}` or `{action: start, settings}` (the search or the planning starts); approve `{rows: [{leadId, approved, channels, offer}]}` (emails set up, forms + calls scheduled); `{action: pause\|resume\|cancel\|raise_budget}`. 409 + plain reason when refused, 503 when 074 / OpenAI is missing |
| `/api/brain/jobs/:id/email?leadId=&offer=&key=` | GET | Autopilot plan's Email window: that lead's exact email for the offer / saved template (free, nothing sent; 404 when the lead isn't in the plan) |
| `/api/batches/:id/test` | POST | `{is_test}` → switch a batch's Test label (its leads follow; 503 + reason until migration 085) |
| `/api/outreach-stop` | GET · POST | The emergency stop: read it · `{action: stop, reason?}` / `{action: resume}` (409 + reason when it can't be saved / read) |
| `/api/notifications` | GET | The bell: `{notices}` (who said yes, stops, watchdog findings, paused mailboxes, set-up missing) |
| `/api/test-mode` | GET · POST | The test list `{action: add\|remove, kind, value}` · the chip's switch `{action: set, on}` (409 + reason when the setting can't be read) |
| `/api/assistant` | GET / POST | In-app assistant: `{configured}` / ask one question `{question, history?, page?}` → `{answer, in_scope}` |
| `/api/pricing/creatives` | GET | Creative Studio cost preview (no paid calls) |
| `/api/leads/:id/client` | POST | Make (or return) the client for a lead, with its auto sources |
| `/api/pricing/estimate?scraper=&limit=` | GET | Single-scraper cost preview (no paid calls) |
| `/api/pricing/compare?limit=` | GET | Side-by-side cost preview for both scrapers |
| `/api/webhooks/ongage` | POST | Ongage bounce / unsubscribe / complaint reports (`?token=ONGAGE_WEBHOOK_SECRET`, every 10 min) → lead events + suppression |
| `/api/webhooks/instantly` | POST | DEPRECATED — historical reply/open/bounce events only |
| `/api/webhooks/stripe` | POST | Stub (billing later) |

All responses: `{ success: true, data: {...} }` or `{ success: false, error: "..." }`.

---

## Skills (Claude Code, project-scoped)

Located in `skills/`. Invoke with `/<skill-name>`.

| Skill | What it does |
|-------|--------------|
| `pipeline-runner` | Walk operator through running a full batch end-to-end |
| `lead-qualifier` | Apply filter rules and report which leads to drop |
| `site-generator` | Generate / regenerate one demo site, debug template issues |
| `site-auditor` | Audit a prospect's existing website (build vs improve signal) |
| `template-component-hunter` | Find + install premium UI components into the niche templates |
| `outreach-composer` | Compose / refine the screenshot-first email + SMS copy |
| `status-reporter` | Read recent activity + write the weekly `docs/status/` entry |
| `voice-agent-trainer` | (parked) voice-script tuning — voice calling moved to a separate app |

See `skills/README.md` for how each is wired.

---

## Status Updates

- **Weekly:** `docs/status/YYYY-Www.md` — one markdown file per ISO week. Sections: *Done*, *In progress*, *Blocked*, *Numbers* (leads scraped, sites deployed, replies, closes), *Next week*.
- **Daily (when active):** append a `### YYYY-MM-DD` block to the current week's file.
- **Trigger:** run `/status-reporter` skill or open the file directly.
- **End-of-task report (on request / end of day):** plain-English and NON-technical — one outcome per line, focused on what got done and what it MEANS for the operator. **Never** a commit/deploy/code-change log. Two sections:
  - **task for today:** one bullet per thing accomplished, in plain terms a non-dev understands (the benefit, not the code). End with a `Result: …` line and a `Still to do next time: …` line.
  - **pending/still in progress:** what isn't finished or is waiting (keys, mailbox, approvals, parked work).
  Keep it short + copy-friendly. Also append a matching `### YYYY-MM-DD` block (same two sections) to the current week's `docs/status/` file.

The status file is the canonical record. CLAUDE.md is "how the system works," `docs/status/` is "what happened lately."

---

## Keep the External PMS in Sync (do this without being asked)

This project is tracked in an external Project Management System (PMS). **Keep its project record current proactively — don't wait to be reminded.**

- **Tool:** `web/scripts/pms-update.ts` (run from `web/`). Read: `npx tsx scripts/pms-update.ts --get`. Update: pass `--name` / `--description` / `--status` / `--start` / `--end`.
- **When:** after a meaningful change ships, the focus shifts, or status genuinely changes — refresh the PMS in the same session, alongside the `docs/status/` update.
- **Auth:** the advertised bearer API token is NOT enabled on the deployment — only the NextAuth session cookie works. Set `PMS_SESSION_COOKIE` (and `PMS_BASE_URL`, `PMS_PROJECT_ID`) in the repo-root `.env`. The cookie expires (~30 days); when calls 401, ask for a fresh `authjs.session-token` from a logged-in browser.
- **Rules:** edits must be factual (derive from CLAUDE.md / real work, never fabricate) and reversible. `status` changes need MAINTAINER+ and may notify the team — only change it when it's truly accurate. A description ending in "Current focus: …" will drift — refresh that line as focus moves.
- Full context: see project memory `project_pms_integration` + `feedback_pms_keep_synced`.

---

## What Should NOT Change Without Explicit Request

- Database schema (write a migration; don't ALTER live tables ad-hoc)
- `.env` variable names (frontend + API + scripts all reference them)
- API response envelope `{ success, data | error }`
- `leads.stage` enum values (orchestrator + frontend filter on these)
- Pipeline stage **interface** (each stage takes a lead/batch object, returns or throws, updates DB) — internals can change freely

---

## Known Constraints

- **Apify (default scraper)**: Google-Maps actor, ~$3–4/1k, async; our safety cap 300/query.
- **Google Places**: Pro Text Search ~$35/1k, capped at **60/query** (3 pages of 20). $200/mo free credit ≈ 5,700 leads.
- **Google Places ToS**: only `place_id` is storable long-term — phone/address/reviews should be cached ≤30 days. ⚠️ Not currently enforced in code; if scaling on Places, add a retention/cleanup job.
- **Outscraper**: pay-per-lead (~$3/1k), 500 cap per query, batch requests; don't loop one-at-a-time.
- **Google Gemini API**: free tier = 1,500 req/day on Flash. Paid only past that.
- **Cloudflare Pages**: 500 deploys/month per project; one project per site, so the global limit is API rate (~1200/5min).
- **Email sending**: always through Ongage, from a connected `email_accounts` address (Titan is gone — SMTP stopped Oct 2026, mailboxes removed 16 Nov 2026; Ongage bounces / unsubscribes / spam complaints come back through the Ongage webhook `POST /api/webhooks/ongage?token=<ONGAGE_WEBHOOK_SECRET>` (18 Nov 2026, `lib/email/ongage-events.ts`; must be set up in Ongage, account-wide URL) — see `workflows/run_email_sequence.md`). New mailboxes need **2–3 weeks warm-up** (daily caps ramp automatically); sends are **verification-gated** (`valid`/`catch-all`/`likely`; the free check needs no paid tool) and stop on reply/bounce/unsubscribe. Global kill switch: `EMAIL_SENDING_PAUSED_UNTIL`.
- **Voizo AI calls**: 100/day, **one live call at a time**, calling hours set on the Voizo campaign (we also honour the campaign's own days/hours). Dial POST is never retried (a lost response could double-dial). Never dial unless `GET /status` says `shadow: true`. EU (GDPR-flagged) leads are never dialled.
- **Screenshots / Playwright**: need Chromium → run on the **Cloud Run job only** (no local Chromium; capture no-ops locally).
- **Serverless timeouts**: don't run long work (scrape/build/screenshot/sequence) in a Vercel Route Handler (60s). Use the Cloud Run job (`MODE=…`) or the CLI.
- **GDPR**: do not target EU prospects until compliance is reviewed (⚠️ not gated in code).
- **Emergency stop** (workflow stop_outreach.md): Claude never presses Resume on a stop someone else (a person or the watchdog) made without the operator's word.
- **Test mode** (075): while on, nothing is sent outside the test list. Since 30 Nov 2026 the operator can switch it in the app (the chip on every page, with a confirm). Claude never switches it off (the chip's API or `scripts/test-mode.ts --off`) without the operator's explicit word.

---

## Coding Standards

### Do
- One TS module = one responsibility (one stage, one provider, one route file).
- Every file starts with the required docstring header (see Directory Structure).
- All external API calls go through `lib/services/<provider>.ts` — never inline.
- All external calls have retry w/ exponential backoff (`lib/retry.ts`).
- Log every external API call with timestamp + outcome via `lib/logger.ts`.
- Strict mode on (`tsc --noEmit` clean before commit). Use zod at every boundary.
- Write the workflow markdown FIRST, code SECOND.

### Don't
- Don't call external services from client components.
- Don't import `lib/db.ts` or `lib/services/*` outside `app/api/`, `lib/pipeline/`, or `scripts/`. The `import "server-only"` guard will fail the build if you try.
- Don't store secrets in `NEXT_PUBLIC_*` env vars or commit them anywhere.
- Don't rerun a paid stage without checking with the operator.
- Don't generate sites without a working template — sites are only as good as the template.
- Don't add new dependencies without updating `package.json` and noting why in the commit.

---

## Quick Reference

| Task | Command (run from `web/` unless noted) |
|------|---------|
| Install deps | `npm install` |
| Start dev server | `npm run dev` (http://localhost:3000) |
| Type-check | `npm run typecheck` |
| Lint | `npm run lint` |
| Run a scrape batch (CLI) | `npm run run:batch -- <batch_id>` |
| Create + run a new batch | `npm run run:batch -- --niche=plumber --city="Austin, TX" --scraper=apify --limit=60` |
| Cloud Run job (any mode) | `npm run run:job` with `MODE=batch\|build\|regenerate\|screenshot\|sequence\|call\|brand-brain\|creative\|content-plan\|reel\|ad-pull\|contact-form` (+ LEAD_ID/BATCH_ID/CLIENT_ID/CREATIVE_ID/PLAN_ID/REEL_ID/PULL_ID) |
| Deploy the Cloud Run job | `bash scripts/deploy-cloud-run-job.sh` (builds image from local source) |
| Run tests | `npm test` (vitest) |
| Apply DB migration | run the SQL in Supabase SQL editor (or `psql`); latest = `086` |
| Production deploy | push `main` → Vercel auto-deploys (build first) |

---

## Commit Messages (Conventional Commits)

Format: `<type>(<scope>): <summary>`

Types: `feat`, `fix`, `refactor`, `style`, `perf`, `docs`, `chore`, `test`.
Scopes for this project: `web`, `api`, `pipeline`, `template`, `db`, `skill`, `workflow`, `docs`, `config`.

Rules:
- Imperative mood, lowercase after colon, no trailing period, ≤72 chars.
- Body explains *why* if non-obvious.

After every change, end the response with:

````
---
**Suggested commit:**
```
<type>(<scope>): <summary>
```
````
