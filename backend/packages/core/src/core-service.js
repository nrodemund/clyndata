// @ts-check
import { resolveSecrets, maskSecrets } from './secrets.js';

/** Default module handling each connection kind (used when a connection has no `grants`). */
export const KIND_HANDLERS = {
  sql: 'data-connector',
  dicomweb: 'pacs',
  dimse: 'pacs',
  fhir: 'fhir',
};

/**
 * The `core` service: named data sources and connections from the core config
 * file, with least-privilege secret resolution. See docs/core.md.
 * @param {{ config: Record<string, any>, configDir: string, env?: Record<string, string | undefined> }} opts
 */
export function createCoreService({ config, configDir, env }) {
  const connections = config.connections ?? {};
  const dataSources = config.dataSources ?? {};

  /** @param {string} id */
  function connectionDef(id) {
    const def = connections[id];
    if (!def) throw Object.assign(new Error(`Unknown connection "${id}"`), { status: 404 });
    return def;
  }

  /**
   * @param {Record<string, any>} def
   * @param {string} moduleName
   */
  function isGranted(def, moduleName) {
    const grants = def.grants ?? [KIND_HANDLERS[/** @type {keyof KIND_HANDLERS} */ (def.kind)]];
    return grants.includes(moduleName);
  }

  return {
    /** Data sources without secrets, for lists in the frontend. */
    listDataSources() {
      return Object.entries(dataSources).map(([id, ds]) => ({
        id,
        label: ds.label ?? id,
        profile: ds.profile,
        kind: connections[ds.connection]?.kind,
        managedBy: 'file',
      }));
    },

    /** @param {string} id */
    dataSource(id) {
      const ds = dataSources[id];
      if (!ds) throw Object.assign(new Error(`Unknown data source "${id}"`), { status: 404 });
      return { id, managedBy: 'file', ...structuredClone(ds) };
    },

    /**
     * Connection definition. Credentials are resolved only for granted modules;
     * everyone else gets a masked copy.
     * @param {string} id
     * @param {string} moduleName  the requesting module
     */
    connection(id, moduleName) {
      const def = connectionDef(id);
      if (isGranted(def, moduleName)) return { id, ...resolveSecrets(def, { configDir, env }) };
      return { id, ...maskSecrets(def) };
    },

    /** Resolved config with all secrets masked (admin console). */
    maskedConfig() {
      return maskSecrets(config);
    },
  };
}
