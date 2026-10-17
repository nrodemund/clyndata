// @ts-check
import { SCHEMA } from '../schema.js';

/**
 * Shared config store for multi-instance setups (same semantics as the SQLite
 * driver). `pg` is an optional peer dependency: npm install pg
 * @param {string | { connectionString?: string, ssl?: any }} conn  connection string or pg options
 * @returns {Promise<import('./sqlite.js').ConfigDriver>}
 */
export async function createPostgresDriver(conn) {
  let pg;
  try {
    pg = (await import('pg')).default;
  } catch {
    throw new Error('configStore.driver = "postgres" requires the "pg" package: npm install pg');
  }
  if (!conn) throw new Error('configStore.url is required for the postgres driver');
  const pool = new pg.Pool(typeof conn === 'string' ? { connectionString: conn, max: 5 } : { max: 5, ...conn });
  for (const stmt of SCHEMA) await pool.query(stmt);

  const one = async (/** @type {string} */ sql, /** @type {any[]} */ params = []) => (await pool.query(sql, params)).rows[0];

  /** @param {import('pg').PoolClient | import('pg').Pool} q @param {string} domain */
  const bumpEpoch = async (q, domain) =>
    Number(
      (
        await q.query(
          'INSERT INTO config_meta (name, value) VALUES ($1, 1) ON CONFLICT (name) DO UPDATE SET value = config_meta.value + 1 RETURNING value',
          [`epoch:${domain}`],
        )
      ).rows[0].value,
    );

  return {
    async get(ns, key) {
      const row = await one('SELECT value_json FROM config_entries WHERE namespace = $1 AND key = $2', [ns, key]);
      return row ? JSON.parse(row.value_json) : undefined;
    },
    async set(ns, key, value, user) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows } = await client.query(
          "UPDATE config_meta SET value = value + 1 WHERE name = 'config_version' RETURNING value",
        );
        const version = Number(rows[0].value);
        await client.query(
          `INSERT INTO config_entries (namespace, key, value_json, version, updated_at, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (namespace, key) DO UPDATE SET value_json = excluded.value_json, version = excluded.version,
             updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
          [ns, key, JSON.stringify(value), version, new Date().toISOString(), user ?? null],
        );
        await bumpEpoch(client, ns);
        await client.query('COMMIT');
        return version;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async del(ns, key) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("UPDATE config_meta SET value = value + 1 WHERE name = 'config_version'");
        await client.query('DELETE FROM config_entries WHERE namespace = $1 AND key = $2', [ns, key]);
        await bumpEpoch(client, ns);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async list(ns) {
      const { rows } = await pool.query('SELECT key, value_json, version FROM config_entries WHERE namespace = $1 ORDER BY key', [ns]);
      return rows.map((r) => ({ key: r.key, value: JSON.parse(r.value_json), version: Number(r.version) }));
    },
    async version() {
      return Number((await one("SELECT value FROM config_meta WHERE name = 'config_version'")).value);
    },
    async epochs() {
      const { rows } = await pool.query("SELECT name, value FROM config_meta WHERE name LIKE 'epoch:%'");
      return Object.fromEntries(rows.map((r) => [r.name.slice(6), Number(r.value)]));
    },
    async bumpEpoch(domain) {
      return bumpEpoch(pool, domain);
    },
    async stateGet(key) {
      const row = await one('SELECT value_json FROM state_entries WHERE key = $1 AND expires_at > $2', [key, Date.now()]);
      return row ? JSON.parse(row.value_json) : undefined;
    },
    async stateSet(key, value, ttlSeconds) {
      await pool.query(
        'INSERT INTO state_entries (key, value_json, expires_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, expires_at = excluded.expires_at',
        [key, JSON.stringify(value), Date.now() + ttlSeconds * 1000],
      );
    },
    async stateDel(key) {
      await pool.query('DELETE FROM state_entries WHERE key = $1', [key]);
    },
    async stateSweep() {
      return (await pool.query('DELETE FROM state_entries WHERE expires_at <= $1', [Date.now()])).rowCount ?? 0;
    },
    async close() {
      await pool.end();
    },
  };
}
