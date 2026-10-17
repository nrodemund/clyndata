// @ts-check

/**
 * postgres adapter. Driver "pg" is an optional peer dependency: npm install pg
 * @param {any} conn  resolved connection (credentials included)
 * @returns {Promise<import('../index.js').Adapter>}
 */
export async function connect(conn) {
  try {
    await import('pg');
  } catch {
    throw new Error('Connection "' + conn.id + '" uses dialect "postgres", which requires: npm install pg');
  }
  // Placeholder style for toPositional(): (i) => $${i}
  // TLS: honor conn.tls ({ required, ca, rejectUnauthorized }); default to encrypted connections.
  // TODO: pool from conn (host, database, user, password, pool), read-only session, statement timeout (conn.statementTimeoutMs),
  // parameter binding, dialect-specific paginate() and quoteIdent().
  throw new Error('postgres adapter not implemented yet');
}
