// @ts-check
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * A secret value in the core config file is either a literal (dev only),
 * { "env": "NAME" } or { "file": "path" } (relative to the config dir).
 * @typedef {string | { env: string } | { file: string }} SecretRef
 */

/** Keys whose values are treated as secrets when masking / resolving. */
const SECRET_KEYS = /^(password|token|secret|apiKey|privateKey|clientSecret)$/i;

/** @param {unknown} v */
export function isSecretRef(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && ('env' in v || 'file' in v) && Object.keys(v).length === 1;
}

/**
 * @param {SecretRef} ref
 * @param {{ env?: Record<string, string | undefined>, configDir: string }} opts
 */
export function resolveSecret(ref, { env = process.env, configDir }) {
  if (typeof ref === 'string') return ref;
  if ('env' in ref) {
    const value = env[ref.env];
    if (value === undefined) throw new Error(`Secret environment variable ${ref.env} is not set`);
    return value;
  }
  return readFileSync(resolve(configDir, ref.file), 'utf8').trim();
}

/**
 * Deep copy with all secret refs (and values under secret-like keys) resolved.
 * @param {any} obj
 * @param {{ env?: Record<string, string | undefined>, configDir: string }} opts
 * @returns {any}
 */
export function resolveSecrets(obj, opts) {
  if (Array.isArray(obj)) return obj.map((v) => resolveSecrets(v, opts));
  if (typeof obj !== 'object' || obj === null) return obj;
  if (isSecretRef(obj)) return resolveSecret(obj, opts);
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, resolveSecrets(v, opts)]));
}

/**
 * Deep copy safe for display (admin console, frontend): secrets replaced by a mask
 * that still tells where the value comes from.
 * @param {any} obj
 * @returns {any}
 */
export function maskSecrets(obj) {
  if (Array.isArray(obj)) return obj.map(maskSecrets);
  if (typeof obj !== 'object' || obj === null) return obj;
  return Object.fromEntries(
    Object.entries(obj).map(([k, v]) => {
      if (isSecretRef(v)) return [k, { masked: true, source: Object.keys(v)[0] }];
      if (SECRET_KEYS.test(k) && v !== null && v !== undefined) return [k, { masked: true, source: 'literal' }];
      return [k, maskSecrets(v)];
    }),
  );
}
