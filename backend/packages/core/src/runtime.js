// @ts-check
import { randomUUID } from 'node:crypto';
import { createLogger } from './logger.js';
import { ServiceRegistry } from './registry.js';
import { Metrics } from './metrics.js';
import { createCoreService } from './core-service.js';
import { resolveSecret } from './secrets.js';

/** All modules shipped with clyndata, in a sensible default order. */
export const KNOWN_MODULES = [
  'config-store',
  'cache',
  'data-connector',
  'schema-mapping',
  'script-runner',
  'session-orchestrator',
  'content-delivery',
  'gateway',
  'admin-console',
];

/**
 * Loads, orders and runs modules in this process.
 */
export class Runtime {
  /** @type {import('./index.js').ClyndataModule[]} */
  modules = [];

  /**
   * @param {{ config: Record<string, any>, configDir: string }} resolved
   */
  constructor({ config, configDir }) {
    this.config = config;
    this.configDir = configDir;
    this.instanceId = `${config.instance?.name ?? 'clyndata'}-${randomUUID().slice(0, 8)}`;
    this.logger = createLogger(config.logging, { instance: this.instanceId });
    const internalToken = config.internal?.token ? resolveSecret(config.internal.token, { configDir }) : null;
    this.services = new ServiceRegistry(config.modules, internalToken);
    this.metrics = new Metrics();
    this.startedAt = new Date();
    // Core services exist before any module is initialized.
    this.services.register('core', createCoreService({ config, configDir, logger: this.logger.child({ module: 'audit' }) }));
    this.services.register('metrics', this.metrics);
  }

  /** Module names to load in this process. */
  enabledModuleNames() {
    const enabled = this.config.modules?.enabled ?? ['*'];
    const list = enabled.includes('*') ? KNOWN_MODULES : enabled;
    // The gateway is every node's HTTP endpoint (API routes, health, internal API), so it is always loaded.
    const withGateway = list.includes('gateway') ? list : [...list, 'gateway'];
    // A module configured with a url runs elsewhere.
    return withGateway.filter((/** @type {string} */ n) => !this.config.modules?.[n]?.url);
  }

  /** @param {string[]} [only]  load exactly these modules (CLI tasks), without the gateway */
  async load(only) {
    const names = only ?? this.enabledModuleNames();
    for (const name of names) {
      const mod = await import(`@clyndata/${name}`);
      this.modules.push(mod.default());
    }
    this.modules = topoSort(this.modules, this.services);
  }

  async start() {
    const moduleNames = this.modules.map((m) => m.name);
    for (const mod of this.modules) {
      const ctx = {
        config: this.config.modules?.[mod.name] ?? {},
        globalConfig: Object.freeze(structuredClone(this.config)),
        services: this.services,
        logger: this.logger.child({ module: mod.name }),
        runtime: { instanceId: this.instanceId, mode: this.config.mode, modules: moduleNames, configDir: this.configDir },
      };
      await mod.init?.(ctx);
      if (mod.api) this.services.register(mod.provides ?? mod.name, mod.api);
    }
    // The runtime itself is a service, e.g. for health aggregation and route mounting.
    this.services.register('runtime', {
      modules: () => this.modules,
      health: () => this.health(),
      info: () => ({
        instanceId: this.instanceId,
        mode: this.config.mode,
        modules: moduleNames,
        startedAt: this.startedAt.toISOString(),
      }),
    });
    for (const mod of this.modules) await mod.start?.();
    this.logger.info('clyndata started', { mode: this.config.mode, modules: moduleNames });
  }

  async stop() {
    for (const mod of [...this.modules].reverse()) {
      try {
        await mod.stop?.();
      } catch (err) {
        this.logger.error('stop failed', { module: mod.name, error: String(err) });
      }
    }
    this.logger.info('clyndata stopped');
  }

  async health() {
    /** @type {Record<string, any>} */
    const modules = {};
    for (const mod of this.modules) {
      try {
        modules[mod.name] = (await mod.health?.()) ?? { status: 'ok' };
      } catch (err) {
        modules[mod.name] = { status: 'down', error: String(err) };
      }
    }
    const statuses = Object.values(modules).map((m) => m.status);
    const status = statuses.includes('down') ? 'down' : statuses.includes('degraded') ? 'degraded' : 'ok';
    return { status, instanceId: this.instanceId, mode: this.config.mode, modules };
  }
}

/**
 * Order modules so dependencies start first. Dependencies that are not loaded
 * locally must be resolvable as remote services.
 * @param {import('./index.js').ClyndataModule[]} modules
 * @param {ServiceRegistry} services
 */
function topoSort(modules, services) {
  const byName = new Map(modules.map((m) => [m.name, m]));
  /** @type {import('./index.js').ClyndataModule[]} */
  const out = [];
  const state = new Map();
  /** @param {import('./index.js').ClyndataModule} m */
  const visit = (m) => {
    if (state.get(m.name) === 'done') return;
    if (state.get(m.name) === 'visiting') throw new Error(`Circular module dependency at "${m.name}"`);
    state.set(m.name, 'visiting');
    for (const dep of m.dependsOn ?? []) {
      const d = byName.get(dep);
      if (d) visit(d);
      else if (!services.has(dep)) throw new Error(`Module "${m.name}" depends on "${dep}", which is not loaded and has no modules.${dep}.url`);
    }
    state.set(m.name, 'done');
    out.push(m);
  };
  modules.forEach(visit);
  return out;
}
