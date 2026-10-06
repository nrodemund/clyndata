import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from './router.js';

test('matches params', () => {
  const r = createRouter();
  r.add({ method: 'GET', path: '/patients/:id/timeline', handler: async () => null });
  assert.deepEqual(r.match('GET', '/patients/42/timeline')?.params, { id: '42' });
  assert.equal(r.match('POST', '/patients/42/timeline'), null);
  assert.equal(r.match('GET', '/patients/42'), null);
});
