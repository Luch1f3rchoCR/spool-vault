// CONS-CTX-01 (#103) · local production build only; Supabase is simulated.
// One "Registrar consumo" modal: individual use through record_consumption_v2 with
// an explicit description (validation, lost response, reload, exact retry),
// an account switch in flight, and use for a project chosen by ID that
// continues in its production form (complete_production_run_v4) — subtracted
// once, never linked by name, homonyms and renames handled by ID.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3112';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
const evidence = path.join(__dirname, '..', 'node_modules', '.tools', 'evidence');
fs.mkdirSync(evidence, { recursive: true });

const users = {
  a: { id: 'ba300000-0000-4000-8000-00000000000a', email: 'consume-a@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  b: { id: 'ba300000-0000-4000-8000-00000000000b', email: 'consume-b@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }
};
const session = user => {
  const token = ['e30', Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'), 'test'].join('.');
  return { access_token: token, refresh_token: 'test', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer', user };
};
const roll = (id, color, hex, grams, over = {}) => ({
  id, brand: 'Bambu Lab', product_line: 'PLA Basic', material: 'PLA', color_name: color, color_hex: hex,
  initial_weight_g: 1000, available_weight_g: grams, low_threshold_g: 150, status: grams <= 0 ? 'empty' : grams <= 150 ? 'low' : 'open',
  location: 'AMS', purchase_date: '2026-11-01', price_amount: 12000, currency: 'CRC', supplier_id: null, supplier_name: 'Tienda', package_type: 'spooled',
  spool_id: null, spool_cost_amount: 0, filament_cost_amount: 12000, drying_notes: null, photo_url: null, purchase_url: null, nfc_tag_id: null, qr_payload: null,
  created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z', ...over
});
const ID = { black: 'c1a00000-0000-4000-8000-000000000001', jade: 'c1b00000-0000-4000-8000-000000000002', archived: 'c1c00000-0000-4000-8000-000000000003' };
const CODE = id => id.replace(/-/g, '').slice(0, 6).toUpperCase();
const P1 = 'd1000000-0000-4000-8000-000000000001', P2 = 'd2000000-0000-4000-8000-000000000002', P3 = 'd3000000-0000-4000-8000-000000000003';
const project = (id, name, created) => ({ id, creation_request_id: `rq-${id}`, name, description: null, version: null, file_path: null, file_name: null, file_size_bytes: null,
  license_name: null, commercial_use_allowed: false, estimated_minutes: 60, is_archived: false, created_at: created, updated_at: created });
const requirement = (id, projectId, color, hex, grams, over = {}) => ({ id, project_id: projectId, position: 0, label: null, preferred_roll_id: null, brand: 'Bambu Lab',
  material: 'PLA', product_line: 'PLA Basic', color_name: color, color_hex: hex, planned_grams: grams, created_at: '2026-12-01T10:00:00Z', ...over });
const REQ_P1 = 'e1000000-0000-4000-8000-000000000001';
const requirements = [requirement(REQ_P1, P1, 'Black', '#000000', 30), requirement('e2000000-0000-4000-8000-000000000002', P2, 'Rojo', '#FF0000', 20),
  requirement('e3000000-0000-4000-8000-000000000003', P3, 'Negro', '#000000', 15, { material: 'PETG', product_line: 'PETG HF' })];
const LABEL = 'Uso individual · Prueba o calibración · torre de temperatura';

async function authenticated(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let rolls = [roll(ID.black, 'Black', '#000000', 120), roll(ID.jade, 'Jade White', '#FFFFFF', 80), roll(ID.archived, 'Gris', '#888888', 300, { status: 'archived' })];
  let logs = [], runs = [], runFilaments = [], mode = 'normal', hold = null, projects = [project(P1, 'Holder', '2026-12-01T10:00:00Z'), project(P2, 'Holder', '2026-12-02T10:00:00Z'), project(P3, 'Llavero', '2026-12-03T10:00:00Z')];
  const consumptionCalls = [], runCalls = [], writes = [], loads = { a: 0, b: 0 }, consumptionResults = new Map();
  await context.addInitScript(value => { if (!localStorage.getItem('sb-spool-test-auth-token')) localStorage.setItem('sb-spool-test-auth-token', JSON.stringify(value)); }, session(users.a));
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), name = url.pathname.split('/').pop();
    if (url.origin === new URL(base).origin) {
      if (url.pathname === '/api/supabase-config') return route.fulfill({ json: { url: 'https://spool-test.supabase.co', publishableKey: 'sb_publishable_test' } });
      return route.continue();
    }
    if (url.origin !== 'https://spool-test.supabase.co') return route.abort();
    const bearer = (request.headers().authorization || '').split(' ')[1] || '';
    let sub = ''; try { sub = JSON.parse(Buffer.from(bearer.split('.')[1] || '', 'base64url').toString()).sub; } catch {}
    const user = sub === users.b.id ? users.b : users.a, own = user === users.a;
    const get = request.method() === 'GET';
    let result = [];
    if (url.pathname === '/auth/v1/user') result = user;
    else if (name === 'user_profiles') result = { user_id: user.id, base_currency: 'CRC', display_name: own ? 'Cuenta A' : 'Cuenta B' };
    else if (name === 'get_tester_first_visit') result = { status: 'active' };
    else if (name === 'filament_rolls' && get) {
      if (!url.searchParams.get('id')) loads[own ? 'a' : 'b']++;
      result = own ? rolls : [roll('b0b00000-0000-4000-8000-00000000000b', 'Cuenta B Verde', '#00AA00', 500)];
    }
    else if (name === 'consumption_logs' && get) result = own ? logs : [];
    else if (name === 'production_runs' && get) result = own ? runs : [];
    else if (name === 'production_run_filaments' && get) result = own ? runFilaments : [];
    else if (name === 'print_projects' && get) result = own ? projects : [];
    else if (name === 'project_filament_requirements' && get) result = own ? requirements : [];
    else if (name === 'record_consumption') { writes.push('record_consumption v1'); return route.abort(); }
    else if (name === 'record_consumption_v2') {
      assert.equal(own, true, 'only account A records its usage');
      const raw = request.postDataJSON(), v = raw.p_values;
      const body = { p_request_id: raw.p_request_id, p_roll_id: v.roll_id, p_project_id: v.project_id, p_project_name: v.project_name, p_grams_used: v.grams_used, p_consumed_at: v.consumed_at, p_notes: v.notes };
      consumptionCalls.push(body);
      if (hold) await hold.promise;
      // Same contract as the database: replay by request_id returns the stored
      // result, other data with the same id is refused, a project is linked by
      // its ID and its name is the server's snapshot.
      let saved = consumptionResults.get(body.p_request_id);
      if (saved) {
        if (JSON.stringify(saved.body) !== JSON.stringify(body)) return route.fulfill({ status: 400, json: { code: '22023', message: 'Esta operación ya existe con datos diferentes' } });
        saved = { ...saved, replayed: true };
      }
      else {
        const linked = body.p_project_id ? projects.find(item => item.id === body.p_project_id && !item.is_archived) : null;
        if (body.p_project_id && !linked) return route.fulfill({ status: 400, json: { code: 'P0001', message: 'Proyecto no encontrado' } });
        const target = rolls.find(item => item.id === body.p_roll_id);
        if (body.p_grams_used > target.available_weight_g) return route.fulfill({ status: 400, json: { code: 'P0001', message: 'El consumo supera los gramos disponibles' } });
        const after = Math.round((target.available_weight_g - body.p_grams_used) * 100) / 100;
        const updated = { ...target, available_weight_g: after, status: after <= 0 ? 'empty' : after <= target.low_threshold_g ? 'low' : 'open' };
        rolls = rolls.map(item => item.id === updated.id ? updated : item);
        const log = { id: `log-${logs.length + 1}`, roll_id: target.id, project_id: body.p_project_id, project_name: linked ? linked.name : body.p_project_name, grams_used: body.p_grams_used, consumed_at: body.p_consumed_at,
          notes: body.p_notes, cost_amount: body.p_grams_used * 12, currency: 'CRC', request_id: body.p_request_id };
        logs = [log, ...logs];
        saved = { roll: updated, log, replayed: false };
        consumptionResults.set(body.p_request_id, { ...saved, body });
      }
      if (mode === 'lose') { mode = 'normal'; return route.fulfill({ status: 503, json: { message: 'Simulated lost response after commit' } }); }
      result = { roll: saved.roll, log: saved.log, replayed: saved.replayed };
    }
    else if (name === 'complete_production_run_v4') {
      assert.equal(own, true);
      const body = request.postDataJSON();
      runCalls.push(body);
      const values = body.p_values;
      const runId = 'f0000000-0000-4000-8000-0000000000a1';
      const run = { id: runId, request_id: body.p_request_id, project_id: values.project_id, project_name: projects.find(item => item.id === values.project_id).name,
        produced_at: values.produced_at, quantity: values.quantity, status: values.status, actual_minutes: values.actual_minutes, sale_amount: null, sale_currency: null, notes: null, created_at: new Date().toISOString() };
      const filaments = values.filaments.map((line, index) => ({ id: `rf-${index}`, run_id: runId, project_requirement_id: line.requirement_id, roll_id: line.roll_id, brand: 'Bambu Lab', material: 'PLA',
        product_line: 'PLA Basic', color_name: 'Black', color_hex: '#000000', grams_used: line.grams_used, unit_cost_per_g: 12, cost_amount: line.grams_used * 12, currency: 'CRC', created_at: run.created_at }));
      const newLogs = values.filaments.map((line, index) => ({ id: `plog-${index}`, roll_id: line.roll_id, project_name: run.project_name, grams_used: line.grams_used, consumed_at: run.produced_at,
        notes: `production-run:${runId}`, cost_amount: line.grams_used * 12, currency: 'CRC', request_id: null }));
      rolls = rolls.map(item => { const used = values.filaments.filter(line => line.roll_id === item.id).reduce((sum, line) => sum + line.grams_used, 0); return used ? { ...item, available_weight_g: item.available_weight_g - used } : item; });
      runs = [run, ...runs]; runFilaments = [...filaments, ...runFilaments]; logs = [...newLogs, ...logs];
      result = { supplies: [], supply_movements: [], run, filaments, components: [], rolls: rolls.filter(item => values.filaments.some(line => line.roll_id === item.id)), logs: newLogs, replayed: false,
        costs: { run_id: runId, actual_labor_minutes: 0, electricity_price_per_kwh: null, printer_average_power_w: null, machine_cost_per_hour: 0, labor_cost_per_hour: 0,
          electricity_cost_amount: null, machine_cost_amount: 0, labor_cost_amount: 0, failure_cost_amount: 0, printer_id: null, currency: 'CRC' } };
    }
    else if (!get && !['claim_tester_membership', 'inventory_value_summary'].includes(name)) { writes.push(name); return route.abort(); }
    return route.fulfill({ json: result });
  });
  const switchLive = async user => {
    const key = user === users.a ? 'a' : 'b', before = loads[key];
    await page.evaluate(value => { localStorage.setItem('sb-spool-test-auth-token', JSON.stringify(value)); const channel = new BroadcastChannel('sb-spool-test-auth-token'); channel.postMessage({ event: 'SIGNED_IN', session: value }); channel.close(); }, session(user));
    for (let i = 0; i < 100 && loads[key] === before; i++) await page.waitForTimeout(50);
    assert.ok(loads[key] > before, `data reloaded for ${user.email}`);
    await page.waitForTimeout(400);
  };
  const openInventory = async () => {
    await page.locator('button:visible').filter({ hasText: /^Inventario$/ }).first().click();
    await page.locator('.roll-card').first().waitFor();
  };
  const card = id => page.locator('.roll-card').filter({ has: page.locator(`[data-roll-open="${id}"]`) });
  const dialog = () => page.getByRole('dialog', { name: 'Registrar consumo', exact: true });
  const openConsume = async (id, color) => {
    await card(id).getByRole('button', { name: `Registrar consumo de ${color} (${CODE(id)})` }).click();
    await dialog().waitFor();
    return dialog();
  };

  await page.goto(base);
  await page.getByRole('button', { name: new RegExp(`Perfil.*${users.a.email}`) }).waitFor();
  await openInventory();
  assert.equal(await card(ID.archived).getByRole('button', { name: /Registrar consumo/ }).count(), 0, 'archived rolls have no usage action');

  // 1 · Individual use: validation without clamping, then a lost response, reload and exact retry.
  let modal = await openConsume(ID.black, 'Black');
  assert.match(await modal.innerText(), new RegExp(`Código ${CODE(ID.black)}`));
  await modal.getByLabel('Gramos usados').fill('130');
  await modal.getByRole('alert').filter({ hasText: /tiene 120 g registrados/ }).waitFor();
  await modal.getByLabel('Gramos usados').fill('25');
  await modal.getByRole('button', { name: 'Descontar 25 g' }).click();
  await modal.getByRole('alert').filter({ hasText: 'Elegí el tipo de uso.' }).waitFor();
  assert.equal(consumptionCalls.length, 0, 'nothing is sent while invalid');
  await modal.getByLabel('Tipo de uso').selectOption('test');
  await modal.getByLabel('Descripción (opcional)').fill('torre de temperatura');
  const preview = await modal.locator('.consumption-preview').innerText();
  assert.match(preview, /120\s*→\s*95 g/);
  assert.match(preview, /₡\s?300/u, 'historical cost of the roll');
  assert.match(preview, new RegExp(LABEL), 'explicit operation description, not a project');
  const save = modal.getByRole('button', { name: 'Descontar 25 g' });
  const box = await save.boundingBox();
  assert.ok(box && box.y + box.height <= 860, 'the confirmation is reachable without scrolling the page');
  await page.screenshot({ path: path.join(evidence, `consume-individual-${width}.png`) });
  mode = 'lose';
  await save.click();
  await modal.getByRole('heading', { name: /Consumo sin confirmar/ }).waitFor();
  assert.match(await modal.innerText(), new RegExp(`25 g · ${LABEL}`));
  await page.screenshot({ path: path.join(evidence, `consume-pending-${width}.png`) });
  // Reload: the logs already contain the committed request, so the attempt resolves without a retry.
  const first = consumptionCalls[0];
  await page.reload();
  await page.getByRole('button', { name: new RegExp(`Perfil.*${users.a.email}`) }).waitFor();
  await openInventory();
  assert.equal(await page.evaluate(id => sessionStorage.getItem(`proper-consumption-pending:${id}`), users.a.id), null, 'the committed attempt is recognised by its request_id');
  assert.match(await card(ID.black).innerText(), /\b95 g/);
  assert.equal(consumptionCalls.length, 1);
  assert.deepEqual(first, { p_request_id: first.p_request_id, p_roll_id: ID.black, p_project_id: null, p_project_name: LABEL, p_grams_used: 25, p_consumed_at: first.p_consumed_at, p_notes: null });

  // Lost response again, then the user tries to edit: only the original payload may be retried.
  modal = await openConsume(ID.black, 'Black');
  await modal.getByLabel('Gramos usados').fill('5');
  await modal.getByLabel('Tipo de uso').selectOption('waste');
  mode = 'lose';
  await modal.getByRole('button', { name: 'Descontar 5 g' }).click();
  await modal.getByRole('heading', { name: /Consumo sin confirmar/ }).waitFor();
  await modal.getByRole('button', { name: 'Reintentar con los datos originales' }).click();
  await dialog().waitFor({ state: 'detached' });
  await page.getByText('Este consumo ya estaba registrado; recuperamos su resultado sin descontar de nuevo.').first().waitFor();
  assert.equal(consumptionCalls.length, 3);
  assert.deepEqual(consumptionCalls[2], consumptionCalls[1], 'identical payload and request_id on retry');
  assert.equal(logs.filter(log => log.request_id === consumptionCalls[1].p_request_id).length, 1, 'one log, never duplicated');
  assert.match(await card(ID.black).innerText(), /\b90 g/);
  assert.equal(runCalls.length, 0, 'individual use never creates a production run');

  // 2 · Account switch while the request is in flight.
  hold = (() => { let release; const promise = new Promise(resolve => { release = resolve; }); return { promise, release }; })();
  modal = await openConsume(ID.jade, 'Jade White');
  await modal.getByLabel('Gramos usados').fill('10');
  await modal.getByLabel('Tipo de uso').selectOption('free');
  const sent = consumptionCalls.length;
  await modal.getByRole('button', { name: 'Descontar 10 g' }).click();
  for (let i = 0; i < 100 && consumptionCalls.length === sent; i++) await page.waitForTimeout(20);
  await switchLive(users.b);
  const release = hold.release; hold = null; release();
  await page.waitForTimeout(800);
  assert.equal(await dialog().count(), 0, 'A\'s modal is closed for B');
  await openInventory();
  const bodyB = await page.locator('body').innerText();
  assert.doesNotMatch(bodyB, /Jade White|descontados de/, 'B sees nothing of A\'s usage');
  assert.match(bodyB, /Cuenta B Verde/);
  await page.screenshot({ path: path.join(evidence, `consume-account-b-${width}.png`) });
  await switchLive(users.a);
  await openInventory();
  assert.match(await card(ID.jade).innerText(), /\b70 g/, 'A recovers its committed usage');
  assert.equal(await page.evaluate(id => sessionStorage.getItem(`proper-consumption-pending:${id}`), users.a.id), null);
  assert.equal(consumptionCalls.length, sent + 1, 'no duplicate request');

  // 3 · For a project, by ID: homonyms are told apart, a recipe without PLA is blocked, the run subtracts once.
  modal = await openConsume(ID.black, 'Black');
  await modal.getByText('Para un proyecto', { exact: true }).click();
  const list = modal.getByRole('radiogroup', { name: 'Proyectos' });
  const options = list.locator('label');
  assert.equal(await options.count(), 3);
  const listText = await list.innerText();
  assert.match(listText, new RegExp(`ID ${CODE(P1)}`), 'homonyms show a short ID');
  assert.match(listText, new RegExp(`ID ${CODE(P2)}`));
  assert.match(listText, /Su receta pide este filamento/);
  assert.match(listText, /Su receta pide PLA de otro color/);
  assert.match(listText, /Su receta no pide PLA/);
  await options.filter({ hasText: 'Llavero' }).click();
  await modal.getByRole('alert').filter({ hasText: /no usa PLA/ }).waitFor();
  assert.equal(await modal.getByRole('button', { name: /Continuar con la producción/ }).isDisabled(), true);
  await options.filter({ hasText: CODE(P1) }).click();
  await page.screenshot({ path: path.join(evidence, `consume-project-${width}.png`) });
  await modal.getByRole('button', { name: 'Continuar con la producción de Holder' }).click();
  await dialog().waitFor({ state: 'detached' });
  const projectsDialog = page.getByRole('dialog', { name: 'Proyectos' });
  await projectsDialog.waitFor();
  const runForm = projectsDialog.locator('.production-run-form');
  await runForm.waitFor();
  assert.equal(await runForm.locator('h3').first().innerText(), 'Holder');
  assert.equal(await runForm.getByRole('combobox', { name: /^Rollo\b/ }).first().inputValue(), ID.black, 'the roll the user came from is preselected');
  await page.screenshot({ path: path.join(evidence, `consume-run-form-${width}.png`) });
  const callsBefore = consumptionCalls.length;
  await runForm.getByRole('button', { name: 'Cerrar corrida y descontar inventario' }).click();
  for (let i = 0; i < 100 && !runCalls.length; i++) await page.waitForTimeout(30);
  assert.equal(runCalls.length, 1);
  assert.equal(runCalls[0].p_values.project_id, P1, 'linked by project ID');
  assert.deepEqual(runCalls[0].p_values.filaments.map(line => [line.requirement_id, line.roll_id, line.grams_used]), [[REQ_P1, ID.black, 30]]);
  assert.equal(consumptionCalls.length, callsBefore, 'no extra record_consumption: subtracted once');
  await page.getByText('Producción de Holder registrada y descontada del inventario.').first().waitFor();
  assert.deepEqual(requirements.find(item => item.id === REQ_P1).preferred_roll_id, null, 'the stored recipe is not changed');
  await page.keyboard.press('Escape');
  await projectsDialog.waitFor({ state: 'detached' });
  assert.match(await card(ID.black).innerText(), /\b60 g/);

  // Rename: the project is shown by its current name; the link is its ID.
  projects = projects.map(item => item.id === P1 ? { ...item, name: 'Holder SKÅDIS' } : item);
  await page.reload();
  await page.getByRole('button', { name: new RegExp(`Perfil.*${users.a.email}`) }).waitFor();
  await openInventory();
  modal = await openConsume(ID.black, 'Black');
  await modal.getByText('Para un proyecto', { exact: true }).click();
  assert.match(await modal.getByRole('radiogroup', { name: 'Proyectos' }).innerText(), /Holder SKÅDIS[\s\S]*Su receta pide este filamento/);
  const sizes = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  assert.ok(sizes.scroll <= sizes.width + 1, 'no horizontal overflow');

  // 4 · Consumption for a project without a print (purge): linked by ID through
  //     record_consumption_v2, no production run, subtracted once.
  const projectOptions = modal.getByRole('radiogroup', { name: 'Proyectos' }).locator('label');
  await projectOptions.filter({ hasText: 'Holder SKÅDIS' }).click();
  await modal.getByText('Consumo sin impresión', { exact: true }).click();
  await modal.getByLabel('Gramos usados').fill('12.5');
  await modal.getByLabel('Notas (opcional)').fill('Purga de cambio de color');
  await modal.getByText(/Se guarda vinculado a Holder SKÅDIS por su ID/).waitFor();
  await page.screenshot({ path: path.join(evidence, `consume-extra-${width}.png`) });
  const runsBeforeExtra = runCalls.length;
  await modal.getByRole('button', { name: 'Descontar 12,5 g' }).click();
  await dialog().waitFor({ state: 'detached' });
  const extra = consumptionCalls[consumptionCalls.length - 1];
  assert.equal(extra.p_project_id, P1, 'linked by project ID, not by name');
  assert.equal(extra.p_grams_used, 12.5);
  assert.equal(runCalls.length, runsBeforeExtra, 'no production run is fabricated');
  assert.equal(logs[0].project_id, P1);
  assert.equal(logs[0].project_name, 'Holder SKÅDIS', 'the stored name is the project snapshot');
  assert.equal(rolls.find(item => item.id === ID.black).available_weight_g, 47.5, '60 − 12,5 g subtracted once');
  assert.match(await card(ID.black).innerText(), /\b48 g/, 'the card shows the new balance (rounded)');
  // The roll history labels it as the project's consumption, not individual use.
  await card(ID.black).locator('.roll-card-open').click();
  const detail = page.getByRole('dialog', { name: 'Black', exact: true });
  await detail.getByRole('tab', { name: 'Movimientos' }).click();
  const history = await detail.locator('.roll-movements').innerText();
  assert.match(history, /Consumo del proyecto[\s\S]*−12,5 g[\s\S]*Proyecto: Holder SKÅDIS/);
  assert.match(history, /Proyectos sin impresión 12,5 g/);
  await page.keyboard.press('Escape');
  await detail.waitFor({ state: 'detached' });

  assert.deepEqual(writes, [], 'no other write');
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}px authenticated: individual use (validation, lost response, reload, exact retry), account switch in flight, project by ID via production (homonyms, no recipe, rename), project consumption without a print linked by ID, subtracted once`);
  await context.close();
}

async function local(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.addInitScript(value => { if (!localStorage.getItem('filament-vault-rolls')) localStorage.setItem('filament-vault-rolls', JSON.stringify(value)); }, [roll(ID.black, 'Black', '#000000', 120)]);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    if (url.pathname === '/api/supabase-config') return route.fulfill({ json: { url: '', publishableKey: '' } });
    return route.continue();
  });
  await page.goto(base);
  await page.locator('button:visible').filter({ hasText: /^Inventario$/ }).first().click();
  await page.locator('.roll-card').first().getByRole('button', { name: `Registrar consumo de Black (${CODE(ID.black)})` }).click();
  const modal = page.getByRole('dialog', { name: 'Registrar consumo', exact: true });
  await modal.getByLabel('Gramos usados').fill('20');
  await modal.getByLabel('Tipo de uso').selectOption('waste');
  await modal.getByRole('button', { name: 'Descontar 20 g' }).click();
  await modal.waitFor({ state: 'detached' });
  await page.reload();
  await page.locator('button:visible').filter({ hasText: /^Inventario$/ }).first().click();
  assert.match(await page.locator('.roll-card').first().innerText(), /\b100 g/);
  const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('filament-vault-logs'))).filter(log => log.roll_id === ID.black);
  assert.equal(stored.length, 1, 'one local log for this roll');
  assert.equal(stored[0].project_name, 'Uso individual · Desperdicio identificado');
  assert.equal(stored[0].grams_used, 20);
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}px local: individual use saved on this device`);
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1280]) await authenticated(browser, width);
    await local(browser, 390);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
