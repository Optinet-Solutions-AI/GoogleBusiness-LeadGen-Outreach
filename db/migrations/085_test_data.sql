-- 085_test_data.sql — a "Test" label on batches and their leads (1 Dec 2026).
--
-- Operator: "add classification for QA to click or toggle test, and it should not show in the dashboard, revenue etc,
-- just on logs and it is labeled test."
--
--   batches.is_test   true = a test batch. Set by itself when the batch is made while Test mode is on; a person can
--                     switch it on the batch page (POST /api/batches/:id/test).
--   leads.is_test     the same as its batch (a lead with no batch: Test mode at the time it was added).
--
-- Test batches and leads stay in the lists (Batches, Leads, Inbox, Call logs) with a "Test" label. They are left out
-- of every number: Today, Analytics, Cost per reply, Revenue, Status, the CRM board.
--
-- Kept in step by the database itself, so no way of adding a batch or a lead can forget it:
--   * a new batch takes Test mode's current state (app_settings 'test_mode'; unreadable / missing = on, like sending);
--   * a new lead takes its batch's label;
--   * switching a batch's label switches all its leads.
--
-- Also fixed here: deleting a lead failed when it had stage history (lead_stage_events did not follow its lead).
--
-- Code tolerates this migration missing: nothing is labelled and the numbers count everything, as before.
-- Workflow: workflows/use_test_mode.md.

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
