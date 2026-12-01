# Review AI call recordings + transcripts (Call logs)

**Owner code:** `web/lib/calls/recordings.ts` (pure rules), `web/lib/services/vapi.ts` (read-only Vapi client),
`web/lib/calls/recording-capture.ts` (copy into our storage), `web/lib/calls/call-logs.ts` + `app/api/calls/**`,
page `/call-logs`, `components/calls/`; the call back brief: `web/lib/calls/call-brief{,-run}.ts`. Design: `docs/superpowers/specs/2026-11-19-call-recordings-design.md`.

## What it's for

Train the voice agents: hear every AI call **our app** placed, read what was said, download both. Our calls go through
Voizo's shadow API test campaigns and are deliberately kept out of Voizo's dashboard and daily reports, so they're
reviewed here, never there. Voizo is not changed by this.

## Real calls and browser tests (20 Nov 2026)

Call logs lists both: **Real call** (Voizo dialled a phone) and **Test (browser)** (Test voice agent on a lead — the
browser saves it when the call ends: offer tried, greeting, the conversation, Vapi call id; no phone, no campaign, no
stage change). The recording of a test call is copied from Vapi by the same 15-minute sweep. Filter "Real calls only /
Browser tests only". Old failed calls (13, all without recording) were deleted on 20 Nov 2026.

## Where

- **Outreach → Call logs:** every AI call, newest first. Filters: voice agent, result, dates, "Test numbers only".
  Click a call: player, transcript, **Download recording**, **Download transcript (.txt)**.
- **CRM side panel → Timeline:** each AI call has **Listen · transcript** (same viewer).

## How recordings arrive

1. When an AI call ends, the call worker (Cloud Run, `MODE=call`, every 15 min) saves the transcript (from Voizo) and
   asks Vapi for the recording with the call's Vapi id.
2. The recording is downloaded and stored in our private bucket `call-recordings` (Vapi deletes its copy after 14 days).
3. Not ready yet? Every call tick retries up to 10 such calls, for 13 days.

Each call also remembers the **voice agent** used and whether it dialled a **test number**.

## Call back brief (1 Dec 2026)

When an AI call ends **interested**, the person ringing back gets one screen instead of the whole recording.

- **What it says:** one exact quote of what the owner said that shows interest (copied word for word from the
  transcript: a quote that isn't in the owner's lines is dropped, never shown as theirs), the questions they asked, and
  three short points to open the call back with. Facts only from the transcript and our offer's ready-made email; a
  question we can't answer from those (a price, a date) becomes "check and come back to them", never an invented answer.
- **When:** the call worker writes it as soon as the call ends interested (the transcript comes with the finished
  call), **before** the team alert: the alert's "what they said" is then the owner's own words (else the usual "Ended
  the AI call interested after …" line). A brief that fails never holds up the call result or the alert.
- **Where:** the lead page, **Call back brief** box under the Contact card (only after an interested AI call), and on
  top of the call in **Call logs**. No brief yet (no transcript at the end of the call, a failed try, or the per-run cap
  reached)? Press **Write the brief** on the lead page: it fetches the transcript from Voizo if we never saved it (free),
  then writes the brief. About 1 cent; refused for 2 minutes after the last try so nobody pays twice.
- **Stored:** `call_attempts.meta.brief` = `{ quote: string | null, questions: string[], openers: string[] (≤3),
  model, usd, at, source: "auto" | "button" }`; `meta.brief_error` (why the last try didn't give a brief),
  `meta.brief_tried_at` (the 2-minute cooldown). No migration. Code: `web/lib/calls/call-brief.ts` (pure rules),
  `call-brief-run.ts`, `app/api/leads/[id]/call-brief`, `components/calls/CallBrief{Box,View}.tsx`.
- **Settings:** `OPENAI_CALL_BRIEF_MODEL` (default `gpt-5.4-mini`, priced with the `OPENAI_CONTACT_USD_PER_MTOK_*`
  rates), `CALL_BRIEF_MAX_PER_RUN` (default 10 briefs per call tick; 0 = only the button). Uses `OPENAI_API_KEY` on the
  Cloud Run job (automatic) and on Vercel (the button).

## Setup

- `VAPI_API_KEY` = Voizo's **`VAPI_PRIVATE_KEY`** (the private key of the Vapi account Voizo dials through). Read-only
  use here. Server only: never under a `NEXT_PUBLIC_` name. Put it in the repo-root `.env` and on the **Cloud Run job**,
  then redeploy (`bash scripts/deploy-cloud-run-job.sh`). Vercel doesn't need it.

## Messages and what to do

| Message | Meaning / fix |
|---|---|
| Recording not ready yet (fetched within 15 min of the call) | Normal right after a call. Wait for the next tick. |
| Recordings are off (no Vapi key) | Set `VAPI_API_KEY` on Cloud Run and redeploy. |
| Recordings are off: the Vapi key can't read this call | The key is for another Vapi account. Use Voizo's `VAPI_PRIVATE_KEY`. |
| Vapi has no recording for this call | Recording was off for that call at Vapi (or it ended before connecting). |
| Recording expired at Vapi | Not fetched within 14 days (worker down / no key then). Gone. |
| No recording for this call | The call never connected to Vapi (failed dial, no answer). |
