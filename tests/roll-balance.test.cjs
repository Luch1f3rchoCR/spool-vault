// INV-REC-01a (#101): pure balance and movement rules. No network or storage.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {buildBalancePayload, draftGrams, previewBalance, remainingValue, rollShortCode, parsePendingBalance, samePayload, pendingBalanceKey, isBalanceConflict} = require('../lib/roll-balance.ts');
const {buildRollMovements, movementTotals, productionRunIdFromNotes} = require('../lib/roll-movements.ts');

const roll = {id:'1b2c3d4e-0000-4000-8000-000000000001', status:'low', initial_weight_g:1000, available_weight_g:36, filament_cost_amount:12000, currency:'CRC'};
const draft = (over={}) => ({mode:'net', net:'', gross:'', tare:'', spoolTypeId:'', confidence:'unknown', source:'', reason:'exhausted', notes:'', ...over});
const label = reason => ({count:'Recuento físico', exhausted:'Rollo agotado', scale_check:'Pesaje de control', correction:'Corrección de carga', other:'Otro'})[reason];

test('36 → 0 g is a manual adjustment with a signed difference, not a consumption', () => {
  const result = buildBalancePayload(roll, draft({net:'0'}), label);
  assert.equal(result.ok, true);
  assert.deepEqual(result.payload, {
    p_roll_id: roll.id, p_measurement_kind: 'manual', p_gross_weight_g: null, p_tare_weight_g: null,
    p_available_weight_g: 0, p_spool_type_id: null, p_tare_confidence: 'unknown',
    p_weight_source: 'Ajuste manual', p_notes: 'Rollo agotado'
  });
  assert.equal(result.preview.delta, -36);
  assert.equal(result.preview.valueBefore, 432);
  assert.equal(result.preview.valueAfter, 0);
});

test('upward 80 → 110 g keeps notes and the historical currency', () => {
  const result = buildBalancePayload({...roll, available_weight_g:80}, draft({net:'110', reason:'count', notes:'  recontado  '}), label);
  assert.equal(result.ok, true);
  assert.equal(result.preview.delta, 30);
  assert.equal(result.preview.currency, 'CRC');
  assert.equal(result.payload.p_notes, 'Recuento físico · recontado');
});

test('never clamps: empty, invalid, negative, above nominal, unchanged and archived are errors', () => {
  const error = (over, base=roll) => { const r = buildBalancePayload(base, draft(over), label); return r.ok ? 'ok' : r.error; };
  assert.equal(error({net:''}), 'required');
  assert.equal(error({net:'abc'}), 'invalid');
  assert.equal(error({net:'-1'}), 'negative');
  assert.equal(error({net:'1000.01'}), 'aboveNominal');
  assert.equal(error({net:'1000'}), 'ok');
  assert.equal(error({net:'36'}), 'unchanged');
  assert.equal(error({net:'5', reason:''}), 'reasonRequired');
  assert.equal(error({net:'5', notes:'x'.repeat(301)}), 'notesTooLong');
  assert.equal(error({net:'5'}, {...roll, status:'archived'}), 'archived');
  assert.equal(error({net:'12,5'}), 'ok');
});

test('scale: 240 g TOTAL is gross, the net is gross − tare; a tare above it is rejected', () => {
  const scale = over => draft({mode:'scale', reason:'scale_check', ...over});
  assert.deepEqual(draftGrams(roll, scale({gross:'240', tare:'200'})), {ok:true, grams:40, gross:240, tare:200});
  const below = buildBalancePayload(roll, scale({gross:'240', tare:'254'}), label);
  assert.deepEqual(below, {ok:false, error:'belowTare'});
  assert.equal(buildBalancePayload(roll, scale({gross:'240', tare:''}), label).error, 'tareRequired');
  const ok = buildBalancePayload(roll, scale({gross:'290', tare:'254', spoolTypeId:'type-1', confidence:'estimated', source:'Bambu Lab'}), label);
  assert.equal(ok.ok, true);
  assert.equal(ok.payload.p_measurement_kind, 'scale');
  assert.equal(ok.payload.p_available_weight_g, 36);
  assert.equal(ok.payload.p_spool_type_id, 'type-1');
  assert.equal(ok.payload.p_tare_confidence, 'estimated');
  // Confirming the same balance with the scale is a valid verified reading.
  assert.equal(ok.preview.delta, 0);
  assert.equal(buildBalancePayload(roll, scale({gross:'1300', tare:'254'}), label).error, 'aboveNominal');
});

test('values without a recorded cost stay unknown, never zero', () => {
  assert.equal(remainingValue({initial_weight_g:1000, filament_cost_amount:null}, 500), null);
  assert.equal(previewBalance({...roll, filament_cost_amount:null}, 10).valueAfter, null);
  assert.equal(rollShortCode(roll.id), '1B2C3D');
});

test('pending attempts parse defensively and compare by exact payload', () => {
  const payload = buildBalancePayload(roll, draft({net:'0'}), label).payload;
  const pending = {id:'req-1', payload, before:36, startedAt:'2026-12-27T10:00:00Z'};
  assert.deepEqual(parsePendingBalance(JSON.stringify(pending)), pending);
  assert.equal(parsePendingBalance('{"id":1}'), null);
  assert.equal(parsePendingBalance('not json'), null);
  assert.equal(samePayload(payload, {...payload}), true);
  assert.equal(samePayload(payload, {...payload, p_available_weight_g:1}), false);
  assert.equal(pendingBalanceKey('user-a'), 'proper-roll-balance-pending:user-a');
});

test('only the v2 expected-balance refusal is a conflict; other rejections are not', () => {
  assert.equal(isBalanceConflict({code:'P0001', hint:'expected_balance_conflict', message:'El saldo del rollo cambió mientras lo ajustabas'}), true);
  assert.equal(isBalanceConflict({code:'P0001', message:'El peso disponible debe estar entre cero y el peso inicial'}), false);
  assert.equal(isBalanceConflict({code:'22023', hint:'expected_balance_conflict'}), false);
  assert.equal(isBalanceConflict(null), false);
});

test('movements: production logs count once, adjustments are not consumptions', () => {
  const run = {id:'aaaaaaaa-0000-4000-8000-000000000001', project_id:'project-1', project_name:'SKÅDIS holder'};
  const logs = [
    {id:'l1', roll_id:'r1', project_name:'Nombre viejo', grams_used:120, consumed_at:'2026-12-20', notes:`production-run:${run.id}`, cost_amount:1200, currency:'CRC'},
    {id:'l2', roll_id:'r1', project_name:'Calibración', grams_used:15, consumed_at:'2026-12-21', notes:'prueba', cost_amount:150, currency:'CRC'},
    {id:'l3', roll_id:'r2', project_name:'Otro rollo', grams_used:5, consumed_at:'2026-12-21', notes:null, cost_amount:5, currency:'USD'}
  ];
  const weighings = [{id:'w1', roll_id:'r1', measurement_kind:'manual', gross_weight_g:null, tare_weight_g:null, available_weight_g:0, tare_confidence:'unknown', notes:'Rollo agotado', measured_at:'2026-12-21T18:00:00Z'}];
  const items = buildRollMovements(['r1'], logs, weighings, [run]);
  assert.deepEqual(items.map(item => item.kind), ['adjustment', 'consumption', 'production']);
  const production = items.find(item => item.kind === 'production');
  assert.equal(production.projectId, 'project-1');
  assert.equal(production.projectName, 'SKÅDIS holder');
  assert.equal(production.notes, null);
  assert.deepEqual(movementTotals(items), {productionGrams:120, projectGrams:0, individualGrams:15, measurements:1, costByCurrency:{CRC:1350}});
  // #103: a log linked by project_id without a print is project consumption, apart from production and individual use.
  const linked = buildRollMovements(['r1'], [...logs, {id:'l4', roll_id:'r1', project_id:'project-1', project_name:'SKÅDIS holder', grams_used:12.5, consumed_at:'2026-12-22', notes:'Purga', cost_amount:125, currency:'CRC'}], [], [run]);
  const extra = linked.find(item => item.id === 'log:l4');
  assert.equal(extra.kind, 'project');
  assert.equal(extra.projectId, 'project-1');
  assert.deepEqual(movementTotals(linked), {productionGrams:120, projectGrams:12.5, individualGrams:15, measurements:0, costByCurrency:{CRC:1475}});
  // Both rolls: currencies are kept apart.
  assert.deepEqual(movementTotals(buildRollMovements(['r1','r2'], logs, [], [run])).costByCurrency, {CRC:1350, USD:5});
  // A production note whose run is not loaded stays production, without a guessed project.
  const orphan = buildRollMovements(['r1'], [logs[0]], [], []);
  assert.equal(orphan[0].kind, 'production');
  assert.equal(orphan[0].projectId, null);
  assert.equal(productionRunIdFromNotes('production-run: nope'), null);
});
