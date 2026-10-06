import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindParams } from './index.js';

const def = { params: { patientid: { required: true }, timerange: { default: { from: '-24h', to: 'now' } } } };

test('binds params with defaults', () => {
  assert.deepEqual(bindParams(def, { patientid: 1 }), { patientid: 1, timerange: { from: '-24h', to: 'now' } });
});

test('rejects missing and unknown params', () => {
  assert.throws(() => bindParams(def, {}), /Missing parameter "patientid"/);
  assert.throws(() => bindParams(def, { patientid: 1, sql: 'x' }), /Unknown parameter "sql"/);
});
