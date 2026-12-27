// CONS-CTX-01 (#103): individual use payload, validation, pending attempt and
// project fit by ID. Pure, no network.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const c = require('../lib/consumption.ts');

const roll = (over = {}) => ({ id: 'r1', status: 'open', available_weight_g: 120, initial_weight_g: 1000, filament_cost_amount: 12000, currency: 'CRC',
  brand: 'Bambu Lab', material: 'PLA', product_line: 'PLA Basic', color_name: 'Black', color_hex: '#000000', ...over });
const draft = (over = {}) => ({ grams: '25', date: '2026-12-27', purpose: 'test', description: '', notes: '', ...over });
const label = purpose => ({ test: 'Uso individual · Prueba o calibración', free: 'Uso individual · Uso libre', waste: 'Uso individual · Desperdicio identificado', other: 'Uso individual · Otro uso' })[purpose];
const build = (r, d) => c.buildConsumptionPayload(r, d, label, '2026-12-27');

test('individual use: explicit operation description, historical cost, never a project name', () => {
  const result = build(roll(), draft({ description: '  torre   de temperatura ', notes: ' PLA nuevo ' }));
  assert.equal(result.ok, true);
  assert.deepEqual(result.payload, { p_roll_id: 'r1', p_project_id: null, p_project_name: 'Uso individual · Prueba o calibración · torre de temperatura', p_grams_used: 25, p_consumed_at: '2026-12-27', p_notes: 'PLA nuevo' });
  assert.deepEqual(result.preview, { before: 120, after: 95, cost: 300 });
  assert.equal(build(roll({ filament_cost_amount: null }), draft()).preview.cost, null, 'no invented cost');
});

test('validation never clamps: above balance, zero, precision, future date, archived', () => {
  assert.equal(build(roll(), draft({ grams: '120' })).ok, true, 'the whole balance is allowed');
  assert.equal(build(roll(), draft({ grams: '120.01' })).error, 'aboveBalance');
  assert.equal(build(roll(), draft({ grams: '' })).error, 'gramsRequired');
  assert.equal(build(roll(), draft({ grams: '0' })).error, 'gramsInvalid');
  assert.equal(build(roll(), draft({ grams: '-3' })).error, 'gramsInvalid');
  assert.equal(build(roll(), draft({ grams: '1.234' })).error, 'gramsPrecision');
  assert.equal(build(roll(), draft({ grams: '12,5' })).payload.p_grams_used, 12.5, 'decimal comma');
  assert.equal(build(roll(), draft({ date: '2026-12-28' })).error, 'dateFuture');
  assert.equal(build(roll(), draft({ date: 'ayer' })).error, 'dateInvalid');
  assert.equal(build(roll(), draft({ purpose: '' })).error, 'purposeRequired');
  assert.equal(build(roll(), draft({ purpose: 'other' })).error, 'descriptionRequired');
  assert.equal(build(roll(), draft({ description: 'x'.repeat(121) })).error, 'descriptionTooLong');
  assert.equal(build(roll(), draft({ notes: 'x'.repeat(301) })).error, 'notesTooLong');
  assert.equal(build(roll({ status: 'archived' }), draft()).error, 'archived');
});

test('pending attempt: parsed strictly and compared field by field', () => {
  const payload = build(roll(), draft()).payload;
  const pending = { id: 'req-1', payload, before: 120, startedAt: '2026-12-27T10:00:00Z' };
  assert.deepEqual(c.parsePendingConsumption(JSON.stringify(pending)), pending);
  assert.equal(c.parsePendingConsumption('{"id":1}'), null);
  assert.equal(c.parsePendingConsumption('nope'), null);
  assert.equal(c.pendingConsumptionKey('u1'), 'proper-consumption-pending:u1');
  assert.equal(c.sameConsumption(payload, { ...payload }), true);
  assert.equal(c.sameConsumption(payload, { ...payload, p_grams_used: 26 }), false, 'an edited usage is another operation');
});

test('project consumption without a print: linked by ID, no purpose needed, same validation', () => {
  const project = { id: 'p1', name: 'Panel SKÅDIS' };
  const result = c.buildConsumptionPayload(roll(), draft({ purpose: '', grams: '12.5', notes: ' purga ' }), label, '2026-12-27', project);
  assert.equal(result.ok, true);
  assert.deepEqual(result.payload, { p_roll_id: 'r1', p_project_id: 'p1', p_project_name: 'Panel SKÅDIS', p_grams_used: 12.5, p_consumed_at: '2026-12-27', p_notes: 'purga' });
  assert.equal(c.buildConsumptionPayload(roll(), draft({ grams: '121' }), label, '2026-12-27', project).error, 'aboveBalance');
  assert.equal(c.buildConsumptionPayload(roll({ status: 'archived' }), draft(), label, '2026-12-27', project).error, 'archived');
  assert.deepEqual(c.consumptionValues(result.payload), { roll_id: 'r1', project_id: 'p1', project_name: 'Panel SKÅDIS', grams_used: 12.5, consumed_at: '2026-12-27', notes: 'purga' });
  const legacy = { id: 'req-0', payload: { p_roll_id: 'r1', p_project_name: 'x', p_grams_used: 1, p_consumed_at: '2026-12-27', p_notes: null }, before: 120, startedAt: 'x' };
  assert.equal(c.parsePendingConsumption(JSON.stringify(legacy)).payload.p_project_id, null, 'an older pending attempt is individual use');
});

test('project fit by ID: exact filament, then same material, else none; homonyms independent', () => {
  const line = (id, project_id, over = {}) => ({ id, project_id, position: 0, preferred_roll_id: null, brand: 'Bambu Lab', material: 'PLA', product_line: 'PLA Basic', color_name: 'Black', color_hex: '#000000', ...over });
  const requirements = [
    line('a1', 'p1', { position: 1, color_name: 'Jade White', color_hex: '#FFFFFF' }), line('a2', 'p1', { position: 2, color_name: ' black ' }),
    line('b1', 'p2', { color_name: 'Rojo', color_hex: '#FF0000' }),
    line('c1', 'p3', { material: 'PETG' })
  ];
  assert.deepEqual(c.projectFit(roll(), 'p1', requirements), { kind: 'exact', requirementId: 'a2' });
  assert.deepEqual(c.projectFit(roll(), 'p2', requirements), { kind: 'material', requirementId: 'b1' });
  assert.deepEqual(c.projectFit(roll(), 'p3', requirements), { kind: 'none' });
  assert.deepEqual(c.projectFit(roll(), 'missing', requirements), { kind: 'none' });
  const hinted = c.withRollHint(requirements, { projectId: 'p1', rollId: 'r1', requirementId: 'a2' });
  assert.equal(hinted.find(item => item.id === 'a2').preferred_roll_id, 'r1');
  assert.equal(hinted.filter(item => item.preferred_roll_id).length, 1, 'only the matched line prefers the roll');
  assert.equal(requirements[1].preferred_roll_id, null, 'the stored recipe is not changed');
});
