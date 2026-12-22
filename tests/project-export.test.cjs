// Pure export tests. Run with Node >= 22.18; no account or database access.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildProjectExport, csvCell, toCsv, productionCsv, recipesCsv, EXPORT_SCHEMA } = require('../lib/project-export.ts');

const input = {
  exportedAt: '2026-11-28T06:00:00.000Z',
  projects: [{ id: 'p1', user_id: 'u1', name: 'Monstera, "V1"', version: '1', file_path: 'private/u1/monstera.3mf', file_name: 'monstera.3mf', estimated_minutes: 318, creation_request_id: 'req', commercial_price_amount: 14900, commercial_price_currency: 'CRC' }],
  requirements: [{ id: 'q1', user_id: 'u1', project_id: 'p1', position: 1, label: '=HYPERLINK("x")', material: 'PLA', brand: 'Bambu', color_name: 'Olive', color_hex: '#556B2F', planned_grams: 97 }],
  components: [{ id: 'c1', user_id: 'u1', project_id: 'p1', position: 1, name: 'Imán 6×3', unit: 'unidad', quantity: 12, unit_cost: 89.4, currency: 'CRC' }],
  runs: [
    { id: 'run1', user_id: 'u1', request_id: 'rq', project_id: 'p1', project_name: 'Monstera', produced_at: '2026-11-20', quantity: 2, status: 'completed', actual_minutes: 600, sale_amount: null, sale_currency: null },
    { id: 'run0', user_id: 'u1', request_id: 'rq0', project_id: null, project_name: 'Deleted project', produced_at: '2026-10-01', quantity: 1, status: 'completed', actual_minutes: 30 },
  ],
  runFilaments: [{ id: 'f1', run_id: 'run1', cost_amount: 3000, currency: 'CRC', grams_used: 322 }],
  runComponents: [{ id: 'k1', run_id: 'run1', cost_amount: 2146, currency: 'CRC' }],
  runCosts: [{ run_id: 'run1', currency: 'CRC', actual_labor_minutes: 50, electricity_cost_amount: 120, machine_cost_amount: 0, labor_cost_amount: 2500, failure_cost_amount: 0 }],
  printers: [{ id: 'pr1', user_id: 'u1', name: 'P1S', creation_request_id: 'x', machine_cost_per_hour: 0 }],
  rates: { base_currency: 'CRC', production_cost_currency: 'CRC', labor_cost_per_hour: 3000, billing_email: 'secret@example.invalid', display_name: 'Owner' },
};

test('export nests runs under projects, keeps orphan history and strips private fields', () => {
  const exp = buildProjectExport(input);
  assert.equal(exp.schema, EXPORT_SCHEMA);
  assert.equal(exp.projects[0].production_runs[0].operating_costs.labor_cost_amount, 2500);
  assert.equal(exp.projects[0].production_runs[0].filaments.length, 1);
  assert.deepEqual(exp.orphan_runs.map((r) => r.id), ['run0']);
  const json = JSON.stringify(exp);
  for (const secret of ['user_id', 'file_path', 'private/u1', 'creation_request_id', 'billing_email', 'secret@example.invalid', 'display_name']) {
    assert.ok(!json.includes(secret), `leaked ${secret}`);
  }
  assert.equal(exp.rates.labor_cost_per_hour, 3000);
  assert.equal(exp.projects[0].file_name, 'monstera.3mf');
});

test('CSV cells follow RFC 4180 and neutralise formula injection', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('@cmd'), "'@cmd");
  assert.equal(csvCell(-12.5), '-12.5');
  assert.equal(csvCell(null), '');
  assert.equal(toCsv([{ a: 1, b: 'x\ny' }]), 'a,b\r\n1,"x\ny"\r\n');
});

test('production and recipe CSVs carry one row per run / recipe line', () => {
  const exp = buildProjectExport(input);
  const prod = productionCsv(exp).trim().split('\r\n');
  assert.equal(prod.length, 2);
  assert.ok(prod[1].startsWith('"Monstera, ""V1""",1,run1,2026-11-20,completed,2,600,50,'));
  const rec = recipesCsv(exp).trim().split('\r\n');
  assert.equal(rec.length, 3);
  assert.ok(rec[1].includes("'=HYPERLINK"));
  assert.ok(rec[2].includes('component'));
  assert.ok(rec[2].endsWith(',14900,CRC'));
});
