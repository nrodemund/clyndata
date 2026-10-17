// @ts-check
import { resolve } from 'node:path';
import { resolveSecret } from '@clyndata/core';
import { createVersionedDocs } from './versioned.js';
import { importSeed, exportSeed } from './seed.js';

/**
 * config-store: persistent, versioned configuration.
 * Drivers share one interface: get, set, list, version, close.
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createConfigStore() {
  /** @type {import('./drivers/sqlite.js').ConfigDriver} */
  let driver;
  /** @type {ReturnType<typeof createVersionedDocs>} */
  let docs;
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;
  /** @type {NodeJS.Timeout | undefined} */
  let sweeper;

  return {
    name: 'config-store',
    provides: 'config',

    async init(c) {
      ctx = c;
      const cfg = ctx.globalConfig.configStore ?? {};
      if (cfg.driver === 'postgres') {
        const { createPostgresDriver } = await import('./drivers/postgres.js');
        driver = await createPostgresDriver(cfg.url && resolveSecret(cfg.url, { configDir: ctx.runtime.configDir }));
      } else {
        const { createSqliteDriver } = await import('./drivers/sqlite.js');
        driver = createSqliteDriver(resolve(ctx.runtime.configDir, cfg.file ?? 'clyndata.config.sqlite'));
      }
      docs = createVersionedDocs(driver);
      ctx.logger.info('config store ready', { driver: cfg.driver ?? 'sqlite', version: await driver.version() });
      // Seed import happens in init, so items and views exist before other modules start.
      const seed = ctx.globalConfig.seed ?? {};
      if (seed.mode !== 'off' && seed.dir) {
        await importSeed(docs, resolve(ctx.runtime.configDir, seed.dir), seed.mode ?? 'missing', ctx.logger);
      }
    },

    async start() {
      sweeper = setInterval(() => driver.stateSweep().catch((err) => ctx.logger.warn('state sweep failed', { error: String(err) })), 60_000);
      sweeper.unref();
    },

    async stop() {
      clearInterval(sweeper);
      await driver?.close();
    },

    async health() {
      return { status: 'ok', version: await driver.version() };
    },

    api: {
      /** @param {string} ns @param {string} key */
      get: (ns, key) => driver.get(ns, key),
      /** @param {string} ns @param {string} key @param {any} value @param {string} [user] */
      set: (ns, key, value, user) => driver.set(ns, key, value, user),
      /** @param {string} ns */
      list: (ns) => driver.list(ns),
      version: () => driver.version(),
      epochs: () => driver.epochs(),

      // Versioned documents (items, views, datatypes): draft + published versions.
      /** @param {string} ns @param {string} id @param {{ version?: number, draft?: boolean }} [opts] */
      docGet: (ns, id, opts) => docs.get(ns, id, opts),
      /** @param {string} ns @param {string} id @param {any} doc @param {string} user */
      docSaveDraft: (ns, id, doc, user) => docs.saveDraft(ns, id, doc, user),
      /** @param {string} ns @param {string} id @param {string} user */
      docPublish: (ns, id, user) => docs.publish(ns, id, user),
      /** @param {string} ns @param {string} id @param {string} user */
      docDiscardDraft: (ns, id, user) => docs.discardDraft(ns, id, user),
      /** @param {string} ns @param {string} id */
      docHistory: (ns, id) => docs.history(ns, id),
      /** @param {string} ns */
      docList: (ns) => docs.list(ns),
      /** @param {string} dir @param {'missing' | 'overwrite'} mode */
      importSeed: (dir, mode) => importSeed(docs, dir, mode, ctx.logger),
      /** @param {string} dir @param {{ drafts?: boolean }} [opts] */
      exportSeed: (dir, opts) => exportSeed(docs, dir, opts),

      // Runtime state (sessions, grants): never evicted, survives restarts, shared via PostgreSQL.
      /** @param {string} key */
      stateGet: (key) => driver.stateGet(key),
      /** @param {string} key @param {any} value @param {number} ttlSeconds */
      stateSet: (key, value, ttlSeconds) => driver.stateSet(key, value, ttlSeconds),
      /** @param {string} key */
      stateDel: (key) => driver.stateDel(key),
      /** @param {string} domain */
      bumpEpoch: (domain) => driver.bumpEpoch(domain),
    },
  };
}
