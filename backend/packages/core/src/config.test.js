import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromEnv, deepMerge, loadConfig } from './config.js';

test('env vars map to nested camelCase keys', () => {
  const out = fromEnv({ CLYNDATA_SERVER__PORT: '9000', CLYNDATA_CACHE__L1__MAX_ENTRIES: '5', OTHER: 'x' });
  assert.deepEqual(out, { server: { port: 9000 }, cache: { l1: { maxEntries: 5 } } });
});

test('env keys match existing keys case-insensitively', () => {
  const merged = deepMerge({ configStore: { driver: 'sqlite' } }, fromEnv({ CLYNDATA_CONFIGSTORE__DRIVER: 'postgres' }));
  assert.equal(merged.configStore.driver, 'postgres');
});

test('loadConfig falls back to defaults without files', () => {
  const { config } = loadConfig({ configDir: '/nonexistent', env: {} });
  assert.equal(config.server.port, 8080);
  assert.equal(config.configStore.driver, 'sqlite');
});
