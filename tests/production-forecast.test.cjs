const assert = require('node:assert/strict');
const { test } = require('node:test');
const { projectProduction, validForecastQuantity, scaleForecastValue } = require('../lib/production-forecast.ts');

const unit = { cogsPerUnit: 1464, priceUsed: 4900, contributionPerUnit: 3436, printerHoursPerUnit: 1.29, laborMinutesPerUnit: 8, filamentGramsPerUnit: 49.65 };

test('V4 forecast scales existing sheet results, without rounding per unit', () => {
  const p = projectProduction(unit, 10);
  assert.equal(p.revenue, 49000);
  assert.equal(p.cogs, 14640);
  assert.equal(p.contribution, 34360);
  assert.ok(Math.abs(p.printerHours - 12.9) < 1e-9);
  assert.equal(p.laborMinutes, 80);
  assert.equal(p.filamentGrams, 496.5);
});
test('unknown values stay unknown, explicitly recorded zero and losses are preserved', () => {
  const p = projectProduction({ ...unit, cogsPerUnit: null, contributionPerUnit: null, laborMinutesPerUnit: null, priceUsed: 0 }, 3);
  assert.equal(p.cogs, null);
  assert.equal(p.contribution, null);
  assert.equal(p.laborMinutes, null);
  assert.equal(p.revenue, 0);
  assert.equal(scaleForecastValue(-100, 3), -300);
});
test('reject invalid quantities and nonfinite values', () => {
  for (const q of [0, -1, 1.5, NaN, Infinity, 1001]) {
    assert.equal(validForecastQuantity(q), false);
    assert.equal(projectProduction(unit, q).cogs, null);
  }
  assert.equal(validForecastQuantity(1000), true);
  assert.equal(scaleForecastValue(Infinity, 2), null);
});
