-- 084_autopilot_samples.sql — Autopilot builds a sample website at Approve (1 Dec 2026).
--
-- An approved plan row offered "New website" (website_build) or "Website redesign" (website_redesign) that gets an email
-- or a contact form has its sample site built first (the same build as the lead page's "Build website"), on the Cloud
-- Run worker; its first email / form waits and then carries the link. A build that fails HOLDS the lead: nothing is
-- sent until the operator presses "Try again" or "Send without a sample".
--
--   sample_state  null      = no sample needed (every other row, and every row approved before this migration)
--                 waiting   = to build (no day 0 yet: first_touch_at / call_due_at are null)
--                 building  = a worker claimed it (a build stuck 30+ minutes becomes failed)
--                 built     = the demo exists; released into the job's email campaign / form schedule (first_touch_at set)
--                 failed    = HELD for the operator; sample_note = why, in plain words
--                 skipped   = the operator chose "Send without a sample" (then released as usual, no link)
--   sample_note   the failure reason shown on the plan and in "Needs you today"
--   sample_at     when the state last changed (claims, stale builds)
--
-- "Held because the sample failed" = brain_job_leads where sample_state = 'failed' and approved and outcome is null
-- (its job running or paused). Code tolerates this migration missing: Autopilot then sends as before (no samples).
-- Workflow: workflows/run_brain_job.md.

alter table brain_job_leads add column if not exists sample_state text;
alter table brain_job_leads add column if not exists sample_note text;
alter table brain_job_leads add column if not exists sample_at timestamptz;

alter table brain_job_leads drop constraint if exists brain_job_leads_sample_state_check;
alter table brain_job_leads add constraint brain_job_leads_sample_state_check
    check (sample_state in ('waiting', 'building', 'built', 'failed', 'skipped'));

create index if not exists brain_job_leads_sample_idx on brain_job_leads (sample_state)
    where sample_state in ('waiting', 'building', 'failed');
