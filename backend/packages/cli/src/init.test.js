import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '@clyndata/core';
import { initProject } from './init.js';

test('init creates a valid project folder; password goes to an env var', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'clyndata-init-')), 'clyndata_omop');
  const r = initProject(dir, { pg: 'postgres://reader:s3cret@db.local:5433/omop?sslmode=require', schema: 'omop', timezone: 'Europe/Berlin', demo: true });
  assert.ok(r.written.includes('clyndata.json'));
  assert.ok(r.written.some((f) => f.startsWith(join('seed', 'items'))));
  assert.ok(existsSync(join(dir, 'profiles', 'README.md')));
  const raw = readFileSync(join(dir, 'clyndata.json'), 'utf8');
  assert.ok(!raw.includes('s3cret'), 'password must not be written');
  assert.deepEqual(r.env, { CLYNDATA_OMOP_DB_PASSWORD: '<the database password>' });

  const { config, configDir } = loadConfig({ configDir: dir, env: {} });
  assert.equal(configDir, dir);
  assert.deepEqual(config.connections['omop-db'], {
    kind: 'sql', dialect: 'postgres', host: 'db.local', port: 5433, database: 'omop', user: 'reader',
    password: { env: 'CLYNDATA_OMOP_DB_PASSWORD' }, tls: { required: true, rejectUnauthorized: false },
  });
  assert.deepEqual(config.dataSources.omop.schemas, { cdm: 'omop', vocabulary: 'omop' });
  assert.equal(config.dataSources.omop.timezone, 'Europe/Berlin');
  assert.ok(config.dataSources.demo);

  assert.throws(() => initProject(dir), /already exists/);
  const again = initProject(dir, { force: true });
  assert.ok(again.written.includes('clyndata.json'));
});
