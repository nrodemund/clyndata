import { test } from 'node:test';
import assert from 'node:assert/strict';
import { narrow } from './context-types.js';

const id = (t) => t;
const grant = { type: 'patient', keys: { dataSource: 'icu', patientid: '7' } };

test('narrowing keeps granted keys and allowed narrowing, drops the rest', () => {
  const ctx = narrow(grant, { patientid: 7, timerange: { from: '2026-01-01', to: '2026-01-02' }, caseid: 99 }, id);
  assert.deepEqual(ctx, { dataSource: 'icu', patientid: '7', timerange: { from: '2026-01-01', to: '2026-01-02' } });
});

test('expanding is rejected', () => {
  assert.throws(() => narrow(grant, { patientid: 8 }, id), /differs/);
  assert.throws(() => narrow(grant, { dataSource: 'research' }, id), /differs/);
  const bounded = { ...grant, bounds: { timerange: { from: '2026-01-01', to: '2026-02-01' } } };
  assert.throws(() => narrow(bounded, { timerange: { from: '2025-12-01', to: '2026-01-15' } }, id), /exceeds/);
  assert.ok(narrow(bounded, { timerange: { from: '2026-01-05', to: '2026-01-15' } }, id));
});
