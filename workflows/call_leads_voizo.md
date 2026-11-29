# Workflow — AI calls via Voizo (the "Call" campaign channel)

**Objective:** call a campaign's leads with Voizo's AI voice agent, one at a time,
and route every result back onto the lead, without ever re-calling someone who said
no, asked not to be called, or just said yes.

**Owner code:**
- `web/lib/services/voizo.ts`: the API client.
- `web/lib/calls/route-result.ts`: pure rules that decide what each result means for the lead.
- `web/lib/pipeline/call-scheduler.ts`: the worker.
- `web/lib/phone.ts`: E.164 formatting.

**Runs on:** Cloud Run `MODE=call`, fired every 15 min by the Cloud Scheduler job `voizo-call-tick`.

**Schema:** migration `045_voizo_calls.sql`.

---

## Division of labour

| Voizo owns | We own |
|---|---|
| placing one call, the script, the calling-hours window, the 100/day cap, one-at-a-time | who to call, order, retries, when to stop, follow-up, the lead's state |

Voizo **never** texts, emails, retries or calls us back. Everything we learn, we poll.

## Operator flow

1. **New campaign → channel "AI call"**. Only leads with a phone number are offered. Our voice
   do-not-call list (`suppressions`, channel `voice`/`all`) and `dnc`/`unsubscribed` leads are dropped.
2. Set the campaign's **days and hours**. These are checked in the campaign timezone on top of
   Voizo's own window, so a call only goes out when both are open.
3. Open the campaign and press **Activate**. The next tick starts dialling. **Pause** stops new
   dials right away; a call already ringing finishes and is still recorded.

## What the agent knows (the call preview)

Call with AI (lead page / Leads list, one lead or up to 25 ticked) opens `CallPreviewModal` first. Voizo's Dial API
accepts only `phone`, `name` (first name, spoken in the greeting) and `clientRef`; the rest of the conversation is
ONE fixed script on the Voizo campaign. So the preview shows the number exactly as dialled (E.164), the Voizo
campaign name, hours, quota, queue and retry rule, and says plainly that the agent does not know the business,
offer, demo site or website. To make the agent mention the business or offer, Voizo itself must accept more per-call fields.

**No name (25 Nov 2026, Meny):** every Voizo script now opens "Hi, how are you? Lucas here from RateUp. Quick
question: …" and never uses the person's name, so the preview and Test voice agent no longer ask for one and send
`greeting_name: null` (`campaign_leads.call_name` stays null; the dialler sends no `name`). Voizo still accepts
`name` and ignores it. The plumbing (`call_name`, `lib/calls/greeting-name.ts`) is kept in case names come back.
Agents also stop pitching after a first "no".

**Talking points (25 Nov 2026, Meny: "say the same as the email"):** every call (real and browser test) sends
`variables.talkingPoints`: the email for the call's offer as one paragraph of prose (subject first; greeting,
sign-off, links and unsubscribe lines dropped; ≤ 500 chars cut at a sentence; Voizo REFUSES longer with 400
`variable_too_long`, so `lib/calls/talking-points.ts` guarantees it). Source: the last email the lead got
(`email_messages`, its offer from `outreach_events.meta.email_used` / a saved template's `service_key`) when it was
for the same offer, else that offer's ready-made email (`serviceEmail`). The offer = the picked agent's Voizo script
offer (`offerOfVoizoCampaign`, GET /scripts cached 10 min), else `defaultVoiceOffer`. Any lookup failure = no talking
points, the call still goes (`talkingPointsFor`). Voizo uses it as background for the pitch only, never a {{token}},
never read aloud. Open question (Voizo can't test it): on the first test calls, listen for the agent reciting it; if
it does, send Voizo the time / session.

## Our own calling hours (29 Nov 2026)

Voizo accepts our shadow calls 24/7 (operator asked the Voizo team); the app enforces calling hours itself: a live call
is dialled only Monday–Friday `CALL_START_HOUR`–`CALL_END_HOUR` (9–17) in the **lead's** local time (US by the state in
the address, else the country's zone: `lib/calls/lead-hours.ts`). Outside them the queue entry waits (`next_call_at` =
the next open quarter hour). Test mode calls any time (they ring a tester). Until Voizo drops its own window, Voizo can
still refuse a dial outside its hours.

## One tick (`runCallTick`)

```
0. Voizo not configured → no-op.
1. Reconcile: poll every unfinished Voizo call_attempt. Done → finalize.
   Older than 15 min and still not done → finalize as "unknown" (retryable).
2. Loop while ≥ 4 min of the tick budget remains (default budget 12 min):
   a. GET /status. shadow !== true → ABORT (never dial outside the shadow campaign).
      Not ready (window shut / cap hit / a call in flight) → stop the tick.
   b. Pick the next due member of an ACTIVE call campaign whose own window is open:
      status pending|called, next_call_at null or past, attempts < max.
      Gate the lead: phone formats to E.164; not suppressed; not GDPR-country;
      not already qualified / not_interested / bad_number / dnc.
   c. Claim it (next_call_at = now + 30 min) so a parallel tick can't take it too.
   d. POST /calls (never retried; a lost response would double-dial) → write call_attempts row + `call_placed`.
   e. Poll every 15 s until done (max 15 min, or until the tick budget ends;
      the next tick's reconcile step picks up an unfinished call).
   f. Finalize (below).
```

## Finalize is idempotent on the call

`call_attempts.processed_at` is claimed with a conditional update (`where processed_at is null`).
Only the caller that wins the claim writes the lead and member state and the event. Polling the same finished
call twice can never fire the handoff twice.

## Result routing (`routeCallResult`)

| Voizo result | Member (`campaign_leads.status`) | `leads.call_status` | Other effects | Event |
|---|---|---|---|---|
| `goalReached: true` | `interested` | `qualified` | stop email sequence · `inbox_status=needs_reply` (shows in the Inbox for a human to follow up) | `call_qualified` |
| `not_interested` / `declined_offer` | `done` | `not_interested` | stop email sequence · never re-queued | `call_declined` |
| `wrong_number` | `done` | `bad_number` | never re-queued | `call_bad_number` |
| `no_answer` / `busy` / `voicemail` / `failed` / `canceled` / unknown | `called`, retry in 24 h, until 3 attempts, then `done` | `no_answer` · `voicemail` · `failed` · `unknown` | — | `call_unreached` |

**Qualified is not won.** `goalReached` is a model's reading of a call. The lead's
pipeline `stage` is untouched. A human listens and follows up from the Inbox. There is
**no automatic follow-up send** yet. That is deliberate for the first batch (see the brief:
"put a person in the loop"). Wire one in only after ~20 goal-reached calls have been reviewed.

## Dial refusals (`classifyDialRefusal`)

| Code | Action |
|---|---|
| `suppressed` (409) | add phone to `suppressions` (channel `voice`) · `call_status=dnc` · member `skipped` · never retried |
| `invalid_phone` (400) | `call_status=bad_number` · member `skipped` |
| `already_in_progress` (409) | release lead (retry in 1 h), try the next |
| `busy` (429) | release lead, end the tick (a call is live) |
| `daily_cap_reached` / `outside_call_window` (429) | release lead, end the tick |
| `provider_error` (502) | counts as an attempt; retry on the 24 h schedule |
| `*_unverifiable` / `db_error` (503) | release lead (NOT called), end the tick |
| `campaign_unusable` (409) / `unauthorized` (401) / `bad_request` | **ABORT**: release lead, log error; tell Chris. Retrying won't help |
| network error / no response | the call **may** have been placed: record an `unknown` attempt, retry on the 24 h schedule (never re-dial at once) |

## Setup (once)

1. Voizo side is done by Chris: shadow test campaign, `source='api'`, Draft.
2. Add `VOIZO_API_KEY` to the repo-root `.env` (+ Vercel env for the dashboard status panel).
   Optional: `VOIZO_API_BASE`, `VOIZO_MAX_ATTEMPTS`, `VOIZO_RETRY_HOURS`, `CALL_TICK_BUDGET_MINUTES`.
3. Apply `db/migrations/045_voizo_calls.sql`.
4. Redeploy the job (`bash scripts/deploy-cloud-run-job.sh`, which syncs `VOIZO_API_KEY` to Secret Manager).
5. Create the scheduler (operator, once):
   ```
   gcloud scheduler jobs create http voizo-call-tick --location=us-central1 \
     --schedule="*/15 * * * *" --http-method=POST \
     --uri="https://run.googleapis.com/v2/projects/$GCP_PROJECT_ID/locations/us-central1/jobs/lead-batch-runner:run" \
     --message-body='{"overrides":{"containerOverrides":[{"env":[{"name":"MODE","value":"call"}]}]}}' \
     --oauth-service-account-email="$GCP_SERVICE_ACCOUNT_EMAIL"
   ```
   Pause all calling: `gcloud scheduler jobs pause voizo-call-tick --location=us-central1`.

## Before the first live call (checklist from the Voizo brief)

`npx tsx scripts/voizo-check.ts` checks status only. `--dial=+1... --name=Chris` dials ONE number and polls it.

- [ ] status shows `ready: true` **and** `shadow: true`
- [ ] dial your own mobile; the agent greets you by the name you sent
- [ ] no SMS and no email arrive from Voizo
- [ ] the call is not on Voizo's dashboard / Campaigns / Live Activity
- [ ] the call reaches `done: true` with a sane `outcome`
- [ ] `--dial=+123` is refused `400 invalid_phone`
- [ ] a second dial while one is live returns `429 busy`
- [ ] polling a finished call twice does not fire the handoff twice (covered by `processed_at`)

---

## Test voice agent (20 Nov 2026)

Lead page / Leads-list row → **Test voice agent** (`components/outreach/VoiceTestModal.tsx`): a browser call to the Voizo
agent through Vapi, like Script Builder's test call. **No number is dialled**, so any lead, any country, any time.
`POST /api/leads/:id/voice-test` mints a single-use Voizo session (`POST /api/v1/test-calls`, 10 min, 50/campaign/day)
with the lead's details; the browser passes its `assistantOverrides` to `@vapi-ai/web` **unchanged** (the metadata is how
Voizo fills the script's tokens). Details = Voizo's whitelist (`lib/calls/voice-test.ts`): `name`→playerName, business,
category, offer, event, booth; real calls send the same `variables` on `POST /api/v1/calls`. A token with no value is
stripped silently by Voizo, so the window warns using `GET /api/v1/status` `scriptVariables` (null = couldn't read the
script). Needs Voizo's migration `2026-11-20_api_lead_variables.sql` (before it: test calls → "Voizo isn't ready").

**One script per offer (20 Nov 2026):** the window's "What are you offering?" list comes from Voizo
`GET /api/v1/scripts` (offerKey set; labels from our Send email list); picking one starts that offer's script
(`campaignId`, looked up server-side). All 8 run as Lucas @ RateUp. Only `website_build` has a phone line (`canDial`);
the rest are browser-test only (`/calls` → 409 `no_phone_line`). Details sent: business, category, offer, event, booth,
city (batch city, not a 2-letter region), site, rating, reviews.

## Calling hours (20 Nov 2026)

Call with AI (the standing `Quick calls (AI) · <CC>` campaigns, one lead the operator chose or a test number) goes out
**any time** (`callCampaignOpen` in `lib/call-hours.ts`). CRM / bulk call campaigns keep their own days and hours. Voizo's
own hours on its campaign still apply on top (Voizo refuses outside them; change them in Voizo).

## Voice agents (19 Nov 2026, migration 064)

> **20 Nov 2026:** only one script is allowed, **Lead Gen API (shadow)** (Voizo's default for our API key), and the
> operator has no Voizo access. The Voice agents page is off the menu (still at `/voice-agents`); with no agents saved,
> Call with AI shows "Voice agent: <Voizo campaign name>" read-only, and each call saves that name (`meta.agent_name`).

Agents (Voizo scripts) are built and tested in **Voizo's Script Builder**. Voizo has no "list scripts" API, so the
ones we may use are listed on **Outreach → Voice agents** (`lib/calls/voice-agents.ts`): name, **Voizo campaign id**
(NOT the Script Builder script id: the Dial API's `campaignId` is a `campaigns_v2` row), the Script Builder link
(`<voizo>/script-builder?id=<script id>`), one default. The campaign must be a Voizo API test campaign (Draft,
`is_test`, `source = 'api'`, a Vapi assistant, no start time) or Voizo refuses with `409 campaign_unusable`.
**Testing an agent = Script Builder's ▶ Start test call** (a browser call through Vapi, mic + speakers, no phone
number); our link opens that script. Never test by queueing a real lead. Call with AI shows an **Agent** dropdown (default
preselected) and **Test in Script Builder ↗**; the choice is saved on the queued call
(`campaign_leads.voizo_campaign_id`) and sent as `campaignId` on the dial (`dialBody` in `lib/services/voizo.ts`).
None chosen / no agents = Voizo's default script. The status check (`GET /status`) still reads the default script.

## Test number (13 Nov 2026)

The **Call with AI** preview's number is editable. A changed number (e.g. the operator's own, to hear the agent)
is sent as `test_phone` → `queueQuickCall` normalises it to E.164 (refuses an unreadable number) and upserts the
queue entry fresh (`status='pending'`, `call_attempts=0`) with `campaign_leads.call_phone` (migration 060), so
the same lead can be tested again. The lead's own `phone` is never changed.

- The worker dials `call_phone` instead of the lead's phone for that entry. Every other gate still applies:
  the lead's country (GDPR countries never dialled), do-not-call / earlier results, Voizo `shadow: true`, hours.
- The call result is saved on the lead like any other call (an "interested" test marks the lead qualified).
- Queueing the lead normally (no test number) clears `call_phone`, so a real call never goes to an old test number.
- A lead with no phone can be tested this way (the preview asks for a number instead of refusing).

## Calls move the sales stage (15 Nov 2026)

`stageAfterCall` (`web/lib/calls/route-result.ts`, pure) runs in `applyRoute`: an answered call (declined,
completed, do-not-call) moves a not-contacted lead to `outreached` (CRM "Contacted"); `call_qualified` moves a
not-contacted or contacted lead to `replied`. No answer / wrong number: no change. Never moves a lead backwards.
Each move writes a `lead_stage_events` row (CRM timeline). Needs the Cloud Run job redeployed (MODE=call).
