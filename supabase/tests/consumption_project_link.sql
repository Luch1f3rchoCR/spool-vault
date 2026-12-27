-- CONS-CTX-01 (#103) · record_consumption_v2 and consumption_logs.project_id.
-- Synthetic fixtures only; everything rolls back.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('d1030000-0000-4000-8000-000000000001','consume-owner@example.invalid',now()),
 ('d1030000-0000-4000-8000-000000000002','consume-other@example.invalid',now());
set local role authenticated;
select set_config('request.jwt.claim.sub','d1030000-0000-4000-8000-000000000002',true);
do $$
begin
 perform public.create_print_project('d1030000-0000-4000-8000-000000000032',gen_random_uuid(),'Foreign',null,null,null,null,null,null,false,60,
  jsonb_build_array(jsonb_build_object('roll_id',(public.create_roll_with_purchase(gen_random_uuid(),'Other',null,'PLA','Other','#000000',1000,1000,50,null,'2026-12-01',10000,'CRC','Shop','refill',0,null,null,null)->'roll'->>'id'),'planned_grams',10)),'[]'::jsonb);
end $$;
select set_config('request.jwt.claim.sub','d1030000-0000-4000-8000-000000000001',true);
do $$
declare
 v_roll uuid; v_project uuid := gen_random_uuid(); v_twin uuid := gen_random_uuid(); v_recipe jsonb;
 v_request uuid := gen_random_uuid(); v_individual uuid := gen_random_uuid(); v_legacy uuid := gen_random_uuid();
 v_values jsonb; v_first jsonb; v_result jsonb; v_logs integer; v_export jsonb; v_run_values jsonb;
begin
 v_roll := (public.create_roll_with_purchase(gen_random_uuid(),'Test',null,'PLA','Consume black','#000000',1000,1000,50,null,'2026-12-01',10000,'CRC','Shop','refill',0,null,null,null)->'roll'->>'id')::uuid;
 v_recipe := public.create_print_project(v_project,gen_random_uuid(),'Panel SKÅDIS',null,null,null,null,null,null,false,60,
  jsonb_build_array(jsonb_build_object('roll_id',v_roll,'planned_grams',180,'label','body')),'[]'::jsonb);
 perform public.create_print_project(v_twin,gen_random_uuid(),'Panel SKÅDIS',null,null,null,null,null,null,false,60,
  jsonb_build_array(jsonb_build_object('roll_id',v_roll,'planned_grams',10,'label','body')),'[]'::jsonb);

 -- 1. Complementary consumption linked by ID: name is the server's snapshot, cost frozen.
 v_values := jsonb_build_object('roll_id',v_roll,'project_id',v_project,'project_name','texto del cliente ignorado','grams_used',12.5,'consumed_at','2026-12-27','notes','Purga y prueba de color');
 v_first := public.record_consumption_v2(v_request, v_values);
 assert not (v_first->>'replayed')::boolean, 'first replayed';
 assert (v_first->'log'->>'project_id')::uuid = v_project, 'project id not stored';
 assert v_first->'log'->>'project_name' = 'Panel SKÅDIS', 'name not taken from the project';
 assert (v_first->'log'->>'cost_amount')::numeric = 125, 'cost not frozen at 10 per g';
 assert (v_first->'roll'->>'available_weight_g')::numeric = 987.5, 'grams not subtracted once';
 assert (select count(*) = 0 from public.production_runs), 'a run was fabricated';

 -- 2. Identical retry replays; changed retry is refused; homonym project is another link.
 v_result := public.record_consumption_v2(v_request, v_values);
 assert (v_result->>'replayed')::boolean and v_result->'log' = v_first->'log', 'retry not replayed';
 assert (select available_weight_g = 987.5 from public.filament_rolls where id = v_roll), 'retry consumed twice';
 begin perform public.record_consumption_v2(v_request, v_values || '{"grams_used":13}'); raise exception 'changed grams accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_consumption_v2(v_request, v_values || jsonb_build_object('project_id',v_twin)); raise exception 'changed project accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;

 -- 3. Individual consumption without project: v2 keeps the label, v1 still works,
 --    and one request id is one operation across versions.
 v_result := public.record_consumption_v2(v_individual, jsonb_build_object('roll_id',v_roll,'project_id',null,'project_name','Uso individual · Calibración','grams_used',5,'consumed_at','2026-12-27','notes',null));
 assert v_result->'log'->'project_id' = 'null'::jsonb and v_result->'log'->>'project_name' = 'Uso individual · Calibración', 'individual label';
 v_result := public.record_consumption(v_legacy, v_roll, 'Cliente anterior', 2.5, '2026-12-27', null);
 assert v_result->'log'->'project_id' = 'null'::jsonb, 'v1 invented a project';
 v_result := public.record_consumption_v2(v_legacy, jsonb_build_object('roll_id',v_roll,'project_name','Cliente anterior','grams_used',2.5,'consumed_at','2026-12-27'));
 assert (v_result->>'replayed')::boolean, 'v2 did not replay a v1 request';
 begin perform public.record_consumption_v2(v_legacy, jsonb_build_object('roll_id',v_roll,'project_id',v_project,'grams_used',2.5,'consumed_at','2026-12-27')); raise exception 'v1 request relinked to a project' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 v_result := public.record_consumption(v_request, v_roll, 'otro', 99, '2026-12-27', null);
 assert (v_result->>'replayed')::boolean, 'v1 retry of a v2 request consumed again';
 assert (select available_weight_g = 980 from public.filament_rolls where id = v_roll), 'cross-version retries changed the balance';

 -- 4. Production close stays the only writer of run lines: no double count.
 v_run_values := jsonb_build_object('project_id',v_project,'produced_at','2026-12-27','quantity',1,'status','completed',
  'actual_minutes',60,'actual_labor_minutes',0,'failure_cost_amount',0,'printer_id',null,'sale_amount',null,'sale_currency',null,'notes','',
  'filaments',jsonb_build_array(jsonb_build_object('requirement_id',v_recipe->'requirements'->0->>'id','roll_id',v_roll,'grams_used',180)),'components','[]'::jsonb);
 perform public.complete_production_run_v4(gen_random_uuid(), v_run_values);
 assert (select available_weight_g = 800 from public.filament_rolls where id = v_roll), 'production and complementary consumption overlap';
 assert (select count(*) = 1 from public.production_run_filaments), 'run lines';
 assert (select sum(grams_used) = 180 from public.production_run_filaments), 'complementary grams entered the run';
 assert (select count(*) = 1 from public.consumption_logs where project_id = v_project), 'production log gained a project id or complementary duplicated';
 assert (select count(*) = 1 from public.consumption_logs where notes like 'production-run:%' and project_id is null), 'production log changed';

 -- 5. Rejections write nothing.
 select count(*) into v_logs from public.consumption_logs;
 begin perform public.record_consumption_v2(gen_random_uuid(), v_values || '{"grams_used":0}'); raise exception 'zero accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_consumption_v2(gen_random_uuid(), v_values || '{"grams_used":1.234}'); raise exception 'precision accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_consumption_v2(gen_random_uuid(), v_values || '{"grams_used":801}'); raise exception 'above balance accepted' using errcode='ZX001'; exception when sqlstate 'P0001' then null; end;
 begin perform public.record_consumption_v2(gen_random_uuid(), v_values || '{"grams_used":"abc"}'); raise exception 'text grams accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_consumption_v2(gen_random_uuid(), v_values || '{"consumed_at":"2099-01-01"}'); raise exception 'future accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_consumption_v2(gen_random_uuid(), v_values || '{"notes":"production-run:fake"}'); raise exception 'production marker accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_consumption_v2(gen_random_uuid(), jsonb_build_object('roll_id',v_roll,'grams_used',1,'project_name','  ')); raise exception 'empty label accepted' using errcode='ZX001'; exception when sqlstate '22023' then null; end;
 begin perform public.record_consumption_v2(gen_random_uuid(), v_values || '{"project_id":"d1030000-0000-4000-8000-000000000032"}'); raise exception 'foreign project accepted' using errcode='ZX001'; exception when sqlstate 'P0001' then null; end;
 update public.print_projects set is_archived = true where id = v_twin;
 begin perform public.record_consumption_v2(gen_random_uuid(), v_values || jsonb_build_object('project_id',v_twin)); raise exception 'archived project accepted' using errcode='ZX001'; exception when sqlstate 'P0001' then null; end;
 assert (select count(*) from public.consumption_logs) = v_logs, 'a rejection left a log';
 assert (select available_weight_g = 800 from public.filament_rolls where id = v_roll), 'a rejection changed the balance';

 -- 6. Archive keeps the link; rename keeps the snapshot; delete keeps the log and name.
 update public.print_projects set is_archived = true, name = 'Panel renombrado' where id = v_project;
 assert (select project_id = v_project and project_name = 'Panel SKÅDIS' from public.consumption_logs where request_id = v_request), 'archive or rename rewrote history';
 delete from public.print_projects where id = v_project;
 assert (select project_id is null and project_name = 'Panel SKÅDIS' and cost_amount = 125 from public.consumption_logs where request_id = v_request), 'delete lost the log or its snapshot';
 assert (select count(*) = 1 from public.production_runs where project_id is null), 'run history lost';
 assert (select available_weight_g = 800 from public.filament_rolls where id = v_roll), 'delete restored grams';

 -- 7. Same-owner FK: a direct insert cannot point at another account's project.
 begin
  insert into public.consumption_logs(user_id,roll_id,project_id,project_name,grams_used,request_id)
   values ('d1030000-0000-4000-8000-000000000001',v_roll,'d1030000-0000-4000-8000-000000000032','x',1,gen_random_uuid());
  raise exception 'cross-owner project link accepted' using errcode='ZX001';
 exception when foreign_key_violation then null; end;

 -- 8. Export includes project_id for own logs only.
 v_export := public.export_my_data();
 assert jsonb_array_length(v_export->'tables'->'consumption_logs') = 4, 'export log count';
 assert (select bool_and(item ? 'project_id') from jsonb_array_elements(v_export->'tables'->'consumption_logs') item), 'export lacks project_id';
end $$;

select set_config('request.jwt.claim.sub','d1030000-0000-4000-8000-000000000002',true);
do $$
begin
 assert (select count(*) = 0 from public.consumption_logs where project_id is not null), 'owner links visible to another account';
 assert (select count(*) = 0 from public.consumption_logs where user_id = 'd1030000-0000-4000-8000-000000000001'), 'owner logs leaked';
end $$;

reset role;
do $$
begin
 assert not has_function_privilege('anon', 'public.record_consumption_v2(uuid,jsonb)', 'execute'), 'anon can execute v2';
 assert has_function_privilege('authenticated', 'public.record_consumption_v2(uuid,jsonb)', 'execute'), 'authenticated cannot execute v2';
 assert has_function_privilege('authenticated', 'public.record_consumption(uuid,uuid,text,numeric,date,text)', 'execute'), 'v1 revoked';
end $$;
rollback;
