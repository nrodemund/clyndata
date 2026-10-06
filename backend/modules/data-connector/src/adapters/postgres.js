// @ts-check

/**
 * postgres adapter. Driver "pg" is an optional peer dependency: npm install pg
 * @param {any} ds
 * @returns {Promise<import('../index.js').Adapter>}
 */
export async function connect(ds) {
  try {
    await import('pg');
  } catch {
    throw new Error('Dataset "' + ds.id + '" uses dialect "postgres", which requires: npm install pg');
  }
  // TODO: pool from ds.connection / ds.pool, read-only session, statement timeout (ds.statementTimeoutMs),
  // parameter binding, dialect-specific paginate() and quoteIdent().
  throw new Error('postgres adapter not implemented yet');
}
