-- REL-INT-01 (#109) · joint flow of the release candidate: #96 production across rolls,
-- #101 expected-balance reconciliation, #103 contextual consumption, #102 grouped availability.
-- Synthetic fixtures only; everything rolls back.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('d1090000-0000-4000-8000-000000000001','release-owner@example.invalid',now()),
 ('d1090000-0000-4000-8000-000000000002','release-other@example.invalid',now());
set local role authenticated;
select set_config('request.jwt.claim.sub','d1090000-0000-4000-8000-000000000001',true);
do $$
declare
 v_a uuid; v_b uuid; v_project uuid := gen_random_uuid(); v_recipe jsonb; v_req text; v_values jsonb; v_run jsonb;
 v_run_request uuid := gen_random_uuid(); v_weigh uuid := gen_random_uuid(); v_consume uuid := gen_random_uuid();
 v_w jsonb; v_c jsonb; v_c_values jsonb; v_events integer;
begin
 -- Same exact filament profile: A low (120 g, 10 CRC/g), B backup (1000 g, 12 CRC/g).
 v_a := (public.create_roll_with_purchase(gen_random_uuid(),'Bambu Lab','PLA Basic','PLA','Black','#000000',1000,120,200,null,'2026-12-01',10000,'CRC','Shop','refill',0,null,null,null)->'roll'->>'id')::uuid;
 v_b := (public.create_roll_with_purchase(gen_random_uuid(),'Bambu Lab','PLA Basic','PLA','Black','#000000',1000,1000,200,null,'2026-12-10',12000,'CRC','Shop','refill',0,null,null,null)->'roll'->>'id')::uuid;
 v_recipe := public.create_print_project(v_project,gen_random_uuid(),'Panel SKADIS',null,null,null,null,null,null,false,300,
  jsonb_build_array(jsonb_build_object('roll_id',v_a,'planned_grams',180,'label','Panel')),'[]'::jsonb);
 v_req := v_recipe->'requirements'->0->>'id';
 v_values := jsonb_build_object('project_id',v_project,'produced_at','2026-12-27','quantity',1,'status','completed',
  'actual_minutes',300,'actual_labor_minutes',0,'failure_cost_amount',0,'printer_id',null,'sale_amount',null,'sale_currency',null,'notes','',
  'filaments',jsonb_build_array(
    jsonb_build_object('requirement_id',v_req,'roll_id',v_a,'grams_used',120),
    jsonb_build_object('requirement_id',v_req,'roll_id',v_b,'grams_used',60)),
  'components','[]'::jsonb);

 -- 1 · #96: 180 g split 120 + 60 across the two rolls; each line keeps its own frozen cost.
 v_run := public.complete_production_run_v4(v_run_request, v_values);
 assert (select available_weight_g = 0 and status = 'empty' from public.filament_rolls where id = v_a), 'A not exhausted';
 assert (select available_weight_g = 940 from public.filament_rolls where id = v_b), 'B not 940';
 assert (select sum(cost_amount) = 1920 from public.production_run_filaments where run_id = (v_run->'run'->>'id')::uuid), 'run cost not 1200 + 720';

 -- 2 · #101: a balance adjustment prepared before the run (B seen at 1000 g) is refused without writing.
 begin
  perform public.record_roll_weight_v2(gen_random_uuid(), v_b, 1000, 'manual', null, null, 950, null, 'unknown', 'Ajuste manual', 'Conteo físico');
  raise exception 'stale adjustment accepted' using errcode = 'ZX001';
 exception when sqlstate 'P0001' then null; end;
 assert (select count(*) = 0 from public.weighing_events where roll_id = v_b), 'conflict left an event';
 assert (select available_weight_g = 940 from public.filament_rolls where id = v_b), 'conflict changed B';

 -- 3 · #101: a fresh adjustment (seen 940, counted 930) is a physical event, not a consumption.
 v_w := public.record_roll_weight_v2(v_weigh, v_b, 940, 'manual', null, null, 930, null, 'unknown', 'Ajuste manual', 'Conteo físico');
 assert (select available_weight_g = 930 from public.filament_rolls where id = v_b), 'adjustment not applied';
 assert (select previous_available_weight_g = 940 from public.weighing_events where roll_id = v_b), 'previous balance not kept';
 assert (select count(*) = 2 from public.consumption_logs), 'adjustment fabricated a consumption log';

 -- 4 · #103: consumption linked by project ID without a print; production lines are untouched.
 v_c_values := jsonb_build_object('roll_id',v_b,'project_id',v_project,'project_name','ignorado','grams_used',12.5,'consumed_at','2026-12-27','notes','Purga');
 v_c := public.record_consumption_v2(v_consume, v_c_values);
 assert (v_c->'log'->>'project_id')::uuid = v_project, 'project link missing';
 assert (v_c->'log'->>'cost_amount')::numeric = 150, 'extra consumption cost not frozen at 12/g';
 assert (select available_weight_g = 917.5 from public.filament_rolls where id = v_b), 'B not 917.5';
 assert (select count(*) = 2 from public.production_run_filaments), 'consumption entered a run';
 assert (select count(*) = 0 from public.consumption_logs where project_id is not null and notes like 'production-run:%'), 'production log linked twice';
 assert (select coalesce(sum(grams_used),0) = 12.5 from public.consumption_logs where project_id = v_project), 'project extra grams wrong';
 assert (select coalesce(sum(grams_used),0) = 180 from public.production_run_filaments where project_requirement_id = v_req::uuid), 'project production grams wrong';

 -- 5 · Retries after later changes replay the original result and never apply twice.
 assert (public.complete_production_run_v4(v_run_request, v_values)->>'replayed')::boolean, 'run not replayed';
 v_w := public.record_roll_weight_v2(v_weigh, v_b, 940, 'manual', null, null, 930, null, 'unknown', 'Ajuste manual', 'Conteo físico');
 assert (v_w->>'replayed')::boolean, 'adjustment not replayed';
 assert (public.record_consumption_v2(v_consume, v_c_values)->>'replayed')::boolean, 'consumption not replayed';
 assert (select available_weight_g = 917.5 from public.filament_rolls where id = v_b), 'a retry changed B';
 select count(*) into v_events from public.weighing_events where roll_id = v_b;
 assert v_events = 1, 'adjustment replay wrote an event';

 -- 6 · #102: grouped availability of the exact profile is the sum of active rolls (A empty, B 917.5).
 assert (select sum(available_weight_g) = 917.5 from public.filament_rolls
   where lower(brand) = 'bambu lab' and lower(product_line) = 'pla basic' and lower(color_name) = 'black' and status <> 'archived'), 'grouped availability wrong';
 assert (select count(*) = 2 from public.filament_rolls where color_name = 'Black'), 'physical rolls merged';

 -- 7 · Another account sees nothing and cannot adjust or consume B.
 perform set_config('request.jwt.claim.sub','d1090000-0000-4000-8000-000000000002',true);
 assert (select count(*) from public.filament_rolls) = 0, 'rolls leaked';
 assert (select count(*) from public.consumption_logs) = 0, 'logs leaked';
 begin
  perform public.record_roll_weight_v2(gen_random_uuid(), v_b, 917.5, 'manual', null, null, 0, null, 'unknown', 'Ajuste manual', 'x');
  raise exception 'cross-owner adjustment' using errcode = 'ZX001';
 exception when sqlstate 'ZX001' then raise; when others then null; end;
 begin
  perform public.record_consumption_v2(gen_random_uuid(), jsonb_set(v_c_values,'{grams_used}','1'));
  raise exception 'cross-owner consumption' using errcode = 'ZX001';
 exception when sqlstate 'ZX001' then raise; when others then null; end;
 perform set_config('request.jwt.claim.sub','d1090000-0000-4000-8000-000000000001',true);
 assert (select available_weight_g = 917.5 from public.filament_rolls where id = v_b), 'other account changed B';
end $$;
rollback;
