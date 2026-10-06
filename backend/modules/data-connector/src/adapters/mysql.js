// @ts-check

/**
 * mysql adapter. Driver "mysql2" is an optional peer dependency: npm install mysql2
 * @param {any} ds
 * @returns {Promise<import('../index.js').Adapter>}
 */
export async function connect(ds) {
  try {
    await import('mysql2');
  } catch {
    throw new Error('Dataset "' + ds.id + '" uses dialect "mysql", which requires: npm install mysql2');
  }
  // TODO: pool from ds.connection / ds.pool, read-only session, statement timeout (ds.statementTimeoutMs),
  // parameter binding, dialect-specific paginate() and quoteIdent().
  throw new Error('mysql adapter not implemented yet');
}
