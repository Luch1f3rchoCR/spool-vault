-- PROD-SAFE-01 · synthetic fixtures only; everything is rolled back.
-- One recipe requirement consumed from two rolls of the same filament through the
-- existing complete_production_run_v4 contract (no migration).
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('d3000000-0000-4000-8000-000000000001','multi-roll-owner@example.invalid',now()),
 ('d3000000-0000-4000-8000-000000000002','multi-roll-other@example.invalid',now());
set local role authenticated;
select set_config('request.jwt.claim.sub','d3000000-0000-4000-8000-000000000001',true);
do $$
declare
 v_a uuid; v_b uuid; v_grey uuid; v_project uuid:=gen_random_uuid(); v_recipe jsonb; v_req text; v_values jsonb; v_run jsonb;
 v_request uuid:=gen_random_uuid(); v_bad jsonb;
begin
 -- A: low roll (120 g left, 10 CRC/g); B: full roll (1000 g, 12 CRC/g); grey: another color.
 v_a:=(public.create_roll_with_purchase(gen_random_uuid(),'Bambu Lab','PLA Basic','PLA','Black','#000000',1000,120,200,null,'2026-12-01',10000,'CRC','Shop','refill',0,null,null,null)->'roll'->>'id')::uuid;
 v_b:=(public.create_roll_with_purchase(gen_random_uuid(),'Bambu Lab','PLA Basic','PLA','Black','#000000',1000,1000,200,null,'2026-12-10',12000,'CRC','Shop','refill',0,null,null,null)->'roll'->>'id')::uuid;
 v_grey:=(public.create_roll_with_purchase(gen_random_uuid(),'Bambu Lab','PLA Basic','PLA','Charcoal','#333333',1000,1000,200,null,'2026-12-10',11000,'CRC','Shop','refill',0,null,null,null)->'roll'->>'id')::uuid;
 v_recipe:=public.create_print_project(v_project,gen_random_uuid(),'Panel SKADIS',null,null,null,null,null,null,false,300,
  jsonb_build_array(jsonb_build_object('roll_id',v_a,'planned_grams',180,'label','Panel')),'[]'::jsonb);
 v_req:=v_recipe->'requirements'->0->>'id';
 v_values:=jsonb_build_object('project_id',v_project,'produced_at','2026-12-22','quantity',1,'status','completed',
  'actual_minutes',300,'actual_labor_minutes',0,'failure_cost_amount',0,'printer_id',null,'sale_amount',null,'sale_currency',null,'notes','',
  'filaments',jsonb_build_array(
    jsonb_build_object('requirement_id',v_req,'roll_id',v_a,'grams_used',120),
    jsonb_build_object('requirement_id',v_req,'roll_id',v_b,'grams_used',60)),
  'components','[]'::jsonb);

 -- 1 · A single roll that is not enough is rejected and nothing changes.
 begin
  perform public.complete_production_run_v4(gen_random_uuid(),jsonb_set(v_values,'{filaments}',jsonb_build_array(jsonb_build_object('requirement_id',v_req,'roll_id',v_a,'grams_used',180))));
  raise exception 'short roll accepted' using errcode='ZX001';
 exception when sqlstate 'ZX001' then raise; when others then null; end;
 assert (select available_weight_g=120 from public.filament_rolls where id=v_a),'short attempt changed A';
 assert (select count(*) from public.production_runs)=0;

 -- 2 · Same requirement split across two rolls: both deducted, each line keeps its own cost.
 v_run:=public.complete_production_run_v4(v_request,v_values);
 assert jsonb_array_length(v_run->'filaments')=2,'two run lines for one requirement';
 assert (select available_weight_g=0 and status='empty' from public.filament_rolls where id=v_a),'A exhausted';
 assert (select available_weight_g=940 from public.filament_rolls where id=v_b),'B keeps 940 g';
 assert (select count(*) from public.production_run_filaments where project_requirement_id=v_req::uuid)=2;
 assert (select cost_amount=1200 and unit_cost_per_g=10 from public.production_run_filaments where roll_id=v_a),'A cost frozen at 10/g';
 assert (select cost_amount=720 and unit_cost_per_g=12 from public.production_run_filaments where roll_id=v_b),'B cost frozen at 12/g';
 assert (select count(*) from public.consumption_logs where notes='production-run:'||(v_run->'run'->>'id'))=2,'one log per roll';

 -- 3 · Exact retry replays without deducting again; a changed payload with the same ID is rejected.
 assert (public.complete_production_run_v4(v_request,v_values)->>'replayed')::boolean;
 assert (select available_weight_g=940 from public.filament_rolls where id=v_b),'replay deducted twice';
 assert (select count(*) from public.production_run_filaments)=2;
 begin
  perform public.complete_production_run_v4(v_request,jsonb_set(v_values,'{filaments,1,grams_used}','61'));
  raise exception 'changed run payload accepted' using errcode='ZX001';
 exception when sqlstate '22023' then null; end;

 -- 4 · One failing unit rolls back the whole run: B (enough) is not deducted when grey is over its balance.
 for v_bad in select value from jsonb_array_elements(jsonb_build_array(
   jsonb_build_array(jsonb_build_object('requirement_id',v_req,'roll_id',v_b,'grams_used',50),jsonb_build_object('requirement_id',v_req,'roll_id',v_grey,'grams_used',1000.01)),
   jsonb_build_array(jsonb_build_object('requirement_id',v_req,'roll_id',v_b,'grams_used',500),jsonb_build_object('requirement_id',v_req,'roll_id',v_b,'grams_used',441)),
   jsonb_build_array(jsonb_build_object('requirement_id',v_req,'roll_id',v_b,'grams_used',50),jsonb_build_object('requirement_id',v_req,'roll_id',v_a,'grams_used',1))
 )) loop
  begin
   perform public.complete_production_run_v4(gen_random_uuid(),jsonb_set(v_values,'{filaments}',v_bad));
   raise exception 'invalid split accepted' using errcode='ZX001';
  exception when sqlstate 'ZX001' then raise; when others then null; end;
 end loop;
 assert (select available_weight_g=940 from public.filament_rolls where id=v_b),'partial deduction leaked';
 assert (select available_weight_g=1000 from public.filament_rolls where id=v_grey),'grey deducted';
 assert (select count(*) from public.production_runs)=1,'failed runs persisted';

 -- 5 · An explicitly chosen alternative roll (other color) is accepted as its own line, with its own identity snapshot.
 v_run:=public.complete_production_run_v4(gen_random_uuid(),jsonb_set(v_values,'{filaments}',jsonb_build_array(
   jsonb_build_object('requirement_id',v_req,'roll_id',v_b,'grams_used',100),jsonb_build_object('requirement_id',v_req,'roll_id',v_grey,'grams_used',80))));
 assert (select color_name='Charcoal' from public.production_run_filaments where roll_id=v_grey),'line keeps the roll actually used';
 assert (select available_weight_g=840 from public.filament_rolls where id=v_b);

 -- 6 · Another account cannot use these rolls or see the runs.
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-8000-000000000002',true);
 assert (select count(*) from public.production_runs)=0,'runs leaked';
 assert (select count(*) from public.filament_rolls)=0,'rolls leaked';
 begin
  perform public.complete_production_run_v4(gen_random_uuid(),v_values);
  raise exception 'cross owner allowed' using errcode='ZX001';
 exception when sqlstate 'ZX001' then raise; when others then null; end;
end $$;
rollback;
