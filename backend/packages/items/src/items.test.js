import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveItem, checkAuthoring, bindValues, resolveTime, shapeRows, validateValue } from './index.js';

const STORE = {
  GenericVitalSignal: {
    id: 'GenericVitalSignal',
    abstract: true,
    datatype: 'irregular-time-series',
    contextType: 'patient',
    params: { conceptId: { type: 'integer', required: true } },
    read: { kind: 'sql', sql: 'SELECT ...', bind: { conceptId: '$params.conceptId' } },
    transforms: [{ lang: 'js', code: 'return data' }],
    display: { color: '#888', line: 'solid' },
  },
  BodyTemperature: {
    id: 'BodyTemperature',
    extends: 'GenericVitalSignal',
    params: { conceptId: { value: 3020891 } },
    transforms: [{ lang: 'js', code: 'return data.map(([t, v]) => [t, (v - 32) / 1.8])' }],
    display: { color: '#f59e0b', unit: '°C' },
  },
};

test('resolves inheritance: merge, chained transforms, params', async () => {
  const item = await resolveItem('BodyTemperature', (id) => STORE[id]);
  assert.deepEqual(item.lineage, ['GenericVitalSignal', 'BodyTemperature']);
  assert.equal(item.abstract, false);
  assert.deepEqual(item.display, { color: '#f59e0b', line: 'solid', unit: '°C' });
  assert.deepEqual(item.params.conceptId, { type: 'integer', required: true, value: 3020891 });
  assert.equal(item.transforms.length, 2);
  assert.equal(item.read.kind, 'sql');
});

test('admins may derive without code, not change code', async () => {
  const parent = await resolveItem('GenericVitalSignal', (id) => STORE[id]);
  assert.equal(checkAuthoring({ extends: 'GenericVitalSignal', params: { conceptId: { value: 1 } }, display: {} }, parent, 'admin'), null);
  assert.match(checkAuthoring({ extends: 'GenericVitalSignal', transforms: [] }, parent, 'admin'), /superadmins/);
  assert.match(checkAuthoring({ params: { conceptId: { type: 'string' } } }, parent, 'admin'), /value\/default/);
  assert.match(checkAuthoring({ read: {} }, null, 'admin'), /root items/);
  assert.equal(checkAuthoring({ read: {} }, null, 'superadmin'), null);
  assert.match(checkAuthoring({}, parent, 'editor'), /admins/);
});

test('binds context and params, resolves relative times', () => {
  const now = Date.parse('2026-10-17T12:00:00Z');
  assert.equal(resolveTime('-24h', now), '2026-10-16T12:00:00.000Z');
  const q = { now: Date.parse('2026-10-17T12:00:30Z'), quantumMs: 60000 };
  assert.equal(resolveTime('now', { ...q, round: 'ceil' }), '2026-10-17T12:01:00.000Z');
  assert.equal(resolveTime('-1h', q), '2026-10-17T11:00:00.000Z');
  assert.equal(resolveTime('2026-01-01T00:00:00Z', q), '2026-01-01T00:00:00Z');
  const { values } = bindValues(
    { patientid: '$context.patientid', conceptId: '$params.conceptId', from: '$context.timerange.from' },
    { context: { patientid: 7, timerange: { from: '2026-01-01T00:00:00Z', to: 'now' } }, itemParams: { conceptId: { value: 42 } } },
  );
  assert.deepEqual(values, { patientid: 7, conceptId: 42, from: '2026-01-01T00:00:00Z' });
  assert.throws(() => bindValues({}, { context: {}, itemParams: {}, requestParams: { x: 1 } }), /Unknown item parameter/);
});

test('shapes rows and validates datatypes', () => {
  const ts = shapeRows('irregular-time-series', [{ time: '2026-01-01T00:00:00Z', value: 1.5 }]);
  assert.deepEqual(ts, [['2026-01-01T00:00:00Z', 1.5]]);
  assert.equal(validateValue('irregular-time-series', ts), null);
  assert.match(validateValue('irregular-time-series', [1, 2]), /tuple|\[time, value\]/);
  assert.equal(validateValue('time-series', { start: 0, end: 10, values: [1, null] }), null);
});
