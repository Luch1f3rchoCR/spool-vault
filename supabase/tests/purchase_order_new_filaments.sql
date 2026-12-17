-- Local only: synthetic users, all fixtures rolled back.
begin;
insert into auth.users(id,email,email_confirmed_at,is_anonymous) values
 ('d1000000-0000-4000-8000-000000000001','orders-owner@example.invalid',now(),false),
 ('d1000000-0000-4000-8000-000000000002','orders-other@example.invalid',now(),false);
set local role authenticated;
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000001',true);
do $$
declare
 v_payload jsonb := '{"purchase_ids":[],"new_rolls":[
 {"line_id":"d1000000-0000-4000-8000-000000000010","brand":"Bambu Lab","material":"PLA","product_line":"PLA Matte","color_name":"Test Matte","color_hex":"#D3B7A7","quantity_g":1000,"total_price":11500,"package_type":"refill","spool_cost":0,"location":"Lab"},
 {"line_id":"d1000000-0000-4000-8000-000000000011","brand":"Bambu Lab","material":"PLA","product_line":"PLA Silk+","color_name":"Test Silk","color_hex":"#D02727","quantity_g":1000,"total_price":12500,"package_type":"spooled","spool_cost":1000,"location":"Lab"}],
 "supplier_name":"Test Shop","currency":"CRC","purchased_at":"2026-09-10","shipping_amount":3000,"other_charges_amount":0,"allocation_method":"per_unit","cost_confidence":"actual","notes":"Synthetic test","manual_allocations":{},"paid_amount":27000,"paid_currency":"CRC","exchange_rate":1,"exchange_rate_date":"2026-09-10","exchange_rate_kind":"paid","exchange_rate_source":"test"}';
 v_request uuid := gen_random_uuid(); v_result jsonb; v_retry jsonb; v_bad jsonb;
 v_count integer; v_roll uuid; v_purchase uuid; v_existing jsonb;
begin
 v_result := public.create_purchase_order_v3(v_request,v_payload);
 assert (v_result->'order'->>'total_amount')::numeric=27000;
 assert jsonb_array_length(v_result->'rolls')=2;
 assert jsonb_array_length(v_result->'purchases')=2;
 assert (select sum((value->>'available_weight_g')::numeric) from jsonb_array_elements(v_result->'rolls'))=2000;
 assert (select sum((value->>'spool_cost')::numeric) from jsonb_array_elements(v_result->'items'))=1000;
 assert (select sum((value->>'allocated_shipping')::numeric) from jsonb_array_elements(v_result->'items'))=3000;
 assert (v_result->'payment'->>'paid_amount')::numeric=27000;
 -- Replay after consumption must return today's balance, not the saved initial weight.
 v_roll := (v_result->'rolls'->0->>'id')::uuid;
 insert into public.consumption_logs(roll_id,grams_used,consumed_at,project_name)
 values(v_roll,10,'2026-09-10','Test use');
 v_retry := public.create_purchase_order_v3(v_request,v_payload);
 assert (v_retry->>'replayed')::boolean;
 assert v_retry->'order'=v_result->'order';
 assert (select sum((value->>'available_weight_g')::numeric) from jsonb_array_elements(v_retry->'rolls'))=1990;
 assert (select count(*) from public.filament_rolls)=2;
 assert (select count(*) from public.purchase_orders)=1;
 begin
  perform public.create_purchase_order_v3(v_request,jsonb_set(v_payload,'{shipping_amount}','4000'));
  raise exception 'changed payload accepted' using errcode='ZX001';
 exception when sqlstate '22023' then null; end;
 -- Failure in the second roll, invalid payment and invalid manual allocation
 -- all happen after potential writes, yet must roll back the entire operation.
 for v_bad in select value from jsonb_array_elements(jsonb_build_array(
   jsonb_set(v_payload,'{new_rolls,1,color_hex}','"invalid"'),
   jsonb_set(v_payload,'{exchange_rate}','2'),
   jsonb_set(v_payload,'{allocation_method}','"manual"'),
   jsonb_set(v_payload,'{new_rolls,0,spool_cost}','1000'),
   jsonb_set(v_payload,'{new_rolls,1,line_id}',v_payload->'new_rolls'->0->'line_id'),
   jsonb_set(v_payload,'{shipping_amount}','"NaN"'),
   jsonb_set(v_payload,'{cost_confidence}','null')
 )) loop
  begin
   perform public.create_purchase_order_v3(gen_random_uuid(),v_bad);
   raise exception 'invalid order accepted' using errcode='ZX001';
  exception when sqlstate 'ZX001' then raise; when others then null; end;
  assert (select count(*) from public.filament_rolls)=2, 'failed order leaked rolls';
  assert (select count(*) from public.purchase_history)=2, 'failed order leaked purchases';
  assert (select count(*) from public.purchase_orders)=1;
 end loop;
 -- Mix a pre-existing purchase and a new roll, with manual allocation keys.
 v_existing := public.create_roll_with_purchase(gen_random_uuid(),'Test',null,'PLA','Existing','#FFFFFF',1000,1000,200,null,'2026-09-10',5000,'CRC','Test Shop','refill',0,null,null,null);
 v_purchase := (v_existing->'purchase'->>'id')::uuid;
 v_bad := jsonb_set(v_payload,'{purchase_ids}',jsonb_build_array(v_purchase));
 v_bad := jsonb_set(v_bad,'{new_rolls}',jsonb_build_array(v_payload->'new_rolls'->0));
 v_bad := v_bad || jsonb_build_object('allocation_method','manual','manual_allocations',jsonb_build_object(v_purchase::text,jsonb_build_object('shipping',500,'other',0),v_payload->'new_rolls'->0->>'line_id',jsonb_build_object('shipping',2500,'other',0)),'paid_amount',19500);
 v_retry := public.create_purchase_order_v3(gen_random_uuid(),v_bad);
 assert jsonb_array_length(v_retry->'items')=2;
 assert (select count(*) from public.filament_rolls)=4;
 assert (v_retry->'order'->>'total_amount')::numeric=19500;
 assert (select allocated_shipping from public.purchase_order_items where purchase_history_id=v_purchase)=500;
 -- Already-linked purchases cannot generate another order/new roll.
 begin
  perform public.create_purchase_order_v3(gen_random_uuid(),v_bad);
  raise exception 'duplicate assignment accepted' using errcode='ZX001';
 exception when sqlstate 'ZX001' then raise; when others then null; end;
 assert (select count(*) from public.filament_rolls)=4;
 -- Cross-account requests reveal no order and cannot reference another user's purchase.
 perform set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000002',true);
 assert (select count(*) from public.purchase_order_creation_requests)=0;
 assert (select count(*) from public.purchase_orders)=0;
 begin
  perform public.create_purchase_order_v3(gen_random_uuid(),v_bad);
  raise exception 'cross-user order accepted' using errcode='ZX001';
 exception when sqlstate 'ZX001' then raise; when others then null; end;
 assert (select count(*) from public.filament_rolls)=0;
 assert (select count(*) from public.suppliers)=0;
end $$;
-- Deferred owner checks must run as the account that created these fixtures.
select set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000001',true);
-- SIP-01a: a commercial line with quantity N is expanded by the client into N
-- physical rolls with stable line_ids before calling the unchanged v3 contract.
do $$
declare
 v_base jsonb := '{"purchase_ids":[],"supplier_name":"Multi Shop","currency":"CRC","purchased_at":"2026-12-15","shipping_amount":100,"other_charges_amount":0,"allocation_method":"per_unit","cost_confidence":"actual","notes":"SIP-01a","manual_allocations":{},"paid_amount":null,"paid_currency":null,"exchange_rate":null,"exchange_rate_date":null,"exchange_rate_kind":null,"exchange_rate_source":""}';
 v_black jsonb := '{"brand":"Bambu Lab","material":"PLA","product_line":"PLA Basic","color_name":"Black","color_hex":"#000000","quantity_g":1000,"total_price":11500,"package_type":"refill","spool_cost":0,"location":""}';
 v_pink jsonb := '{"brand":"Bambu Lab","material":"PLA","product_line":"PLA Basic","color_name":"Sakura Pink","color_hex":"#F2A7C3","quantity_g":1000,"total_price":12001,"package_type":"spooled","spool_cost":1000,"location":"Gaveta 2"}';
 v_rolls int; v_purchases int; v_orders int;
 v_payload jsonb; v_result jsonb; v_retry jsonb; v_bad jsonb; v_request uuid := gen_random_uuid(); v_manual jsonb;
begin
 select count(*) into v_rolls from public.filament_rolls;
 select count(*) into v_purchases from public.purchase_history;
 select count(*) into v_orders from public.purchase_orders;

 -- Black × 2: exactly two independent rolls, purchases and items.
 v_payload := v_base || jsonb_build_object('new_rolls',(select jsonb_agg(v_black || jsonb_build_object('line_id',gen_random_uuid())) from generate_series(1,2)));
 v_result := public.create_purchase_order_v3(v_request,v_payload);
 assert jsonb_array_length(v_result->'rolls')=2 and jsonb_array_length(v_result->'purchases')=2 and jsonb_array_length(v_result->'items')=2;
 assert (select count(distinct value->>'id') from jsonb_array_elements(v_result->'rolls'))=2, 'units must be distinct rolls';
 assert (select count(distinct value->>'roll_id') from jsonb_array_elements(v_result->'purchases'))=2, 'one purchase per physical roll';
 assert (select bool_and((value->>'initial_weight_g')::numeric=1000 and (value->>'available_weight_g')::numeric=1000 and value->>'spool_id' is null and value->>'nfc_tag_id' is null) from jsonb_array_elements(v_result->'rolls'));
 assert (select bool_and((value->>'base_amount')::numeric=11500 and (value->>'allocated_shipping')::numeric=50) from jsonb_array_elements(v_result->'items')), 'per_unit allocates per physical roll';
 assert (v_result->'order'->>'subtotal_amount')::numeric=23000 and (v_result->'order'->>'total_amount')::numeric=23100;
 assert (select count(*) from public.filament_rolls)=v_rolls+2;

 -- Lost response: identical expanded payload replays; regenerated unit IDs are rejected.
 v_retry := public.create_purchase_order_v3(v_request,v_payload);
 assert (v_retry->>'replayed')::boolean and v_retry->'order'=v_result->'order';
 begin
  perform public.create_purchase_order_v3(v_request,v_base || jsonb_build_object('new_rolls',(select jsonb_agg(v_black || jsonb_build_object('line_id',gen_random_uuid())) from generate_series(1,2))));
  raise exception 'unstable unit IDs accepted' using errcode='ZX001';
 exception when sqlstate '22023' then null; end;
 assert (select count(*) from public.filament_rolls)=v_rolls+2 and (select count(*) from public.purchase_orders)=v_orders+1;

 -- Several filaments with different quantities, by value, with cent residuals.
 v_payload := v_base || jsonb_build_object('allocation_method','by_value','shipping_amount',1000,'other_charges_amount',0.05,'new_rolls',
   (select jsonb_agg(v_black || jsonb_build_object('line_id',gen_random_uuid())) from generate_series(1,2))
   || (select jsonb_agg(v_pink || jsonb_build_object('line_id',gen_random_uuid())) from generate_series(1,3)));
 v_result := public.create_purchase_order_v3(gen_random_uuid(),v_payload);
 assert jsonb_array_length(v_result->'rolls')=5;
 assert (v_result->'order'->>'subtotal_amount')::numeric=59003;
 assert (select sum((value->>'allocated_shipping')::numeric) from jsonb_array_elements(v_result->'items'))=1000;
 assert (select sum((value->>'allocated_other_charges')::numeric) from jsonb_array_elements(v_result->'items'))=0.05;
 assert (select bool_and((value->>'allocated_shipping')::numeric>=0 and (value->>'allocated_other_charges')::numeric>=0) from jsonb_array_elements(v_result->'items'));
 assert (select sum((value->>'spool_cost')::numeric) from jsonb_array_elements(v_result->'items'))=3000, 'spool cost counted once per spooled roll';
 assert (select count(*) from jsonb_array_elements(v_result->'rolls') where value->>'location'='Gaveta 2')=3;

 -- Manual allocation entered per line and split per roll to the cent by the client.
 v_payload := v_base || jsonb_build_object('allocation_method','manual','new_rolls',
   (select jsonb_agg(v_pink || jsonb_build_object('line_id',('d1000000-0000-4000-8000-00000000010'||n)::uuid)) from generate_series(1,3) n));
 v_manual := jsonb_build_object('d1000000-0000-4000-8000-000000000101',jsonb_build_object('shipping',33.34,'other',0),
   'd1000000-0000-4000-8000-000000000102',jsonb_build_object('shipping',33.33,'other',0),
   'd1000000-0000-4000-8000-000000000103',jsonb_build_object('shipping',33.33,'other',0));
 v_result := public.create_purchase_order_v3(gen_random_uuid(),v_payload || jsonb_build_object('manual_allocations',v_manual));
 assert (select sum((value->>'allocated_shipping')::numeric) from jsonb_array_elements(v_result->'items'))=100;
 select count(*) into v_rolls from public.filament_rolls;
 select count(*) into v_purchases from public.purchase_history;
 select count(*) into v_orders from public.purchase_orders;

 -- Any failing unit rolls back every unit, purchase and the order.
 for v_bad in select value from jsonb_array_elements(jsonb_build_array(
   -- third unit invalid (refill with spool cost)
   v_base || jsonb_build_object('new_rolls',(select jsonb_agg(v_black || jsonb_build_object('line_id',gen_random_uuid())) from generate_series(1,2))
     || jsonb_build_array(v_black || jsonb_build_object('line_id',gen_random_uuid(),'spool_cost',1))),
   -- the same unit ID twice (unstable expansion)
   v_base || jsonb_build_object('new_rolls',jsonb_build_array(v_black || '{"line_id":"d1000000-0000-4000-8000-000000000201"}', v_black || '{"line_id":"d1000000-0000-4000-8000-000000000201"}')),
   -- 101 units after expansion exceeds the existing limit
   v_base || jsonb_build_object('new_rolls',(select jsonb_agg(v_black || jsonb_build_object('line_id',gen_random_uuid())) from generate_series(1,101))),
   -- 0.60 across 100 rolls: per-unit rounding leaves a negative remainder
   v_base || jsonb_build_object('shipping_amount',0.60,'new_rolls',(select jsonb_agg(v_black || jsonb_build_object('line_id',gen_random_uuid())) from generate_series(1,100)))
 )) loop
  begin
   perform public.create_purchase_order_v3(gen_random_uuid(),v_bad);
   raise exception 'invalid multi-unit order accepted' using errcode='ZX001';
  exception when sqlstate 'ZX001' then raise; when others then null; end;
  assert (select count(*) from public.filament_rolls)=v_rolls, 'failed multi-unit order leaked rolls';
  assert (select count(*) from public.purchase_history)=v_purchases, 'failed multi-unit order leaked purchases';
  assert (select count(*) from public.purchase_orders)=v_orders, 'failed multi-unit order leaked an order';
 end loop;

 -- Exactly 100 physical units is still accepted, each one a separate roll.
 v_result := public.create_purchase_order_v3(gen_random_uuid(),v_base || jsonb_build_object('shipping_amount',3000,
   'new_rolls',(select jsonb_agg(v_black || jsonb_build_object('line_id',gen_random_uuid())) from generate_series(1,100))));
 assert jsonb_array_length(v_result->'rolls')=100;
 assert (select sum((value->>'allocated_shipping')::numeric) from jsonb_array_elements(v_result->'items'))=3000;
 assert (select count(*) from public.filament_rolls)=v_rolls+100;

 -- The other account sees none of these units.
 perform set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000002',true);
 assert (select count(*) from public.filament_rolls)=0 and (select count(*) from public.purchase_orders)=0;
 perform set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-000000000001',true);
end $$;
set constraints all immediate;
rollback;
