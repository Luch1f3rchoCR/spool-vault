// Pure commercial-sheet tests. Run with Node >= 22.18; no account or database access.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildCommercialSheet, roundPrice, suggestedPrice, latestRun } = require('../lib/commercial-sheet.ts');

const rates = Object.freeze({ production_cost_currency: 'CRC', labor_cost_per_hour: 3000, machine_cost_per_hour: 0, electricity_price_per_kwh: 100, printer_average_power_w: 120 });
const rolls = [{ id: 'r1', filament_cost_amount: 9300, initial_weight_g: 1000, currency: 'CRC' }];
const project = { id: 'p1', estimated_minutes: 318, commercial_target_margin_pct: 60 };
const requirements = [{ project_id: 'p1', preferred_roll_id: 'r1', planned_grams: 161 }, { project_id: 'other', preferred_roll_id: 'r1', planned_grams: 999 }];
const components = [{ project_id: 'p1', quantity: 12, unit_cost: 89.4, currency: 'CRC' }];

test('rounding and suggested price follow currency steps', () => {
  assert.equal(roundPrice(4887, 'CRC'), 4900);
  assert.equal(roundPrice(4900, 'CRC'), 4900);
  assert.equal(roundPrice(10.2, 'USD'), 10.5);
  assert.equal(suggestedPrice(4900, 60, 'CRC'), 12300);
  assert.throws(() => suggestedPrice(100, 100, 'CRC'), RangeError);
});

test('recipe estimate: filament + components + electricity + labor; only own lines', () => {
  const s = buildCommercialSheet({ project, requirements, components, rolls, rates, recipeLaborMinutes: 25 });
  assert.equal(s.source, 'recipe');
  assert.equal(Math.round(s.breakdown.filament), 1497);       // 161 g × ₡9.3
  assert.equal(Math.round(s.breakdown.components), 1073);     // 12 × ₡89.4
  assert.equal(Math.round(s.breakdown.electricity), 64);      // 5.3 h × 0.12 kW × ₡100
  assert.equal(s.breakdown.labor, 1250);                      // 25 min × ₡3000/h
  assert.equal(Math.round(s.cogsPerUnit), 3884);
  assert.equal(s.printerHoursPerUnit, 5.3);
  assert.equal(s.suggestedPrice, 9800);                       // 3884 / 0.4 → 9710 → ₡9,800
  assert.deepEqual(s.missing, []);
});

test('final commercial price drives margin, contribution and contribution per printer hour', () => {
  const s = buildCommercialSheet({ project: { ...project, commercial_price_amount: 14900, commercial_price_currency: 'CRC' }, requirements, components, rolls, rates, recipeLaborMinutes: 25 });
  assert.equal(s.finalPrice, 14900);
  assert.equal(s.priceUsed, 14900);
  assert.equal(Math.round(s.contributionPerUnit), 11016);
  assert.equal(Math.round(s.marginPct), 74);
  assert.equal(Math.round(s.contributionPerPrinterHour), Math.round(s.contributionPerUnit / 5.3));
  assert.equal(Math.round(s.contributionPerPrinterHour), 2079);
});

test('verified run costs take precedence and are divided by produced quantity', () => {
  const runs = [
    { id: 'old', project_id: 'p1', produced_at: '2026-10-01', quantity: 1, status: 'completed', actual_minutes: 400 },
    { id: 'new', project_id: 'p1', produced_at: '2026-11-20', quantity: 2, status: 'completed', actual_minutes: 600 },
    { id: 'bad', project_id: 'p1', produced_at: '2026-11-25', quantity: 1, status: 'failed', actual_minutes: 60 },
  ];
  assert.equal(latestRun(runs, 'p1').id, 'new');
  const s = buildCommercialSheet({
    project, requirements, components, rolls, rates, runs,
    runFilaments: [{ run_id: 'new', cost_amount: 3000, currency: 'CRC' }, { run_id: 'old', cost_amount: 99999, currency: 'CRC' }],
    runComponents: [{ run_id: 'new', cost_amount: 2000, currency: 'CRC' }],
    runCosts: [{ run_id: 'new', currency: 'CRC', electricity_cost_amount: 120, machine_cost_amount: 0, labor_cost_amount: 2000, failure_cost_amount: 400 }],
  });
  assert.equal(s.source, 'run');
  assert.equal(s.sourceRunId, 'new');
  assert.equal(s.cogsPerUnit, 3760);          // (3000+2000+120+0+2000+400)/2
  assert.equal(s.printerHoursPerUnit, 5);     // 600 min / 2 units
});

test('mixed currencies are never summed; the sheet reports what is missing', () => {
  const s = buildCommercialSheet({ project, requirements, components: [{ project_id: 'p1', quantity: 1, unit_cost: 5, currency: 'USD' }], rolls, rates });
  assert.equal(s.cogsPerUnit, null);
  assert.equal(s.suggestedPrice, null);
  assert.ok(s.missing.includes('currency:recipe.component:USD'));
});

test('missing roll cost or duration is declared, not invented', () => {
  const s = buildCommercialSheet({ project: { ...project, estimated_minutes: null }, requirements, components: [], rolls: [{ id: 'r1', filament_cost_amount: null, initial_weight_g: 1000, currency: 'CRC' }], rates });
  assert.equal(s.cogsPerUnit, null);
  assert.ok(s.missing.includes('recipe.rollCost'));
  assert.ok(s.missing.includes('recipe.minutes'));
  assert.equal(s.contributionPerPrinterHour, null);
});
