import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFilters, completionOrder } from './index.js';

test('declarative filters drop implausible values', () => {
  const ts = [['t1', 36.5], ['t2', 80], ['t3', null]];
  assert.deepEqual(applyFilters('irregular-time-series', ts, [{ min: 25, max: 45 }]), [['t1', 36.5], ['t3', null]]);
  assert.deepEqual(applyFilters('time-series', { values: [1, 99] }, [{ max: 10 }]).values, [1, null]);
});

test('results stream in completion order', async () => {
  const slow = new Promise((ok) => setTimeout(() => ok('slow'), 30));
  const out = [];
  for await (const v of completionOrder([slow, Promise.resolve('cached')])) out.push(v);
  assert.deepEqual(out, ['cached', 'slow']);
});
