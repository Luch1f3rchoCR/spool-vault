// PROD-SAFE-01 pure tests: material check, split suggestion and alternatives.
// Planning never writes inventory; these helpers have no I/O.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { checkRoll, gramsByRoll, suggestSplit, similarAlternatives, sameFilament, usableRoll, filamentKey } = require('../lib/production-plan.ts');

const black = { brand: 'Bambu Lab', material: 'PLA', product_line: 'PLA Basic', color_name: 'Black', color_hex: '#000000' };
const roll = (id, available, extra = {}) => ({ id, ...black, available_weight_g: available, initial_weight_g: 1000, low_threshold_g: 200, status: available > 200 ? 'new' : 'low', ...extra });

test('acceptance: 180 g with 120 g + 1000 g of the same filament → 120 + 60, B keeps 940 g', () => {
  const a = roll('A', 120), b = roll('B', 1000);
  const split = suggestSplit(180, black, 'A', [a, b]);
  assert.deepEqual(split, { allocations: [{ roll_id: 'A', grams: 120 }, { roll_id: 'B', grams: 60 }], deficit: 0 });
  const checkA = checkRoll(a, 120), checkB = checkRoll(b, 60);
  assert.equal(checkA.state, 'exhausts'); assert.equal(checkA.share, 1); assert.equal(checkA.remaining, 0);
  assert.equal(checkB.state, 'ok'); assert.equal(checkB.share, 0.06); assert.equal(checkB.remaining, 940);
  assert.equal(checkB.remainingOfNominal, 0.94);
  assert.equal(checkRoll(a, 180).state, 'short'); assert.equal(checkRoll(a, 180).shortBy, 60);
});

test('states: ok, low (under threshold), exhausts exactly, short', () => {
  const b = roll('B', 1000);
  assert.equal(checkRoll(b, 100).state, 'ok');
  assert.equal(checkRoll(b, 850).state, 'low');
  assert.equal(checkRoll(b, 1000).state, 'exhausts', 'warn even when it is exactly enough');
  assert.equal(checkRoll(b, 1000.01).state, 'short');
});

test('suggestion never adds another color or profile, skips archived/empty and reports the deficit', () => {
  const rolls = [roll('A', 120), roll('grey', 1000, { color_name: 'Charcoal', color_hex: '#333333' }), roll('arch', 900, { status: 'archived' }), roll('empty', 0, { status: 'empty' }), roll('basic2', 30)];
  const split = suggestSplit(180, black, 'A', rolls);
  assert.deepEqual(split.allocations, [{ roll_id: 'A', grams: 120 }, { roll_id: 'basic2', grams: 30 }]);
  assert.equal(split.deficit, 30, 'exact filament is not enough: deficit stays visible');
});

test('prefers one roll that covers the rest; otherwise the largest first', () => {
  const rolls = [roll('A', 100), roll('C', 50), roll('D', 1000), roll('E', 70)];
  assert.deepEqual(suggestSplit(160, black, 'A', rolls).allocations, [{ roll_id: 'A', grams: 100 }, { roll_id: 'E', grams: 60 }]);
  assert.deepEqual(suggestSplit(300, black, 'A', [roll('A', 100), roll('C', 50), roll('E', 70)]).allocations,
    [{ roll_id: 'A', grams: 100 }, { roll_id: 'E', grams: 70 }, { roll_id: 'C', grams: 50 }]);
});

test('balance reserved by other requirements is never counted twice', () => {
  const rolls = [roll('A', 120), roll('B', 100)];
  const reserved = new Map([['B', 80]]);
  const split = suggestSplit(180, black, 'A', rolls, reserved);
  assert.deepEqual(split.allocations, [{ roll_id: 'A', grams: 120 }, { roll_id: 'B', grams: 20 }]);
  assert.equal(split.deficit, 40);
  assert.deepEqual([...gramsByRoll([{ roll_id: 'B', grams: 80 }, { roll_id: 'B', grams: 20.005 }, { roll_id: '', grams: 5 }])], [['B', 100.01]]);
});

test('alternatives: same material only, ordered by HEX distance, differences listed, exact filament excluded', () => {
  const rolls = [roll('A', 120), roll('grey', 500, { color_name: 'Charcoal', color_hex: '#333333' }), roll('white', 800, { color_name: 'White', color_hex: '#FFFFFF' }),
    roll('petg', 900, { material: 'PETG', color_name: 'Black' }), roll('elegoo', 700, { brand: 'Elegoo', product_line: null })];
  const list = similarAlternatives(black, rolls, ['A']);
  assert.deepEqual(list.map((item) => item.roll.id), ['elegoo', 'grey', 'white']);
  assert.deepEqual(list[0].differences, ['brand', 'line']);
  assert.deepEqual(list[1].differences, ['color', 'hex']);
});

test('identity normalization matches SIP-01a known filaments (case, spaces, HEX case)', () => {
  assert.equal(sameFilament(black, { ...black, brand: ' bambu  lab ', color_hex: '#000000'.toLowerCase() }), true);
  assert.equal(sameFilament(black, { ...black, product_line: null }), false);
  assert.equal(filamentKey({ ...black, product_line: null }), filamentKey({ ...black, product_line: '' }));
  assert.equal(usableRoll(roll('x', 0)), false);
});
