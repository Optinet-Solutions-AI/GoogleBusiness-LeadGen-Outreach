-- schema.sql — Authoritative table definitions for the lead-gen pipeline.
-- Apply with: psql "$SUPABASE_URL" -f schema.sql
-- Migrations live in db/migrations/. Edit those, then port the change here.

create extension if not exists "uuid-ossp";

-- ─────────── batches ───────────
create table if not exists batches (
    id              uuid primary key default uuid_generate_v4(),
    niche           text   not null,
    city            text   not null,
    template_slug   text   not null default 'trades',
    scraper         text   not null default 'apify'
                    check (scraper in ('apify','outscraper','google_places','warn','sec','exhibitors','trustpilot','tripadvisor','import')),
    settings        jsonb  not null default '{}'::jsonb,  -- per-batch options, e.g. WARN { window_days, min_employees } (migration 049)
    country_code    text   not null default 'us',  -- ISO 3166-1 alpha-2 (lowercase); biases scraper region
    "limit"         int             default 100,
    status          text   not null default 'queued'
                    check (status in ('queued','running','done','failed','paused','cancelled')),
    stop_requested  text check (stop_requested is null or stop_requested in ('pause','cancel')),  -- operator asked a running batch to stop (migration 051)
    resume_from     text check (resume_from is null or resume_from = 'enrich'),  -- a paused batch whose scrape finished resumes enrichment only
    estimated_cost_usd  numeric(10,4),  -- computed at create time, for the audit trail
    scraped_count       int default 0,  -- how many leads Google returned (set by orchestrator on completion)
    rejected_count      int default 0,  -- how many the qualifier filter rejected
    rejection_reasons   jsonb default '{}'::jsonb,  -- breakdown: { has_website: 40, low_rating: 15, ... }
    template_variant text,                 -- operator-selected design slug (see lib/templates/registry.ts); null = registry default
    heartbeat_at    timestamptz,           -- bumped by the runner while it's alive; a stale value on a 'running' row = dead process (see reap-stuck.ts)
    progress        jsonb,                 -- live steps + one live line while it runs (079, lib/progress.ts)
    runner          text,                  -- which path ran it: 'cloud-run' | 'vercel' | 'cli' (diagnostics only)
    notices         jsonb not null default '[]'::jsonb,  -- operator-visible warnings, e.g. AI research was off (migration 058)
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);

create index if not exists batches_status_idx on batches(status);
create index if not exists batches_created_idx on batches(created_at desc);
create index if not exists batches_running_heartbeat_idx on batches(heartbeat_at) where status = 'running';

-- ─────────── leads ───────────
create table if not exists leads (
    id              uuid primary key default uuid_generate_v4(),
    batch_id        uuid not null references batches(id) on delete cascade,

    -- raw scraped fields
    business_name   text not null,
    phone           text,
    address         text,
    category        text,
    rating          numeric(3,2),
    review_count    int,
    has_website     bool default false,
    website_url     text,                        -- raw URL Places returned (may be facebook.com/..., null when business has no online presence)
    website_kind    text                         -- derived enum: 'none' | 'real' | 'facebook' | 'instagram' | ... see migration 010
                    check (website_kind in (
                        'none','real',
                        'facebook','instagram','twitter','linkedin','tiktok','pinterest','youtube',
                        'yelp','yellowpages','foursquare','nextdoor','thumbtack','angi','bbb',
                        'linktree','beacons','about_me','carrd',
                        'sites_google','wix_free','weebly','webnode','blogspot','wordpress',
                        'other_social','other_aggregator','other_free_host'
                    )),
    website_is_live bool,                        -- null = unchecked; true = real site responded; false = parked/dead/timeout (flag only, not auto-rejected)
    business_status text                         -- Google's businessStatus. CLOSED_PERMANENTLY hard-rejects; CLOSED_TEMPORARILY is a flag.
                    check (business_status in (
                        'OPERATIONAL','CLOSED_TEMPORARILY','CLOSED_PERMANENTLY'
                    )),
    is_service_area_only bool not null default false,  -- true when business has no fixed address (mobile / SAB)
    is_franchise_flagged bool not null default false,  -- true when business name matches a franchise keyword
    category_off_niche   bool not null default false,  -- true when Google's category didn't match the searched niche (flag, NOT a reject — migration 017)
    language_code   text,                              -- ISO 639-1; detected from review text
    place_id        text,
    latitude        numeric,
    longitude       numeric,
    country_code    text,                              -- ISO 3166-1 alpha-2 (lowercase); denormalized from batches.country_code

    -- campaign routing (migration 019)
    call_segment    text                               -- 3-segment routing: no_website | old_website | has_website
                    check (call_segment in ('no_website','old_website','has_website','liquidation','exhibitor','reputation')),
    source          text not null default 'scraped'    -- lead origin: scraped | csv | manual
                    check (source in ('scraped','csv','manual')),

    -- liquidation signal (migration 049) — why this business is a lead (WARN closure/layoff notice, etc.)
    signal_type       text check (signal_type in ('closure','layoff','bankruptcy','listing','unspecified','exhibitor','review_site')),
    signal_date       date,
    signal_source_url text,
    signal_meta       jsonb,

    -- enriched fields
    email           text,
    contact_page_url text,  -- the site's own contact page, found while crawling it (migration 052)
    contact_owner_name text,  -- owner / director as publicly listed (OpenAI contact finder, migration 053)
    contact_owner_role text,
    contact_sources  jsonb,   -- URLs the contact details came from (migration 053)
    tags             text[] not null default '{}',  -- CRM board tags, lower-case free text (migration 054)
    next_follow_up_at timestamptz,                  -- CRM: when the operator wants to touch this lead next (migration 054)
    assigned_to      text,                          -- CRM: who is handling the deal (migration 054)
    brand_color     text,
    logo_url        text,                        -- Brandfetch result OR monogram SVG data URI
    photos          jsonb default '[]'::jsonb,
    reviews         jsonb default '[]'::jsonb,
    service_areas   jsonb default '[]'::jsonb,   -- cities for /service-area page
    business_hours  jsonb,                       -- { mon: "8am-5pm", ... }

    -- qualifier filter result (set by stage 1)
    qualified         bool default true,         -- false → skipped by stage 2-4
    rejection_reason  text,                      -- e.g. 'good_website', 'rating<4.0'

    -- website audit (migration 016) — populated for leads that HAVE a real
    -- website. Drives the build-vs-improve offer split.
    website_score      int,                       -- 0-100, higher = healthier; null = not audited
    website_issues     jsonb not null default '[]'::jsonb,  -- ['no_https','not_mobile',...]
    needs_improvement  bool,                      -- true → pitch improve_website
    audited_at         timestamptz,

    -- offer routing (migration 016) — which of the 3 offers to pitch.
    primary_offer   text                          -- build_website | improve_website | voice_agent
                    check (primary_offer in ('build_website','improve_website','voice_agent','buy_inventory','booth_build','reputation_mgmt')),
    secondary_offer text                          -- universal attach (usually voice_agent)
                    check (secondary_offer in ('build_website','improve_website','voice_agent','buy_inventory','booth_build','reputation_mgmt')),
    offer_locked    bool not null default false,  -- true → operator override; router won't re-stomp
    segment_reviewed_at timestamptz,              -- stamped on any manual segment/offer pick; survives clearing offer_locked (audit: a human reviewed this)

    -- denormalized latest call state for the dashboard (system of record: call_attempts)
    call_status     text not null default 'none'
                    check (call_status in (
                        'none','queued','dialing','attempted','connected',
                        'no_answer','voicemail','completed','dnc',
                        'qualified','not_interested','bad_number','failed','unknown'  -- Voizo results (migration 045)
                    )),

    -- denormalized SMS + inbox journey state (migration 021; system of record: sms_messages / form_links)
    sms_status      text not null default 'none'
                    check (sms_status in ('none','queued','sent','delivered','failed','replied','opted_out')),
    inbox_status    text not null default 'none'
                    check (inbox_status in ('none','open','needs_reply','snoozed','closed')),
    inbox_owner     text,

    -- lifecycle suppression — leads in customer / unsubscribed / dnc are blocked from new batches
    lifecycle_stage text not null default 'prospect'
                    check (lifecycle_stage in (
                        'prospect','pitched','customer','unsubscribed','dnc','dead'
                    )),

    -- pipeline state
    stage           text not null default 'scraped'
                    check (stage in (
                        'scraped','enriched','generated','deployed','outreached',
                        'needs_email','replied','meeting_booked','meeting_done',
                        'improved','handed_over','closed_won','closed_lost','dead'
                    )),
    demo_url        text,
    custom_domain   text,                  -- attached at handover (e.g. joesplumbing.com)
    handover_mode   text                   -- 'attach' | 'transfer'
                    check (handover_mode in ('attach','transfer')),
    notes           text,                  -- operator scratch (meeting notes, requests)
    last_error      text,
    rebuild_started_at timestamptz,        -- set when "Rebuild" is clicked; cleared when stage 4 finishes. Drives the refresh-safe spinner.

    -- email verification (migration 029)
    verification_status          text,     -- valid | invalid | catch-all | unknown | null
    email_verified               boolean not null default false,
    verified_at                  timestamptz,
    verify_syntax_ok             boolean,
    verify_mx_ok                 boolean,
    verify_smtp_result           text,     -- pass | fail | timeout | catch_all
    verify_zerobounce_result     text,     -- api verdict string
    verify_millionverifier_result text,    -- api verdict string
    verify_hunter_result         text,     -- api verdict string

    -- demo-site screenshot, embedded inline in outreach emails 2+ (migration 034)
    screenshot_url        text,
    screenshot_captured_at timestamptz,

    -- screenshot-first email sequence state (migration 034)
    seq_status      text not null default 'none',  -- none | active | stopped | completed
    seq_step        int  not null default 0,       -- highest step sent (0..4)
    seq_next_step_at timestamptz,                   -- next step due; null unless active
    seq_sender_email text,                          -- pins the ladder to one mailbox
    seq_copy_overrides jsonb,                       -- operator-approved email wording by step (migration 059)
    seq_max_step     int,                           -- emails in a Send-email follow-up plan; null = classic sequence (060)
    ai_profile       jsonb,                         -- last "AI profile" (OpenAI web search summary + sources) (061)
    ai_profile_at    timestamptz,                   -- when that profile was made (061)
    website_review   jsonb,                         -- the OpenAI website check: verdict, reasons, pitch, checks, screenshot (069)
    website_reviewed_at timestamptz,                -- when that check ran (069)
    lead_score          int,                        -- OpenAI lead score 0–100 (076)
    lead_score_detail   jsonb,                      -- band, reasons, holding_back, model, usd, scored_at (076)
    lead_scored_at      timestamptz,                -- when it was scored (076)
    reply_category      text,                       -- the latest reply's AI category (078)
    last_reply_at       timestamptz,                -- when their latest human reply came (078)
    link_checks         jsonb,                      -- does the contact page open: { contact_page: {url, state, at} } (080)
    other_emails     jsonb,                         -- extra emails [{value,source,added_at}], newest first (062)
    other_phones     jsonb,                         -- extra phones [{value,source,added_at}], newest first (062)

    -- per-lead design override (migration 035)
    template_variant text,                          -- overrides batches.template_variant; null = inherit batch default

    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),

    unique (place_id, batch_id)
);

create index if not exists leads_batch_idx on leads(batch_id);
create index if not exists leads_stage_idx on leads(stage);
create index if not exists leads_email_idx on leads(email);
create index if not exists leads_country_code_idx on leads(country_code);
create index if not exists leads_primary_offer_idx on leads(primary_offer);
create index if not exists leads_call_status_idx on leads(call_status);
create index if not exists leads_call_segment_idx on leads(call_segment);
create index if not exists leads_inbox_status_idx on leads(inbox_status);
create index if not exists leads_verification_status_idx on leads(verification_status);
create index if not exists leads_seq_due_idx on leads(seq_next_step_at) where seq_status = 'active';
create index if not exists leads_lead_score_idx on leads (lead_score desc nulls last);  -- 076

-- ─────────── outreach_events ───────────
create table if not exists outreach_events (
    id          uuid primary key default uuid_generate_v4(),
    lead_id     uuid not null references leads(id) on delete cascade,
    kind        text not null,
    meta        jsonb default '{}'::jsonb,
    created_at  timestamptz not null default now()
);

create index if not exists outreach_events_lead_idx on outreach_events(lead_id);
create index if not exists outreach_events_kind_idx on outreach_events(kind);

-- ─────────── call_attempts (migration 016) ───────────
-- System of record for outbound voice outreach. One row per call attempt.
-- The denormalized leads.call_status mirrors the latest attempt's state.
create table if not exists call_attempts (
    id            uuid primary key default uuid_generate_v4(),
    lead_id       uuid not null references leads(id) on delete cascade,
    offer_pitched text
                  check (offer_pitched in ('build_website','improve_website','voice_agent')),
    provider      text not null default 'manual',   -- 'manual' | 'voizo' (migration 045) | legacy vapi/retell/bland/twilio
    status        text not null default 'queued'
                  check (status in ('queued','dialing','connected','no_answer','busy','voicemail',
                                    'completed','failed','canceled','unknown')),
    outcome       text
                  check (outcome in ('interested','not_interested','callback','wrong_number','do_not_call')),
    duration_sec    int,
    scheduled_at    timestamptz,
    started_at      timestamptz,
    ended_at        timestamptz,
    recording_url   text,
    transcript      text,
    script_snapshot text,
    meta            jsonb not null default '{}'::jsonb,
    -- Voizo (migration 045)
    campaign_id      uuid,                       -- → call_campaigns(id) on delete set null
    provider_call_id text,                       -- Voizo callId (the only handle)
    provider_status  text,                       -- raw Voizo status
    provider_outcome text,                       -- raw Voizo outcome label
    goal_reached     bool,
    voicemail        bool,
    ended_reason     text,
    answered_at      timestamptz,
    done             bool not null default false,
    processed_at     timestamptz,                -- set once by finalize (idempotency)
    last_polled_at   timestamptz,
    created_at      timestamptz not null default now()
);

create index if not exists call_attempts_lead_idx on call_attempts(lead_id);
create unique index if not exists call_attempts_provider_call_idx
  on call_attempts(provider, provider_call_id) where provider_call_id is not null;
create index if not exists call_attempts_open_idx on call_attempts(provider) where processed_at is null;
create index if not exists call_attempts_status_idx on call_attempts(status);

-- ─────────── call_campaigns (migration 019) ───────────
-- A saved calling job: picks leads by segment/source/filter and schedules them.
create table if not exists call_campaigns (
    id              uuid primary key default uuid_generate_v4(),
    name            text not null,
    source          text not null default 'app'
                    check (source in ('app','csv','manual')),
    segment         text                               -- optional extra filter
                    check (segment in ('no_website','old_website','has_website')),
    channel         text                               -- outreach channel (migration 024)
                    check (channel in ('voice_agent','sms','dm','email','call')),  -- 'call' = Voizo (045)
    country_code    text,                              -- app source filter
    category        text,                              -- app source filter (null = any)
    batch_id        uuid references batches(id) on delete set null,
    target_count    int,
    call_days       int[] not null default '{1,2,3,4,5}',   -- 1=Mon..7=Sun
    call_start_hour int  not null default 9  check (call_start_hour between 0 and 23),
    call_end_hour   int  not null default 20 check (call_end_hour   between 0 and 23),
    timezone        text,                              -- IANA, derived from country_code
    sender_email    text,                              -- email channel: which connected mailbox sends (migration 027)
    status          text not null default 'draft'
                    check (status in ('draft','building','active','paused','done')),
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);
create index if not exists call_campaigns_status_idx on call_campaigns(status);
create index if not exists call_campaigns_channel_idx on call_campaigns(channel);

-- ─────────── campaign_leads (migration 019) ───────────
-- Snapshot membership: which leads belong to a campaign + per-campaign call status.
create table if not exists campaign_leads (
    campaign_id uuid not null references call_campaigns(id) on delete cascade,
    lead_id     uuid not null references leads(id)          on delete cascade,
    status      text not null default 'pending'
                check (status in ('pending','called','interested','done','skipped','sent')),
    added_at    timestamptz not null default now(),
    call_attempts int not null default 0,       -- call channel retry schedule (migration 045)
    next_call_at  timestamptz,
    last_call_at  timestamptz,
    call_name     text,                         -- first name the AI agent greets by (migration 059)
    call_phone    text,                         -- test number typed in Call with AI; null = lead's phone (060)
    voizo_campaign_id text,                         -- Voizo script chosen for this queued call; null = default (064)
    primary key (campaign_id, lead_id)
);
create index if not exists campaign_leads_lead_idx on campaign_leads(lead_id);
create index if not exists campaign_leads_next_call_idx on campaign_leads(next_call_at);

-- ─────────── clients / brand brain (migration 046) ───────────
-- ── clients ───────────────────────────────────────────────────────────
create table if not exists clients (
    id               uuid primary key default uuid_generate_v4(),
    lead_id          uuid unique references leads(id) on delete set null,
    name             text not null,
    status           text not null default 'pilot'
                     check (status in ('pilot','active','paused','churned')),
    website_url      text,
    country_code     text,
    timezone         text,
    notes            text,
    brain_started_at timestamptz,
    current_version  int  not null default 0,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now()
);
create index if not exists clients_status_idx on clients(status);

-- ── client_sources: where a client's facts come from ──────────────────
create table if not exists client_sources (
    id              uuid primary key default uuid_generate_v4(),
    client_id       uuid not null references clients(id) on delete cascade,
    kind            text not null
                    check (kind in ('website','demo_site','facebook','instagram','google_maps','operator')),
    url             text,
    status          text not null default 'new'
                    check (status in ('new','crawled','partial','blocked','failed')),
    last_crawled_at timestamptz,
    last_error      text,
    page_count      int,
    intake          jsonb,                              -- operator kind only
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);
create index if not exists client_sources_client_idx on client_sources(client_id);
create unique index if not exists client_sources_unique_idx
    on client_sources(client_id, kind, coalesce(url, ''));

-- ── source_pages: crawled page text ───────────────────────────────────
create table if not exists source_pages (
    id         uuid primary key default uuid_generate_v4(),
    source_id  uuid not null references client_sources(id) on delete cascade,
    client_id  uuid not null references clients(id) on delete cascade,
    url        text not null,
    title      text,
    text       text,
    fetched_at timestamptz not null default now()
);
create index if not exists source_pages_source_idx on source_pages(source_id);
create index if not exists source_pages_client_idx on source_pages(client_id);

-- ── brand_profiles: versioned brand brain ─────────────────────────────
create table if not exists brand_profiles (
    id         uuid primary key default uuid_generate_v4(),
    client_id  uuid not null references clients(id) on delete cascade,
    version    int  not null,
    written_by text not null check (written_by in ('ai','operator')),
    state      text not null
               check (state in ('current','superseded','pending_review','discarded')),
    note       text,
    data       jsonb not null default '{}'::jsonb,
    job_id     uuid,
    created_at timestamptz not null default now(),
    unique (client_id, version)
);
create index if not exists brand_profiles_client_idx on brand_profiles(client_id);
create unique index if not exists brand_profiles_one_current_idx
    on brand_profiles(client_id) where state = 'current';

-- ── brand_products ────────────────────────────────────────────────────
create table if not exists brand_products (
    id          uuid primary key default uuid_generate_v4(),
    client_id   uuid not null references clients(id) on delete cascade,
    name        text not null,
    description text,
    price       text,
    category    text,
    featured    bool not null default false,
    sort        int  not null default 0,
    source      jsonb,
    confirmed   bool not null default false,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);
create index if not exists brand_products_client_idx on brand_products(client_id);

-- ── brand_assets: logos / photos / videos / documents ─────────────────
create table if not exists brand_assets (
    id           uuid primary key default uuid_generate_v4(),
    client_id    uuid not null references clients(id) on delete cascade,
    product_id   uuid references brand_products(id) on delete set null,
    kind         text not null check (kind in ('logo','photo','video','document')),
    origin       text not null
                 check (origin in ('upload','website','facebook','instagram','google_maps','lead','render')),
    status       text not null default 'ready'
                 check (status in ('pending','ready')),   -- pending = signed URL issued, not completed
    storage_path text,
    public_url   text,
    width        int,
    height       int,
    bytes        bigint,
    alt          text,
    tags         text[] not null default '{}',
    source_url   text,
    created_at   timestamptz not null default now()
);
create index if not exists brand_assets_client_idx on brand_assets(client_id);
create index if not exists brand_assets_product_idx on brand_assets(product_id);

-- ── generation_jobs: AI calls + cost ──────────────────────────────────
create table if not exists generation_jobs (
    id                uuid primary key default uuid_generate_v4(),
    client_id         uuid not null references clients(id) on delete cascade,
    kind              text not null,
    provider          text not null default 'gemini',
    model             text,
    status            text not null default 'running'
                      check (status in ('running','done','failed')),
    input             jsonb,
    output            jsonb,
    prompt_tokens     int,
    completion_tokens int,
    cost_usd          numeric,
    error             text,
    started_at        timestamptz not null default now(),
    finished_at       timestamptz
);
create index if not exists generation_jobs_client_idx on generation_jobs(client_id);

-- ─────────── creative studio (migration 047) ───────────
-- ── content_plans: one month plan per client ──────────────────────────
create table if not exists content_plans (
    id                    uuid primary key default uuid_generate_v4(),
    client_id             uuid not null references clients(id) on delete cascade,
    month                 date not null,
    platforms             text[] not null,
    posts_per_week        int  not null check (posts_per_week between 1 and 5),
    product_ids           uuid[] not null default '{}',
    ai_backgrounds        bool not null default true,
    status                text not null default 'planning'
                          check (status in ('planning','generating','ready','done')),
    concepts              jsonb not null default '[]'::jsonb,
    estimate_usd          numeric,
    confirmed_estimate_usd numeric,               -- 048: figure the operator confirmed on the last Generate (budget stop)
    generating_started_at timestamptz,
    heartbeat_at          timestamptz,
    pending_count         int  not null default 0,
    last_error            text,
    created_at            timestamptz not null default now(),
    updated_at            timestamptz not null default now(),
    unique (client_id, month)
);
create index if not exists content_plans_client_idx on content_plans(client_id);

-- ── creatives: one post (single image or carousel) ────────────────────
create table if not exists creatives (
    id              uuid primary key default uuid_generate_v4(),
    client_id       uuid not null references clients(id) on delete cascade,
    plan_id         uuid references content_plans(id) on delete set null,
    kind            text not null check (kind in ('image','carousel')),
    slot_date       date,
    platforms       text[] not null,
    template_key    text not null,
    product_id      uuid references brand_products(id) on delete set null,
    title           text,
    status          text not null default 'draft'
                    check (status in ('draft','rendering','ready','failed')),
    current_version int  not null default 0,
    concept_index   int,                                -- which plan concept this came from
    brief           text,                               -- single posts
    last_error      text,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);
create index if not exists creatives_client_idx on creatives(client_id);
create index if not exists creatives_plan_idx on creatives(plan_id);

-- ── creative_versions: versioned copy + renders ───────────────────────
create table if not exists creative_versions (
    id          uuid primary key default uuid_generate_v4(),
    creative_id uuid not null references creatives(id) on delete cascade,
    client_id   uuid not null references clients(id) on delete cascade,
    version     int  not null,
    state       text not null default 'draft'
                check (state in ('draft','approved','changes_requested','rejected','superseded')),
    inputs      jsonb not null default '{}'::jsonb,
    copy        jsonb not null default '{}'::jsonb,
    grounding   jsonb not null default '{}'::jsonb,
    renders     jsonb not null default '[]'::jsonb,
    ai          jsonb not null default '{}'::jsonb,
    note        text,
    created_at  timestamptz not null default now(),
    reviewed_at timestamptz,
    reviewed_by text,
    unique (creative_id, version)
);
create index if not exists creative_versions_creative_idx on creative_versions(creative_id);
create index if not exists creative_versions_client_idx on creative_versions(client_id);
create unique index if not exists creative_versions_one_approved_idx
    on creative_versions(creative_id) where state = 'approved';

-- ── creative_reviews: audit trail of operator/client decisions ────────
create table if not exists creative_reviews (
    id         uuid primary key default uuid_generate_v4(),
    version_id uuid not null references creative_versions(id) on delete cascade,
    client_id  uuid not null references clients(id) on delete cascade,
    action     text not null check (action in ('approve','reject','request_changes','edit')),
    note       text,
    actor      text not null default 'operator',
    created_at timestamptz not null default now()
);
create index if not exists creative_reviews_version_idx on creative_reviews(version_id);
create index if not exists creative_reviews_client_idx on creative_reviews(client_id);

-- ─────────── helpers ───────────
create or replace function count_leads_by_stage(p_batch_id uuid)
returns table (stage text, n bigint)
language sql stable as $$
    select stage, count(*)::bigint
    from leads
    where batch_id = p_batch_id
    group by stage
$$;

-- ─────────── Row-level security ───────────
-- This is a single-operator backend that talks to Supabase via the
-- SERVICE_ROLE key, which already bypasses RLS by design. Leaving RLS
-- on (Supabase enables it by default on new projects) just produces
-- confusing "violates row-level security policy" errors when a stale
-- anon key sneaks in. Explicitly disable so it can't bite us.
alter table if exists batches          disable row level security;
alter table if exists leads            disable row level security;
alter table if exists outreach_events  disable row level security;
alter table if exists call_attempts    disable row level security;
alter table if exists call_campaigns   disable row level security;
alter table if exists campaign_leads   disable row level security;
alter table if exists campaign_leads   disable row level security;
alter table if exists clients          disable row level security;
alter table if exists client_sources   disable row level security;
alter table if exists source_pages     disable row level security;
alter table if exists brand_profiles   disable row level security;
alter table if exists brand_products   disable row level security;
alter table if exists brand_assets     disable row level security;
alter table if exists generation_jobs  disable row level security;
alter table if exists content_plans     disable row level security;
alter table if exists creatives         disable row level security;
alter table if exists creative_versions disable row level security;
alter table if exists creative_reviews  disable row level security;

-- updated_at trigger
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
    new.updated_at = now();
    return new;
end$$;

drop trigger if exists batches_updated on batches;
create trigger batches_updated before update on batches
for each row execute function set_updated_at();

drop trigger if exists leads_updated on leads;
create trigger leads_updated before update on leads
for each row execute function set_updated_at();

drop trigger if exists call_campaigns_updated on call_campaigns;
create trigger call_campaigns_updated before update on call_campaigns
for each row execute function set_updated_at();

drop trigger if exists clients_updated on clients;
create trigger clients_updated before update on clients
for each row execute function set_updated_at();

drop trigger if exists client_sources_updated on client_sources;
create trigger client_sources_updated before update on client_sources
for each row execute function set_updated_at();

drop trigger if exists brand_products_updated on brand_products;
create trigger brand_products_updated before update on brand_products
for each row execute function set_updated_at();

drop trigger if exists content_plans_updated on content_plans;
create trigger content_plans_updated before update on content_plans
for each row execute function set_updated_at();

drop trigger if exists creatives_updated on creatives;
create trigger creatives_updated before update on creatives
for each row execute function set_updated_at();

-- ─────────── email_accounts ───────────
create table if not exists email_accounts (
    id                  uuid primary key default uuid_generate_v4(),
    email               text unique not null,
    from_name           text,
    provider            text,
    auth_type           text,
    email_provider      text,
    smtp_host           text,
    smtp_port           int,
    smtp_user           text,
    smtp_password       text,
    smtp_secure         text check (smtp_secure in ('ssl', 'tls')),
    imap_host           text,
    imap_port           int,
    imap_user           text,
    imap_pass           text,
    imap_last_uid       bigint,
    imap_last_synced_at timestamptz,
    status              text not null default 'active'
                        check (status in ('active', 'paused', 'error')),
    daily_cap           int,
    hourly_cap          int,
    is_cold_sender      bool not null default true,
    warmup_enabled      bool not null default true,
    warmup_started_at   timestamptz,
    warmup_target_cap   int not null default 50,
    warmup_ramp_days    int not null default 21,
    paused_reason       text,                       -- why it was paused, in plain words (077)
    paused_at           timestamptz,                -- when (077)
    paused_by           text check (paused_by in ('auto', 'operator')),  -- the health check or a person (077)
    resumed_at          timestamptz,                -- last Resume: the health window starts here (077)
    created_at          timestamptz not null default now()
);

alter table if exists email_accounts disable row level security;

-- ─────────── email_messages (migration 025) ───────────
-- Every outbound + inbound email, so the Inbox can show sent→replied threads.
-- Inbound is fetched from IMAP by /api/email/sync, matched to a lead by sender.
create table if not exists email_messages (
    id               uuid primary key default uuid_generate_v4(),
    lead_id          uuid references leads(id) on delete cascade,
    email_account_id uuid references email_accounts(id) on delete set null,
    direction        text not null default 'outbound'
                     check (direction in ('outbound', 'inbound')),
    message_id       text,
    in_reply_to      text,
    from_addr        text,
    to_addr          text,
    subject          text,
    body_text        text,
    body_snippet     text,
    provider_uid     text,
    status           text not null default 'received'
                     check (status in ('sent', 'failed', 'received')),
    -- AI reply handling (078): a human reply's category, summary and draft answer (never sent by the AI)
    ai_state         text check (ai_state in ('pending', 'drafting', 'done', 'failed')),
    ai_claimed_at    timestamptz,
    ai_category      text,
    ai_summary       text,
    ai_draft_body    text,
    ai_referral      jsonb,
    ai_at            timestamptz,
    ai_usd           numeric,
    ai_error         text,
    ai_attempts      int not null default 0,
    created_at       timestamptz not null default now()
);
create index if not exists email_messages_lead_idx on email_messages (lead_id, created_at desc);
create index if not exists email_messages_direction_idx on email_messages (direction, created_at desc);
create unique index if not exists email_messages_uid_uq
    on email_messages (email_account_id, provider_uid)
    where provider_uid is not null;
alter table if exists email_messages disable row level security;

-- ─────────── test_calls ───────────
-- Persisted in-browser /test-call conversations (transcript + recording) so the whole team can
-- review them in the app instead of a local .txt download. See migration 020_test_calls.sql.
create table if not exists test_calls (
    id               uuid primary key default uuid_generate_v4(),
    vapi_call_id     text,
    agent_id         text,
    transcript       jsonb not null default '[]',
    recording_url    text,
    summary          text,
    duration_seconds int,
    created_at       timestamptz not null default now()
);
create index if not exists test_calls_created_at_idx on test_calls(created_at desc);
alter table if exists test_calls disable row level security;

-- ─────────── social_accounts (migration 028) ───────────
-- The dedicated social handle(s) the team DMs leads from (shared org-wide).
-- Reference/config for the assisted-DM worklist — Meta blocks automated cold DMs,
-- so this records WHICH account everyone sends from, not an integration.
create table if not exists social_accounts (
    id           uuid primary key default uuid_generate_v4(),
    platform     text not null default 'instagram'
                 check (platform in ('instagram','facebook','tiktok','linkedin','twitter','other')),
    handle       text not null,
    profile_url  text,
    label        text,
    status       text not null default 'active'
                 check (status in ('active','paused')),
    created_at   timestamptz not null default now()
);
create index if not exists social_accounts_status_idx on social_accounts (status, created_at desc);
alter table if exists social_accounts disable row level security;

-- ─────────── domain_email_intel (migration 029) ───────────
-- Per-domain catch-all / MX / provider cache. Reused for 7 days so verification
-- skips repeated DNS lookups for the same domain. RLS off — same service-role key.
create table if not exists domain_email_intel (
    domain        text primary key,
    mx_top        text,
    provider_type text,             -- google_workspace | outlook365 | cpanel_or_other
    is_catch_all  boolean,
    checked_at    timestamptz not null default now()
);
alter table if exists domain_email_intel disable row level security;

-- ─────────── connected journey (migration 021) ───────────
-- interested call → SMS one-time link → short form → lead inbox. STOP/DNC suppression.

create table if not exists suppressions (
    id          uuid primary key default uuid_generate_v4(),
    lead_id     uuid references leads(id) on delete set null,
    phone_e164  text not null,
    channel     text not null default 'all' check (channel in ('voice','sms','all')),
    reason      text,
    created_at  timestamptz not null default now(),
    unique (phone_e164, channel)
);
alter table if exists suppressions disable row level security;

create table if not exists sms_messages (
    id              uuid primary key default uuid_generate_v4(),
    lead_id         uuid references leads(id) on delete cascade,
    direction       text not null default 'outbound' check (direction in ('outbound','inbound')),
    provider        text not null default 'mobivate',
    provider_msg_id text,
    to_number       text,
    from_number     text,
    body            text,
    status          text not null default 'queued'
                    check (status in ('queued','sent','delivered','failed','received')),
    cost_usd        numeric(10,4),
    dedupe_key      text,
    meta            jsonb,
    created_at      timestamptz not null default now(),
    unique (lead_id, dedupe_key)
);
create index if not exists sms_messages_lead_idx on sms_messages(lead_id);
create index if not exists sms_messages_provider_msg_idx on sms_messages(provider_msg_id);
alter table if exists sms_messages disable row level security;

create table if not exists form_links (
    id               uuid primary key default uuid_generate_v4(),
    lead_id          uuid not null references leads(id) on delete cascade,
    call_attempt_id  uuid references call_attempts(id) on delete set null,
    token_hash       text not null unique,
    status           text not null default 'issued'
                     check (status in ('issued','opened','submitted','expired','revoked')),
    expires_at       timestamptz not null,
    opened_at        timestamptz,
    consumed_at      timestamptz,
    issued_by        text,
    created_at       timestamptz not null default now()
);
create unique index if not exists form_links_active_per_lead
    on form_links(lead_id) where status in ('issued','opened');
alter table if exists form_links disable row level security;

create table if not exists form_submissions (
    id            uuid primary key default uuid_generate_v4(),
    lead_id       uuid not null references leads(id) on delete cascade,
    form_link_id  uuid references form_links(id) on delete set null,
    answers       jsonb not null default '{}',
    created_at    timestamptz not null default now()
);
create index if not exists form_submissions_lead_idx on form_submissions(lead_id);
alter table if exists form_submissions disable row level security;

-- Reels rendered from a month's approved posts (Creative Studio video, migration 055).
create table if not exists creative_videos (
    id            uuid primary key default gen_random_uuid(),
    client_id     uuid not null references clients(id) on delete cascade,
    month         date not null,
    creative_ids  uuid[] not null default '{}',
    settings      jsonb not null default '{}'::jsonb,
    status        text not null default 'queued'
                  check (status in ('queued','rendering','ready','failed')),
    started_at    timestamptz,
    finished_at   timestamptz,
    duration_sec  numeric,
    storage_path  text,
    public_url    text,
    bytes         bigint,
    last_error    text,
    created_at    timestamptz not null default now()
);
alter table if exists creative_videos disable row level security;
create index if not exists creative_videos_client_month_idx on creative_videos (client_id, month, created_at desc);

-- Competitor Ad Library (migration 056): pull requests + one row per Meta Ad Library ad.
create table if not exists ad_pulls (
    id            uuid primary key default gen_random_uuid(),
    source        text not null default 'meta',
    source_url    text,
    query         text,
    country       text,
    media_type    text not null default 'all' check (media_type in ('all','video','image')),
    active_only   boolean not null default true,
    max_results   int  not null default 50,
    client_id     uuid references clients(id) on delete set null,
    status        text not null default 'queued' check (status in ('queued','running','done','failed')),
    found         int  not null default 0,
    cost_usd      numeric,
    last_error    text,
    started_at    timestamptz,
    finished_at   timestamptz,
    created_at    timestamptz not null default now()
);
alter table if exists ad_pulls disable row level security;
create index if not exists ad_pulls_created_idx on ad_pulls (created_at desc);

create table if not exists competitor_ads (
    id                uuid primary key default gen_random_uuid(),
    pull_id           uuid references ad_pulls(id) on delete set null,
    client_id         uuid references clients(id) on delete set null,
    source            text not null default 'meta',
    source_ad_id      text not null,
    page_id           text,
    page_name         text,
    page_url          text,
    page_category     text,
    ad_library_url    text,
    title             text,
    body              text,
    link_url          text,
    link_description  text,
    cta_text          text,
    display_format    text,
    media_kind        text not null default 'unknown' check (media_kind in ('video','image','carousel','unknown')),
    image_urls        jsonb not null default '[]'::jsonb,
    video_url         text,
    thumbnail_url     text,
    stored_thumbnail_url text,
    stored_image_urls jsonb not null default '[]'::jsonb,
    stored_video_url  text,
    platforms         text[] not null default '{}',
    started_at        timestamptz,
    ended_at          timestamptz,
    is_active         boolean,
    saved             boolean not null default false,
    tags              text[] not null default '{}',
    notes             text,
    analysis          jsonb,
    remakes           jsonb not null default '[]'::jsonb,
    raw               jsonb,
    created_at        timestamptz not null default now(),
    updated_at        timestamptz not null default now(),
    unique (source, source_ad_id)
);
alter table if exists competitor_ads disable row level security;
create index if not exists competitor_ads_pull_idx on competitor_ads (pull_id);
create index if not exists competitor_ads_saved_idx on competitor_ads (saved, created_at desc);
create index if not exists competitor_ads_page_idx on competitor_ads (page_name);

-- CRM notes: append-only, shown on the /crm side panel timeline (migration 054).
create table if not exists lead_notes (
    id          uuid primary key default gen_random_uuid(),
    lead_id     uuid not null references leads(id) on delete cascade,
    body        text not null,
    author      text,
    created_at  timestamptz not null default now()
);
alter table if exists lead_notes disable row level security;
create index if not exists lead_notes_lead_idx on lead_notes (lead_id, created_at desc);

create table if not exists webhook_events (
    id                 uuid primary key default uuid_generate_v4(),
    provider           text not null,
    provider_event_id  text not null,
    received_at        timestamptz not null default now(),
    payload            jsonb,
    unique (provider, provider_event_id)
);
alter table if exists webhook_events disable row level security;

-- ─────────── service_health (migration 058) ───────────
-- Last real outcome per external service, so the dashboard can warn when AI research is unavailable.
create table if not exists service_health (
    service     text primary key,
    ok          boolean not null,
    code        text,
    message     text,
    updated_at  timestamptz not null default now()
);

-- ── Saved email templates with version history + Voizo voice agents (migration 064) ──
create table if not exists email_templates (
    id           uuid primary key default gen_random_uuid(),
    name         text not null,
    service_key  text,
    subject      text not null,
    body         text not null,
    follow_up_1  text not null default '',
    follow_up_2  text not null default '',
    follow_up_3  text not null default '',          -- third follow-up (070)
    follow_up_subject_1 text not null default '',   -- follow-up subjects; '' = "Re: <subject>" (070)
    follow_up_subject_2 text not null default '',
    follow_up_subject_3 text not null default '',
    version      int  not null default 1,
    archived     boolean not null default false,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);
create table if not exists email_template_versions (
    id           uuid primary key default gen_random_uuid(),
    template_id  uuid not null references email_templates(id) on delete cascade,
    version      int  not null,
    name         text not null,
    service_key  text,
    subject      text not null,
    body         text not null,
    follow_up_1  text not null default '',
    follow_up_2  text not null default '',
    follow_up_3  text not null default '',          -- third follow-up (070)
    follow_up_subject_1 text not null default '',   -- follow-up subjects; '' = "Re: <subject>" (070)
    follow_up_subject_2 text not null default '',
    follow_up_subject_3 text not null default '',
    note         text,
    created_at   timestamptz not null default now(),
    unique (template_id, version)
);
create table if not exists voice_agents (
    id                uuid primary key default gen_random_uuid(),
    name              text not null,
    voizo_campaign_id text not null unique,
    script_builder_url text,
    notes             text,
    is_default        boolean not null default false,
    archived          boolean not null default false,
    created_at        timestamptz not null default now(),
    updated_at        timestamptz not null default now()
);

-- contact_form_runs (migration 065)
create table if not exists contact_form_runs (
    id               uuid primary key default gen_random_uuid(),
    lead_id          uuid not null references leads(id) on delete cascade,
    status           text not null default 'looking'
                     check (status in ('looking','ready','no_form','sending','sent','blocked','failed','unknown','cancelled')), -- 'cancelled' = migration 073
    contact_url      text,
    form_shot_url    text,                 -- their form, before we touch it
    filled_shot_url  text,                 -- filled in, just before Send
    result_shot_url  text,                 -- their page after Send
    sender_email     text,
    sender_name      text,
    subject          text,
    message          text,
    offer_key        text,
    fields           jsonb,                -- [{name, value}] as filled
    reason           text,                 -- plain words: why blocked / failed
    usd              numeric(8,4),
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now(),
    sent_at          timestamptz,
    worker_started_at timestamptz          -- set once by the worker that takes a send: a second worker for the same run stops
);

create index if not exists contact_form_runs_lead_idx on contact_form_runs (lead_id, created_at desc);

-- email_tests (migration 066): wording tests — two versions of one offer's email, taking turns in Send email.
-- a_key / b_key = "service:<offer>" (ready-made email) or "saved:<email_templates.id>". The version each send used is
-- recorded on the send (outreach_events.meta.email_used: key, label, version, edited, test_id, variant).
create table if not exists email_tests (
    id           uuid primary key default gen_random_uuid(),
    service_key  text not null,
    a_key        text not null,
    b_key        text not null,
    a_label      text not null,
    b_label      text not null,
    status       text not null default 'running' check (status in ('running', 'done')),
    winner       text check (winner in ('A', 'B')),
    started_at   timestamptz not null default now(),
    ended_at     timestamptz,
    created_at   timestamptz not null default now()
);

create unique index if not exists email_tests_one_running_per_offer on email_tests (service_key) where status = 'running';
create index if not exists email_tests_started_idx on email_tests (started_at desc);

-- call_campaigns, batch email settings (migration 067): "Email this batch" sends Send email's offers.
alter table call_campaigns add column if not exists email_mode  text not null default 'classic'; -- 'classic' | 'offers'
alter table call_campaigns add column if not exists daily_limit int check (daily_limit between 1 and 500);
alter table call_campaigns add column if not exists follow_ups  int not null default 0 check (follow_ups between 0 and 3); -- 0–3 since 072
alter table call_campaigns add column if not exists include_eu  boolean not null default false;
alter table call_campaigns add column if not exists email_choice jsonb not null default '{}'::jsonb;

-- automation (migration 068): auto-start batch emails, automatic contact forms, daily batches.
alter table batches add column if not exists auto_email_at          timestamptz;   -- when the batch email auto-starts
alter table batches add column if not exists auto_email_state       text;          -- waiting | cancelled | started | skipped
alter table batches add column if not exists auto_email_note        text;          -- why it was skipped
alter table batches add column if not exists auto_email_campaign_id uuid references call_campaigns(id) on delete set null;
alter table batches add column if not exists schedule_id            uuid;          -- the batch_schedules row that made it
alter table batches add column if not exists scheduled_for          date;          -- New York date of a scheduled batch (unique: one a day)
alter table call_campaigns add column if not exists contact_forms boolean not null default false;
alter table contact_form_runs add column if not exists source text not null default 'manual';  -- manual | auto
create table if not exists batch_schedules (
    id            uuid primary key default gen_random_uuid(),
    niche         text not null,
    city          text not null,
    country_code  text not null default 'us',
    active        boolean not null default true,
    last_run_at   timestamptz,
    last_batch_id uuid references batches(id) on delete set null,
    created_at    timestamptz not null default now()
);


-- RateUp test contact form (071): what /test-form received (testing the AI contact-form sender safely).
create table if not exists test_form_messages (
    id          uuid primary key default gen_random_uuid(),
    name        text not null default '',
    email       text not null default '',
    phone       text not null default '',
    subject     text not null default '',
    message     text not null default '',
    created_at  timestamptz not null default now()
);
create index if not exists test_form_messages_created_idx on test_form_messages(created_at desc);

-- ─────────── brain jobs (074) ───────────
-- Authoritative definition: db/migrations/074_brain_jobs.sql (brain_jobs, brain_job_leads, batches.brain_job_id,
-- contact_form_runs.source adds 'brain').
create table if not exists brain_jobs (
    id                 uuid primary key default uuid_generate_v4(),
    command            text not null,
    intent             text not null check (intent in ('find_and_work', 'work_batch')),
    status             text not null default 'asking'
                       check (status in ('asking','searching','planning','review','running','paused','done','cancelled','failed')),
    ask                jsonb not null default '{}'::jsonb,
    settings           jsonb not null default '{}'::jsonb,
    batch_id           uuid references batches(id) on delete set null,
    email_campaign_id  uuid,
    spent_usd          numeric(10,4) not null default 0,
    notice             text,
    approved_at        timestamptz,
    created_at         timestamptz not null default now(),
    updated_at         timestamptz not null default now(),
    progress        jsonb,                 -- live steps + one live line while it judges (079)
    brief           text,                  -- attached briefs' text, given to the AI as data (081)
    attachments     jsonb,                 -- what each attached file gave (081)
    import_rows     jsonb                  -- an attached list's rows until Start / Cancel (081)
);
create index if not exists brain_jobs_status_idx on brain_jobs (status, created_at desc);
create index if not exists brain_jobs_batch_idx on brain_jobs (batch_id);
alter table if exists brain_jobs disable row level security;

create table if not exists brain_job_leads (
    job_id            uuid not null references brain_jobs(id) on delete cascade,
    lead_id           uuid not null references leads(id) on delete cascade,
    decision          text not null check (decision in ('contact', 'skip')),
    offer             text,
    channels          text[] not null default '{}',
    allowed_offers    text[] not null default '{}',
    allowed_channels  text[] not null default '{}',
    reason            text,
    source            text not null check (source in ('ai', 'rule', 'default')),
    approved          boolean not null default false,
    first_touch_at    timestamptz,
    form_state        text,          -- pending | sending | sent | needs_person | failed | skipped
    call_due_at       timestamptz,
    call_state        text,          -- pending | queued | skipped
    outcome           text,          -- win | stopped | done
    outcome_reason    text,
    email             jsonb,         -- 082: the lead's own template / wording from the plan ({key, subject, body})
    -- 084: the sample website built at Approve (null = none needed). waiting | building | built | failed (HELD: nothing
    -- is sent; sample_note says why) | skipped (operator: "Send without a sample")
    sample_state      text check (sample_state in ('waiting', 'building', 'built', 'failed', 'skipped')),
    sample_note       text,
    sample_at         timestamptz,
    updated_at        timestamptz not null default now(),
    primary key (job_id, lead_id)
);
create index if not exists brain_job_leads_lead_idx on brain_job_leads (lead_id);
create index if not exists brain_job_leads_sample_idx on brain_job_leads (sample_state) where sample_state in ('waiting', 'building', 'failed');
alter table if exists brain_job_leads disable row level security;

alter table batches add column if not exists brain_job_id uuid;

alter table contact_form_runs drop constraint if exists contact_form_runs_source_check;
alter table contact_form_runs add constraint contact_form_runs_source_check check (source in ('manual', 'auto', 'brain'));

-- ─────────── app settings / Test mode (075) ───────────
-- Authoritative definition: db/migrations/075_test_mode.sql. Key 'test_mode' = {on, emails[], phones[], hosts[]}.
create table if not exists app_settings (
    key         text primary key,
    value       jsonb not null default '{}'::jsonb,
    updated_at  timestamptz not null default now()
);

-- ── Test label (085, 1 Dec 2026) ─────────────────────────────────────────────────────────────────────────────────
-- batches.is_test / leads.is_test: test batches and their leads stay in the lists with a "Test" label and are left
-- out of every number (Today, Analytics, Revenue, Status, CRM). A new batch takes Test mode's state, a new lead its
-- batch's label, and switching a batch switches its leads (triggers below). See db/migrations/085_test_data.sql.
alter table batches add column if not exists is_test boolean not null default false;
alter table leads add column if not exists is_test boolean not null default false;

create index if not exists leads_is_test_idx on leads (is_test) where is_test;
create index if not exists batches_is_test_idx on batches (is_test) where is_test;

-- Is Test mode on right now? (the same fail-closed reading as every send point)
create or replace function test_mode_is_on() returns boolean
language sql stable as $$
  select coalesce((select (value->>'on')::boolean from app_settings where key = 'test_mode'), true);
$$;

create or replace function batches_label_test() returns trigger
language plpgsql as $$
begin
  new.is_test := test_mode_is_on();
  return new;
end $$;

drop trigger if exists batches_label_test on batches;
create trigger batches_label_test before insert on batches
  for each row execute function batches_label_test();

create or replace function leads_label_test() returns trigger
language plpgsql as $$
begin
  if new.batch_id is not null then
    new.is_test := coalesce((select b.is_test from batches b where b.id = new.batch_id), false);
  else
    new.is_test := test_mode_is_on();
  end if;
  return new;
end $$;

drop trigger if exists leads_label_test on leads;
create trigger leads_label_test before insert on leads
  for each row execute function leads_label_test();

create or replace function batches_spread_test() returns trigger
language plpgsql as $$
begin
  if new.is_test is distinct from old.is_test then
    update leads set is_test = new.is_test where batch_id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists batches_spread_test on batches;
create trigger batches_spread_test after update of is_test on batches
  for each row execute function batches_spread_test();

-- A lead's stage history follows the lead (deleting a lead used to be refused).
alter table lead_stage_events drop constraint if exists lead_stage_events_lead_id_fkey;
alter table lead_stage_events add constraint lead_stage_events_lead_id_fkey
  foreign key (lead_id) references leads(id) on delete cascade;
