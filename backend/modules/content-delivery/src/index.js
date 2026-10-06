// @ts-check
import { createHash } from 'node:crypto';

/**
 * content-delivery: serves data to the frontend's views, cached by
 * (config version, data source, view/definition, params).
 * Views read data only through named data definitions (docs/views.md, docs/data-sources.md).
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createContentDelivery() {
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;

  /**
   * @param {string} view
   * @param {string} dataSourceId
   * @param {Record<string, any>} params
   * @param {() => Promise<any>} build
   */
  async function cached(view, dataSourceId, params, build) {
    const version = await ctx.services.get('config').version();
    // TODO(M2): include the session's department / permission scope hash in the key.
    const hash = createHash('sha1').update(JSON.stringify(params)).digest('hex').slice(0, 16);
    const key = `cd:${version}:${dataSourceId}:${view}:${hash}`;
    const tags = params.patientid ? [`patient:${dataSourceId}:${params.patientid}`] : [];
    return ctx.services.get('cache').wrap(key, { ttl: ctx.config.ttlSeconds ?? 60, tags }, build);
  }

  return {
    name: 'content-delivery',
    provides: 'content',
    dependsOn: ['cache', 'config-store', 'schema-mapping', 'data-connector'],

    async init(c) {
      ctx = c;
    },

    routes: [
      {
        method: 'GET',
        path: '/datasources',
        async handler() {
          // TODO(M2): filter by the session's departments.
          return ctx.services.get('core').listDataSources();
        },
      },
      {
        method: 'GET',
        path: '/datasources/:dataSource/patients',
        async handler({ params, query }) {
          const limit = Math.min(Number(query.get('limit') ?? 50), 500);
          const offset = Number(query.get('offset') ?? 0);
          return cached('patients', params.dataSource, { limit, offset }, async () => {
            const p = await ctx.services.get('mapping').resolveEntity(params.dataSource, 'patient');
            // Skeleton query; M1 replaces it with a built-in data definition ("patients.list").
            const sql = `SELECT ${p.fields.id} AS id, ${p.fields.birthYear} AS birth_year FROM ${p.table} ORDER BY ${p.key} LIMIT ? OFFSET ?`;
            const { rows } = await ctx.services.get('data').query(params.dataSource, sql, [limit, offset]);
            return { items: rows, limit, offset };
          });
        },
      },
      {
        // Executes a named data definition with bound parameters.
        method: 'POST',
        path: '/data/:definition',
        async handler({ params, body }) {
          const def = await ctx.services.get('config').get('datadefs', params.definition);
          if (!def) throw Object.assign(new Error(`Unknown data definition "${params.definition}"`), { status: 404 });
          const values = bindParams(def, body?.params ?? {});
          // TODO(M1): translate def.query via schema-mapping for the data source's kind and run it.
          throw Object.assign(new Error(`Executing data definitions is not implemented yet (${def.id}, ${Object.keys(values)})`), {
            status: 501,
          });
        },
      },
    ],
  };
}

/**
 * Validate parameters against a definition: required ones present, defaults applied,
 * unknown ones rejected.
 * @param {{ params?: Record<string, { required?: boolean, default?: any }> }} def
 * @param {Record<string, any>} given
 */
export function bindParams(def, given) {
  const spec = def.params ?? {};
  for (const name of Object.keys(given)) {
    if (!(name in spec)) throw Object.assign(new Error(`Unknown parameter "${name}"`), { status: 400 });
  }
  /** @type {Record<string, any>} */
  const out = {};
  for (const [name, p] of Object.entries(spec)) {
    const value = given[name] ?? p.default;
    if (value === undefined && p.required) throw Object.assign(new Error(`Missing parameter "${name}"`), { status: 400 });
    if (value !== undefined) out[name] = value;
  }
  return out;
}
