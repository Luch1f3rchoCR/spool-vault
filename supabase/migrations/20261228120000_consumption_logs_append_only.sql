-- INV-WRITE-01a (#111) · consumption history becomes append-only for API roles.
--
-- Before: authenticated could UPDATE and DELETE its own consumption_logs directly through
-- the Data API, rewriting grams and frozen costs or removing history (the sync trigger
-- then silently moved the roll balance). No application path needs it: every legitimate
-- write is an INSERT made by record_consumption / record_consumption_v2 /
-- complete_production_run*, and removals only happen through owner-level foreign-key
-- cascades (account or roll deletion), which do not use the caller's privileges.
--
-- Additive in effect: no function, column or row changes. Reversal (only by decision):
--   grant update, delete on table public.consumption_logs to authenticated;
--   and re-create the two policies from supabase/schema.sql.
revoke update, delete on table public.consumption_logs from authenticated, anon;

drop policy if exists "Users can update their consumption logs" on public.consumption_logs;
drop policy if exists "Users can delete their consumption logs" on public.consumption_logs;
