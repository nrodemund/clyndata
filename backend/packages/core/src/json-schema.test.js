import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { validate } from './json-schema.js';
import { SCHEMAS } from './schemas/index.js';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));

test('shipped and example configs are valid', () => {
  assert.deepEqual(validate(SCHEMAS.coreConfig, json('../../../../config/clyndata.json')), []);
  assert.deepEqual(validate(SCHEMAS.coreConfig, json('../../../../config/examples/core-config.production.json')), []);
});

test('typos and wrong types are reported with paths', () => {
  const errors = validate(SCHEMAS.coreConfig, { sever: {}, server: { port: 'x' }, dataSources: { a: { conection: 'x' } } });
  const text = errors.map((e) => `${e.path}: ${e.message}`);
  assert.ok(text.includes('sever: is not a known setting (typo?)'));
  assert.ok(text.includes('server.port: must be integer'));
  assert.ok(text.includes('dataSources.a: is missing required "connection"'));
  assert.ok(text.includes('dataSources.a.conection: is not a known setting (typo?)'));
});

test('example items and views are valid', () => {
  for (const dir of ['examples/items', 'examples/views', 'seed/items', 'seed/views']) {
    const base = new URL(`../../../../config/${dir}/`, import.meta.url);
    for (const f of readdirSync(base)) {
      const errors = validate(dir.endsWith('items') ? SCHEMAS.item : SCHEMAS.view, json(new URL(f, base)));
      assert.deepEqual(errors, [], `${dir}/${f}`);
    }
  }
  assert.ok(validate(SCHEMAS.item, { id: 'x', colour: 'red' }).some((e) => e.path === 'colour'));
});

test('views: time navigation, object publish, autoSelect and export', () => {
  const view = {
    id: 'StayOverview',
    contextType: 'patient',
    timeNavigation: 'view',
    body: {
      type: 'vbox',
      children: [
        { type: 'timenav', bounds: '$context.timebounds', defaultWindow: '24h' },
        {
          type: 'table',
          traces: [{ item: 'Stays' }],
          autoSelect: { column: 'stay', value: '$context.stay' },
          publish: { timebounds: { from: 'row.admitted', to: 'row.discharged' }, stay: 'row.stay' },
        },
        { type: 'view', ref: 'VitalsPlot', export: ['timerange'] },
      ],
    },
  };
  assert.deepEqual(validate(SCHEMAS.view, view), []);
  assert.notDeepEqual(validate(SCHEMAS.view, { ...view, timeNavigation: 'later' }), []);
  assert.notDeepEqual(validate(SCHEMAS.view, { ...view, body: { type: 'table', autoSelect: 'last' } }), []);
});

test('core config: default view and pinned patients per data source', () => {
  const config = {
    connections: { db: { kind: 'sql', dialect: 'sqlite', file: 'x.sqlite' } },
    dataSources: {
      icu: {
        connection: 'db',
        defaultView: 'IcuOverview',
        pinnedPatients: { label: 'Index cases', entries: [{ patientid: 7, label: 'Case 1', context: { stay: 42 } }] },
      },
    },
  };
  assert.deepEqual(validate(SCHEMAS.coreConfig, config), []);
  config.dataSources.icu.pinnedPatients.entries.push(/** @type {any} */ ({ label: 'no id' }));
  assert.notDeepEqual(validate(SCHEMAS.coreConfig, config), []);
});
