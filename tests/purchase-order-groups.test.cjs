// SIP-01a pure tests: multi-unit expansion, stable IDs, cent-exact splits and
// derived known filaments. No account, network or persistence.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  MAX_ORDER_LINES, resizeUnitIds, unitCount, expandGroups, splitAmount, lineSubtotal,
  expandManualDraft, buildKnownFilaments, searchKnownFilaments, applyKnownFilament, knownFilamentKey,
  classifyOrderFailure, canonicalPayload
} = require('../lib/purchase-order-groups.ts');

let sequence = 0;
const makeId = () => `id-${++sequence}`;
const group = (overrides = {}) => ({
  line_id: 'g1', brand: 'Bambu Lab', material: 'PLA', product_line: 'PLA Basic', color_name: 'Black', color_hex: '#000000',
  quantity_g: 1000, total_price: 11500, package_type: 'refill', spool_cost: 0, location: '', quantity: 1, unit_line_ids: ['g1'], ...overrides
});

test('quantity 2 expands into two independent rolls with the legacy wire shape', () => {
  const rolls = expandGroups([group({ quantity: 2, unit_line_ids: ['g1', 'g1-b'] })]);
  assert.equal(rolls.length, 2);
  assert.deepEqual(rolls.map((roll) => roll.line_id), ['g1', 'g1-b']);
  for (const roll of rolls) {
    assert.deepEqual(Object.keys(roll), ['line_id', 'brand', 'material', 'product_line', 'color_name', 'color_hex', 'quantity_g', 'total_price', 'package_type', 'spool_cost', 'location']);
    assert.equal(roll.total_price, 11500, 'price stays per physical roll');
    assert.equal(roll.quantity_g, 1000, 'grams stay per physical roll');
  }
});

test('quantity 1 keeps the exact pre-SIP payload (single purchases remain compatible)', () => {
  const [roll] = expandGroups([group()]);
  assert.deepEqual(roll, { line_id: 'g1', brand: 'Bambu Lab', material: 'PLA', product_line: 'PLA Basic', color_name: 'Black', color_hex: '#000000', quantity_g: 1000, total_price: 11500, package_type: 'refill', spool_cost: 0, location: '' });
});

test('several filaments with different quantities keep order and count', () => {
  const rolls = expandGroups([
    group({ unit_line_ids: ['a1', 'a2'], quantity: 2 }),
    group({ line_id: 'b1', color_name: 'Sakura Pink', color_hex: '#F2A7C3', unit_line_ids: ['b1', 'b2', 'b3'], quantity: 3, total_price: 12000 })
  ]);
  assert.deepEqual(rolls.map((roll) => `${roll.line_id}:${roll.color_name}:${roll.total_price}`), ['a1:Black:11500', 'a2:Black:11500', 'b1:Sakura Pink:12000', 'b2:Sakura Pink:12000', 'b3:Sakura Pink:12000']);
  assert.equal(unitCount([{ unit_line_ids: ['a1', 'a2'] }, { unit_line_ids: ['b1', 'b2', 'b3'] }]), 5);
});

test('resizing quantity keeps existing IDs so retries stay byte-identical', () => {
  const three = resizeUnitIds(['g1'], 3, makeId);
  assert.equal(three[0], 'g1');
  assert.equal(new Set(three).size, 3);
  const two = resizeUnitIds(three, 2, makeId);
  assert.deepEqual(two, three.slice(0, 2));
  assert.deepEqual(resizeUnitIds(two, 2, makeId), two, 'same quantity never regenerates IDs');
  assert.deepEqual(resizeUnitIds(two, 0, makeId), ['g1'], 'quantity is at least one roll');
  assert.equal(resizeUnitIds(['g1'], MAX_ORDER_LINES, makeId).length, 100);
});

test('cent-exact splits never go negative and always reconcile', () => {
  assert.deepEqual(splitAmount(100, 3), [33.34, 33.33, 33.33]);
  assert.deepEqual(splitAmount(0.01, 3), [0.01, 0, 0]);
  assert.deepEqual(splitAmount(0, 2), [0, 0]);
  for (const [total, parts] of [[0.6, 100], [3000, 7], [25001, 2], [0.05, 3], [999999.99, 97]]) {
    const split = splitAmount(total, parts);
    assert.equal(split.length, parts);
    assert.ok(split.every((value) => value >= 0), `${total}/${parts} has a negative part`);
    assert.equal(Math.round(split.reduce((sum, value) => sum + value * 100, 0)), Math.round(total * 100));
    assert.ok(Math.max(...split) - Math.min(...split) <= 0.0100001);
  }
  assert.ok(Number.isNaN(splitAmount(-1, 2)[0]), 'negative totals are not silently accepted');
});

test('line subtotal is unit price × quantity in exact cents', () => {
  assert.equal(lineSubtotal({ total_price: 11500, unit_line_ids: ['a', 'b'] }), 23000);
  assert.equal(lineSubtotal({ total_price: 19.99, unit_line_ids: ['a', 'b', 'c'] }), 59.97);
  assert.equal(lineSubtotal({ total_price: '', unit_line_ids: ['a'] }), 0);
});

test('manual allocation per visible line is split across its rolls; existing purchases untouched', () => {
  const groups = [group({ unit_line_ids: ['g1', 'g2', 'g3'], quantity: 3 })];
  const units = expandManualDraft({ g1: { shipping: '1000', other: '' }, 'old-purchase': { shipping: '500', other: '1' } }, groups);
  assert.deepEqual(units.g1, { shipping: '333.34', other: '' });
  assert.deepEqual(units.g2, { shipping: '333.33', other: '' });
  assert.deepEqual(units.g3, { shipping: '333.33', other: '' });
  assert.deepEqual(units['old-purchase'], { shipping: '500', other: '1' });
});

test('known filaments: recover identity + HEX, latest purchase as reference only', () => {
  const purchases = [
    { roll_id: 'r1', supplier_name: 'Shop A', purchased_at: '2026-09-01', package_type: 'refill', total_price: 11000, currency: 'CRC', quantity_g: 1000, brand: 'Bambu Lab ', material: 'PLA', product_line: 'PLA  Basic', color_name: 'sakura pink', color_hex: '#f2a7c3' },
    { roll_id: 'r2', supplier_name: 'Shop B', purchased_at: '2026-11-01', package_type: 'refill', total_price: 11500, currency: 'CRC', quantity_g: 1000, brand: 'Bambu Lab', material: 'PLA', product_line: 'PLA Basic', color_name: 'Sakura Pink', color_hex: '#F2A7C3' },
    { roll_id: 'r3', supplier_name: 'Shop B', purchased_at: '2026-11-02', package_type: 'refill', total_price: 11500, currency: 'CRC', quantity_g: 1000, brand: 'Bambu Lab', material: 'PLA', product_line: 'PLA Basic', color_name: 'Sakura Pink', color_hex: '#E895B5' }
  ];
  const rolls = [{ id: 'r9', initial_weight_g: 750, brand: 'Elegoo', material: 'PETG', product_line: null, color_name: 'Clear', color_hex: '#FFFFFF' }];
  const known = buildKnownFilaments(rolls, purchases);
  assert.equal(known.length, 3, 'same names + different HEX stay separate; roll without purchase included');
  const pink = known.find((item) => item.color_hex === '#F2A7C3');
  assert.equal(pink.last_purchase.supplier_name, 'Shop B');
  assert.equal(pink.last_purchase.purchased_at, '2026-11-01');
  assert.equal(known.find((item) => item.brand === 'Elegoo').last_purchase, null);
  assert.equal(knownFilamentKey(purchases[0]), knownFilamentKey(purchases[1]));
  assert.deepEqual(searchKnownFilaments(known, 'sakura bambu').map((item) => item.color_hex).sort(), ['#E895B5', '#F2A7C3']);
  assert.deepEqual(searchKnownFilaments(known, 'petg').map((item) => item.brand), ['Elegoo']);
  assert.equal(searchKnownFilaments(known, 'nylon').length, 0);

  const draft = { ...group({ total_price: '', spool_cost: 0, location: 'Gaveta 2', package_type: 'spooled' }) };
  const applied = applyKnownFilament(draft, pink);
  assert.equal(applied.color_name, 'Sakura Pink', 'latest spelling wins');
  assert.equal(applied.color_hex, '#F2A7C3');
  assert.equal(applied.total_price, '', 'historical price is never copied as the new cost');
  assert.equal(applied.location, 'Gaveta 2');
  assert.equal(applied.package_type, 'spooled');
  assert.deepEqual(applied.unit_line_ids, draft.unit_line_ids);
});

test('a filament recorded without a commercial line keeps it empty and still matches its roll', () => {
  const roll = { id: 'r1', brand: 'Elegoo', material: 'PETG', product_line: null, color_name: 'Teal', color_hex: '#1a8a8a', initial_weight_g: 1000 };
  const [known] = buildKnownFilaments([roll], []);
  assert.equal(known.product_line, '');
  assert.equal(known.last_purchase, null, 'a roll alone gives no price reference');
  const applied = applyKnownFilament(group({ total_price: '', product_line: 'PLA Basic', quantity_g: 250 }), known);
  assert.equal(applied.product_line, '', 'no invented "Genérico" line');
  assert.equal(applied.quantity_g, 1000, 'nominal weight recovered');
  assert.equal(applied.total_price, '');
  assert.equal(knownFilamentKey(applied), known.key, 'the applied line is recognised as the same known filament');
  // "Comprar de nuevo" seeds the roll as recorded (lowercase HEX, null line): same identity.
  assert.equal(knownFilamentKey({ ...roll, product_line: '' }), known.key);
});

test('only server validation errors are definite rejections; everything else keeps the original attempt', () => {
  assert.equal(classifyOrderFailure({ code: 'P0001', message: 'Revisa peso, precio y costo de spool' }, 400), 'rejected');
  assert.equal(classifyOrderFailure({ code: '22023', message: 'Orden no valida' }, 400), 'rejected');
  assert.equal(classifyOrderFailure({ code: '23505', message: 'duplicate key' }, 409), 'rejected');
  // Replay found the operation stored with another payload: it WAS committed.
  assert.equal(classifyOrderFailure({ code: '22023', message: 'La operacion ya existe con datos diferentes' }, 400), 'uncertain');
  for (const [error, status] of [
    [{ code: '', message: 'TypeError: Failed to fetch' }, 0],
    [{ message: 'Simulated lost response' }, 503],
    [{ code: 'P0001', message: 'x' }, 500],
    [{ code: '42501', message: 'Sesion requerida' }, 401],
    [{ code: 'PGRST301', message: 'JWT expired' }, 401],
    [{ code: '57014', message: 'canceling statement due to statement timeout' }, 400],
    [null, 200], [undefined, undefined]
  ]) assert.equal(classifyOrderFailure(error, status), 'uncertain', JSON.stringify(error));
});

test('stored attempt comparison ignores key order but not values', () => {
  assert.equal(canonicalPayload({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: '' } }), canonicalPayload({ a: { c: '', d: [1, { x: 1, y: 2 }] }, b: 1 }));
  assert.notEqual(canonicalPayload({ new_rolls: [{ total_price: 11500 }] }), canonicalPayload({ new_rolls: [{ total_price: 11700 }] }));
  assert.notEqual(canonicalPayload({ new_rolls: [{ line_id: 'a' }, { line_id: 'b' }] }), canonicalPayload({ new_rolls: [{ line_id: 'b' }, { line_id: 'a' }] }));
});
