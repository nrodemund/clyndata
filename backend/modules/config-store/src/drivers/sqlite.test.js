import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSqliteDriver } from './sqlite.js';

test('stores versioned entries', async () => {
  const d = createSqliteDriver(':memory:');
  assert.equal(await d.version(), 0);
  assert.equal(await d.set('datasets', 'demo', { dialect: 'sqlite' }), 1);
  assert.deepEqual(await d.get('datasets', 'demo'), { dialect: 'sqlite' });
  await d.set('datasets', 'demo', { dialect: 'postgres' });
  assert.equal(await d.version(), 2);
  assert.deepEqual(await d.list('datasets'), [{ key: 'demo', value: { dialect: 'postgres' }, version: 2 }]);
  assert.deepEqual(await d.epochs(), { datasets: 2 });
  assert.equal(await d.bumpEpoch('data'), 1);
  assert.deepEqual(await d.epochs(), { datasets: 2, data: 1 });
  await d.close();
});
