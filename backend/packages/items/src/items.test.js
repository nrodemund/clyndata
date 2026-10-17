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
  // Admin edits display of an item whose code (by a superadmin) stays unchanged.
  const prev = { extends: 'GenericVitalSignal', transforms: [{ lang: 'js', code: 'x' }], display: { color: 'red' } };
  assert.equal(checkAuthoring({ ...prev, display: { color: 'blue' } }, parent, 'admin', prev), null);
  assert.match(checkAuthoring({ ...prev, transforms: [] }, parent, 'admin', prev), /superadmins/);
  assert.match(checkAuthoring({ display: {} }, parent, 'admin', prev), /transforms/); // removing code is a code change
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
  assert.deepEqual(values, { patientid: 7, conceptId: 42, from: '2026-01-01T00:00:00.000Z' });
  assert.throws(() => bindValues({}, { context: {}, itemParams: {}, requestParams: { x: 1 } }), /Unknown item parameter/);
});

test('shapes rows and validates datatypes', () => {
  const ts = shapeRows('irregular-time-series', [{ time: '2026-01-01T00:00:00Z', value: 1.5 }]);
  assert.deepEqual(ts, [['2026-01-01T00:00:00Z', 1.5]]);
  assert.equal(validateValue('irregular-time-series', ts), null);
  assert.match(validateValue('irregular-time-series', [1, 2]), /tuple|\[time, value\]/);
  assert.equal(validateValue('time-series', { start: 0, end: 10, values: [1, null] }), null);
});

test('time keys are tracked and normalized to UTC ISO', () => {
  const { values, timeKeys } = bindValues(
    { pid: '$context.patientid', from: '$context.timerange.from', at: '$params.at' },
    { context: { patientid: 1, timerange: { from: '2026-01-01T01:00:00+01:00', to: 'now' } }, itemParams: { at: { type: 'datetime', value: '2026-02-01T00:00:00Z' } } },
  );
  assert.deepEqual(timeKeys, ['from', 'at']);
  assert.equal(values.from, '2026-01-01T00:00:00.000Z');
});

test('downsampling keeps shape and size limits', async () => {
  const { downsample } = await import('./downsample.js');
  const pts = Array.from({ length: 1000 }, (_, i) => [i * 1000, i === 500 ? 100 : Math.sin(i / 50)]);
  const r = downsample('irregular-time-series', pts, 100);
  assert.equal(r.data.length, 100);
  assert.deepEqual(r.data[0], pts[0]);
  assert.deepEqual(r.data.at(-1), pts.at(-1));
  assert.ok(r.data.some((p) => p[1] === 100), 'spike is kept');
  assert.equal(downsample('irregular-time-series', pts, 5000), null);
  const reg = downsample('time-series', { start: 0, end: 9, intervalSeconds: 1, values: [1, 3, null, null, 5, 7] }, 3);
  assert.deepEqual(reg.data.values, [2, null, 6]);
});

test('views inherit by deep merge, arrays replaced', async () => {
  const { resolveView } = await import('./views.js');
  const docs = {
    'GenericPlotView[uPlot]': { id: 'GenericPlotView[uPlot]', abstract: true, contextType: 'patient',
      body: { type: 'plot', renderer: 'uplot', options: { legend: true, height: 300 }, traces: [] } },
    VitalsPlot: { id: 'VitalsPlot', extends: 'GenericPlotView[uPlot]',
      body: { title: 'Vitals', options: { height: 400 }, traces: [{ item: 'RR_Art_Syst' }] } },
  };
  const v = await resolveView('VitalsPlot', async (id) => (docs[id] ? { doc: docs[id], version: 1 } : null));
  assert.deepEqual(v.body, { type: 'plot', renderer: 'uplot', options: { legend: true, height: 400 }, traces: [{ item: 'RR_Art_Syst' }], title: 'Vitals' });
  assert.equal(v.abstract, false);
  assert.equal(v.contextType, 'patient');
  assert.deepEqual(v.lineage.map((l) => l.id), ['GenericPlotView[uPlot]', 'VitalsPlot']);
  await assert.rejects(resolveView('Nope', async () => null), /Unknown view/);
});
