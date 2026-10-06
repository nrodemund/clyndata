// @ts-check
import { createHash } from 'node:crypto';

/**
 * content-delivery: builds view payloads for the frontend from mapped data,
 * cached by (config version, dataset, view, params).
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createContentDelivery() {
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;

  /**
   * @param {string} view
   * @param {string} datasetId
   * @param {Record<string, any>} params
   * @param {() => Promise<any>} build
   */
  async function cached(view, datasetId, params, build) {
    const version = await ctx.services.get('config').version();
    // TODO(M2): include the session's permission scope hash in the key.
    const hash = createHash('sha1').update(JSON.stringify(params)).digest('hex').slice(0, 16);
    const key = `cd:${version}:${datasetId}:${view}:${hash}`;
    const tags = params.patientId ? [`patient:${datasetId}:${params.patientId}`] : [];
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
        path: '/datasets',
        async handler() {
          const list = await ctx.services.get('config').list('datasets');
          return list.map(({ key, value }) => ({ id: key, label: value.label ?? key, profile: value.profile }));
        },
      },
      {
        method: 'GET',
        path: '/datasets/:dataset/patients',
        async handler({ params, query }) {
          const limit = Math.min(Number(query.get('limit') ?? 50), 500);
          const offset = Number(query.get('offset') ?? 0);
          return cached('patients', params.dataset, { limit, offset }, async () => {
            const mapping = ctx.services.get('mapping');
            const data = ctx.services.get('data');
            const p = await mapping.resolveEntity(params.dataset, 'patient');
            // Skeleton query; M1 replaces this with the dialect-neutral query builder.
            const sql = `SELECT ${p.fields.id} AS id, ${p.fields.birthYear} AS birth_year FROM ${p.table} ORDER BY ${p.key} LIMIT ? OFFSET ?`;
            const { rows } = await data.query(params.dataset, sql, [limit, offset]);
            return { items: rows, limit, offset };
          });
        },
      },
      {
        method: 'GET',
        path: '/datasets/:dataset/patients/:patientId/timeline',
        async handler({ params, query }) {
          const window = { from: query.get('from'), to: query.get('to') };
          return cached('timeline', params.dataset, { patientId: params.patientId, ...window }, async () => {
            // TODO(M1): encounters, measurements, medication within window.
            return { patientId: params.patientId, window, tracks: [] };
          });
        },
      },
    ],
  };
}
