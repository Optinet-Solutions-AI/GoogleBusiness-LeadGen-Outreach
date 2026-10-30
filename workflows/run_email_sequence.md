# Workflow — Screenshot-First Email Sequence (follow-up rules + safeguards)

**Objective:** send the approved 4-step progressive-trust cold-email sequence to a lead and follow up on the right cadence — while **never following up on an address that was blocked or where a send didn't actually go out**, because that is what damages sender reputation.

**Owner code:** `web/lib/pipeline/sequence-scheduler.ts` (engine), `web/lib/email/sequence-templates.ts` (copy), `web/app/api/email/sync/route.ts` + `web/app/api/webhooks/instantly/route.ts` (reply/bounce stops). Runs on Cloud Run via `MODE=sequence`, fired every 15 min by the Cloud Scheduler job `email-sequence-tick`.

---

## The sequence

| Step | Day | Contains | Notes |
|------|-----|----------|-------|
| 1 | 0  | plain text — no image, no link | permission-ask |
| 2 | 4  | + inline screenshot | no link |
| 3 | 8  | + live demo link | no screenshot |
| 4 | 12 | break-up close | no image/link |

Every step is **4 days apart**. Two copy variants: **build** (`no_website`) and **improve** (`old_website`).

Enrollment is operator-initiated (dashboard **SequenceCard → Enroll**, or `POST /api/leads/:id/sequence {action:"enroll"}`). Enrollment is refused unless the lead has an email, isn't suppressed, and isn't verification-`skip`.

**No demo built yet:** a no_website / old_website lead without a `demo_url` can still be enrolled from the Send email preview. It gets the **2-step no-demo version** (day 0: "want me to put together a free sample site?", day 4: one soft follow-up), with no screenshot and no link, and it never claims a demo exists. Campaign copy overrides are not used for it (they're written for the demo version). If the demo is built mid-sequence, the next step switches to the 4-step version (step 2 then shows the screenshot). Campaign launches (`POST /api/campaigns/:id/launch`) still skip leads without a demo.

**Closure / exhibitor leads never join this sequence** (refusal `signal_offer`, and the tick stops one if it ever is active): they get their own offer email (stage 5, inventory or stand-building). `isSignalLead` reads `signal_type` too, so a signal lead with no `call_segment` is still caught. Stage 5 picks the offer with `offerForLead` (saved `primary_offer`, else from `signal_type`), so older signal leads saved without an offer never get the generic website email.

---

## Who gets a follow-up — and who does NOT

On each tick, before sending the next step, the engine re-checks the lead. A step is sent **only** when every gate passes. If any of these is true, the sequence **STOPS** (status `stopped`, `seq_next_step_at = null`) and no further email is sent:

| Condition | How it's detected | Why we stop |
|-----------|-------------------|-------------|
| **Replied** | `inbox_status='needs_reply'` or `stage='replied'` (set by inbox sync / webhook) | a human answered — a bot follow-up would be rude + risky |
| **Unsubscribed / DNC** | `lifecycle_stage in ('unsubscribed','dnc')` or a `suppressions` row | legal + reputation |
| **Bounced** | an `email_bounced` event exists for the lead (see below) | following up a dead mailbox is the #1 reputation killer |
| **Send failed** | the send returned a failure (Ongage refused the request) | the message never landed — do not pile on another |
| **Unverified (invalid)** | `verification_status='invalid'` via the send-gate | don't send to known-bad addresses |

Two conditions **pause without stopping** (they retry later, never advance the step):

| Condition | Behaviour |
|-----------|-----------|
| **Kill switch** (`EMAIL_SENDING_PAUSED_UNTIL` in the future) | tick exits immediately; no state change |
| **Daily cap / warmup** (`capped`) or paused mailbox | this lead's due time is restored; retried on a later tick |
| **Verification `hold`** (status `unknown`/never verified) | re-checked in 24h; never sent until it clears |

**Core rule (in code):** `classifySendOutcome()` returns `advance` only when the email actually went out (`sent === true`, or a `$0` no-op in dev). `paused`/`capped` → `defer` (retry). Anything else → `fail` → **stop**. The ladder advances *only* on `advance`. This is unit-tested in `sequence-scheduler.test.ts`.

---

## Bounce handling (the reputation safeguard)

Bounces stop the sequence through three independent paths, so a bad address can't keep getting follow-ups:

1. **At send time (synchronous):** if Ongage refuses the send (an error response, e.g. a suppressed address), `sendOutreachEmail` returns `sent:false` → `classifySendOutcome` → `fail` → sequence stops, an `email_send_failed` event is logged. *Since the move to Ongage this no longer catches dead mailboxes: Ongage accepts the request before its ESP tries to deliver (see the bounce gap below).*
2. **Async NDR via the inbox** (`POST /api/email/sync`): `classifyReply()` detects non-delivery reports (from `MAILER-DAEMON`/`postmaster`, "Undeliverable"/"Delivery Status Notification" subjects, `multipart/report`, `X-Failed-Recipients`). On a match it records an `email_bounced` event and stops the sequence. A **hard** bounce also sets `verification_status='invalid'` so a future re-enroll won't resume to a dead mailbox; a **soft** bounce stops the current ladder only.
3. **Pre-send gate:** before sending any step, the engine checks for an existing `email_bounced` event and stops if one is found — covering a bounce recorded by any path (sync, webhook, or manually).

**Known limitation:** async NDRs are matched to a lead by the original `Message-ID` in the bounce's `In-Reply-To`/`References`. Some providers omit those, so a minority of async bounces won't auto-match. The synchronous send-time check (path 1) is the primary protection; the bounce gate + the verification gate backstop it. If reputation metrics dip, tighten by lowering the warmup cap and verifying the whole list before enrolling.

---

## Sending through Ongage

**Every email goes out through Ongage**, from a connected mailbox's address. The Titan mailboxes stopped sending in Oct 2026, so the SMTP sender and the per-mailbox "Send via" switch were removed. The sequence, the single cold email, the inventory email, the mailbox Test button, campaign test-sends and inbox replies all send through `sendFromAccount` in `web/lib/services/email-sender.ts` → `web/lib/services/ongage.ts`. The mailboxes stay connected: their address is the From/Reply-To, and their inbox is where replies are read (IMAP).

- **What stays the same:** From and Reply-To are the mailbox address, so replies still land in the mailbox and the IMAP sync stops the sequence as before (replies are matched to a lead by the sender's address). Daily caps, warm-up, rotation and the kill switch still count per mailbox.
- **What changed:** the step-2 screenshot is linked by its hosted URL (Ongage takes no attachments); inbox replies don't carry threading headers; sent emails are no longer copied into the mailbox's Sent folder.
- **Setup:** `ONGAGE_API_KEY` + `ONGAGE_TRANSACTIONAL_CAMPAIGN_ID` (optional `ONGAGE_LIST_ID`, `ONGAGE_SENDING_CONNECTION_ID`) in `.env`, on Vercel, and on the Cloud Run job (`bash scripts/deploy-cloud-run-job.sh` syncs them). On a server missing them every send is **held** (like the kill switch), never stopped, and the Email accounts page says sending is paused.
- **Still Titan:** connecting a new mailbox (`POST /api/email-accounts/bluehost`) still checks its Titan SMTP login before saving it.
- **Learned 2026-10-30:** the secret key (`x-api-key`) works only on `https://api.ongage.com`; `api.ongage.net` wants the legacy `x_username`/`x_password`/`x_account_code` headers and returns 401. The account is the shared **Hollycorn NV** account: its default list holds ~3.2M contacts, so sends must be filed under our own transactional campaign and never `create_contact`. Ours is **RATEUP OUTREACH** (id `3572879175`, created 2026-10-30 on the default list).
- **Learned 2026-10-30 (first test send):** Ongage refuses a send with `412 sending_connection_id is mandatory` until the campaign (or `ONGAGE_SENDING_CONNECTION_ID`) names an ESP connection. RATEUP OUTREACH is now set to **InboxRoad connection `1096341` ("grace@rp.rateupdigital.com")** in Ongage itself, so no env var is needed. Only **rateupdigital.com** authorizes InboxRoad in SPF (`include:deliverabilitymanager.net`); **rateupglobal.com** and **rateuphub.com** still authorize only Titan, so their mailboxes will fail SPF/DMARC through Ongage until their DNS adds InboxRoad. The account's other active InboxRoad connections, `1096340` (ethan@rp.optiratessolutions.com) and `1096339` (lily@rp.optiratesolutions.net), are on non-RateUp domains.
- **Ongage bounce sync (18 Nov 2026):** with Ongage, a bad address is rejected by the ESP after Ongage accepts the request, and the bounce report goes to the ESP, not our mailbox, so bounce paths 1 and 2 above don't catch dead addresses. Path 4 closes that gap: **the Ongage webhook** (`POST /api/webhooks/ongage?token=<ONGAGE_WEBHOOK_SECRET>`, `lib/email/ongage-events.ts`). Ongage posts every 10 minutes a JSON array of `{email, list_id, status: hard|soft|unsubscribe|complaint, esp_name}`. Per lead with that address **that we emailed** (the Ongage account is shared, so other projects' addresses are ignored): hard → `email_bounced` {bounceKind:hard} + `verification_status='invalid'`; soft → `email_bounced` {soft}; unsubscribe → `email_unsubscribe` + `lifecycle_stage='unsubscribed'`; complaint → `email_complaint` + `lifecycle_stage='dnc'`; all stop a running sequence; a retried report within 24h is recorded once.
  - **Setup (once):** generate a token (`node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`), set `ONGAGE_WEBHOOK_SECRET` in Vercel (Production) + redeploy, then in Ongage **Settings → Configurations → "Webhook endpoint URL"** enter `https://<app domain>/api/webhooks/ongage?token=<token>`. The URL is **account-wide** (one per Ongage account): if another project already uses it, agree with the account owner first — don't overwrite theirs.
  - **Unconfirmed by Ongage's docs:** whether transactional sends' bounces are included (ours are transactional), the expected response code, and any signature. Check the first real bounce lands as an `email_bounced` event with `meta.source='ongage'`.

---

## Operator controls

- **Enroll / Stop / Re-capture:** dashboard SequenceCard, or `POST /api/leads/:id/sequence {action}`.
- **Every dashboard enroll opens the email preview first** (`EmailPreviewModal`: Contact card Send email, Leads row / Email selected, Next step Send outreach, SequenceCard Enroll). It shows to / from (pinned or the rotation pool) / when (inside the window or the next opening) / pitch, the first email as editable plain text, and the follow-ups read-only. Send posts `copy: {"1": {subject, body}}`; it is saved on `leads.seq_copy_overrides` in the same update that enrolls and the tick sends it exactly as approved (no auto-translation; the preview has a Translate button instead). An enroll without `copy` (campaign launch) clears old approvals. Before migration 059: unedited sends go out with the standard wording; edited ones are refused with a plain message.
- **Pause ALL sequence sends:** `gcloud scheduler jobs pause email-sequence-tick --location=us-central1` (resume with `resume`).
- **Global email kill switch:** set `EMAIL_SENDING_PAUSED_UNTIL` to a future ISO timestamp — halts every send (sequence + one-off) instantly.
- **Re-enrolling a stopped lead:** allowed, but a hard-bounced lead is now `verification_status='invalid'`, so enrollment will refuse it until the email is fixed + re-verified. That's intentional.

---

## Verifying it works

- Logic is locked by unit tests: `web/lib/email/sequence-templates.test.ts` (per-step content), `web/lib/pipeline/sequence-scheduler.test.ts` (advance/defer/fail + step scheduling), `web/lib/services/auto-reply-detector.test.ts` (bounce detection).
- End-to-end smoke: `MODE=sequence` with nothing enrolled → `sequence.tick_done due=0 sent=0`.
- Live follow-up check: enroll a TEST lead whose email is one you own (see `web/scripts/seed-test-reply.ts`, which uses the operator's own inbox), then force `seq_next_step_at` into the past and run the tick repeatedly — confirm each step lands, the screenshot embeds on step 2, the link appears on step 3, and a seeded reply/bounce stops the ladder.

---

## Follow-ups from the Send email window (13 Nov 2026)

The one-lead **Send email** window (`components/outreach/SimpleEmailModal.tsx` → `POST /api/leads/:id/send-email` →
`web/lib/email/send-simple.ts`) sends the first email right away and can add **1 or 2 follow-ups** the operator
wrote (pre-filled from `web/lib/email/service-templates.ts`, one template per service).

- On a successful first send, `followUpPatch` sets `seq_status='active'`, `seq_step=1`, `seq_next_step_at=+4 days`,
  `seq_sender_email` (the mailbox used), `seq_copy_overrides` (`"2"`, `"3"` = the follow-ups, subject
  `Re: <subject>`) and `seq_max_step` (= 1 + follow-ups; migration 060).
- The tick reads `seq_max_step` (tolerant when the column is missing): that lead's ladder length is the plan's,
  the wording is exactly the operator's (never translated), no screenshot / link flags, and closure / exhibitor
  leads are allowed (it is their own offer). A missing step wording completes the plan instead of falling back
  to a default pitch.
- All stops still apply: reply, unsubscribe, bounce, failed send, suppression.
- Enrolling a lead in the classic ladder (Email selected / campaign) clears `seq_max_step`.
- Needs the Cloud Run job redeployed (`MODE=sequence`) to send the follow-ups; without migration 060 the first
  email still sends and the window says the follow-ups weren't scheduled.
