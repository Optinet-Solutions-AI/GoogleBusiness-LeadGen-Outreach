-- 082_brain_row_email.sql — Autopilot plan: a lead's own email (30 Nov 2026).
--
-- The operator can pick a saved template for one lead of the plan, and / or edit that lead's email in the plan's
-- Email window. The email itself is handed to the scheduler on the lead (leads.seq_copy_overrides, as before); this
-- column keeps the same choice on the plan row so the lead's CONTACT FORM sends the same words.
--
--   email = { "key": "saved:<template id>", "subject": "...", "body": "..." }   (each key optional)
--
-- Code tolerates the column missing: the email still goes out as approved; only the contact form then uses the
-- offer's standard message.

alter table brain_job_leads add column if not exists email jsonb;
