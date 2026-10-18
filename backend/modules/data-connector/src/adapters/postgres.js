// @ts-check
import { tooManyRows } from './sqlite.js';

/**
 * PostgreSQL adapter. Driver "pg" is an optional peer dependency: npm install pg
 *
 * - Pool per connection (`pool.max`, `pool.idleMs`).
 * - TLS: `tls: { required: true, ca, rejectUnauthorized }`; without `tls` the
 *   connection is unencrypted (local databases only).
 * - Read-only unless the connection is `writable` (default_transaction_read_only).
 * - Statement timeout (`statementTimeoutMs`) enforced by the server.
 * - Session time zone UTC; timestamps are returned as text and normalized to UTC
 *   by content-delivery using the data source's `timezone` (docs/data-sources.md#time).
 * - maxRows: the query is wrapped in `SELECT * FROM (...) LIMIT maxRows + 1`.
 * @param {any} conn  resolved connection (credentials included)
 * @param {{ schemas?: Record<string, string>, configDir: string, statementTimeoutMs?: number }} opts
 * @returns {Promise<import('../index.js').Adapter>}
 */
export async function connect(conn, { statementTimeoutMs }) {
  let pg;
  try {
    pg = (await import('pg')).default;
  } catch {
    throw new Error(`Connection "${conn.id}" uses dialect "postgres", which requires: npm install pg`);
  }
  const RAW = new Set([1082, 1114, 1184]); // date, timestamp, timestamptz → keep the text
  const ssl = conn.tls
    ? { rejectUnauthorized: conn.tls.rejectUnauthorized ?? true, ca: conn.tls.ca, cert: conn.tls.cert, key: conn.tls.key }
    : false;
  const options = [`-c TimeZone=UTC`, conn.writable ? '' : '-c default_transaction_read_only=on'].filter(Boolean).join(' ');

  const pool = new pg.Pool({
    host: conn.host,
    port: conn.port ?? 5432,
    database: conn.database,
    user: conn.user,
    password: conn.password,
    connectionString: conn.url,
    ssl,
    max: conn.pool?.max ?? 10,
    min: conn.pool?.min ?? 0,
    idleTimeoutMillis: conn.pool?.idleMs ?? 30000,
    application_name: 'clyndata',
    statement_timeout: conn.statementTimeoutMs ?? statementTimeoutMs ?? 15000,
    options,
    types: { getTypeParser: (oid, format) => (RAW.has(oid) ? (/** @type {string} */ v) => v : pg.types.getTypeParser(oid, format)) },
  });
  pool.on('error', () => {}); // idle client errors are reported on the next query

  return {
    dialect: 'postgres',
    async query(sql, params = [], { maxRows = Infinity } = {}) {
      const text = Number.isFinite(maxRows) ? `SELECT * FROM (${sql.trim().replace(/;$/, '')}) AS clyndata_q LIMIT ${maxRows + 1}` : sql;
      try {
        const { rows } = await pool.query(text, params);
        if (rows.length > maxRows) throw tooManyRows(maxRows);
        return { rows };
      } catch (err) {
        const e = /** @type {any} */ (err);
        if (e.code === '57014') throw Object.assign(new Error('query timed out (statementTimeoutMs)'), { status: 504, code: 'query_timeout' });
        // Connection / authentication problems: clear status for clients, details only in the server log.
        if (['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EHOSTUNREACH', 'ECONNRESET'].includes(e.code) || ['28P01', '28000', '3D000'].includes(e.code)) {
          throw Object.assign(new Error(`data source connection "${conn.id}" is not reachable or rejected the login`), {
            status: 503,
            code: 'data_source_unavailable',
            cause: err,
          });
        }
        throw err;
      }
    },
    placeholder: (i) => `$${i}`,
    schemaRef: (role) => {
      const name = conn.schemas?.[role] ?? role;
      return `"${String(name).replaceAll('"', '""')}"`;
    },
    quoteIdent: (name) => `"${name.replaceAll('"', '""')}"`,
    paginate: (sql, { limit, offset }) => `${sql} LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    async close() {
      await pool.end();
    },
  };
}
