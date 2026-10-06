// @ts-check

/**
 * mssql adapter. Driver "mssql" is an optional peer dependency: npm install mssql
 * @param {any} ds
 * @returns {Promise<import('../index.js').Adapter>}
 */
export async function connect(ds) {
  try {
    await import('mssql');
  } catch {
    throw new Error('Dataset "' + ds.id + '" uses dialect "mssql", which requires: npm install mssql');
  }
  // TODO: pool from ds.connection / ds.pool, read-only session, statement timeout (ds.statementTimeoutMs),
  // parameter binding, dialect-specific paginate() and quoteIdent().
  throw new Error('mssql adapter not implemented yet');
}
