// @ts-check
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/**
 * schema-mapping: loads data-model profiles (config/profiles/*.json, plus
 * overrides from the config store namespace "profiles") and resolves view-model
 * entities to physical tables/columns for a dataset.
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createSchemaMapping() {
  /** @type {Map<string, any>} */
  const profiles = new Map();
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;

  return {
    name: 'schema-mapping',
    provides: 'mapping',
    dependsOn: ['config-store'],

    async init(c) {
      ctx = c;
      const dir = resolve(ctx.runtime.configDir, 'profiles');
      const files = await readdir(dir).catch(() => []);
      for (const f of files.filter((f) => f.endsWith('.json'))) {
        const profile = JSON.parse(await readFile(resolve(dir, f), 'utf8'));
        profiles.set(profile.id, profile);
      }
      ctx.logger.info('profiles loaded', { profiles: [...profiles.keys()] });
    },

    async health() {
      return { status: profiles.size ? 'ok' : 'degraded', profiles: [...profiles.keys()] };
    },

    api: {
      listProfiles: () => [...profiles.values()].map((p) => ({ id: p.id, label: p.label })),

      /** @param {string} id */
      getProfile: (id) => profiles.get(id),

      /**
       * Physical mapping of a view-model entity for a dataset, with the
       * dataset's schema names substituted for the profile's schema roles.
       * TODO(M1): merge per-installation overrides from config store "profiles/<datasetId>".
       * @param {string} datasetId
       * @param {string} entity  e.g. "measurement"
       */
      async resolveEntity(datasetId, entity) {
        const ds = await ctx.services.get('config').get('datasets', datasetId);
        if (!ds) throw new Error(`Unknown dataset "${datasetId}"`);
        const profile = profiles.get(ds.profile);
        if (!profile) throw new Error(`Dataset "${datasetId}" uses unknown profile "${ds.profile}"`);
        const def = profile.entities[entity];
        if (!def) throw new Error(`Profile "${profile.id}" has no entity "${entity}"`);
        const [role, table] = def.table.split('.');
        return { ...def, table: `${ds.schemas?.[role] ?? role}.${table}` };
      },
    },
  };
}
