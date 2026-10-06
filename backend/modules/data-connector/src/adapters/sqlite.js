// @ts-check
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';

/**
 * SQLite adapter (built in). Opens the dataset file read-only.
 * Dataset: { dialect: "sqlite", connection: { file: "path/relative/to/config.sqlite" } }
 * Schemas such as "cdm" are attached under their role name, see `schemas`.
 * @param {any} ds
 * @param {string} configDir
 * @returns {Promise<import('../index.js').Adapter>}
 */
export async function connect(ds, configDir) {
  const file = resolve(configDir, ds.connection.file);
  const db = new DatabaseSync(file, { readOnly: true });
  // Profiles reference "<role>.<table>" (e.g. cdm.person). SQLite has no schemas,
  // so the file is attached once per schema role (attachments inherit read-only).
  for (const role of Object.keys(ds.schemas ?? {})) {
    if (!/^[a-z_][a-z0-9_]*$/i.test(role)) throw new Error(`Invalid schema role "${role}"`);
    db.prepare(`ATTACH DATABASE ? AS ${role}`).run(file);
  }

  return {
    dialect: 'sqlite',
    async query(sql, params = []) {
      return { rows: db.prepare(sql).all(...params) };
    },
    quoteIdent: (name) => `"${name.replaceAll('"', '""')}"`,
    paginate: (sql, { limit, offset }) => `${sql} LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    async close() {
      db.close();
    },
  };
}
