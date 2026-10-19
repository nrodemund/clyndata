// @ts-check
import { appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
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
 * @param {{ config: Record<string, any>, configDir: string, env?: Record<string, string | undefined>,
 *   logger?: import('./logger.js').Logger }} opts
 */
export function createCoreService({ config, configDir, env, logger }) {
  const auditFile = config.audit?.file ? resolve(configDir, config.audit.file) : null;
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
        ...(ds.defaultView ? { defaultView: ds.defaultView } : {}),
        ...(ds.pinnedPatients ? { pinnedPatients: structuredClone(ds.pinnedPatients) } : {}),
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
      if (isGranted(def, moduleName)) {
        try {
          return { id, ...resolveSecrets(def, { configDir, env }) };
        } catch (err) {
          // Name of the missing variable/file only in the server log, not in responses.
          logger?.error('connection secret not available', { connection: id, error: /** @type {Error} */ (err).message });
          throw Object.assign(new Error(`connection "${id}": a configured secret is not available (see server log)`), {
            status: 503,
            code: 'data_source_misconfigured',
          });
        }
      }
      return { id, ...maskSecrets(def) };
    },

    /**
     * Record an audit event (grants, data access, writes, config changes).
     * Written as JSON lines to `audit.file` (if configured) and to the log.
     * TODO(M2): pluggable audit sinks (database, SIEM) with retention as required by law.
     * @param {{ action: string, user?: string, [k: string]: any }} event
     */
    async audit(event) {
      const entry = { time: new Date().toISOString(), ...event };
      logger?.info('audit', entry);
      if (auditFile) await appendFile(auditFile, JSON.stringify(entry) + '\n');
    },

    /** Resolved config with all secrets masked (admin console). */
    maskedConfig() {
      return maskSecrets(config);
    },
  };
}
