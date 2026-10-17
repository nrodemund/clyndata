// @ts-check
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from '../schema.js';

/**
 * @typedef {object} ConfigDriver
 * @property {(ns: string, key: string) => Promise<any>} get
 * @property {(ns: string, key: string, value: any, user?: string) => Promise<number>} set  returns new config version
 * @property {(ns: string) => Promise<{ key: string, value: any, version: number }[]>} list
 * @property {(ns: string, key: string, user?: string) => Promise<void>} del
 * @property {() => Promise<number>} version
 * @property {() => Promise<Record<string, number>>} epochs  cache domain epochs (docs/caching.md)
 * @property {(domain: string) => Promise<number>} bumpEpoch
 * @property {(key: string) => Promise<any>} stateGet
 * @property {(key: string, value: any, ttlSeconds: number) => Promise<void>} stateSet
 * @property {(key: string) => Promise<void>} stateDel
 * @property {() => Promise<number>} stateSweep  removes expired entries, returns count
 * @property {() => Promise<void>} close
 */

/**
 * Default driver, built into Node (node:sqlite), file in the config folder.
 * @param {string} file
 * @returns {ConfigDriver}
 */
export function createSqliteDriver(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  for (const stmt of SCHEMA) db.exec(stmt);

  const getStmt = db.prepare('SELECT value_json FROM config_entries WHERE namespace = ? AND key = ?');
  const delStmt = db.prepare('DELETE FROM config_entries WHERE namespace = ? AND key = ?');
  const listStmt = db.prepare('SELECT key, value_json, version FROM config_entries WHERE namespace = ? ORDER BY key');
  const versionStmt = db.prepare("SELECT value FROM config_meta WHERE name = 'config_version'");
  const bumpStmt = db.prepare("UPDATE config_meta SET value = value + 1 WHERE name = 'config_version'");
  const upsertStmt = db.prepare(`
    INSERT INTO config_entries (namespace, key, value_json, version, updated_at, updated_by)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (namespace, key) DO UPDATE SET
      value_json = excluded.value_json, version = excluded.version,
      updated_at = excluded.updated_at, updated_by = excluded.updated_by`);

  const epochsStmt = db.prepare("SELECT name, value FROM config_meta WHERE name LIKE 'epoch:%'");
  const bumpEpochStmt = db.prepare(
    'INSERT INTO config_meta (name, value) VALUES (?, 1) ON CONFLICT (name) DO UPDATE SET value = config_meta.value + 1',
  );
  const epochStmt = db.prepare('SELECT value FROM config_meta WHERE name = ?');

  /** @param {string} domain */
  const bumpEpoch = (domain) => {
    bumpEpochStmt.run(`epoch:${domain}`);
    return Number(/** @type {any} */ (epochStmt.get(`epoch:${domain}`)).value);
  };

  const stateGetStmt = db.prepare('SELECT value_json FROM state_entries WHERE key = ? AND expires_at > ?');
  const stateSetStmt = db.prepare(
    'INSERT INTO state_entries (key, value_json, expires_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, expires_at = excluded.expires_at',
  );
  const stateDelStmt = db.prepare('DELETE FROM state_entries WHERE key = ?');
  const stateSweepStmt = db.prepare('DELETE FROM state_entries WHERE expires_at <= ?');

  const currentVersion = () => Number(/** @type {any} */ (versionStmt.get()).value);

  return {
    async get(ns, key) {
      const row = /** @type {any} */ (getStmt.get(ns, key));
      return row ? JSON.parse(row.value_json) : undefined;
    },
    async set(ns, key, value, user) {
      db.exec('BEGIN');
      try {
        bumpStmt.run();
        const version = currentVersion();
        upsertStmt.run(ns, key, JSON.stringify(value), version, new Date().toISOString(), user ?? null);
        // A change in a namespace invalidates the cache domain of the same name (e.g. "items", "views").
        bumpEpoch(ns);
        db.exec('COMMIT');
        return version;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    async del(ns, key) {
      db.exec('BEGIN');
      try {
        bumpStmt.run();
        delStmt.run(ns, key);
        bumpEpoch(ns);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    async list(ns) {
      return listStmt.all(ns).map((/** @type {any} */ r) => ({ key: r.key, value: JSON.parse(r.value_json), version: r.version }));
    },
    async version() {
      return currentVersion();
    },
    async epochs() {
      return Object.fromEntries(epochsStmt.all().map((/** @type {any} */ r) => [r.name.slice(6), Number(r.value)]));
    },
    async bumpEpoch(domain) {
      return bumpEpoch(domain);
    },
    async stateGet(key) {
      const row = /** @type {any} */ (stateGetStmt.get(key, Date.now()));
      return row ? JSON.parse(row.value_json) : undefined;
    },
    async stateSet(key, value, ttlSeconds) {
      stateSetStmt.run(key, JSON.stringify(value), Date.now() + ttlSeconds * 1000);
    },
    async stateDel(key) {
      stateDelStmt.run(key);
    },
    async stateSweep() {
      return Number(stateSweepStmt.run(Date.now()).changes);
    },
    async close() {
      db.close();
    },
  };
}
