-- REL-INT-01 (#109) · reversal of 20261227170000_consumption_project_link and
-- 20261227160000_roll_weight_expected_balance. NOT a migration: run only by explicit
-- Founder HQ decision, after the application has been rolled back to a version that
-- does not call the v2 functions.
--
-- It refuses to run once any v2 data exists, because dropping the columns would erase
-- project links or previous balances. In that case keep the schema (it is additive and
-- v1 keeps working) and roll back only the application.
-- Verified in isolated PostgreSQL 17: applying both migrations and then this script
-- returns the public schema fingerprint to the one of main 43fb96d.
begin;
do $$
declare v_found boolean := false;
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'consumption_logs' and column_name = 'project_id') then
    execute 'select exists (select 1 from public.consumption_logs where project_id is not null)' into v_found;
  end if;
  if not v_found and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'weighing_events' and column_name = 'request_payload') then
    execute 'select exists (select 1 from public.weighing_events where request_payload is not null or previous_available_weight_g is not null)' into v_found;
  end if;
  if v_found then
    raise exception 'v2 data exists; keep the additive schema and roll back the application only';
  end if;
end $$;

drop function if exists public.record_consumption_v2(uuid, jsonb);
drop index if exists public.consumption_logs_user_project_idx;
alter table public.consumption_logs drop constraint if exists consumption_logs_project_same_owner_fkey;
alter table public.consumption_logs drop column if exists project_id;
drop index if exists public.print_projects_id_user_idx;

drop function if exists public.record_roll_weight_v2(uuid, uuid, numeric, text, numeric, numeric, numeric, uuid, text, text, text);
alter table public.weighing_events drop column if exists request_payload;
alter table public.weighing_events drop column if exists previous_available_weight_g;
commit;
