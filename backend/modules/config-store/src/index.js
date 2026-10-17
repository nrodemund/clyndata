// @ts-check
import { resolve } from 'node:path';
import { resolveSecret } from '@clyndata/core';

/**
 * config-store: persistent, versioned configuration.
 * Drivers share one interface: get, set, list, version, close.
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createConfigStore() {
  /** @type {import('./drivers/sqlite.js').ConfigDriver} */
  let driver;

  return {
    name: 'config-store',
    provides: 'config',

    async init(ctx) {
      const cfg = ctx.globalConfig.configStore ?? {};
      if (cfg.driver === 'postgres') {
        const { createPostgresDriver } = await import('./drivers/postgres.js');
        driver = await createPostgresDriver(cfg.url && resolveSecret(cfg.url, { configDir: ctx.runtime.configDir }));
      } else {
        const { createSqliteDriver } = await import('./drivers/sqlite.js');
        driver = createSqliteDriver(resolve(ctx.runtime.configDir, cfg.file ?? 'clyndata.config.sqlite'));
      }
      ctx.logger.info('config store ready', { driver: cfg.driver ?? 'sqlite', version: await driver.version() });
    },

    async stop() {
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
      /** @param {string} domain */
      bumpEpoch: (domain) => driver.bumpEpoch(domain),
    },
  };
}
