// @ts-check
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertValid } from './json-schema.js';
import { SCHEMAS } from './schemas/index.js';

/** Built-in defaults: everything needed to "just start". */
export const DEFAULT_CONFIG = Object.freeze({
  instance: { name: 'clyndata' },
  server: { host: '0.0.0.0', port: 8080 },
  mode: 'minimal',
  modules: { enabled: ['*'] },
  configStore: { driver: 'sqlite', file: 'clyndata.config.sqlite', url: null },
  cache: {
    l1: { maxEntries: 10000, ttlSeconds: 300 },
    l2: { driver: 'none', url: null },
  },
  limits: { maxRows: 100000, statementTimeoutMs: 15000, maxResultBytes: 20 * 1024 * 1024, maxPoints: 5000 },
  seed: { dir: 'seed', mode: 'missing' },
  logging: { level: 'info', format: 'pretty' },
});

const ENV_PREFIX = 'CLYNDATA_';

/**
 * Resolve configuration: defaults < clyndata.json < local.json < env < overrides.
 * @param {{ configDir?: string, env?: Record<string, string|undefined>, overrides?: Record<string, any> }} [opts]
 */
export function loadConfig(opts = {}) {
  const env = opts.env ?? process.env;
  const configDir = resolve(opts.configDir ?? env.CLYNDATA_CONFIG_DIR ?? 'config');

  let config = /** @type {Record<string, any>} */ (structuredClone(DEFAULT_CONFIG));
  config = deepMerge(config, readJson(resolve(configDir, 'clyndata.json')));
  config = deepMerge(config, readJson(resolve(configDir, 'local.json')));
  config = deepMerge(config, fromEnv(env));
  config = deepMerge(config, opts.overrides ?? {});
  // Typos and wrong types in the core config fail the start with a list of problems.
  assertValid(SCHEMAS.coreConfig, config, 'core config (config file, local.json, CLYNDATA_* env)');

  return { config, configDir };
}

/** @param {string} file */
function readJson(file) {
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Invalid JSON in ${file}: ${/** @type {Error} */ (err).message}`);
  }
}

/** Top-level settings that environment variables may override (from the core config schema). */
const TOP_LEVEL = new Set(Object.keys(SCHEMAS.coreConfig.properties).map((k) => k.toLowerCase()));

/**
 * CLYNDATA_SERVER__PORT=9000 -> { server: { port: 9000 } }
 * Segments are converted to camelCase: CONFIGSTORE stays "configstore", so
 * matching against existing keys is case-insensitive (see deepMerge).
 * Only variables whose first segment is a known top-level setting are overrides;
 * others (e.g. secrets such as CLYNDATA_ICU_DB_PASSWORD referenced via { "env": … })
 * are left alone.
 * @param {Record<string, string|undefined>} env
 */
export function fromEnv(env) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const [name, raw] of Object.entries(env)) {
    if (!name.startsWith(ENV_PREFIX) || raw === undefined || name === 'CLYNDATA_CONFIG_DIR') continue;
    const first = name.slice(ENV_PREFIX.length).split('__')[0].replace(/_/g, '').toLowerCase();
    if (!TOP_LEVEL.has(first)) continue;
    const path = name.slice(ENV_PREFIX.length).split('__').map(toCamel);
    let node = out;
    for (const seg of path.slice(0, -1)) node = node[seg] ??= {};
    node[path[path.length - 1]] = parseValue(raw);
  }
  return out;
}

/** @param {string} s  "MAX_ENTRIES" -> "maxEntries" */
function toCamel(s) {
  return s.toLowerCase().replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
}

/** @param {string} raw */
function parseValue(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/**
 * Deep merge; arrays and scalars are replaced. Keys from `source` match existing
 * keys in `target` case-insensitively so env vars can address camelCase keys.
 * @param {Record<string, any>} target
 * @param {Record<string, any>} source
 */
export function deepMerge(target, source) {
  for (const [rawKey, value] of Object.entries(source)) {
    const key = Object.keys(target).find((k) => k.toLowerCase() === rawKey.toLowerCase()) ?? rawKey;
    if (isPlainObject(value) && isPlainObject(target[key])) {
      target[key] = deepMerge({ ...target[key] }, value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

/** @param {unknown} v */
function isPlainObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
