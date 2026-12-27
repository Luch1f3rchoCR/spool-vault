// INV-REC-01a (#101) · local production build only; Supabase is simulated.
// Update a roll's balance from the inventory without scrolling the page: 36 → 0
// and 80 → 110 g, limits, scale gross − tare, lost response (retry and reload),
// a balance changed by production meanwhile, archived rolls, an account switch in
// flight, the filament details modal (tabs, history, QR deep link) and local mode.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3112';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
const evidence = path.join(__dirname, '..', 'node_modules', '.tools', 'evidence');
fs.mkdirSync(evidence, { recursive: true });

const users = {
  a: { id: 'ba100000-0000-4000-8000-00000000000a', email: 'balance-a@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  b: { id: 'ba100000-0000-4000-8000-00000000000b', email: 'balance-b@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }
};
const session = user => {
  const token = ['e30', Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'), 'test'].join('.');
  return { access_token: token, refresh_token: 'test', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer', user };
};
const roll = (id, color, grams, over = {}) => ({
  id, brand: 'Bambu Lab', product_line: 'PLA Basic', material: 'PLA', color_name: color, color_hex: color === 'Black' ? '#000000' : '#FFFFFF',
  initial_weight_g: 1000, available_weight_g: grams, low_threshold_g: 150, status: grams <= 0 ? 'empty' : grams <= 150 ? 'low' : 'open',
  location: 'AMS', purchase_date: '2026-11-01', price_amount: 12000, currency: 'CRC', supplier_id: null, supplier_name: 'Tienda', package_type: 'spooled',
  spool_id: null, spool_cost_amount: 0, filament_cost_amount: 12000, drying_notes: null, photo_url: null, purchase_url: null, nfc_tag_id: null, qr_payload: null,
  created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z', ...over
});
const IDS = { low: 'a36a0000-0000-4000-8000-000000000001', full: 'c98c0000-0000-4000-8000-000000000002', up: 'e80e0000-0000-4000-8000-000000000003', old: 'f0af0000-0000-4000-8000-000000000004' };
const CODE = id => id.replace(/-/g, '').slice(0, 6).toUpperCase();
const RUN = 'aaaaaaaa-0000-4000-8000-0000000000aa';
const freshRolls = () => [
  roll(IDS.low, 'Black', 36), roll(IDS.full, 'Black', 980), roll(IDS.up, 'Jade White', 80),
  roll(IDS.old, 'Archivado Gris', 300, { status: 'archived' })
];
const projectLog = { id: 'log-prod', user_id: users.a.id, roll_id: IDS.low, project_name: 'Holder SKÅDIS', grams_used: 204, consumed_at: '2026-12-26',
  notes: `production-run:${RUN}`, cost_amount: 2448, currency: 'CRC', request_id: 'rq-log' };
const run = { id: RUN, request_id: 'rq-run', project_id: 'project-1', project_name: 'Holder SKÅDIS', produced_at: '2026-12-26', quantity: 4, status: 'completed',
  actual_minutes: 300, sale_amount: null, sale_currency: null, notes: null, created_at: '2026-12-26T12:00:00Z' };

async function authenticated(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let rolls = freshRolls(), events = [], mode = 'normal', hold = null;
  const calls = [], writes = [], loads = { a: 0, b: 0 }, results = new Map();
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
    else if (name === 'filament_rolls' && request.method() === 'GET') {
      const id = url.searchParams.get('id');
      if (!id) loads[own ? 'a' : 'b']++;
      const mine = own ? rolls : [roll('b0b00000-0000-4000-8000-00000000000b', 'Cuenta B Verde', 500)];
      result = id ? mine.filter(item => `eq.${item.id}` === id) : mine;
    }
    else if (name === 'weighing_events' && request.method() === 'GET') result = own ? events : [];
    else if (name === 'consumption_logs' && request.method() === 'GET') result = own ? [projectLog] : [];
    else if (name === 'production_runs' && request.method() === 'GET') result = own ? [run] : [];
    else if (name === 'record_roll_weight') { writes.push('record_roll_weight v1'); return route.abort(); }
    else if (name === 'record_roll_weight_v2') {
      assert.equal(own, true, 'only account A adjusts its rolls');
      const body = request.postDataJSON();
      calls.push(body);
      if (hold) await hold.promise;
      if (typeof body.p_expected_available_weight_g !== 'number') return route.fulfill({ status: 400, json: { code: '22023', message: 'Saldo esperado requerido' } });
      // Same contract as the database: replay by request_id returns the stored
      // result; the same id with other data is refused; a stale expected balance
      // conflicts under the lock and writes nothing.
      let saved = results.get(body.p_request_id);
      if (saved) {
        if (JSON.stringify({ ...saved.body }) !== JSON.stringify(body)) return route.fulfill({ status: 400, json: { code: '22023', message: 'Esta operación ya existe con datos diferentes' } });
        saved = { ...saved, replayed: true };
      }
      else {
        const target = rolls.find(item => item.id === body.p_roll_id);
        if (target.available_weight_g !== body.p_expected_available_weight_g) return route.fulfill({ status: 400, json: { code: 'P0001', hint: 'expected_balance_conflict', message: 'El saldo del rollo cambió mientras lo ajustabas', details: JSON.stringify({ available_weight_g: target.available_weight_g }) } });
        const available = body.p_measurement_kind === 'scale' ? Math.round((body.p_gross_weight_g - body.p_tare_weight_g) * 100) / 100 : body.p_available_weight_g;
        if (available < 0 || available > target.initial_weight_g) return route.fulfill({ status: 400, json: { code: 'P0001', message: 'El peso disponible debe estar entre cero y el peso inicial' } });
        const updated = { ...target, available_weight_g: available, status: available <= 0 ? 'empty' : available <= target.low_threshold_g ? 'low' : 'open' };
        rolls = rolls.map(item => item.id === updated.id ? updated : item);
        const event = { id: `ev-${events.length + 1}`, request_id: body.p_request_id, roll_id: target.id, spool_id: null, spool_type_id: body.p_spool_type_id,
          measurement_kind: body.p_measurement_kind, gross_weight_g: body.p_gross_weight_g, tare_weight_g: body.p_tare_weight_g, available_weight_g: available,
          tare_confidence: body.p_tare_confidence, weight_source: body.p_weight_source, notes: body.p_notes, measured_at: new Date().toISOString() };
        events = [event, ...events];
        saved = { roll: updated, event, replayed: false };
        results.set(body.p_request_id, { ...saved, body });
      }
      if (mode === 'lose') { mode = 'normal'; return route.fulfill({ status: 503, json: { message: 'Simulated lost response after commit' } }); }
      result = { roll: saved.roll, event: saved.event, replayed: saved.replayed };
    }
    else if (request.method() !== 'GET' && !['claim_tester_membership', 'inventory_value_summary'].includes(name)) { writes.push(name); return route.abort(); }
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
  const balanceDialog = () => page.getByRole('dialog', { name: 'Actualizar saldo', exact: true });
  const quickBalance = async (id, color) => {
    await card(id).getByRole('button', { name: `Actualizar saldo de ${color} (${CODE(id)})` }).click();
    await balanceDialog().waitFor();
    return balanceDialog();
  };
  const status = () => page.locator('body');

  await page.goto(base);
  await page.getByRole('button', { name: new RegExp(`Perfil.*${users.a.email}`) }).waitFor();
  await openInventory();
  assert.equal(await card(IDS.old).locator('.roll-card-actions').count(), 0, 'archived rolls have no quick balance action');

  // 1 · 36 → 0 g from the card, without scrolling the page. Lost response, then a safe retry.
  await card(IDS.low).scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(() => window.scrollY);
  let modal = await quickBalance(IDS.low, 'Black');
  assert.equal(await page.evaluate(() => window.scrollY), scrollBefore, 'opening the modal does not scroll the page');
  assert.match(await modal.innerText(), new RegExp(`Código ${CODE(IDS.low)}`), 'identical rolls are told apart by code');
  await modal.getByLabel('Filamento disponible (g)').fill('0');
  await modal.getByLabel('Motivo').selectOption('exhausted');
  const preview = await modal.locator('.roll-balance-preview').innerText();
  assert.match(preview, /−36 g/, 'signed difference');
  assert.match(preview, /₡\s?432\s*→\s*₡\s?0\b/u, 'remaining value at the historical cost and currency');
  const save = modal.getByRole('button', { name: /Guardar saldo · 36 → 0 g/ });
  const box = await save.boundingBox();
  assert.ok(box && box.y + box.height <= 860, 'the confirmation is reachable without scrolling the page');
  await page.screenshot({ path: path.join(evidence, `balance-36-0-${width}.png`) });
  mode = 'lose';
  await save.click();
  await modal.getByRole('heading', { name: /Ajuste sin confirmar/ }).waitFor();
  assert.match(await modal.innerText(), /36 → 0 g · Rollo agotado/);
  assert.equal(rolls.find(item => item.id === IDS.low).available_weight_g, 0, 'the first attempt committed on the server');
  await page.screenshot({ path: path.join(evidence, `balance-pending-${width}.png`) });
  await modal.getByRole('button', { name: 'Reintentar con los datos originales' }).click();
  await balanceDialog().waitFor({ state: 'detached' });
  await status().getByText('Este ajuste ya estaba guardado; recuperamos su resultado sin duplicarlo.').first().waitFor();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].p_request_id, calls[0].p_request_id, 'same request_id');
  assert.deepEqual(calls[1], calls[0], 'identical payload on retry');
  assert.equal(calls[0].p_measurement_kind, 'manual');
  assert.equal(calls[0].p_notes, 'Rollo agotado');
  assert.equal(events.length, 1, 'one weighing event, never duplicated');
  assert.match(await card(IDS.low).innerText(), /\b0 g/);
  assert.equal(await page.evaluate(() => window.scrollY), scrollBefore, 'list position kept');
  assert.deepEqual(writes, [], 'no consumption or other write for a physical adjustment');

  // 2 · Filament details: summary first, history separates the adjustment from production.
  await card(IDS.low).locator('.roll-card-open').click();
  const detail = page.getByRole('dialog', { name: 'Black', exact: true });
  await detail.waitFor();
  assert.deepEqual(await detail.getByRole('tab').allInnerTexts(), ['Resumen', 'Características', 'Compras y costos', 'Movimientos', 'Etiquetas']);
  await detail.getByRole('tab', { name: 'Movimientos' }).click();
  const history = detail.locator('.roll-movements');
  assert.match(await history.innerText(), /Ajuste de saldo[\s\S]*Saldo 0 g[\s\S]*Rollo agotado/);
  assert.match(await history.innerText(), /Producción[\s\S]*−204 g[\s\S]*Proyecto: Holder SKÅDIS/);
  await history.getByRole('button', { name: 'Consumos' }).click();
  assert.doesNotMatch(await history.locator('.roll-movements-list').innerText(), /Ajuste de saldo/, 'an adjustment is never listed as usage');
  await history.getByRole('button', { name: 'Todo' }).click();
  await page.screenshot({ path: path.join(evidence, `balance-history-${width}.png`) });
  await detail.getByRole('tab', { name: 'Compras y costos' }).click();
  const costs = await detail.locator('.value-summary').innerText();
  assert.match(costs, /Consumido registrado\s*₡\s?2\s?448\b/u, 'recorded usage cost comes from consumption logs');
  assert.match(costs, /Diferencia por ajustes\s*₡\s?9\s?552\b/u, 'what usage does not explain is shown apart');
  await detail.getByRole('tab', { name: 'Etiquetas' }).click();
  await detail.getByRole('button', { name: 'Escribir NFC' }).waitFor();
  await detail.getByRole('button', { name: 'Copiar etiqueta' }).waitFor();
  await page.keyboard.press('Escape');
  await detail.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(id => document.activeElement?.getAttribute('data-roll-open'), IDS.low), IDS.low, 'focus returns to the card');

  // 3 · Upward 80 → 110 g; the response is lost and the page reloads: recovered, not repeated.
  modal = await quickBalance(IDS.up, 'Jade White');
  await modal.getByLabel('Filamento disponible (g)').fill('110');
  await modal.getByLabel('Motivo').selectOption('count');
  await modal.getByLabel('Notas (opcional)').fill('recontado en mesa');
  assert.match(await modal.locator('.roll-balance-preview').innerText(), /\+30 g/);
  mode = 'lose';
  await modal.getByRole('button', { name: /Guardar saldo · 80 → 110 g/ }).click();
  await modal.getByRole('heading', { name: /Ajuste sin confirmar/ }).waitFor();
  const sentBeforeReload = calls.length;
  await page.reload();
  await page.getByRole('button', { name: new RegExp(`Perfil.*${users.a.email}`) }).waitFor();
  await openInventory();
  await page.waitForTimeout(500);
  assert.match(await card(IDS.up).innerText(), /110 g/, 'the committed balance is shown after reload');
  assert.equal(await page.locator('.roll-balance-banner').count(), 0, 'the pending attempt resolved from the loaded weighing');
  assert.equal(calls.length, sentBeforeReload, 'nothing was sent again');
  assert.equal(events.filter(item => item.roll_id === IDS.up).length, 1);
  assert.equal(events[0].notes, 'Recuento físico · recontado en mesa');

  // 4 · Limits and the scale: never clamped, gross − tare, nothing sent on errors.
  modal = await quickBalance(IDS.full, 'Black');
  await modal.getByLabel('Filamento disponible (g)').fill('1200');
  await modal.getByLabel('Motivo').selectOption('count');
  await modal.getByRole('alert').filter({ hasText: /no puede superar los 1\s?000 g/ }).waitFor();
  await modal.getByLabel('Filamento disponible (g)').fill('980');
  await modal.getByRole('button', { name: 'Guardar saldo' }).click();
  await modal.getByRole('alert').filter({ hasText: 'Es el mismo saldo registrado' }).waitFor();
  await modal.getByText('Usar balanza').click();
  await modal.getByLabel('Peso total en la balanza (g)').fill('240');
  await modal.getByLabel('Tara (g)').fill('254');
  await modal.getByRole('alert').filter({ hasText: 'menor que la tara' }).waitFor();
  await modal.getByLabel('Tara (g)').fill('200');
  assert.match(await modal.locator('.roll-balance-preview').innerText(), /Nuevo saldo\s*40 g[\s\S]*−940 g/, '240 g TOTAL is gross: 40 g of filament');
  assert.equal(calls.length, sentBeforeReload, 'invalid drafts are never sent');

  // 5 · Production changed the balance while the modal was open: shown, nothing saved.
  await modal.getByText('Gramos de filamento').click();
  await modal.getByLabel('Filamento disponible (g)').fill('900');
  rolls = rolls.map(item => item.id === IDS.full ? { ...item, available_weight_g: 700 } : item);
  await modal.getByRole('button', { name: /Guardar saldo · 980 → 900 g/ }).click();
  await modal.getByRole('alert').filter({ hasText: 'cambió a 700 g' }).waitFor();
  assert.equal(calls.length, sentBeforeReload, 'a stale measurement is not sent');
  assert.match(await modal.locator('.roll-balance-current').innerText(), /700 g/, 'the modal shows the fresh balance');
  await modal.getByRole('button', { name: 'Cancelar' }).click();

  // 5b · The race the client re-read cannot see: a consumption commits between
  // the re-read and the RPC. v2 refuses it under the lock and nothing is written;
  // a new measurement is a new operation with a new request id.
  {
    let releaseRace; hold = { promise: new Promise(resolve => { releaseRace = resolve; }) };
    modal = await quickBalance(IDS.full, 'Black');
    await modal.getByLabel('Filamento disponible (g)').fill('600');
    await modal.getByLabel('Motivo').selectOption('count');
    const sentBeforeRace = calls.length, eventsBeforeRace = events.length;
    await modal.getByRole('button', { name: /Guardar saldo · 700 → 600 g/ }).click();
    for (let i = 0; i < 100 && calls.length === sentBeforeRace; i++) await page.waitForTimeout(20);
    const raced = calls[calls.length - 1];
    assert.equal(raced.p_expected_available_weight_g, 700, 'the balance the user saw is sent');
    rolls = rolls.map(item => item.id === IDS.full ? { ...item, available_weight_g: 690 } : item);
    releaseRace(); hold = null;
    await modal.getByRole('alert').filter({ hasText: 'cambió a 690 g' }).waitFor();
    await page.screenshot({ path: path.join(evidence, `balance-conflict-${width}.png`) });
    assert.equal(events.length, eventsBeforeRace, 'a conflicting measurement writes nothing');
    assert.match(await modal.locator('.roll-balance-current').innerText(), /690 g/, 'the modal shows the balance after the race');
    assert.equal(await page.locator('.roll-balance-banner').count(), 0, 'a definite conflict leaves no pending attempt');
    await modal.getByLabel('Filamento disponible (g)').fill('700');
    await modal.getByRole('button', { name: /Guardar saldo · 690 → 700 g/ }).click();
    await balanceDialog().waitFor({ state: 'detached' });
    const remeasured = calls[calls.length - 1];
    assert.notEqual(remeasured.p_request_id, raced.p_request_id, 'a new measurement is a new operation');
    assert.equal(remeasured.p_expected_available_weight_g, 690);
    assert.match(await card(IDS.full).innerText(), /700 g/);
  }

  // 6 · Archived roll: blocked because saving would reactivate it.
  await card(IDS.old).locator('.roll-card-open').click();
  const archivedDetail = page.getByRole('dialog', { name: 'Archivado Gris', exact: true });
  await archivedDetail.getByRole('button', { name: 'Actualizar saldo', exact: true }).click();
  await balanceDialog().getByText('Este rollo está archivado').waitFor();
  assert.equal(await balanceDialog().locator('form').count(), 0);
  await balanceDialog().getByRole('button', { name: 'Cerrar actualización de saldo' }).click();
  await page.keyboard.press('Escape');

  // 7 · Account switch while saving: B sees nothing of A; A recovers without duplicates.
  let release; hold = { promise: new Promise(resolve => { release = resolve; }) };
  modal = await quickBalance(IDS.full, 'Black');
  await modal.getByLabel('Filamento disponible (g)').fill('650');
  await modal.getByLabel('Motivo').selectOption('scale_check');
  const sentBeforeSwitch = calls.length;
  await modal.getByRole('button', { name: /Guardar saldo · 700 → 650 g/ }).click();
  await modal.getByRole('button', { name: 'Guardando saldo…' }).waitFor();
  for (let i = 0; i < 100 && calls.length === sentBeforeSwitch; i++) await page.waitForTimeout(20);
  assert.equal(calls.length, sentBeforeSwitch + 1, 'the RPC is in flight when the account changes');
  await switchLive(users.b);
  assert.equal(await balanceDialog().count(), 0, 'B does not inherit A\'s balance modal');
  release(); hold = null;
  await page.waitForTimeout(1200);
  assert.doesNotMatch(await page.locator('body').innerText(), /Black|Saldo de|ajuste sin confirmar/i, 'no roll, message or pending state from A reaches B');
  await page.screenshot({ path: path.join(evidence, `balance-account-b-${width}.png`) });
  await switchLive(users.a);
  await openInventory();
  await page.waitForTimeout(500);
  assert.match(await card(IDS.full).innerText(), /650 g/);
  assert.equal(await page.locator('.roll-balance-banner').count(), 0);
  assert.equal(calls.filter(item => item.p_available_weight_g === 650).length, 1, 'sent once');

  // 8 · QR / NFC deep link opens the details directly.
  await page.goto(`${base}/?roll=${IDS.up}`);
  await page.getByRole('dialog', { name: 'Jade White', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}px authenticated: 36→0 and 80→110 without page scroll, lost response retried and recovered after reload without duplicates, limits and scale gross−tare, stale balance blocked before sending and refused by the server under the lock, archived blocked, account switch isolated, details tabs/history/costs, deep link`);
  await context.close();
}

async function local(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.addInitScript(value => { if (!localStorage.getItem('filament-vault-rolls')) localStorage.setItem('filament-vault-rolls', JSON.stringify(value)); }, [roll(IDS.low, 'Black', 36)]);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    if (url.pathname === '/api/supabase-config') return route.fulfill({ json: { url: '', publishableKey: '' } });
    return route.continue();
  });
  await page.goto(base);
  await page.locator('button:visible').filter({ hasText: /^Inventario$/ }).first().click();
  const card = page.locator('.roll-card').first();
  await card.getByRole('button', { name: `Actualizar saldo de Black (${CODE(IDS.low)})` }).click();
  const modal = page.getByRole('dialog', { name: 'Actualizar saldo', exact: true });
  await modal.getByLabel('Filamento disponible (g)').fill('0');
  await modal.getByLabel('Motivo').selectOption('exhausted');
  await modal.getByRole('button', { name: /Guardar saldo · 36 → 0 g/ }).click();
  await modal.waitFor({ state: 'detached' });
  await page.reload();
  await page.locator('button:visible').filter({ hasText: /^Inventario$/ }).first().click();
  assert.match(await page.locator('.roll-card').first().innerText(), /\b0 g/);
  const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('filament-vault-rolls')));
  assert.equal(stored[0].id, IDS.low, 'same roll ID');
  assert.equal(stored[0].available_weight_g, 0);
  const sizes = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  assert.ok(sizes.scroll <= sizes.width + 1, 'no horizontal overflow');
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}px local: balance saved on this device with the same roll ID`);
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1280]) await authenticated(browser, width);
    await local(browser, 390);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
