// @ts-check
export { loadConfig, DEFAULT_CONFIG } from './config.js';
export { createLogger } from './logger.js';
export { ServiceRegistry } from './registry.js';
export { Runtime } from './runtime.js';
export { ACCESS_LEVELS, isAccessLevel, levelAtLeast, normalLevel } from './access.js';
/** @typedef {import('./access.js').AccessLevel} AccessLevel */
export { resolveSecret, resolveSecrets, maskSecrets } from './secrets.js';
export { Metrics } from './metrics.js';
export { resolveTime } from './time.js';
export { createServer } from './server.js';
export { toUtcIso, utcToZonedNaive, tzOffsetMs } from './time.js';
export { coerceKey, KEY_TYPES, DEFAULT_KEY_TYPES } from './keys.js';
export { httpError, describeError } from './errors.js';
export { validate, assertValid } from './json-schema.js';
export { SCHEMAS } from './schemas/index.js';

/**
 * @typedef {object} ModuleContext
 * @property {Record<string, any>} config        this module's section (`modules.<name>`)
 * @property {Readonly<Record<string, any>>} globalConfig full resolved configuration
 * @property {import('./registry.js').ServiceRegistry} services
 * @property {import('./logger.js').Logger} logger
 * @property {{ instanceId: string, mode: string, modules: string[], configDir: string }} runtime
 */

/**
 * @typedef {object} Route
 * @property {'GET'|'POST'|'PUT'|'PATCH'|'DELETE'} method
 * @property {string} path   path below /api, e.g. "/patients/:id"
 * @property {(req: { params: Record<string,string>, query: URLSearchParams, body: any, headers: Record<string, any>, session: any, requestId: string, logger: import('./logger.js').Logger }) => Promise<any>} handler
 * @property {boolean} [public] true = no session required
 * @property {import('./access.js').AccessLevel} [level] minimum active access level (config mode)
 */

/**
 * @typedef {object} ClyndataModule
 * @property {string} name
 * @property {string[]} [dependsOn]
 * @property {string} [provides]
 * @property {(ctx: ModuleContext) => Promise<void>} [init]
 * @property {() => Promise<void>} [start]
 * @property {() => Promise<void>} [stop]
 * @property {() => Promise<{ status: 'ok'|'degraded'|'down', [k: string]: any }>} [health]
 * @property {Record<string, (...args: any[]) => any>} [api]
 * @property {Route[]} [routes]
 */

/** @typedef {() => ClyndataModule} ModuleFactory */
