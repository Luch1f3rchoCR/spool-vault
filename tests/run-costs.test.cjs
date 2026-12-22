// Shared run-cost engine: one run must give the same totals, completeness and profit everywhere.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { summarizeRunCosts, comparableCost, runProfit, estimateOperatingCosts } = require('../lib/run-costs.ts');
const { buildCommercialSheet } = require('../lib/commercial-sheet.ts');

const op = (over = {}) => ({ currency: 'CRC', electricity_cost_amount: 60, machine_cost_amount: 500, labor_cost_amount: 1000, failure_cost_amount: 0, ...over });

test('complete single-currency run: totals, comparable cost and profit', () => {
  const s = summarizeRunCosts([{ cost_amount: 1500, currency: 'CRC' }], [{ cost_amount: 900, currency: 'CRC' }], op());
  assert.equal(s.incomplete, false);
  assert.deepEqual([...s.totals], [['CRC', 3960]]);
  assert.equal(comparableCost(s, 'CRC'), 3960);
  assert.equal(runProfit({ sale_amount: 14900, sale_currency: 'CRC' }, s), 10940);
});

test('missing ≠ zero: null labor makes the run incomplete, explicit 0 does not', () => {
  const missing = summarizeRunCosts([{ cost_amount: 1500, currency: 'CRC' }], [], op({ labor_cost_amount: null }));
  assert.equal(missing.incomplete, true);
  assert.deepEqual(missing.missing, ['labor']);
  assert.equal(comparableCost(missing, 'CRC'), null);
  const zero = summarizeRunCosts([{ cost_amount: 1500, currency: 'CRC' }], [], op({ labor_cost_amount: 0, machine_cost_amount: 0 }));
  assert.equal(zero.incomplete, false);
  assert.equal(comparableCost(zero, 'CRC'), 1560);
});

test('missing filament cost or operating snapshot is incomplete', () => {
  assert.deepEqual(summarizeRunCosts([{ cost_amount: null, currency: 'CRC' }], [], op()).missing, ['filament']);
  assert.deepEqual(summarizeRunCosts([{ cost_amount: 10, currency: 'CRC' }], [], undefined).missing, ['operating']);
});

test('all-zero explicit run compares as zero cost instead of "unavailable"', () => {
  const s = summarizeRunCosts([{ cost_amount: 0, currency: 'CRC' }], [], op({ electricity_cost_amount: 0, machine_cost_amount: 0, labor_cost_amount: 0 }));
  assert.equal(comparableCost(s, 'CRC'), 0);
  assert.equal(runProfit({ sale_amount: 500, sale_currency: 'CRC' }, s), 500);
});

test('currencies are never mixed: a USD line blocks a CRC profit', () => {
  const s = summarizeRunCosts([{ cost_amount: 12, currency: 'USD' }], [], op());
  assert.deepEqual([...s.totals.keys()].sort(), ['CRC', 'USD']);
  assert.equal(comparableCost(s, 'CRC'), null);
  assert.equal(runProfit({ sale_amount: 14900, sale_currency: 'CRC' }, s), null);
});

test('operating estimate: printer overrides profile, empty inherits, currency mismatch blocks machine cost', () => {
  const profile = { production_cost_currency: 'CRC', electricity_price_per_kwh: 100, printer_average_power_w: 120, machine_cost_per_hour: 100, labor_cost_per_hour: 3000 };
  const inherit = estimateOperatingCosts({ printerHours: 2, laborHours: 0.5, profile, printer: { average_power_w: null, machine_cost_per_hour: null, machine_cost_currency: null } });
  assert.deepEqual([inherit.electricity, inherit.machine, inherit.labor], [24, 200, 1500]);
  const own = estimateOperatingCosts({ printerHours: 2, laborHours: null, profile, printer: { average_power_w: 200, machine_cost_per_hour: 0, machine_cost_currency: 'CRC' } });
  assert.deepEqual([own.electricity, own.machine, own.labor], [40, 0, null]);
  const mismatch = estimateOperatingCosts({ printerHours: 2, laborHours: 0, profile, printer: { average_power_w: null, machine_cost_per_hour: 1, machine_cost_currency: 'USD' } });
  assert.equal(mismatch.printerCurrencyMismatch, true);
  assert.equal(mismatch.machine, null);
});

test('commercial sheet and project card agree on the same run (per-unit = total / quantity)', () => {
  const run = { id: 'r', project_id: 'p', produced_at: '2026-11-20', quantity: 2, status: 'completed', actual_minutes: 600, sale_amount: 29800, sale_currency: 'CRC' };
  const fil = [{ run_id: 'r', cost_amount: 3000, currency: 'CRC' }];
  const comp = [{ run_id: 'r', cost_amount: 2000, currency: 'CRC' }];
  const cost = { run_id: 'r', ...op({ electricity_cost_amount: 120, machine_cost_amount: 0, labor_cost_amount: 2000, failure_cost_amount: 400 }) };
  const card = summarizeRunCosts(fil, comp, cost);
  const sheet = buildCommercialSheet({ project: { id: 'p', estimated_minutes: 300 }, requirements: [], components: [], rolls: [],
    rates: { production_cost_currency: 'CRC', labor_cost_per_hour: 3000, machine_cost_per_hour: 0, electricity_price_per_kwh: 100, printer_average_power_w: 120 },
    runs: [run], runFilaments: fil, runComponents: comp, runCosts: [cost] });
  assert.equal(sheet.cogsPerUnit * run.quantity, comparableCost(card, 'CRC'));
  assert.equal(sheet.recordedSalePerUnit, 14900);
  assert.equal((sheet.recordedSalePerUnit - sheet.cogsPerUnit) * run.quantity, runProfit(run, card));
});

test('sheet: a run with missing labor is not a complete COGS (same rule as the project card)', () => {
  const run = { id: 'r', project_id: 'p', produced_at: '2026-11-20', quantity: 1, status: 'completed', actual_minutes: 60 };
  const sheet = buildCommercialSheet({ project: { id: 'p', estimated_minutes: 60 }, requirements: [], components: [], rolls: [],
    rates: { production_cost_currency: 'CRC', labor_cost_per_hour: 3000, machine_cost_per_hour: 0, electricity_price_per_kwh: 100, printer_average_power_w: 120 },
    runs: [run], runFilaments: [{ run_id: 'r', cost_amount: 100, currency: 'CRC' }], runComponents: [],
    runCosts: [{ run_id: 'r', ...op({ labor_cost_amount: null }) }] });
  assert.equal(sheet.cogsPerUnit, null);
  assert.ok(sheet.missing.includes('run.labor'));
});

test('sheet recipe: stock-linked supply uses its current average cost, like the run form', () => {
  const sheet = buildCommercialSheet({ project: { id: 'p', estimated_minutes: 60 }, requirements: [],
    components: [{ project_id: 'p', quantity: 6, unit_cost: 10, currency: 'CRC', supply_id: 's1' }], rolls: [],
    supplies: [{ id: 's1', unit_cost: 40, currency: 'CRC' }],
    rates: { production_cost_currency: 'CRC', labor_cost_per_hour: 3000, machine_cost_per_hour: 0, electricity_price_per_kwh: 100, printer_average_power_w: 120 } });
  assert.equal(sheet.breakdown.components, 240);
});

test('sheet uses the latest COMPLETE run when the newest one is missing labor', () => {
  const runs = [
    { id: 'ok', project_id: 'p', produced_at: '2026-11-22', quantity: 2, status: 'completed', actual_minutes: 160 },
    { id: 'new', project_id: 'p', produced_at: '2026-11-24', quantity: 1, status: 'completed', actual_minutes: 78 },
  ];
  const sheet = buildCommercialSheet({ project: { id: 'p', estimated_minutes: 77 }, requirements: [], components: [], rolls: [],
    rates: { production_cost_currency: 'CRC', labor_cost_per_hour: 3000, machine_cost_per_hour: 100, electricity_price_per_kwh: 106, printer_average_power_w: 100 },
    runs, runFilaments: [{ run_id: 'ok', cost_amount: 930, currency: 'CRC' }, { run_id: 'new', cost_amount: 465, currency: 'CRC' }], runComponents: [],
    runCosts: [{ run_id: 'ok', ...op({ labor_cost_amount: 500 }) }, { run_id: 'new', ...op({ labor_cost_amount: null }) }] });
  assert.equal(sheet.sourceRunId, 'ok');
  assert.notEqual(sheet.cogsPerUnit, null);
});
