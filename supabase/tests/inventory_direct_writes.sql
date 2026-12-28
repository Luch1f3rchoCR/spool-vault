-- INV-WRITE-01 (#111) · direct Data API writes on filament_rolls and consumption_logs.
-- Synthetic fixtures only; everything rolls back.
-- Part A pins the effective privileges after 20261228120000_consumption_logs_append_only.
-- Part B documents what is still possible on filament_rolls (residual risk, phase 01b).
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('d1110000-0000-4000-8000-000000000001','writes-owner@example.invalid',now()),
 ('d1110000-0000-4000-8000-000000000002','writes-other@example.invalid',now());

-- Effective privileges, not only policies.
do $$
begin
  assert not has_table_privilege('authenticated','public.consumption_logs','UPDATE'), 'logs UPDATE still granted';
  assert not has_table_privilege('authenticated','public.consumption_logs','DELETE'), 'logs DELETE still granted';
  assert not exists (select 1 from information_schema.column_privileges where table_schema='public' and table_name='consumption_logs'
    and grantee in ('authenticated','anon') and privilege_type='UPDATE'), 'column-level UPDATE left on logs';
  assert has_table_privilege('authenticated','public.consumption_logs','INSERT'), 'INSERT is needed by the invoker RPCs';
  assert not exists (select 1 from pg_policies where tablename='consumption_logs' and cmd in ('UPDATE','DELETE')), 'stale policies';
  assert not has_table_privilege('authenticated','public.filament_rolls','DELETE'), 'rolls DELETE unexpectedly granted';
  assert not has_table_privilege('anon','public.filament_rolls','UPDATE') and not has_table_privilege('anon','public.consumption_logs','INSERT'), 'anon writes';
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','d1110000-0000-4000-8000-000000000001',true);
do $$
declare
  v_roll uuid; v_project uuid := gen_random_uuid(); v_recipe jsonb; v_req text; v_request uuid := gen_random_uuid();
  v_log jsonb; v_run_request uuid := gen_random_uuid(); v_values jsonb; v_export jsonb;
begin
  v_roll := (public.create_roll_with_purchase(gen_random_uuid(),'Bambu Lab','PLA Basic','PLA','Black','#000000',1000,1000,50,null,'2026-12-01',10000,'CRC','Shop','refill',0,null,null,null)->'roll'->>'id')::uuid;

  -- A1 · Legitimate paths keep working: manual consumption, exact replay, production close.
  v_log := public.record_consumption(v_request, v_roll, 'Llavero', 100, '2026-12-27', '');
  assert (v_log->'log'->>'cost_amount')::numeric = 1000, 'cost not frozen';
  assert (public.record_consumption(v_request, v_roll, 'Llavero', 100, '2026-12-27', '')->>'replayed')::boolean, 'replay broken';
  v_recipe := public.create_print_project(v_project,gen_random_uuid(),'Panel',null,null,null,null,null,null,false,60,
    jsonb_build_array(jsonb_build_object('roll_id',v_roll,'planned_grams',50,'label','body')),'[]'::jsonb);
  v_req := v_recipe->'requirements'->0->>'id';
  v_values := jsonb_build_object('project_id',v_project,'produced_at','2026-12-27','quantity',1,'status','completed',
    'actual_minutes',60,'actual_labor_minutes',0,'failure_cost_amount',0,'printer_id',null,'sale_amount',null,'sale_currency',null,'notes','',
    'filaments',jsonb_build_array(jsonb_build_object('requirement_id',v_req,'roll_id',v_roll,'grams_used',50)),'components','[]'::jsonb);
  perform public.complete_production_run_v4(v_run_request, v_values);
  assert (select available_weight_g = 850 from public.filament_rolls where id = v_roll), 'balance not 850';
  v_export := public.export_my_data();
  assert jsonb_array_length(v_export->'tables'->'consumption_logs') = 2, 'export lost logs';

  -- A2 · Direct rewrite or removal of history is refused; balance and costs unchanged.
  begin
    update public.consumption_logs set grams_used = 1, cost_amount = 0;
    raise exception 'direct log update allowed' using errcode = 'ZX001';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.consumption_logs;
    raise exception 'direct log delete allowed' using errcode = 'ZX001';
  exception when insufficient_privilege then null; end;
  assert (select sum(grams_used) = 150 and sum(cost_amount) = 1500 from public.consumption_logs), 'history changed';
  assert (select available_weight_g = 850 from public.filament_rolls where id = v_roll), 'balance changed';

  -- B · Residual (phase 01b): direct roll UPDATE of ledger columns is still possible for the owner.
  -- Kept as an explicit, visible fact so a later fix flips these assertions on purpose.
  update public.filament_rolls set available_weight_g = 999 where id = v_roll;
  assert (select available_weight_g = 999 from public.filament_rolls where id = v_roll), 'residual: roll balance not writable (01b applied?)';
  assert (select count(*) = 0 from public.weighing_events where roll_id = v_roll), 'residual: no event expected';
  -- The legitimate direct metadata write of the client (QR tag) must keep working in any fix.
  update public.filament_rolls set qr_payload = 'proper://roll/test' where id = v_roll;
  -- Residual (phase 01b): a direct INSERT can still carry an arbitrary cost.
  insert into public.consumption_logs(user_id,roll_id,project_name,grams_used,cost_amount,consumed_at)
    values ('d1110000-0000-4000-8000-000000000001', v_roll, 'directo', 1, 0, '2026-12-27');

  -- A3 · Another account cannot reach these rows.
  perform set_config('request.jwt.claim.sub','d1110000-0000-4000-8000-000000000002',true);
  update public.filament_rolls set available_weight_g = 1;
  assert not found, 'cross-owner roll update';
  begin
    insert into public.consumption_logs(user_id,roll_id,project_name,grams_used,cost_amount,consumed_at)
      values ('d1110000-0000-4000-8000-000000000002', v_roll, 'ajeno', 1, 0, '2026-12-27');
    raise exception 'cross-owner log insert' using errcode = 'ZX001';
  exception when sqlstate 'ZX001' then raise; when others then null; end;
  perform set_config('request.jwt.claim.sub','d1110000-0000-4000-8000-000000000001',true);
end $$;

-- A4 · Pre-existing finding F6 (not changed here): an administrative account deletion that
-- cascades into consumption_logs is refused by sync_roll_after_consumption, which requires
-- auth.uid(). Pinned so a later fix flips it on purpose.
reset role;
do $$ begin
  begin
    delete from auth.users where id = 'd1110000-0000-4000-8000-000000000001';
    raise exception 'F6 fixed: update this test and the #111 matrix' using errcode = 'ZX001';
  exception when sqlstate 'ZX001' then raise; when others then
    assert sqlerrm like 'No matching filament roll found%', 'F6 failed differently: '||sqlerrm;
  end;
end $$;
rollback;
