-- INV-REC-01a (#101) · record_roll_weight_v2. Synthetic fixtures only; everything rolls back.
-- Expected-balance conflict after consumption and production, replay after a later
-- change, changed retry, v1 compatibility in both directions, archived, isolation,
-- invalid input and rollback without a partial event.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('d1010000-0000-4000-8000-000000000001','weight-owner@example.invalid',now()),
 ('d1010000-0000-4000-8000-000000000002','weight-other@example.invalid',now());
insert into public.filament_rolls(id,user_id,brand,material,color_name,color_hex,initial_weight_g,available_weight_g,low_threshold_g,status,filament_cost_amount,currency) values
 ('d1010000-0000-4000-8000-000000000021','d1010000-0000-4000-8000-000000000002','Other','PLA','Other','#000000',1000,500,100,'open',10000,'CRC');
set local role authenticated;
select set_config('request.jwt.claim.sub','d1010000-0000-4000-8000-000000000001',true);
do $$
declare
 v_roll uuid; v_archived uuid; v_project uuid := gen_random_uuid(); v_recipe jsonb; v_values jsonb;
 v_request uuid := gen_random_uuid(); v_first jsonb; v_result jsonb; v_events integer; v_cost numeric;
 v_legacy uuid := gen_random_uuid();
begin
 v_roll := (public.create_roll_with_purchase(gen_random_uuid(),'Test',null,'PLA','Weight black','#000000',1000,100,50,null,'2026-12-01',10000,'CRC','Test Shop','refill',0,null,null,null)->'roll'->>'id')::uuid;
 select filament_cost_amount into v_cost from public.filament_rolls where id = v_roll;

 -- 1. Success: 100 → 36, previous balance recorded under the lock, payload kept.
 v_first := public.record_roll_weight_v2(v_request, v_roll, 100, 'manual', null, null, 36, null, 'unknown', 'Ajuste manual', 'Conteo físico');
 assert not (v_first->>'replayed')::boolean, 'first call replayed';
 assert (v_first->'roll'->>'available_weight_g')::numeric = 36, 'balance not saved';
 assert (v_first->'roll'->>'status') = 'low', 'status not derived';
 assert (v_first->'event'->>'previous_available_weight_g')::numeric = 100, 'previous balance not recorded';
 assert v_first->'event'->'request_payload' is not null, 'payload not kept';

 -- 2. A consumption changes the balance afterwards (36 → 30).
 perform public.record_consumption(gen_random_uuid(), v_roll, 'Prueba', 6, '2026-12-27', null);
 assert (select available_weight_g = 30 from public.filament_rolls where id = v_roll), 'consumption not applied';

 -- 3. Identical retry of the confirmed request returns its original result and
 --    does not overwrite the later consumption.
 v_result := public.record_roll_weight_v2(v_request, v_roll, 100, 'manual', null, null, 36, null, 'unknown', 'Ajuste manual', 'Conteo físico');
 assert (v_result->>'replayed')::boolean, 'retry not replayed';
 assert v_result->'event' = v_first->'event', 'retry changed the original event';
 assert (select available_weight_g = 30 from public.filament_rolls where id = v_roll), 'retry overwrote a later consumption';
 assert (select count(*) = 1 from public.weighing_events where roll_id = v_roll), 'retry duplicated the event';

 -- 4. Same request id with a different payload is refused (uncertain on the client).
 begin
  perform public.record_roll_weight_v2(v_request, v_roll, 100, 'manual', null, null, 20, null, 'unknown', 'Ajuste manual', 'Conteo físico');
  raise exception 'changed retry accepted' using errcode = 'ZX001';
 exception when sqlstate '22023' then
  assert sqlerrm like '%datos diferentes%', 'changed retry wrong message: ' || sqlerrm;
 end;

 -- 5. A stale measurement (user saw 36, consumption left 30) conflicts and
 --    writes nothing: no event, balance and status unchanged.
 select count(*) into v_events from public.weighing_events;
 begin
  perform public.record_roll_weight_v2(gen_random_uuid(), v_roll, 36, 'manual', null, null, 0, null, 'unknown', 'Ajuste manual', 'Agotado');
  raise exception 'stale balance accepted' using errcode = 'ZX001';
 exception when sqlstate 'P0001' then
  assert sqlerrm like 'El saldo del rollo cambió%', 'conflict wrong message: ' || sqlerrm;
 end;
 assert (select count(*) from public.weighing_events) = v_events, 'conflict left a partial event';
 assert (select available_weight_g = 30 and status = 'low' from public.filament_rolls where id = v_roll), 'conflict changed the roll';

 -- 6. A new measurement against the current balance succeeds (30 → 0, adjustment up later).
 v_result := public.record_roll_weight_v2(gen_random_uuid(), v_roll, 30, 'manual', null, null, 0, null, 'unknown', 'Ajuste manual', 'Agotado');
 assert (v_result->'roll'->>'status') = 'empty', 'empty status';
 v_result := public.record_roll_weight_v2(gen_random_uuid(), v_roll, 0, 'scale', 290, 254, 36, null, 'verified', 'Tara indicada manualmente', 'Pesaje');
 assert (v_result->'roll'->>'available_weight_g')::numeric = 36, 'scale result';
 assert (v_result->'event'->>'tare_weight_g')::numeric = 254, 'tare kept';

 -- 7. Production close changes the balance; a measurement taken before it conflicts.
 v_recipe := public.create_print_project(v_project,gen_random_uuid(),'Weight race',null,null,null,null,null,null,false,60,
  jsonb_build_array(jsonb_build_object('roll_id',v_roll,'planned_grams',10,'label','body')),'[]'::jsonb);
 v_values := jsonb_build_object('project_id',v_project,'produced_at','2026-12-27','quantity',1,'status','completed',
  'actual_minutes',60,'actual_labor_minutes',0,'failure_cost_amount',0,'printer_id',null,'sale_amount',null,'sale_currency',null,'notes','',
  'filaments',jsonb_build_array(jsonb_build_object('requirement_id',v_recipe->'requirements'->0->>'id','roll_id',v_roll,'grams_used',10)),
  'components','[]'::jsonb);
 perform public.complete_production_run_v4(gen_random_uuid(), v_values);
 assert (select available_weight_g = 26 from public.filament_rolls where id = v_roll), 'production not applied';
 begin
  perform public.record_roll_weight_v2(gen_random_uuid(), v_roll, 36, 'manual', null, null, 50, null, 'unknown', 'Ajuste manual', 'Corrección');
  raise exception 'stale balance after production accepted' using errcode = 'ZX001';
 exception when sqlstate 'P0001' then null; end;
 assert (select available_weight_g = 26 from public.filament_rolls where id = v_roll), 'production consumption overwritten';
 assert (select count(*) = 1 from public.production_run_filaments where roll_id = v_roll), 'production line changed';

 -- 8. Costs and purchase history are untouched by adjustments.
 assert (select filament_cost_amount = v_cost from public.filament_rolls where id = v_roll), 'cost changed';
 assert (select count(*) = 1 from public.purchase_history where roll_id = v_roll), 'purchase history changed';
 assert (select count(*) = 2 from public.consumption_logs where roll_id = v_roll), 'adjustment counted as consumption';

 -- 9. v1 keeps working and its request ids are one operation for v2 too.
 v_result := public.record_roll_weight(v_legacy, v_roll, 'manual', null, null, 20, null, 'unknown', 'Ajuste manual', 'Cliente anterior');
 assert (v_result->'roll'->>'available_weight_g')::numeric = 20, 'v1 broken';
 assert v_result->'event'->'request_payload' = 'null'::jsonb, 'v1 invented a payload';
 v_result := public.record_roll_weight_v2(v_legacy, v_roll, 26, 'manual', null, null, 20, null, 'unknown', 'Ajuste manual', 'Cliente anterior');
 assert (v_result->>'replayed')::boolean, 'v2 did not replay a v1 request';
 begin
  perform public.record_roll_weight_v2(v_legacy, v_roll, 26, 'manual', null, null, 25, null, 'unknown', 'Ajuste manual', 'Cliente anterior');
  raise exception 'v2 accepted a changed v1 request' using errcode = 'ZX001';
 exception when sqlstate '22023' then null; end;
 v_result := public.record_roll_weight(v_request, v_roll, 'manual', null, null, 99, null, 'unknown', 'x', 'x');
 assert (v_result->>'replayed')::boolean and (v_result->'roll'->>'available_weight_g')::numeric = 20, 'v1 retry of a v2 request wrote again';

 -- 10. Invalid input and archived rolls write nothing.
 select count(*) into v_events from public.weighing_events;
 begin perform public.record_roll_weight_v2(gen_random_uuid(), v_roll, null, 'manual', null, null, 10, null, 'unknown', 'x', 'x'); raise exception 'no expected accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_roll_weight_v2(gen_random_uuid(), v_roll, 20, 'manual', null, null, 1001, null, 'unknown', 'x', 'x'); raise exception 'above nominal accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_roll_weight_v2(gen_random_uuid(), v_roll, 20, 'manual', null, null, -1, null, 'unknown', 'x', 'x'); raise exception 'negative accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_roll_weight_v2(gen_random_uuid(), v_roll, 20, 'scale', 100, 254, 0, null, 'verified', 'x', 'x'); raise exception 'below tare accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_roll_weight_v2(gen_random_uuid(), v_roll, 20, 'other', null, null, 10, null, 'unknown', 'x', 'x'); raise exception 'bad kind accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 v_archived := (public.create_roll_with_purchase(gen_random_uuid(),'Test',null,'PLA','Archived','#FFFFFF',1000,500,50,null,'2026-12-01',10000,'CRC','Test Shop','refill',0,null,null,null)->'roll'->>'id')::uuid;
 update public.filament_rolls set status = 'archived' where id = v_archived;
 select count(*) into v_events from public.weighing_events;
 begin perform public.record_roll_weight_v2(gen_random_uuid(), v_archived, 500, 'manual', null, null, 400, null, 'unknown', 'x', 'x'); raise exception 'archived accepted' using errcode='ZX001'; exception when sqlstate 'P0001' then null; end;
 assert (select available_weight_g = 500 and status = 'archived' from public.filament_rolls where id = v_archived), 'archived roll changed';

 -- 11. Isolation: another account's roll is not found and its request ids do not collide.
 begin
  perform public.record_roll_weight_v2(gen_random_uuid(), 'd1010000-0000-4000-8000-000000000021', 500, 'manual', null, null, 400, null, 'unknown', 'x', 'x');
  raise exception 'foreign roll accepted' using errcode = 'ZX001';
 exception when sqlstate 'P0001' then
  assert sqlerrm = 'Filamento no encontrado', 'foreign roll wrong message: ' || sqlerrm;
 end;
 assert (select count(*) from public.weighing_events) = v_events, 'rejections left events';
end $$;

-- The other account cannot see the owner's events, and reusing the owner's request id is its own operation.
select set_config('request.jwt.claim.sub','d1010000-0000-4000-8000-000000000002',true);
do $$
declare v_result jsonb;
begin
 assert (select count(*) = 0 from public.weighing_events), 'events leaked across accounts';
 v_result := public.record_roll_weight_v2(gen_random_uuid(), 'd1010000-0000-4000-8000-000000000021', 500, 'manual', null, null, 450, null, 'unknown', 'x', 'x');
 assert not (v_result->>'replayed')::boolean and (v_result->'roll'->>'available_weight_g')::numeric = 450, 'other account write';
end $$;

reset role;
do $$
begin
 assert not has_function_privilege('anon', 'public.record_roll_weight_v2(uuid,uuid,numeric,text,numeric,numeric,numeric,uuid,text,text,text)', 'execute'), 'anon can execute v2';
 assert has_function_privilege('authenticated', 'public.record_roll_weight_v2(uuid,uuid,numeric,text,numeric,numeric,numeric,uuid,text,text,text)', 'execute'), 'authenticated cannot execute v2';
 assert has_function_privilege('authenticated', 'public.record_roll_weight(uuid,uuid,text,numeric,numeric,numeric,uuid,text,text,text)', 'execute'), 'v1 revoked';
 assert (select prosecdef = false from pg_proc where proname = 'record_roll_weight_v2'), 'v2 must be security invoker';
end $$;
rollback;
