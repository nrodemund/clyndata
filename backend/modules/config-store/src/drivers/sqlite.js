// @ts-check
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from '../schema.js';

/**
 * @typedef {object} ConfigDriver
 * @property {(ns: string, key: string) => Promise<any>} get
 * @property {(ns: string, key: string, value: any, user?: string) => Promise<number>} set  returns new config version
 * @property {(ns: string) => Promise<{ key: string, value: any, version: number }[]>} list
 * @property {() => Promise<number>} version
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
  const listStmt = db.prepare('SELECT key, value_json, version FROM config_entries WHERE namespace = ? ORDER BY key');
  const versionStmt = db.prepare("SELECT value FROM config_meta WHERE name = 'config_version'");
  const bumpStmt = db.prepare("UPDATE config_meta SET value = value + 1 WHERE name = 'config_version'");
  const upsertStmt = db.prepare(`
    INSERT INTO config_entries (namespace, key, value_json, version, updated_at, updated_by)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (namespace, key) DO UPDATE SET
      value_json = excluded.value_json, version = excluded.version,
      updated_at = excluded.updated_at, updated_by = excluded.updated_by`);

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
        db.exec('COMMIT');
        return version;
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
    async close() {
      db.close();
    },
  };
}
