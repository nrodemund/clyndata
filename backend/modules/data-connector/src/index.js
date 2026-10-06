// @ts-check

/** Dialect -> lazy adapter loader. Native drivers are only imported when used. */
const ADAPTERS = {
  sqlite: () => import('./adapters/sqlite.js'),
  postgres: () => import('./adapters/postgres.js'),
  mssql: () => import('./adapters/mssql.js'),
  mysql: () => import('./adapters/mysql.js'),
};

/**
 * @typedef {object} Adapter
 * @property {string} dialect
 * @property {(sql: string, params?: any[], opts?: { timeoutMs?: number, maxRows?: number }) => Promise<{ rows: any[] }>} query
 * @property {(name: string) => string} quoteIdent
 * @property {(sql: string, page: { limit: number, offset: number }) => string} paginate
 * @property {() => Promise<void>} close
 */

/**
 * data-connector: handles connections of kind "sql", one pool per connection.
 * Data sources and connections (incl. credentials) come from the core service,
 * which only hands out credentials to granted modules (see docs/core.md).
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createDataConnector() {
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;
  /** @type {Map<string, Promise<Adapter>>} */
  const pools = new Map();

  /**
   * Adapter for the connection behind a data source (pools are per connection,
   * so several data sources on one server share a pool).
   * @param {string} dataSourceId
   */
  async function adapterFor(dataSourceId) {
    const core = ctx.services.get('core');
    const ds = await core.dataSource(dataSourceId);
    const poolKey = ds.connection;
    let pool = pools.get(poolKey);
    if (!pool) {
      pool = (async () => {
        const conn = await core.connection(ds.connection, 'data-connector');
        if (conn.kind !== 'sql') throw new Error(`Connection "${conn.id}" has kind "${conn.kind}", not "sql"`);
        const loader = ADAPTERS[/** @type {keyof ADAPTERS} */ (conn.dialect)];
        if (!loader) throw new Error(`Unsupported SQL dialect "${conn.dialect}"`);
        const { connect } = await loader();
        ctx.logger.info('opening connection', { connection: conn.id, dialect: conn.dialect });
        return connect(conn, { schemas: ds.schemas, configDir: ctx.runtime.configDir });
      })();
      pool.catch(() => pools.delete(poolKey));
      pools.set(poolKey, pool);
    }
    return pool;
  }

  return {
    name: 'data-connector',
    provides: 'data',
    
    async init(c) {
      ctx = c;
    },

    async stop() {
      for (const pool of pools.values()) await (await pool.catch(() => null))?.close();
      pools.clear();
    },

    async health() {
      return { status: 'ok', openConnections: [...pools.keys()] };
    },

    api: {
      /**
       * Run a read-only, parameterized query on a data source.
       * @param {string} dataSourceId
       * @param {string} sql
       * @param {any[]} [params]
       */
      async query(dataSourceId, sql, params = []) {
        if (!/^\s*(select|with)\b/i.test(sql)) throw new Error('data-connector only allows read-only SELECT queries');
        const adapter = await adapterFor(dataSourceId);
        const started = performance.now();
        try {
          return await adapter.query(sql, params);
        } finally {
          ctx.services.get('metrics').timing(`data.${dataSourceId}`, performance.now() - started);
        }
      },
      /** @param {string} dataSourceId */
      async dialect(dataSourceId) {
        return (await adapterFor(dataSourceId)).dialect;
      },
    },
  };
}
