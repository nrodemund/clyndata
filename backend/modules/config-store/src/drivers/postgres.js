// @ts-check

/**
 * Shared config store for multi-instance setups. `pg` is an optional peer dependency.
 * @param {string} url
 * @returns {Promise<import('./sqlite.js').ConfigDriver>}
 */
export async function createPostgresDriver(url) {
  try {
    await import('pg');
  } catch {
    throw new Error('configStore.driver = "postgres" requires the "pg" package: npm install pg');
  }
  // TODO(M2): pool, SCHEMA migration, same semantics as the sqlite driver,
  // plus LISTEN/NOTIFY on config_version for hot reload.
  throw new Error(`PostgreSQL config store not implemented yet (url: ${url ? 'set' : 'missing'})`);
}
