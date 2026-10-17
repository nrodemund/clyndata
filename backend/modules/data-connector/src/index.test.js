import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPositional } from './index.js';

test('named parameters become positional, casts and strings untouched', () => {
  const { sql, params } = toPositional(
    "SELECT v::text, ':no' AS s FROM m WHERE p = :pid AND t >= :from AND c = :pid",
    { pid: 7, from: '2026-01-01' },
    (i) => `$${i}`,
  );
  assert.equal(sql, "SELECT v::text, ':no' AS s FROM m WHERE p = $1 AND t >= $2 AND c = $3");
  assert.deepEqual(params, [7, '2026-01-01', 7]);
  assert.throws(() => toPositional('SELECT :x', {}, () => '?'), /not bound/);
});
