// @ts-check
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

/**
 * SQLite adapter (built in). Opens the database file read-only unless the
 * connection is `writable`.
 * Connection: { kind: "sql", dialect: "sqlite", file: "path/relative/to/config/dir.sqlite" }
 * SQLite has no schemas: every schema role of the data source (e.g. "cdm") is an
 * alias of the same file, so `{{cdm}}.person` and `cdm.person` both work.
 *
 * Limits: maxRows is enforced while iterating. node:sqlite runs queries
 * synchronously, so a statement timeout is not possible; use SQLite for local
 * and small datasets (docs/data-sources.md).
 * @param {any} conn
 * @param {{ schemas?: Record<string, string>, configDir: string }} opts
 * @returns {Promise<import('../index.js').Adapter>}
 */
export async function connect(conn, { schemas, configDir }) {
  const file = resolve(configDir, conn.file);
  if (!existsSync(file)) {
    throw Object.assign(new Error(`SQLite file of connection "${conn.id}" not found: ${file} (demo data: npm run demo:data)`), {
      status: 503,
      code: 'data_source_unavailable',
    });
  }
  const db = new DatabaseSync(file, { readOnly: !conn.writable });
  for (const role of Object.keys(schemas ?? {})) {
    if (!/^[a-z_][a-z0-9_]*$/i.test(role)) throw new Error(`Invalid schema role "${role}"`);
    if (role !== 'main') db.prepare(`ATTACH DATABASE ? AS ${role}`).run(file);
  }

  return {
    dialect: 'sqlite',
    async query(sql, params = [], { maxRows = Infinity } = {}) {
      const rows = [];
      for (const row of db.prepare(sql).iterate(...params)) {
        if (rows.length >= maxRows) throw tooManyRows(maxRows);
        rows.push(row);
      }
      return { rows };
    },
    placeholder: () => '?',
    schemaRef: (role) => role,
    quoteIdent: (name) => `"${name.replaceAll('"', '""')}"`,
    paginate: (sql, { limit, offset }) => `${sql} LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    async close() {
      db.close();
    },
  };
}

/** @param {number} max */
export function tooManyRows(max) {
  return Object.assign(new Error(`query returned more than ${max} rows (limits.maxRows)`), { status: 413, code: 'too_many_rows' });
}
