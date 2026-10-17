// @ts-check

/**
 * mysql adapter. Driver "mysql2" is an optional peer dependency: npm install mysql2
 * @param {any} conn  resolved connection (credentials included)
 * @returns {Promise<import('../index.js').Adapter>}
 */
export async function connect(conn) {
  try {
    // @ts-ignore optional peer dependency without bundled types
    await import('mysql2');
  } catch {
    throw new Error('Connection "' + conn.id + '" uses dialect "mysql", which requires: npm install mysql2');
  }
  // Placeholder style for toPositional(): (i) => '?'
  // TLS: honor conn.tls ({ required, ca, rejectUnauthorized }); default to encrypted connections.
  // TODO: pool from conn (host, database, user, password, pool), read-only session, statement timeout (conn.statementTimeoutMs),
  // parameter binding, dialect-specific paginate() and quoteIdent().
  throw new Error('mysql adapter not implemented yet');
}
