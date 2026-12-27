// INV-REPL-01 (#102): replenishment by exact profile. Pure, no network.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {groupReplenishment, linkedProjects, profileKey} = require('../lib/replenishment.ts');
const {knownFilamentKey} = require('../lib/purchase-order-groups.ts');

const roll = (id, grams, over={}) => ({id, brand:'Bambu Lab', material:'PLA', product_line:'PLA Basic', color_name:'Black', color_hex:'#000000',
  initial_weight_g:1000, available_weight_g:grams, low_threshold_g:150, status: grams <= 0 ? 'empty' : grams <= 150 ? 'low' : 'open', ...over});
const isLow = r => r.available_weight_g <= Number(r.low_threshold_g) || r.available_weight_g / r.initial_weight_g <= 0.2;

test('profile key is exactly the purchase composer identity', () => {
  const a = roll('a', 10, {color_name:'  Black ', color_hex:'#00000a'});
  assert.equal(profileKey(a), knownFilamentKey({...a, product_line:a.product_line}));
  assert.equal(profileKey({...a, product_line:null}), knownFilamentKey({...a, product_line:''}));
});

test('two low rolls + one new of the same profile: one backed card, no purchase', () => {
  const groups = groupReplenishment([roll('a', 36), roll('b', 98), roll('c', 1000)], isLow);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].need, 'backed');
  assert.equal(groups[0].totalGrams, 1134);
  assert.equal(groups[0].rolls.length, 3);
  assert.equal(groups[0].lowCount, 2);
  assert.equal(groups[0].thresholdGrams, 150, 'thresholds are not added');
});

test('all low → one "low" card; nothing left → "empty"; archived ignored', () => {
  assert.equal(groupReplenishment([roll('a', 36), roll('b', 98)], isLow)[0].need, 'low');
  const empty = groupReplenishment([roll('a', 0), roll('z', 900, {status:'archived'})], isLow);
  assert.equal(empty.length, 1);
  assert.equal(empty[0].need, 'empty');
  assert.equal(empty[0].rolls.length, 1, 'archived rolls never count');
  assert.equal(groupReplenishment([roll('z', 10, {status:'archived'})], isLow).length, 0);
});

test('profiles stay apart: other black PLA, other line, other HEX, incomplete identity', () => {
  const groups = groupReplenishment([
    roll('a', 36), roll('b', 1000, {color_hex:'#101010'}), roll('c', 1000, {product_line:'PLA Matte'}),
    roll('d', 1000, {brand:'Polymaker'}), roll('e', 20, {product_line:null})
  ], isLow);
  assert.deepEqual(groups.map(g => [g.rolls.map(r => r.id).join(), g.need]), [['e','low'], ['a','low']]);
});

test('heterogeneous rolls: the largest threshold applies, healthy profiles are omitted', () => {
  const groups = groupReplenishment([roll('a', 100, {initial_weight_g:250, low_threshold_g:50}), roll('b', 180, {low_threshold_g:200})], isLow);
  assert.equal(groups[0].thresholdGrams, 200);
  assert.equal(groups[0].totalGrams, 280);
  assert.equal(groups[0].need, 'backed');
  assert.equal(groupReplenishment([roll('a', 900), roll('b', 1000)], isLow).length, 0);
});

test('linked projects by ID: recipe vs real production, homonyms kept apart, no name guessing', () => {
  const key = profileKey(roll('a', 1));
  const projects = [{id:'p1', name:'Holder'}, {id:'p2', name:'Holder'}, {id:'p3', name:'Panel', is_archived:true}];
  const requirements = [
    {id:'q1', project_id:'p1', preferred_roll_id:null, brand:'Bambu Lab', material:'PLA', product_line:'PLA Basic', color_name:'black', color_hex:'#000000', planned_grams:12},
    {id:'q2', project_id:'p1', preferred_roll_id:null, brand:'Bambu Lab', material:'PLA', product_line:'PLA Basic', color_name:'Black', color_hex:'#000000', planned_grams:8},
    {id:'q3', project_id:'p2', preferred_roll_id:'b', brand:'Otra', material:'PETG', product_line:null, color_name:'Rojo', color_hex:'#FF0000', planned_grams:30},
    {id:'q4', project_id:'p3', preferred_roll_id:null, brand:'Bambu Lab', material:'PLA', product_line:'PLA Basic', color_name:'Black', color_hex:'#111111', planned_grams:99}
  ];
  const runs = [{id:'r1', project_id:'p1', project_name:'Holder viejo', produced_at:'2026-12-20'}, {id:'r2', project_id:'p3', project_name:'Panel', produced_at:'2026-12-26'}, {id:'r3', project_id:null, project_name:'Suelto', produced_at:'2026-12-27'}];
  const runFilaments = [{id:'f1', run_id:'r1', roll_id:'a', grams_used:60}, {id:'f2', run_id:'r1', roll_id:'b', grams_used:20}, {id:'f3', run_id:'r2', roll_id:'a', grams_used:120}, {id:'f4', run_id:'r3', roll_id:'a', grams_used:5}];
  const result = linkedProjects(key, ['a', 'b'], projects, requirements, runs, runFilaments);
  assert.deepEqual(result.map(p => [p.projectId, p.name, p.plannedGramsPerUnit, p.recipeLines, p.usedGrams, p.runs]), [
    ['p3', 'Panel', 0, 0, 120, 1],
    ['p1', 'Holder', 20, 2, 80, 1],
    ['p2', 'Holder', 30, 1, 0, 0]
  ]);
  assert.equal(result[0].archived, true);
  // #103: only logs linked by project_id count, as "without a print"; production
  // logs and free-text names never add on top of runs.
  const logs = [
    {roll_id:'a', project_id:'p2', project_name:'Holder', grams_used:12.5, consumed_at:'2026-12-27'},
    {roll_id:'a', project_id:null, project_name:'Holder', grams_used:60, consumed_at:'2026-12-20', notes:'production-run:r1'},
    {roll_id:'a', project_name:'Panel', grams_used:7, consumed_at:'2026-12-25'},
    {roll_id:'z', project_id:'p1', project_name:'Holder', grams_used:9, consumed_at:'2026-12-27'}
  ];
  const withLogs = linkedProjects(key, ['a', 'b'], projects, requirements, runs, runFilaments, logs);
  assert.deepEqual(withLogs.map(p => [p.projectId, p.usedGrams, p.extraGrams]), [['p2', 0, 12.5], ['p3', 120, 0], ['p1', 80, 0]]);
});
