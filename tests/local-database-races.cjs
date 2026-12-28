// Real two-session races on the isolated SQL test container (#101, #103).
// Same guards as tests/local-database.cjs: labelled container, no network, no
// Supabase credentials. Fixtures are committed so two sessions can see them,
// and removed at the end.
const { spawn, spawnSync } = require("node:child_process");
const container = process.env.PROPER_SQL_TEST_CONTAINER || "spool-vault-sql-test-20260909";

const state = JSON.parse(spawnSync("docker", ["inspect", container], { encoding: "utf8" }).stdout)[0];
if (state.Config.Labels?.app !== "spool-vault-sql-test" || state.HostConfig.NetworkMode !== "none") throw new Error("Not the isolated SQL test container");

const OWNER = "d1019000-0000-4000-8000-000000000001";
const ROLL = "d1019000-0000-4000-8000-000000000011";
const PROJECT = "d1019000-0000-4000-8000-000000000031";

function psql(source) {
  return new Promise((resolve) => {
    const child = spawn("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"]);
    let out = ""; let err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("close", (code) => resolve({ code, out: out.trim(), err: err.trim() }));
    child.stdin.end("set client_min_messages=warning;\n" + source);
  });
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const as = `set role authenticated; select set_config('request.jwt.claim.sub','${OWNER}',false) \\g /dev/null\n`;
async function must(source) {
  const result = await psql(source);
  if (result.code !== 0) throw new Error(result.err || result.out);
  return result.out;
}
async function balance() { return Number(await must(`select available_weight_g from public.filament_rolls where id='${ROLL}';`)); }
async function setBalance(grams) { await must(`update public.filament_rolls set available_weight_g=${grams}, status='open' where id='${ROLL}';`); }

async function main() {
  await must(`insert into auth.users(id,email,email_confirmed_at) values ('${OWNER}','race-owner@example.invalid',now());
insert into public.filament_rolls(id,user_id,brand,material,color_name,color_hex,initial_weight_g,available_weight_g,low_threshold_g,status,filament_cost_amount,currency)
 values ('${ROLL}','${OWNER}','Race','PLA','Race black','#000000',1000,100,50,'open',10000,'CRC');
${as}select public.create_print_project('${PROJECT}',gen_random_uuid(),'Race project',null,null,null,null,null,null,false,60,
 jsonb_build_array(jsonb_build_object('roll_id','${ROLL}','planned_grams',10,'label','body')),'[]'::jsonb) \\g /dev/null`);
  const requirement = await must(`select id from public.project_filament_requirements where project_id='${PROJECT}';`);
  const runValues = (grams) => `jsonb_build_object('project_id','${PROJECT}','produced_at','2026-12-27','quantity',1,'status','completed','actual_minutes',60,'actual_labor_minutes',0,'failure_cost_amount',0,'printer_id',null,'sale_amount',null,'sale_currency',null,'notes','','filaments',jsonb_build_array(jsonb_build_object('requirement_id','${requirement}','roll_id','${ROLL}','grams_used',${grams})),'components','[]'::jsonb)`;

  // A. A consumption holds the roll lock; a measurement based on the old balance
  //    waits for it and then conflicts instead of overwriting it.
  await setBalance(100);
  const consumption = psql(`${as}begin; select public.record_consumption(gen_random_uuid(),'${ROLL}','Race',40,'2026-12-27',null) \\g /dev/null
select pg_sleep(1.5); commit;`);
  await sleep(500);
  const staleWeight = await psql(`${as}select public.record_roll_weight_v2(gen_random_uuid(),'${ROLL}',100,'manual',null,null,0,null,'unknown','Ajuste manual','Agotado');`);
  const consumed = await consumption;
  if (consumed.code !== 0) throw new Error("A: consumption failed " + consumed.err);
  if (staleWeight.code === 0 || !/El saldo del rollo cambió/.test(staleWeight.err)) throw new Error("A: stale measurement was not refused: " + (staleWeight.out || staleWeight.err));
  if (await balance() !== 60) throw new Error("A: consumption was overwritten");
  console.log("PASS race A: consumption commits first, stale v2 measurement conflicts (100→60 kept)");

  // B. A production close holds the lock; same outcome.
  await setBalance(100);
  const production = psql(`${as}begin; select public.complete_production_run_v4(gen_random_uuid(),${runValues(25)}) \\g /dev/null
select pg_sleep(1.5); commit;`);
  await sleep(500);
  const staleAfterRun = await psql(`${as}select public.record_roll_weight_v2(gen_random_uuid(),'${ROLL}',100,'manual',null,null,90,null,'unknown','Ajuste manual','Conteo');`);
  if ((await production).code !== 0) throw new Error("B: production failed");
  if (staleAfterRun.code === 0 || !/El saldo del rollo cambió/.test(staleAfterRun.err)) throw new Error("B: stale measurement accepted after production");
  if (await balance() !== 75) throw new Error("B: production consumption overwritten");
  console.log("PASS race B: production close commits first, stale v2 measurement conflicts (100→75 kept)");

  // C. The measurement holds the lock first; the production close waits and
  //    then subtracts from the measured balance (no lost update).
  await setBalance(100);
  const weight = psql(`${as}begin; select public.record_roll_weight_v2(gen_random_uuid(),'${ROLL}',100,'manual',null,null,80,null,'unknown','Ajuste manual','Conteo') \\g /dev/null
select pg_sleep(1.5); commit;`);
  await sleep(500);
  const laterRun = await psql(`${as}select public.complete_production_run_v4(gen_random_uuid(),${runValues(25)}) \\g /dev/null`);
  if ((await weight).code !== 0 || laterRun.code !== 0) throw new Error("C: writes failed " + laterRun.err);
  if (await balance() !== 55) throw new Error("C: expected 80 − 25 = 55, got " + await balance());
  console.log("PASS race C: v2 measurement commits first, production subtracts from it (80→55)");

  // D. Two concurrent identical retries of one request: one event, one replay.
  await setBalance(100);
  const request = "d1019000-0000-4000-8000-0000000000d1";
  const call = `${as}begin; select (public.record_roll_weight_v2('${request}','${ROLL}',100,'manual',null,null,70,null,'unknown','Ajuste manual','Conteo')->>'replayed'); select pg_sleep(0.8); commit;`;
  const [first, second] = await Promise.all([psql(call), sleep(200).then(() => psql(call))]);
  if (first.code !== 0 || second.code !== 0) throw new Error("D: retry failed " + first.err + second.err);
  const flags = [first.out.split("\n")[0], second.out.split("\n")[0]].sort().join(",");
  const events = await must(`select count(*) from public.weighing_events where request_id='${request}';`);
  if (flags !== "false,true" || events !== "1" || await balance() !== 70) throw new Error(`D: concurrent retry duplicated (${flags}, ${events} events)`);
  console.log("PASS race D: concurrent identical retries produce one event and one replay");

  // E. #103: concurrent v1 and v2 calls with one request id are one consumption.
  if (await must("select to_regprocedure('public.record_consumption_v2(uuid,jsonb)') is not null;") !== "t") {
    console.log("SKIP race E: record_consumption_v2 is not in this branch");
    return;
  }
  await setBalance(100);
  const consumptionRequest = "d1019000-0000-4000-8000-0000000000e1";
  const v1 = psql(`${as}begin; select public.record_consumption('${consumptionRequest}','${ROLL}','Uso individual · Prueba',10,'2026-12-27',null) \\g /dev/null
select pg_sleep(0.8); commit;`);
  await sleep(200);
  const v2 = await psql(`${as}select public.record_consumption_v2('${consumptionRequest}',jsonb_build_object('roll_id','${ROLL}','project_id',null,'project_name','Uso individual · Prueba','grams_used',10,'consumed_at','2026-12-27','notes',null))->>'replayed';`);
  if ((await v1).code !== 0 || v2.code !== 0 || v2.out !== "true") throw new Error("E: v1/v2 retry was not one operation " + v2.err);
  const logs = await must(`select count(*) from public.consumption_logs where request_id='${consumptionRequest}';`);
  if (logs !== "1" || await balance() !== 90) throw new Error("E: v1/v2 retry consumed twice");
  console.log("PASS race E: concurrent v1/v2 calls with one request id consume once (100→90)");
}

main()
  .catch((error) => { console.error("FAIL " + error.message); process.exitCode = 1; })
  .finally(async () => {
    // Fixture teardown only: replica mode skips the balance triggers that need a
    // session user, so every owner row is deleted explicitly (no cascade relied on).
    await psql(`set session_replication_role = replica;
do $$ declare t text; begin
 for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
  where c.table_schema='public' and c.column_name='user_id' and x.table_type='BASE TABLE' loop
  execute format('delete from public.%I where user_id=%L', t, '${OWNER}');
 end loop;
end $$;
delete from auth.users where id='${OWNER}';`);
    const left = await psql(`select (select count(*) from auth.users where id='${OWNER}') + (select count(*) from public.filament_rolls where user_id='${OWNER}') + (select count(*) from public.consumption_logs where user_id='${OWNER}') + (select count(*) from public.weighing_events where user_id='${OWNER}');`);
    console.log("race fixtures removed: " + (left.out === "0"));
  });
