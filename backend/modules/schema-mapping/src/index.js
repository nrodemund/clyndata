// @ts-check
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Profiles shipped with clyndata (part of the program, not of a project). */
const BUILTIN_DIR = fileURLToPath(new URL('../profiles/', import.meta.url));

/**
 * schema-mapping: loads data-model profiles and resolves entities to physical
 * tables/columns for a data source. Built-in profiles come with the program;
 * `<config dir>/profiles/*.json` adds project profiles or overrides built-in
 * ones with the same id (e.g. a local OMOP variant).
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
    
    async init(c) {
      ctx = c;
      /** @type {Record<string, string>} */
      const origin = {};
      for (const [source, dir] of [['built-in', BUILTIN_DIR], ['project', resolve(ctx.runtime.configDir, 'profiles')]]) {
        const files = await readdir(dir).catch(() => []);
        for (const f of files.filter((f) => f.endsWith('.json')).sort()) {
          const file = resolve(dir, f);
          let profile;
          try {
            profile = JSON.parse(await readFile(file, 'utf8'));
          } catch (err) {
            throw new Error(`Invalid profile ${file}: ${/** @type {Error} */ (err).message}`);
          }
          if (typeof profile?.id !== 'string' || typeof profile.entities !== 'object') {
            throw new Error(`Invalid profile ${file}: "id" and "entities" are required`);
          }
          profiles.set(profile.id, profile);
          origin[profile.id] = source;
        }
      }
      ctx.logger.info('profiles loaded', { profiles: origin });
    },

    async health() {
      return { status: profiles.size ? 'ok' : 'degraded', profiles: [...profiles.keys()] };
    },

    api: {
      listProfiles: () => [...profiles.values()].map((p) => ({ id: p.id, label: p.label })),

      /** @param {string} id */
      getProfile: (id) => profiles.get(id),

      /**
       * Types of context keys for a data source: profile `contextKeys`, overridden by
       * the data source's `contextKeys` (docs/access-control.md#typed-keys).
       * @param {string} dataSourceId
       */
      async contextKeyTypes(dataSourceId) {
        const ds = await ctx.services.get('core').dataSource(dataSourceId);
        return { ...(profiles.get(ds.profile)?.contextKeys ?? {}), ...(ds.contextKeys ?? {}) };
      },

      /**
       * Physical mapping of an entity for a data source, with the data
       * source's schema names substituted for the profile's schema roles.
       * TODO(M1): merge per-installation overrides from config store "profiles/<dataSourceId>".
       * @param {string} dataSourceId
       * @param {string} entity  e.g. "measurement"
       */
      async resolveEntity(dataSourceId, entity) {
        const ds = await ctx.services.get('core').dataSource(dataSourceId);
        const profile = profiles.get(ds.profile);
        if (!profile) throw new Error(`Data source "${dataSourceId}" uses unknown profile "${ds.profile}"`);
        const def = profile.entities[entity];
        if (!def) throw new Error(`Profile "${profile.id}" has no entity "${entity}"`);
        const [role, table] = def.table.split('.');
        return { ...def, table: `${ds.schemas?.[role] ?? role}.${table}` };
      },
    },
  };
}
