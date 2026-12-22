// PROJ-EDIT-01 pure tests: validation and comparison of project name/description.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeProjectDetails, sameProjectDetails, PROJECT_NAME_MAX } = require('../lib/project-details.ts');

test('trims name and stores an empty description as null', () => {
  assert.deepEqual(normalizeProjectDetails({ name: '  Panel SKÅDIS  ', description: '   ' }), { ok: true, value: { name: 'Panel SKÅDIS', description: null } });
  assert.deepEqual(normalizeProjectDetails({ name: 'Panel', description: ' Para taller ' }), { ok: true, value: { name: 'Panel', description: 'Para taller' } });
});

test('rejects an empty or too long name and a too long description', () => {
  assert.deepEqual(normalizeProjectDetails({ name: '   ', description: '' }), { ok: false, error: 'nameRequired' });
  assert.equal(normalizeProjectDetails({ name: 'x'.repeat(PROJECT_NAME_MAX), description: '' }).ok, true);
  assert.deepEqual(normalizeProjectDetails({ name: 'x'.repeat(PROJECT_NAME_MAX + 1), description: '' }), { ok: false, error: 'nameTooLong' });
  assert.deepEqual(normalizeProjectDetails({ name: 'ok', description: 'y'.repeat(1001) }), { ok: false, error: 'descriptionTooLong' });
  // Counted in characters, not UTF-16 units, matching char_length in Postgres.
  assert.equal(normalizeProjectDetails({ name: '🧩'.repeat(PROJECT_NAME_MAX), description: '' }).ok, true);
});

test('null and missing descriptions compare as equal; any text change is a change', () => {
  assert.equal(sameProjectDetails({ name: 'A', description: null }, { name: 'A', description: null }), true);
  assert.equal(sameProjectDetails({ name: 'A', description: null }, { name: 'A', description: 'x' }), false);
  assert.equal(sameProjectDetails({ name: 'A', description: 'x' }, { name: 'a', description: 'x' }), false);
});
