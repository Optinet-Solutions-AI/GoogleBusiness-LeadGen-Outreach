-- 086_directory_sources.sql — new lead sources (2 Dec 2026, operator): Yelp, Angi and Booking.com, found through Apify
-- robots (workflows/find_leads_on_directories.md). Leads from them are ordinary local businesses (no signal), so only
-- the batches.scraper check changes. All three are added now so this runs once.
--
-- Additive + idempotent. Run in the Supabase SQL editor.
alter table batches drop constraint if exists batches_scraper_check;
alter table batches add constraint batches_scraper_check
    check (scraper in ('apify','outscraper','google_places','warn','sec','exhibitors','trustpilot','tripadvisor','import',
                       'yelp','angi','booking'));
