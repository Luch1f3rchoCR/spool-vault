// PROD-SAFE-01 · local production build only; Supabase is simulated.
// Material check before printing (no inventory write), suggested split 120 g + 60 g,
// explicit alternatives, real grams per roll at close, account switch in flight
// and local mode.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3114';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
const evidence = path.join(__dirname, '..', 'node_modules', '.tools', 'evidence');
fs.mkdirSync(evidence, { recursive: true });

const users = {
  a: { id: 'f1000000-0000-4000-8000-00000000000a', email: 'safe-a@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  b: { id: 'f1000000-0000-4000-8000-00000000000b', email: 'safe-b@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }
};
const session = user => {
  const token = ['e30', Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'), 'test'].join('.');
  return { access_token: token, refresh_token: 'test', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer', user };
};
const black = { brand: 'Bambu Lab', material: 'PLA', product_line: 'PLA Basic', color_name: 'Black', color_hex: '#000000' };
const roll = (id, available, extra = {}) => ({ id, ...black, initial_weight_g: 1000, available_weight_g: available, low_threshold_g: 200, status: available <= 200 ? 'low' : 'new',
  location: null, purchase_date: '2026-12-01', price_amount: 10000, currency: 'CRC', supplier_id: null, package_type: 'refill', spool_id: null, spool_cost_amount: 0,
  filament_cost_amount: 10000, drying_notes: null, photo_url: null, purchase_url: null, nfc_tag_id: null, qr_payload: null, created_at: '2026-12-01T10:00:00Z', ...extra });
const fixtureRolls = () => [
  roll('a0000000-0000-4000-8000-00000000000a', 120, { location: 'AMS 1' }),
  roll('a0000000-0000-4000-8000-00000000000b', 1000, { location: 'Secadora', filament_cost_amount: 12000 }),
  roll('a0000000-0000-4000-8000-00000000000c', 1000, { color_name: 'Charcoal', color_hex: '#333333' }),
  roll('a0000000-0000-4000-8000-00000000000d', 900, { material: 'PETG', product_line: 'PETG HF' })
];
const [A, B, GREY] = fixtureRolls().map(r => r.id);
const PROJECT = 'p1000000-0000-4000-8000-000000000001';
const project = { id: PROJECT, creation_request_id: 'r1', name: 'Panel SKÅDIS', description: null, version: null, file_path: null, file_name: null, file_size_bytes: null,
  license_name: null, commercial_use_allowed: false, estimated_minutes: 300, is_archived: false, created_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-20T10:00:00Z' };
const requirement = { id: 'q1000000-0000-4000-8000-000000000001', project_id: PROJECT, position: 1, label: 'Panel', preferred_roll_id: A, ...black, planned_grams: 180, created_at: '2026-12-20T10:00:00Z' };

async function authenticated(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [], runs = [], writes = [];
  page.on('pageerror', error => errors.push(error.message));
  let rolls = fixtureRolls(), hold = null;
  const loads = { a: 0, b: 0 };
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
    let result = [];
    if (url.pathname === '/auth/v1/user') result = user;
    else if (name === 'user_profiles') result = { user_id: user.id, base_currency: 'CRC', display_name: own ? 'Cuenta A' : 'Cuenta B' };
    else if (name === 'get_tester_first_visit') result = { status: 'active' };
    else if (name === 'filament_rolls') { loads[own ? 'a' : 'b']++; result = own ? rolls : []; }
    else if (name === 'print_projects') result = own ? [project] : [];
    else if (name === 'project_filament_requirements') result = own ? [requirement] : [];
    else if (name === 'complete_production_run_v4') {
      assert.equal(own, true, 'B never sends A\'s run');
      const payload = request.postDataJSON(); runs.push(payload);
      if (hold) await hold.promise;
      const values = payload.p_values, runId = `run-${runs.length}`;
      const byRoll = new Map();
      values.filaments.forEach(f => byRoll.set(f.roll_id, (byRoll.get(f.roll_id) ?? 0) + f.grams_used));
      rolls = rolls.map(r => byRoll.has(r.id) ? { ...r, available_weight_g: r.available_weight_g - byRoll.get(r.id), status: r.available_weight_g - byRoll.get(r.id) <= 0 ? 'empty' : r.status } : r);
      const filaments = values.filaments.map((f, i) => { const r = rolls.find(x => x.id === f.roll_id);
        return { id: `line-${i}`, run_id: runId, project_requirement_id: f.requirement_id, roll_id: f.roll_id, brand: r.brand, material: r.material, product_line: r.product_line,
          color_name: r.color_name, color_hex: r.color_hex, grams_used: f.grams_used, unit_cost_per_g: r.filament_cost_amount / 1000, cost_amount: r.filament_cost_amount / 1000 * f.grams_used, currency: 'CRC', created_at: '2026-12-22T12:00:00Z' }; });
      result = { run: { id: runId, request_id: payload.p_request_id, project_id: PROJECT, project_name: project.name, produced_at: values.produced_at, quantity: values.quantity, status: values.status,
          actual_minutes: values.actual_minutes, sale_amount: null, sale_currency: null, notes: null, created_at: '2026-12-22T12:00:00Z' },
        filaments, components: [], costs: { run_id: runId, actual_labor_minutes: 0, currency: 'CRC', electricity_price_per_kwh: null, printer_average_power_w: null, machine_cost_per_hour: 0,
          labor_cost_per_hour: 0, electricity_cost_amount: null, machine_cost_amount: 0, labor_cost_amount: 0, failure_cost_amount: 0, printer_id: null, printer_name: null,
          printer_manufacturer: null, printer_model: null, created_at: '2026-12-22T12:00:00Z' },
        rolls: rolls.filter(r => byRoll.has(r.id)), logs: [], supplies: [], supply_movements: [], replayed: false };
    }
    else if (request.method() !== 'GET' && !['claim_tester_membership', 'inventory_value_summary'].includes(name)) { writes.push(`${request.method()} ${name}`); return route.abort(); }
    return route.fulfill({ json: result });
  });
  const switchLive = async user => {
    const key = user === users.a ? 'a' : 'b', before = loads[key];
    await page.evaluate(value => { localStorage.setItem('sb-spool-test-auth-token', JSON.stringify(value)); const channel = new BroadcastChannel('sb-spool-test-auth-token'); channel.postMessage({ event: 'SIGNED_IN', session: value }); channel.close(); }, session(user));
    for (let i = 0; i < 100 && loads[key] === before; i++) await page.waitForTimeout(50);
    assert.ok(loads[key] > before, `data reloaded for ${user.email}`);
    await page.waitForTimeout(400);
  };
  const dialog = () => page.getByRole('dialog', { name: 'Proyectos', exact: true });
  const openProjects = async () => {
    if (!(await dialog().isVisible())) await page.locator('button:visible').filter({ hasText: /^Proyectos/ }).first().click();
    await dialog().waitFor();
    return dialog();
  };

  await page.goto(base);
  await page.getByRole('button', { name: new RegExp(`Perfil.*${users.a.email}`) }).waitFor();
  let modal = await openProjects();
  await modal.getByRole('button', { name: 'Comprobar material', exact: true }).click();
  const check = modal.locator('.material-check');
  await check.waitFor();
  const requirementBox = check.locator('.material-requirement').first();

  // Acceptance: 180 g with A (120 g) → short; suggestion 120 g from A + 60 g from B. Nothing is written.
  assert.match(await check.locator('.material-overall').innerText(), /Falta material/);
  assert.match(await requirementBox.innerText(), /Requiere 180 g/);
  assert.match(await requirementBox.locator('.material-roll-check').first().innerText(), /No alcanza[\s\S]*faltan 60 g/);
  assert.match(await requirementBox.locator('.material-suggestion').innerText(), /120 g de Black · Bambu Lab · 120 g disp\. · AMS 1 \+ 60 g de Black · Bambu Lab · 1.?000 g disp\. · Secadora/);
  const alternatives = requirementBox.locator('.material-alternatives');
  await alternatives.locator('summary').click();
  assert.match(await alternatives.innerText(), /Charcoal[\s\S]*Distinto en: color, HEX/);
  assert.doesNotMatch(await alternatives.innerText(), /PETG/, 'other materials are not offered');
  await page.screenshot({ path: path.join(evidence, `material-check-short-${width}.png`) });
  await requirementBox.getByRole('button', { name: 'Usar reparto sugerido' }).click();
  const checks = requirementBox.locator('.material-roll-check');
  assert.equal(await checks.count(), 2);
  assert.match(await checks.nth(0).innerText(), /Se agotará[\s\S]*Usa 120 g de 120 g \(100 % del saldo\) · quedan 0 g/);
  assert.match(await checks.nth(1).innerText(), /Alcanza[\s\S]*Usa 60 g de 1.?000 g \(6 % del saldo\) · quedan 940 g[\s\S]*94 % del peso nominal/);
  assert.match(await requirementBox.innerText(), /Este rollo se agotará durante la impresión\. Prepará otro rollo del mismo filamento antes de empezar\./);
  assert.match(await check.locator('.material-overall').innerText(), /Revisá antes de empezar/);
  await requirementBox.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(evidence, `material-check-split-${width}.png`) });

  // Quantity changes recalculate the requirement (360 g) and a new split is suggested.
  await modal.getByLabel('Unidades a imprimir').fill('2');
  assert.match(await requirementBox.innerText(), /Requiere 360 g/);
  assert.match(await requirementBox.locator('.material-suggestion').innerText(), /120 g de Black[\s\S]*\+ 240 g de Black/);
  await modal.getByLabel('Unidades a imprimir').fill('1');
  await requirementBox.getByRole('button', { name: 'Usar reparto sugerido' }).click();

  assert.equal(runs.length + writes.length, 0, 'the check never writes inventory');

  // Record: the planned split becomes editable real grams per roll (the first roll need not be empty).
  await modal.getByRole('button', { name: 'Continuar al registro' }).click();
  const realInputs = requirementBox.getByLabel('Gramos reales de este rollo');
  assert.equal(await realInputs.count(), 2);
  assert.equal(await realInputs.nth(0).inputValue(), '120');
  assert.equal(await realInputs.nth(1).inputValue(), '60');
  await realInputs.nth(0).fill('110');
  await realInputs.nth(1).fill('72');
  await page.screenshot({ path: path.join(evidence, `material-record-${width}.png`) });
  let release; hold = { promise: new Promise(resolve => { release = resolve; }) };
  await modal.getByRole('button', { name: 'Cerrar corrida y descontar inventario' }).click();
  for (let i = 0; i < 100 && runs.length === 0; i++) await page.waitForTimeout(50);
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0].p_values.filaments, [
    { requirement_id: requirement.id, roll_id: A, grams_used: 110 },
    { requirement_id: requirement.id, roll_id: B, grams_used: 72 }
  ], 'one requirement, two rolls, real grams');

  // Account switch while the run is in flight: B receives nothing from A.
  await switchLive(users.b);
  release(); hold = null;
  await page.waitForTimeout(1200);
  modal = await openProjects();
  assert.equal(await modal.locator('.project-card').count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /Panel SKÅDIS|registrada y descontada/, 'no data or message from A reaches B');
  await switchLive(users.a);
  modal = await openProjects();
  await modal.locator('.project-card').filter({ hasText: 'Panel SKÅDIS' }).waitFor();
  assert.equal(rolls.find(r => r.id === A).available_weight_g, 10);
  assert.equal(rolls.find(r => r.id === B).available_weight_g, 928);
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}px authenticated: 180 g → 120 g + 60 g suggested, exhausts warning, no write while planning, alternatives explicit, real grams per roll sent to v4, account switch isolated`);
  await context.close();
}

async function alternativeAndLocal(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.addInitScript(([rolls, projects, requirements]) => {
    if (!localStorage.getItem('spool-vault-projects')) {
      localStorage.setItem('filament-vault-rolls', JSON.stringify(rolls));
      localStorage.setItem('spool-vault-projects', JSON.stringify(projects));
      localStorage.setItem('spool-vault-project-requirements', JSON.stringify(requirements));
    }
  }, [fixtureRolls(), [project], [requirement]]);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    if (url.pathname === '/api/supabase-config') return route.fulfill({ json: { url: '', publishableKey: '' } });
    return route.continue();
  });
  await page.goto(base);
  const modal = page.getByRole('dialog', { name: 'Proyectos', exact: true });
  await page.locator('button:visible').filter({ hasText: /^Proyectos/ }).first().click();
  await modal.getByRole('button', { name: 'Comprobar material', exact: true }).click();
  const box = modal.locator('.material-requirement').first();
  // Alternative: explicit, flagged, never resolves the exact-color shortage silently.
  await box.locator('.material-alternatives summary').click();
  await box.getByRole('button', { name: 'Usar Bambu Lab Charcoal como alternativa' }).click();
  assert.match(await box.innerText(), /Otro color o perfil: elegido por vos[\s\S]*Si necesitás el color exacto, el faltante sigue sin resolver/);
  await page.screenshot({ path: path.join(evidence, `material-alternative-${width}.png`) });
  await box.getByRole('button', { name: 'Quitar rollo 2' }).click();
  await box.getByRole('button', { name: 'Usar reparto sugerido' }).click();
  await modal.getByRole('button', { name: 'Continuar al registro' }).click();
  await modal.getByRole('button', { name: 'Cerrar corrida y descontar inventario' }).click();
  await modal.getByText(/guardada localmente y descontada/).waitFor();
  const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('filament-vault-rolls')));
  assert.equal(stored.find(r => r.id === A).available_weight_g, 0);
  assert.equal(stored.find(r => r.id === B).available_weight_g, 940);
  const sizes = await modal.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
  assert.ok(sizes.scroll <= sizes.width + 1, 'fits the viewport');
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}px local: explicit alternative flagged and removed, split recorded on device (A 0 g, B 940 g)`);
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1280]) await authenticated(browser, width);
    await alternativeAndLocal(browser, 390);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
