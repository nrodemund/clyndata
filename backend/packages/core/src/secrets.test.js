import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSecrets, maskSecrets } from './secrets.js';
import { createCoreService } from './core-service.js';
import { levelAtLeast, normalLevel } from './access.js';

test('resolves and masks secrets', () => {
  const def = { host: 'db', password: { env: 'PW' }, token: 'literal' };
  assert.deepEqual(resolveSecrets(def, { env: { PW: 's3cret' }, configDir: '.' }), { host: 'db', password: 's3cret', token: 'literal' });
  assert.deepEqual(maskSecrets(def), {
    host: 'db',
    password: { masked: true, source: 'env' },
    token: { masked: true, source: 'literal' },
  });
});

test('connection credentials only for granted modules', () => {
  const core = createCoreService({
    configDir: '.',
    env: { PW: 'x' },
    config: {
      connections: {
        db: { kind: 'sql', password: { env: 'PW' } },
        pacs: { kind: 'dicomweb', token: { env: 'PW' }, grants: ['pacs', 'viewer'] },
      },
      dataSources: { icu: { connection: 'db', profile: 'omop-cdm-5.4' } },
    },
  });
  assert.equal(core.connection('db', 'data-connector').password, 'x');
  assert.deepEqual(core.connection('db', 'content-delivery').password, { masked: true, source: 'env' });
  assert.equal(core.connection('pacs', 'viewer').token, 'x');
  assert.deepEqual(core.listDataSources(), [{ id: 'icu', label: 'icu', profile: 'omop-cdm-5.4', kind: 'sql', managedBy: 'file' }]);
});

test('access levels are ordered', () => {
  assert.ok(levelAtLeast('admin', 'editor'));
  assert.ok(!levelAtLeast('contributor', 'editor'));
  assert.ok(!levelAtLeast('bogus', 'viewer'));
  assert.equal(normalLevel('superadmin'), 'contributor');
  assert.equal(normalLevel('viewer'), 'viewer');
});

test('data sources list their default view and pinned patients', () => {
  const pinnedPatients = { label: 'Index cases', entries: [{ patientid: 7, label: 'Case 1', context: { stay: 42 } }] };
  const core = createCoreService({
    configDir: '.',
    env: {},
    config: {
      connections: { db: { kind: 'sql' } },
      dataSources: { icu: { connection: 'db', profile: 'omop-cdm-5.4', defaultView: 'IcuOverview', pinnedPatients } },
    },
  });
  assert.deepEqual(core.listDataSources(), [
    { id: 'icu', label: 'icu', profile: 'omop-cdm-5.4', kind: 'sql', managedBy: 'file', defaultView: 'IcuOverview', pinnedPatients },
  ]);
});
