// @ts-check
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';

/**
 * SQLite adapter (built in). Opens the database file read-only.
 * Connection: { kind: "sql", dialect: "sqlite", file: "path/relative/to/config/dir.sqlite" }
 * Schema roles of the data source (e.g. "cdm") are attached as aliases.
 * @param {any} conn
 * @param {{ schemas?: Record<string, string>, configDir: string }} opts
 * @returns {Promise<import('../index.js').Adapter>}
 */
export async function connect(conn, { schemas, configDir }) {
  const file = resolve(configDir, conn.file);
  const db = new DatabaseSync(file, { readOnly: true });
  // Profiles reference "<role>.<table>" (e.g. cdm.person). SQLite has no schemas,
  // so the file is attached once per schema role (attachments inherit read-only).
  for (const role of Object.keys(schemas ?? {})) {
    if (!/^[a-z_][a-z0-9_]*$/i.test(role)) throw new Error(`Invalid schema role "${role}"`);
    db.prepare(`ATTACH DATABASE ? AS ${role}`).run(file);
  }

  return {
    dialect: 'sqlite',
    async query(sql, params = []) {
      return { rows: db.prepare(sql).all(...params) };
    },
    placeholder: () => '?',
    quoteIdent: (name) => `"${name.replaceAll('"', '""')}"`,
    paginate: (sql, { limit, offset }) => `${sql} LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    async close() {
      db.close();
    },
  };
}
