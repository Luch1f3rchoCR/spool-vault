// PROJ-EDIT-01 · local production build only; Supabase is simulated.
// Edit a project's name/description: validation, lost response after commit,
// conflict with another session, account switch in flight and local mode.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3112';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
const evidence = path.join(__dirname, '..', 'node_modules', '.tools', 'evidence');
fs.mkdirSync(evidence, { recursive: true });

const users = {
  a: { id: 'e1000000-0000-4000-8000-00000000000a', email: 'edit-a@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  b: { id: 'e1000000-0000-4000-8000-00000000000b', email: 'edit-b@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }
};
const session = user => {
  const token = ['e30', Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'), 'test'].join('.');
  return { access_token: token, refresh_token: 'test', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer', user };
};
const PROJECT_ID = 'p0000000-0000-4000-8000-000000000001';
const freshProject = () => ({ id: PROJECT_ID, creation_request_id: 'r0000000-0000-4000-8000-000000000001', name: 'Panel SKÅDIS', description: null, version: '1.0',
  file_path: null, file_name: null, file_size_bytes: null, license_name: null, commercial_use_allowed: false, estimated_minutes: 300, is_archived: false,
  created_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-20T10:00:00Z' });
const requirement = { id: 'q1', project_id: PROJECT_ID, position: 1, label: 'Panel', preferred_roll_id: null, brand: 'Bambu Lab', material: 'PLA', product_line: 'PLA Basic',
  color_name: 'Black', color_hex: '#000000', planned_grams: 180, created_at: '2026-12-20T10:00:00Z' };
const run = { id: 'run-1', request_id: 'rq-1', project_id: PROJECT_ID, project_name: 'Panel SKÅDIS', produced_at: '2026-12-21', quantity: 1, status: 'completed',
  actual_minutes: 290, sale_amount: null, sale_currency: null, notes: null, created_at: '2026-12-21T12:00:00Z' };

async function authenticated(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [], patches = [];
  page.on('pageerror', error => errors.push(error.message));
  let project = freshProject(), mode = 'normal', hold = null;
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
    else if (name === 'print_projects' && request.method() === 'GET') { loads[own ? 'a' : 'b']++; result = own ? [project] : []; }
    else if (name === 'print_projects' && request.method() === 'PATCH') {
      assert.equal(own, true, 'only account A edits its project');
      const body = request.postDataJSON(), q = url.searchParams;
      patches.push({ body, id: q.get('id'), name: q.get('name'), description: q.get('description') });
      assert.deepEqual(Object.keys(body).sort(), ['description', 'name'], 'only name and description are sent');
      assert.equal(q.get('id'), `eq.${PROJECT_ID}`, 'the same project ID is updated, never recreated');
      const expectedDescription = q.get('description') === 'is.null' ? null : q.get('description').replace(/^eq\./, '');
      const matches = q.get('name') === `eq.${project.name}` && expectedDescription === project.description;
      if (hold) await hold.promise;
      if (matches) project = { ...project, ...body, updated_at: new Date().toISOString() };
      if (mode === 'lose') { mode = 'normal'; return route.fulfill({ status: 503, json: { message: 'Simulated lost response after commit' } }); }
      result = matches ? [project] : [];
    }
    else if (name === 'project_filament_requirements') result = own ? [requirement] : [];
    else if (name === 'production_runs') result = own ? [run] : [];
    else if (request.method() !== 'GET' && !['claim_tester_membership', 'inventory_value_summary'].includes(name)) return route.abort();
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
  const status = modal => modal.locator('.spool-operation-note');

  await page.goto(base);
  await page.getByRole('button', { name: new RegExp(`Perfil.*${users.a.email}`) }).waitFor();
  let modal = await openProjects();
  const editButton = () => modal.getByRole('button', { name: /^Editar nombre y descripción de / });
  await editButton().click();
  let form = modal.locator('.project-details-form');
  assert.equal(await form.getByLabel('Nombre del proyecto').inputValue(), 'Panel SKÅDIS');

  // 1 · Validation: an empty name is never sent.
  await form.getByLabel('Nombre del proyecto').fill('   ');
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await form.getByRole('alert').filter({ hasText: 'Escribí un nombre' }).waitFor();
  assert.equal(patches.length, 0);

  // 2 · Lost response after commit: the form stays, a retry reconciles without repeating the change.
  await form.getByLabel('Nombre del proyecto').fill('Panel SKÅDIS 40×40');
  await form.getByLabel('Descripción').fill('Panel perforado para el taller');
  mode = 'lose';
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await status(modal).filter({ hasText: 'Reintentar es seguro' }).waitFor();
  assert.equal(await form.getByLabel('Nombre del proyecto').inputValue(), 'Panel SKÅDIS 40×40');
  assert.equal(project.name, 'Panel SKÅDIS 40×40', 'the first attempt committed on the server');
  await page.screenshot({ path: path.join(evidence, `project-edit-uncertain-${width}.png`) });
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await status(modal).filter({ hasText: 'ya estaba guardado' }).waitFor();
  assert.equal(await modal.locator('.project-details-form').count(), 0);
  assert.equal(patches.length, 2);
  assert.equal(patches[1].name, 'eq.Panel SKÅDIS', 'the retry is still conditioned on the starting values');
  const card = modal.locator('.project-card').first();
  assert.match(await card.innerText(), /Panel SKÅDIS 40×40[\s\S]*Panel perforado para el taller/);
  assert.match(await card.locator('.project-recipe-preview').innerText(), /Panel[\s\S]*180 g/, 'the recipe is kept');
  assert.equal(await editButton().evaluate(element => element === document.activeElement), true, 'focus returns to Edit');
  // Recorded prints keep the name they were saved with.
  assert.match(await modal.innerText(), /Panel SKÅDIS(?! 40)/, 'production history keeps the original project_name snapshot');
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(evidence, `project-edit-saved-${width}.png`) });

  // 3 · Conflict: another session renamed it; nothing is overwritten silently.
  project = { ...project, name: 'Panel (otra sesión)' };
  await editButton().click();
  form = modal.locator('.project-details-form');
  await form.getByLabel('Nombre del proyecto').fill('Panel final');
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await status(modal).filter({ hasText: 'cambió en otra sesión' }).waitFor();
  assert.equal(project.name, 'Panel (otra sesión)');
  assert.equal(await form.getByLabel('Nombre del proyecto').inputValue(), 'Panel final', 'typed values are kept for review');
  await page.screenshot({ path: path.join(evidence, `project-edit-conflict-${width}.png`) });
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await status(modal).filter({ hasText: 'Proyecto Panel final actualizado' }).waitFor();
  assert.equal(project.name, 'Panel final');

  // 4 · Account switch while the save is in flight: B sees nothing of A.
  let release; hold = { promise: new Promise(resolve => { release = resolve; }) };
  await editButton().click();
  form = modal.locator('.project-details-form');
  await form.getByLabel('Nombre del proyecto').fill('Panel A en vuelo');
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await form.getByRole('button', { name: 'Guardando cambios…' }).waitFor();
  await switchLive(users.b);
  modal = await openProjects();
  assert.equal(await modal.locator('.project-card').count(), 0, 'B has no projects');
  assert.equal(await modal.locator('.project-details-form').count(), 0, 'B does not inherit A\'s edit form');
  release(); hold = null;
  await page.waitForTimeout(1200);
  assert.doesNotMatch(await page.locator('body').innerText(), /Panel/, 'no name or message from A reaches B');
  await page.screenshot({ path: path.join(evidence, `project-edit-account-b-${width}.png`) });
  await switchLive(users.a);
  modal = await openProjects();
  await modal.locator('.project-card').filter({ hasText: 'Panel A en vuelo' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}px authenticated: validation, lost response reconciled without repeat, conflict kept for review, account switch in flight isolated, recipe and run snapshot kept`);
  await context.close();
}

async function local(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.addInitScript(([projects, requirements]) => {
    if (!localStorage.getItem('spool-vault-projects')) {
      localStorage.setItem('spool-vault-projects', JSON.stringify(projects));
      localStorage.setItem('spool-vault-project-requirements', JSON.stringify(requirements));
    }
  }, [[freshProject()], [requirement]]);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    if (url.pathname === '/api/supabase-config') return route.fulfill({ json: { url: '', publishableKey: '' } });
    return route.continue();
  });
  await page.goto(base);
  const dialog = page.getByRole('dialog', { name: 'Proyectos', exact: true });
  await page.locator('button:visible').filter({ hasText: /^Proyectos/ }).first().click();
  await dialog.getByRole('button', { name: 'Editar nombre y descripción de Panel SKÅDIS' }).click();
  await dialog.getByLabel('Nombre del proyecto').fill('Panel local');
  await dialog.getByRole('button', { name: 'Guardar cambios' }).click();
  await dialog.locator('.project-card').filter({ hasText: 'Panel local' }).waitFor();
  await page.reload();
  await page.locator('button:visible').filter({ hasText: /^Proyectos/ }).first().click();
  await dialog.locator('.project-card').filter({ hasText: 'Panel local' }).waitFor();
  const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('spool-vault-projects')));
  assert.equal(stored[0].id, PROJECT_ID, 'same project ID after a local edit');
  const sizes = await dialog.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
  assert.ok(sizes.scroll <= sizes.width + 1, 'fits the viewport');
  assert.deepEqual(errors, []);
  console.log(`PASS ${width}px local: edit persisted on this device with the same ID`);
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1280]) await authenticated(browser, width);
    await local(browser, 390);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
