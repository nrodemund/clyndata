// @ts-check

/**
 * mssql adapter. Driver "mssql" is an optional peer dependency: npm install mssql
 * @param {any} conn  resolved connection (credentials included)
 * @returns {Promise<import('../index.js').Adapter>}
 */
export async function connect(conn) {
  try {
    // @ts-ignore optional peer dependency without bundled types
    await import('mssql');
  } catch {
    throw new Error('Connection "' + conn.id + '" uses dialect "mssql", which requires: npm install mssql');
  }
  // Placeholder style for toPositional(): (i) => @p${i}
  // TLS: honor conn.tls ({ required, ca, rejectUnauthorized }); default to encrypted connections.
  // TODO: pool from conn (host, database, user, password, pool), read-only session, statement timeout (conn.statementTimeoutMs),
  // parameter binding, dialect-specific paginate() and quoteIdent().
  throw new Error('mssql adapter not implemented yet');
}
