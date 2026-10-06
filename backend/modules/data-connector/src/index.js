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
 * data-connector: connections to target datasets, one pool per dataset.
 * Dataset definitions are read from the config store (namespace "datasets").
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createDataConnector() {
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;
  /** @type {Map<string, Promise<Adapter>>} */
  const pools = new Map();

  /** @param {string} datasetId */
  function connection(datasetId) {
    let pool = pools.get(datasetId);
    if (!pool) {
      pool = (async () => {
        const ds = await ctx.services.get('config').get('datasets', datasetId);
        if (!ds) throw new Error(`Unknown dataset "${datasetId}"`);
        const loader = ADAPTERS[/** @type {keyof ADAPTERS} */ (ds.dialect)];
        if (!loader) throw new Error(`Unsupported dialect "${ds.dialect}"`);
        const { connect } = await loader();
        ctx.logger.info('connecting dataset', { dataset: datasetId, dialect: ds.dialect });
        return connect(ds, ctx.runtime.configDir);
      })();
      pool.catch(() => pools.delete(datasetId));
      pools.set(datasetId, pool);
    }
    return pool;
  }

  return {
    name: 'data-connector',
    provides: 'data',
    dependsOn: ['config-store'],

    async init(c) {
      ctx = c;
    },

    async stop() {
      for (const pool of pools.values()) await (await pool.catch(() => null))?.close();
      pools.clear();
    },

    async health() {
      return { status: 'ok', openDatasets: [...pools.keys()] };
    },

    api: {
      /**
       * Run a read-only, parameterized query on a dataset.
       * @param {string} datasetId
       * @param {string} sql
       * @param {any[]} [params]
       */
      async query(datasetId, sql, params = []) {
        if (!/^\s*(select|with)\b/i.test(sql)) throw new Error('data-connector only allows read-only SELECT queries');
        const adapter = await connection(datasetId);
        return adapter.query(sql, params);
      },
      /** @param {string} datasetId */
      async dialect(datasetId) {
        return (await connection(datasetId)).dialect;
      },
    },
  };
}
