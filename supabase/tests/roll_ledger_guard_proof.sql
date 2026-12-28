-- INV-WRITE-01b (#111) · PROOF OF CONCEPT, not a migration. Everything rolls back.
-- Question: can direct Data API edits of the roll ledger (balance, costs, purchase links,
-- request ids) be refused without SECURITY DEFINER and without breaking the invoker RPCs?
-- Mechanism under test: a BEFORE UPDATE trigger that only lets ledger columns change when
-- the transaction carries a local marker that only server functions can set
-- (set_config(..., true) lives in pg_catalog, which the Data API does not expose).
-- The test also maps which existing RPCs would break if the guard shipped alone.
begin;
create function private.guard_roll_ledger_proof() returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(pg_catalog.current_setting('proper.ledger_write', true), '') = 'on' then return new; end if;
  if (new.user_id, new.initial_weight_g, new.available_weight_g, new.purchase_date, new.price_amount, new.currency,
      new.supplier_id, new.package_type, new.spool_id, new.spool_cost_amount, new.filament_cost_amount,
      new.creation_request_id, new.last_update_request_id)
     is distinct from
     (old.user_id, old.initial_weight_g, old.available_weight_g, old.purchase_date, old.price_amount, old.currency,
      old.supplier_id, old.package_type, old.spool_id, old.spool_cost_amount, old.filament_cost_amount,
      old.creation_request_id, old.last_update_request_id) then
    raise exception 'Los saldos y costos del rollo solo cambian mediante operaciones registradas.'
      using errcode = '42501', hint = 'ledger_write_required';
  end if;
  return new;
end $$;
create trigger guard_roll_ledger_proof before update on public.filament_rolls
  for each row execute function private.guard_roll_ledger_proof();

-- A sanctioned path = any server function that sets the marker before writing.
create function public.proof_sanctioned_adjust(p_roll uuid, p_value numeric) returns void language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.set_config('proper.ledger_write', 'on', true);
  update public.filament_rolls set available_weight_g = p_value where id = p_roll;
end $$;
grant execute on function public.proof_sanctioned_adjust(uuid, numeric) to authenticated;

insert into auth.users(id,email,email_confirmed_at) values ('d1110000-0000-4000-8000-000000000011','guard-owner@example.invalid',now());
create temp table proof_dependency(rpc text primary key, blocked boolean) on commit drop;
grant all on proof_dependency to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','d1110000-0000-4000-8000-000000000011',true);
do $$
declare
  v_created jsonb; v_roll uuid; v_purchase uuid; v_project uuid := gen_random_uuid(); v_recipe jsonb; v_req text;
  procedure_name text;
begin
  v_created := public.create_roll_with_purchase(gen_random_uuid(),'Bambu Lab','PLA Basic','PLA','Black','#000000',1000,1000,50,null,'2026-12-01',10000,'CRC','Shop','refill',0,null,null,null);
  v_roll := (v_created->'roll'->>'id')::uuid;
  v_purchase := (v_created->'purchase'->>'id')::uuid;
  assert v_roll is not null, 'insert path blocked (guard is UPDATE-only)';

  -- 1 · Direct ledger edits are refused; direct metadata (QR tag) still works.
  begin
    update public.filament_rolls set available_weight_g = 999 where id = v_roll;
    raise exception 'direct balance edit allowed' using errcode = 'ZX001';
  exception when insufficient_privilege then null; end;
  begin
    update public.filament_rolls set filament_cost_amount = 0 where id = v_roll;
    raise exception 'direct cost edit allowed' using errcode = 'ZX001';
  exception when insufficient_privilege then null; end;
  update public.filament_rolls set qr_payload = 'proper://roll/proof', location = 'Estante A' where id = v_roll;
  assert found, 'metadata edit blocked';

  -- 2 · A function carrying the marker passes.
  perform public.proof_sanctioned_adjust(v_roll, 900);
  assert (select available_weight_g = 900 from public.filament_rolls where id = v_roll), 'sanctioned path blocked';

  -- 3 · Dependency map: existing invoker RPCs, none of which sets the marker yet.
  perform pg_catalog.set_config('proper.ledger_write', '', true);
  begin perform public.record_roll_weight(gen_random_uuid(), v_roll, 'manual', null, null, 880, null, 'unknown', 'Ajuste manual', 'x');
    insert into proof_dependency values ('record_roll_weight', false);
  exception when insufficient_privilege then insert into proof_dependency values ('record_roll_weight', true); end;
  begin perform public.record_consumption(gen_random_uuid(), v_roll, 'Llavero', 10, '2026-12-27', '');
    insert into proof_dependency values ('record_consumption (sync trigger)', false);
  exception when insufficient_privilege then insert into proof_dependency values ('record_consumption (sync trigger)', true); end;
  begin perform public.update_filament_roll(gen_random_uuid(), v_roll, 'Bambu Lab', 'PLA Basic', 'PLA', 'Black', '#000000', 1000, 50, null, null, null, null);
    insert into proof_dependency values ('update_filament_roll', false);
  exception when insufficient_privilege then insert into proof_dependency values ('update_filament_roll', true); end;
  begin perform public.correct_purchase(gen_random_uuid(), v_purchase, 'Shop', '2026-12-01', 'refill', 9000, 0, 'CRC', 'Corrección de precio');
    insert into proof_dependency values ('correct_purchase (sync trigger)', false);
  exception when insufficient_privilege then insert into proof_dependency values ('correct_purchase (sync trigger)', true); end;
  v_recipe := public.create_print_project(v_project,gen_random_uuid(),'Panel',null,null,null,null,null,null,false,60,
    jsonb_build_array(jsonb_build_object('roll_id',v_roll,'planned_grams',20,'label','body')),'[]'::jsonb);
  v_req := v_recipe->'requirements'->0->>'id';
  begin perform public.complete_production_run_v4(gen_random_uuid(), jsonb_build_object('project_id',v_project,'produced_at','2026-12-27','quantity',1,'status','completed',
      'actual_minutes',60,'actual_labor_minutes',0,'failure_cost_amount',0,'printer_id',null,'sale_amount',null,'sale_currency',null,'notes','',
      'filaments',jsonb_build_array(jsonb_build_object('requirement_id',v_req,'roll_id',v_roll,'grams_used',20)),'components','[]'::jsonb));
    insert into proof_dependency values ('complete_production_run_v4 (sync trigger)', false);
  exception when insufficient_privilege then insert into proof_dependency values ('complete_production_run_v4 (sync trigger)', true); end;

  -- Every one of them breaks: the guard can only ship together with the marker in each writer.
  assert (select bool_and(blocked) and count(*) = 5 from proof_dependency), 'dependency map changed: review the list';
end $$;
select rpc, blocked from proof_dependency order by rpc;
rollback;
