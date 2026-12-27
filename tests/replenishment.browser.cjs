// INV-REPL-01 (#102) · local production build only; Supabase is simulated.
// «Por comprar» groups rolls by exact filament profile: two low rolls with a new
// twin are "backed" (no purchase), different HEX/line/brand stay apart,
// archived rolls never count, the inventory keeps one card per physical roll,
// the profile history and linked projects are read-only and keyed by IDs, a
// balance change recalculates the list, and another account never sees them.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3112';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
const evidence = path.join(__dirname, '..', 'node_modules', '.tools', 'evidence');
fs.mkdirSync(evidence, { recursive: true });

const users = {
  a: { id: 'ba200000-0000-4000-8000-00000000000a', email: 'restock-a@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  b: { id: 'ba200000-0000-4000-8000-00000000000b', email: 'restock-b@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }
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
const ID = {
  black36: 'b1360000-0000-4000-8000-000000000001', black98: 'b1980000-0000-4000-8000-000000000002', black1000: 'b1a00000-0000-4000-8000-000000000003',
  jade: 'a1de0000-0000-4000-8000-000000000004', sakura: '5a0a0000-0000-4000-8000-000000000005', blackHex: 'b1e70000-0000-4000-8000-000000000006',
  poly: 'b01e0000-0000-4000-8000-000000000007', archived: 'a7c00000-0000-4000-8000-000000000008', noLine: 'c0de0000-0000-4000-8000-000000000009',
  blackOld: 'b10d0000-0000-4000-8000-00000000000a'
};
const CODE = id => id.replace(/-/g, '').slice(0, 6).toUpperCase();
const freshRolls = () => [
  roll(ID.black36, 'Black', '#000000', 36), roll(ID.black98, 'Black', '#000000', 98),
  roll(ID.black1000, 'Black', '#000000', 1000, { created_at: '2026-12-20T10:00:00Z' }),
  roll(ID.jade, 'Jade White', '#FFFFFF', 80), roll(ID.sakura, 'Sakura Pink', '#E8AFCF', 0),
  roll(ID.blackHex, 'Black', '#101010', 60), roll(ID.poly, 'Black', '#000000', 1000, { brand: 'Polymaker' }),
  roll(ID.archived, 'Gris', '#888888', 10, { status: 'archived' }), roll(ID.noLine, 'Rojo', '#FF0000', 20, { product_line: null }),
  roll(ID.blackOld, 'Black', '#000000', 0, { status: 'archived' })
];
const RUN = 'aaaa0000-0000-4000-8000-0000000000aa', RUN_OTHER = 'aaaa0000-0000-4000-8000-0000000000bb';
const P1 = 'f1000000-0000-4000-8000-000000000001', P2 = 'f2000000-0000-4000-8000-000000000002', P3 = 'f3000000-0000-4000-8000-000000000003';
const project = (id, name, created) => ({ id, creation_request_id: `rq-${id}`, name, description: null, version: null, file_path: null, file_name: null, file_size_bytes: null,
  license_name: null, commercial_use_allowed: false, estimated_minutes: 60, is_archived: false, created_at: created, updated_at: created });
const projects = [project(P1, 'Holder', '2026-12-01T10:00:00Z'), project(P2, 'Holder', '2026-12-02T10:00:00Z'), project(P3, 'Panel blanco', '2026-12-03T10:00:00Z')];
const requirement = (id, projectId, color, hex, grams, over = {}) => ({ id, project_id: projectId, position: 0, label: null, preferred_roll_id: null, brand: 'Bambu Lab',
  material: 'PLA', product_line: 'PLA Basic', color_name: color, color_hex: hex, planned_grams: grams, created_at: '2026-12-01T10:00:00Z', ...over });
const requirements = [requirement('q1', P1, 'black', '#000000', 12), requirement('q2', P3, 'Jade White', '#FFFFFF', 90),
  requirement('q3', P2, 'Black', '#101010', 30)];
const runs = [
  { id: RUN, request_id: 'rq-run', project_id: P1, project_name: 'Holder', produced_at: '2026-12-26', quantity: 4, status: 'completed', actual_minutes: 300, sale_amount: null, sale_currency: null, notes: null, created_at: '2026-12-26T12:00:00Z' },
  { id: RUN_OTHER, request_id: 'rq-run2', project_id: P2, project_name: 'Holder', produced_at: '2026-12-25', quantity: 1, status: 'completed', actual_minutes: 60, sale_amount: null, sale_currency: null, notes: null, created_at: '2026-12-25T12:00:00Z' }
];
const runLine = (id, runId, rollId, grams) => ({ id, run_id: runId, project_requirement_id: null, roll_id: rollId, brand: 'Bambu Lab', material: 'PLA', product_line: 'PLA Basic',
  color_name: 'Black', color_hex: '#000000', grams_used: grams, unit_cost_per_g: 12, cost_amount: grams * 12, currency: 'CRC', created_at: '2026-12-26T12:00:00Z' });
const runFilaments = [runLine('f1', RUN, ID.black36, 48), runLine('f2', RUN_OTHER, ID.blackHex, 30)];
const logs = [
  { id: 'log-prod', user_id: users.a.id, roll_id: ID.black36, project_name: 'Holder', grams_used: 48, consumed_at: '2026-12-26', notes: `production-run:${RUN}`, cost_amount: 576, currency: 'CRC', request_id: 'rq-l1' },
  { id: 'log-ind', user_id: users.a.id, roll_id: ID.black98, project_name: 'Prueba de tolerancias', grams_used: 14, consumed_at: '2026-12-24', notes: null, cost_amount: 168, currency: 'CRC', request_id: 'rq-l2' },
  { id: 'log-hex', user_id: users.a.id, roll_id: ID.blackHex, project_name: 'Otro negro', grams_used: 30, consumed_at: '2026-12-25', notes: `production-run:${RUN_OTHER}`, cost_amount: 360, currency: 'CRC', request_id: 'rq-l3' },
  // #103 + #102 (#109): consumption without a print, linked by project_id.
  { id: 'log-extra', user_id: users.a.id, project_id: P1, roll_id: ID.black98, project_name: 'Holder', grams_used: 6, consumed_at: '2026-12-23', notes: 'Purga', cost_amount: 72, currency: 'CRC', request_id: 'rq-l4' }
];

const assertNoOverflow = async (page, label) => {
  const sizes = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  assert.ok(sizes.scroll <= sizes.width + 1, `${label}: no horizontal overflow (${sizes.scroll} > ${sizes.width})`);
};
const cardNames = async panel => (await panel.locator('.restock-card h4').allInnerTexts()).map(text => text.trim());

async function authenticated(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let rolls = freshRolls(), events = [];
  const writes = [], loads = { a: 0, b: 0 };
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
      const id = url.searchParams.get('id');
      if (!id) loads[own ? 'a' : 'b']++;
      const mine = own ? rolls : [roll('b0b00000-0000-4000-8000-00000000000b', 'Cuenta B Verde', '#00AA00', 50)];
      result = id ? mine.filter(item => `eq.${item.id}` === id) : mine;
    }
    else if (name === 'weighing_events' && get) result = own ? events : [];
    else if (name === 'consumption_logs' && get) result = own ? logs : [];
    else if (name === 'production_runs' && get) result = own ? runs : [];
    else if (name === 'production_run_filaments' && get) result = own ? runFilaments : [];
    else if (name === 'print_projects' && get) result = own ? projects : [];
    else if (name === 'project_filament_requirements' && get) result = own ? requirements : [];
    else if (name === 'record_roll_weight_v2') {
      assert.equal(own, true);
      const body = request.postDataJSON();
      const target = rolls.find(item => item.id === body.p_roll_id);
      // #101 contract: the balance the user saw must still be the registered one.
      if (target.available_weight_g !== body.p_expected_available_weight_g) return route.fulfill({ status: 400, json: { code: 'P0001', hint: 'expected_balance_conflict', message: 'El saldo del rollo cambió mientras lo ajustabas' } });
      const available = body.p_available_weight_g;
      const updated = { ...target, available_weight_g: available, status: available <= 0 ? 'empty' : available <= target.low_threshold_g ? 'low' : 'open' };
      rolls = rolls.map(item => item.id === updated.id ? updated : item);
      const event = { id: `ev-${events.length + 1}`, request_id: body.p_request_id, roll_id: target.id, spool_id: null, spool_type_id: null, measurement_kind: 'manual',
        gross_weight_g: null, tare_weight_g: null, available_weight_g: available, tare_confidence: null, weight_source: body.p_weight_source, notes: body.p_notes, measured_at: new Date().toISOString() };
      events = [event, ...events];
      result = { roll: updated, event, replayed: false };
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
  const panel = page.locator('.shopping-panel');
  const needList = panel.locator('.restock-list').first();
  const card = color => needList.locator('.restock-card').filter({ has: page.locator('h4', { hasText: new RegExp(`^${color}$`) }) });

  await page.goto(base);
  await page.getByRole('button', { name: new RegExp(`Perfil.*${users.a.email}`) }).waitFor();
  await openInventory();

  // 1 · The physical inventory still lists each roll; «Por comprar» lists profiles.
  assert.equal(await page.locator('.roll-card').count(), 10, 'one inventory card per physical roll, archived included');
  await panel.getByRole('heading', { name: 'Necesitás reponer' }).waitFor();
  assert.deepEqual(await cardNames(needList), ['Sakura Pink', 'Rojo', 'Black', 'Jade White'], 'empty first, then the lowest totals');
  const hexCard = needList.locator('.restock-card').filter({ hasText: '#101010' });
  assert.equal(await hexCard.count(), 1, 'a different HEX is another profile');
  assert.match(await hexCard.innerText(), /60 g disponibles en total/);
  assert.match(await card('Rojo').innerText(), /Bambu Lab · PLA · Sin línea/, 'an incomplete identity keeps its own card');
  assert.match(await card('Sakura Pink').innerText(), /Agotado/);
  assert.equal(await panel.locator('.restock-card', { hasText: 'Gris' }).count(), 0, 'archived rolls never count');
  assert.equal(await panel.locator('.restock-card', { hasText: 'Polymaker' }).count(), 0, 'healthy profiles are not listed');
  const metric = page.locator('.metrics article').filter({ hasText: 'por reponer' });
  assert.match(await metric.innerText(), /^\s*4\s/, 'the dashboard counts profiles to restock, not rolls');

  // 2 · Two low Black rolls with a full twin: one backed card, not a purchase.
  const backedToggle = panel.getByRole('button', { name: /Con respaldo \(1\)/ });
  assert.equal(await backedToggle.getAttribute('aria-expanded'), 'false', '«Con respaldo» starts collapsed');
  await backedToggle.click();
  const backed = panel.locator('#restock-backed-list .restock-card');
  assert.equal(await backed.count(), 1);
  const backedText = await backed.innerText();
  assert.match(backedText, /Con respaldo/);
  assert.match(backedText, /1\s?134 g disponibles en total/, '36 + 98 + 1000, the archived twin excluded');
  assert.match(backedText, /Umbral 150 g/, 'thresholds are never added up');
  assert.match(backedText, /3 rollos activos · 2 bajos · 0 agotados/);
  await backed.locator('summary').click();
  for (const id of [ID.black36, ID.black98, ID.black1000]) await backed.getByRole('button', { name: `Ver ficha del rollo ${CODE(id)}` }).waitFor();
  assert.equal(await backed.getByRole('button', { name: `Ver ficha del rollo ${CODE(ID.blackOld)}` }).count(), 0);
  await page.screenshot({ path: path.join(evidence, `restock-panel-${width}.png`), fullPage: false });
  await panel.screenshot({ path: path.join(evidence, `restock-cards-${width}.png`) });
  await assertNoOverflow(page, `${width}px panel`);

  // A physical roll opens its own details (from #101).
  await backed.getByRole('button', { name: `Ver ficha del rollo ${CODE(ID.black98)}` }).click();
  const detail = page.getByRole('dialog', { name: 'Black', exact: true });
  await detail.waitFor();
  assert.match(await detail.innerText(), new RegExp(CODE(ID.black98)));
  await page.keyboard.press('Escape');
  await detail.waitFor({ state: 'detached' });

  // 3 · Profile history: every roll of the exact profile, archived ones included, nothing from the #101010 twin.
  await backed.getByRole('button', { name: 'Historial de uso de Bambu Lab Black' }).click();
  const history = page.getByRole('dialog', { name: 'Historial del filamento · Black' });
  await history.waitFor();
  const historyText = await history.innerText();
  assert.match(historyText, /Todos los rollos de este filamento \(4\)/);
  assert.match(historyText, /Producción[\s\S]*−48 g[\s\S]*Proyecto: Holder/);
  assert.match(historyText, /Consumo individual[\s\S]*−14 g/);
  assert.match(historyText, new RegExp(CODE(ID.black36)), 'each line names its physical roll');
  assert.doesNotMatch(historyText, /Otro negro|−30 g/, 'a profile with another HEX is out of scope');
  assert.match(historyText, /Producción 48 g · Consumo individual 14 g · \d+ mediciones · Proyectos sin impresión 6 g/, 'production, individual and linked project usage counted once each');
  assert.match(historyText, /Consumo del proyecto[\s\S]*−6 g[\s\S]*Proyecto: Holder/, 'the linked log is the project consumption, not individual use');
  await page.screenshot({ path: path.join(evidence, `restock-history-${width}.png`) });
  await page.keyboard.press('Escape');
  await history.waitFor({ state: 'detached' });

  // 4 · Linked projects by ID: two projects share the name «Holder»; only P1 is linked to this profile.
  await backed.getByRole('button', { name: 'Proyectos vinculados a Bambu Lab Black' }).click();
  const linked = page.getByRole('dialog', { name: 'Proyectos vinculados · Black' });
  await linked.waitFor();
  const items = linked.locator('.restock-projects li');
  assert.equal(await items.count(), 1, 'the homonym project with the #101010 recipe is not linked');
  assert.match(await items.first().innerText(), /Holder[\s\S]*Receta: 12 g por unidad[\s\S]*Producción: 48 g en 1 impresión[\s\S]*Sin impresión: 6 g vinculados al proyecto/, 'linked consumption without a print, apart from production');
  await page.screenshot({ path: path.join(evidence, `restock-projects-${width}.png`) });
  await items.first().getByRole('button', { name: 'Abrir proyecto Holder' }).click();
  await linked.waitFor({ state: 'detached' });
  const focused = page.locator(`[data-project-id="${P1}"]`);
  await focused.waitFor();
  for (let i = 0; i < 40 && !(await focused.evaluate(node => node === document.activeElement)); i++) await page.waitForTimeout(50);
  assert.equal(await focused.evaluate(node => node === document.activeElement), true, 'the exact project (by ID) is focused');
  assert.equal(await page.locator(`[data-project-id="${P2}"].focused`).count(), 0);
  await page.keyboard.press('Escape');
  await focused.waitFor({ state: 'detached' });

  // 5 · Buy again: the purchase composer opens with the identity, never with a price.
  await card('Jade White').getByRole('button', { name: 'Comprar de nuevo Bambu Lab Jade White' }).click();
  const purchase = page.getByRole('dialog', { name: 'Agregar filamento a la compra' });
  await purchase.waitFor();
  assert.match(await purchase.innerText(), /Jade White/);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  for (let i = 0; i < 3 && await page.getByRole('dialog').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
  assert.equal(await page.getByRole('dialog').count(), 0);

  // «Dónde comprar» is only an entry point (#97 stays in discovery).
  const where = card('Jade White').getByRole('button', { name: /Dónde comprar/ });
  assert.equal(await where.isDisabled(), true);

  // 6 · A balance change recalculates the list: Jade White 80 → 900 g leaves «Necesitás reponer».
  const jadeCard = page.locator('.roll-card').filter({ has: page.locator(`[data-roll-open="${ID.jade}"]`) });
  await jadeCard.getByRole('button', { name: `Actualizar saldo de Jade White (${CODE(ID.jade)})` }).click();
  const balance = page.getByRole('dialog', { name: 'Actualizar saldo', exact: true });
  await balance.getByLabel('Filamento disponible (g)').fill('900');
  await balance.getByLabel('Motivo').selectOption('count');
  await balance.getByRole('button', { name: /Guardar saldo · 80 → 900 g/ }).click();
  await balance.waitFor({ state: 'detached' });
  for (let i = 0; i < 40 && (await cardNames(needList)).includes('Jade White'); i++) await page.waitForTimeout(50);
  assert.deepEqual(await cardNames(needList), ['Sakura Pink', 'Rojo', 'Black'], 'Jade White no longer needs a purchase');
  assert.match(await metric.innerText(), /^\s*3\s/);
  assert.deepEqual(writes, [], 'the restock views never write');

  // 7 · Account switch with a profile view open: B sees only its own profile.
  await panel.getByRole('button', { name: /Con respaldo/ }).click().catch(() => {});
  const anyHistory = panel.getByRole('button', { name: /^Historial de uso de / }).first();
  await anyHistory.click();
  await page.getByRole('dialog', { name: /Historial del filamento/ }).waitFor();
  await switchLive(users.b);
  assert.equal(await page.getByRole('dialog', { name: /Historial del filamento/ }).count(), 0, 'A\'s profile view closes for B');
  await openInventory();
  const bText = await panel.innerText();
  assert.match(bText, /Cuenta B Verde/);
  assert.doesNotMatch(bText, /Sakura Pink|Jade White|Rojo|Holder/, 'no profile of account A');
  await page.screenshot({ path: path.join(evidence, `restock-account-b-${width}.png`) });
  await assertNoOverflow(page, `${width}px account B`);

  assert.deepEqual(errors, []);
  console.log(`PASS ${width}px authenticated: grouped by profile, backed twins, history, projects by ID, recalculation, account isolation`);
  await context.close();
}

async function local(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.addInitScript(value => { if (!localStorage.getItem('filament-vault-rolls')) localStorage.setItem('filament-vault-rolls', JSON.stringify(value)); },
    [roll(ID.black36, 'Black', '#000000', 36), roll(ID.black1000, 'Black', '#000000', 1000), roll(ID.noLine, 'Rojo', '#FF0000', 20, { product_line: null })]);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    if (url.pathname === '/api/supabase-config') return route.fulfill({ json: { url: '', publishableKey: '' } });
    return route.continue();
  });
  await page.goto(base);
  await page.locator('button:visible').filter({ hasText: /^Inventario$/ }).first().click();
  const panel = page.locator('.shopping-panel');
  await panel.getByRole('heading', { name: 'Necesitás reponer' }).waitFor();
  assert.deepEqual(await cardNames(panel.locator('.restock-list').first()), ['Rojo']);
  await panel.getByRole('button', { name: /Con respaldo \(1\)/ }).click();
  assert.match(await panel.locator('#restock-backed-list').innerText(), /1\s?036 g disponibles en total/);
  assert.equal(await page.locator('.roll-card').count(), 3);
  await assertNoOverflow(page, `${width}px local`);
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}px local: grouped on this device`);
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1280]) await authenticated(browser, width);
    await local(browser, 390);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
