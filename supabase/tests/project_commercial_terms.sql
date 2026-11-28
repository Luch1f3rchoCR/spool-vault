-- Run after 20261128120000_project_commercial_terms. All fixtures and changes are rolled back.
begin;
insert into auth.users(id, email, email_confirmed_at, is_anonymous) values
 ('d1280000-0000-4000-8000-000000000001', 'commercial-owner@example.invalid', now(), false),
 ('d1280000-0000-4000-8000-000000000002', 'commercial-other@example.invalid', now(), false);
insert into public.print_projects(id, user_id, creation_request_id, name) values
 ('d1280000-0000-4000-8000-000000000010', 'd1280000-0000-4000-8000-000000000001', gen_random_uuid(), 'Owner project'),
 ('d1280000-0000-4000-8000-000000000020', 'd1280000-0000-4000-8000-000000000002', gen_random_uuid(), 'Other project');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd1280000-0000-4000-8000-000000000001', true);

do $$
declare v_rows integer;
begin
  -- Owner sets and clears commercial terms on their own project.
  update public.print_projects
     set commercial_price_amount = 14900, commercial_price_currency = 'CRC',
         commercial_target_margin_pct = 60, commercial_terms_updated_at = now()
   where id = 'd1280000-0000-4000-8000-000000000010';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'owner update affected % rows', v_rows; end if;

  -- Retry with the same values is idempotent.
  update public.print_projects
     set commercial_price_amount = 14900, commercial_price_currency = 'CRC'
   where id = 'd1280000-0000-4000-8000-000000000010';
  if (select commercial_price_amount from public.print_projects where id = 'd1280000-0000-4000-8000-000000000010') <> 14900 then
    raise exception 'retry changed the stored price';
  end if;

  -- RLS: another user's project is invisible and not updatable.
  update public.print_projects set commercial_price_amount = 1, commercial_price_currency = 'CRC'
   where id = 'd1280000-0000-4000-8000-000000000020';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'RLS breach: updated % foreign rows', v_rows; end if;
  if exists (select 1 from public.print_projects where id = 'd1280000-0000-4000-8000-000000000020') then
    raise exception 'RLS breach: foreign project visible';
  end if;

  -- Domain rejections.
  begin
    update public.print_projects set commercial_price_amount = 100, commercial_price_currency = null
     where id = 'd1280000-0000-4000-8000-000000000010';
    raise exception 'price without currency was accepted';
  exception when check_violation then null; end;
  begin
    update public.print_projects set commercial_price_amount = 0, commercial_price_currency = 'CRC'
     where id = 'd1280000-0000-4000-8000-000000000010';
    raise exception 'zero price was accepted';
  exception when check_violation then null; end;
  begin
    update public.print_projects set commercial_price_amount = 10, commercial_price_currency = 'JPY'
     where id = 'd1280000-0000-4000-8000-000000000010';
    raise exception 'unsupported currency was accepted';
  exception when check_violation then null; end;
  begin
    update public.print_projects set commercial_target_margin_pct = 100
     where id = 'd1280000-0000-4000-8000-000000000010';
    raise exception 'margin of 100%% was accepted';
  exception when check_violation then null; end;

  -- Clearing both fields together is allowed.
  update public.print_projects set commercial_price_amount = null, commercial_price_currency = null
   where id = 'd1280000-0000-4000-8000-000000000010';
end $$;

reset role;
rollback;
