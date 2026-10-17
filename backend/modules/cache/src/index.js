// @ts-check
import { LruStore } from './stores/lru.js';
import { createRedisStore } from './stores/redis.js';

/**
 * cache: L1 in-process LRU (always), L2 Redis (optional), single-flight loading.
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createCache() {
  /** @type {LruStore} */
  let l1;
  /** @type {Awaited<ReturnType<typeof createRedisStore>> | null} */
  let l2 = null;
  let defaultTtl = 300;
  /** @type {Map<string, Promise<any>>} */
  const inflight = new Map();
  const stats = { hits: 0, misses: 0 };
  /** Last seen epoch per cache domain; polled from the config store (docs/caching.md). */
  let epochs = /** @type {Record<string, number>} */ ({});
  /** @type {NodeJS.Timeout | undefined} */
  let poller;
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;

  /**
   * Reset a cache domain ("views", "items", "data", "grants", ...) on all instances:
   * local entries are dropped now, other instances follow at their next epoch poll.
   * @param {string} domain
   */
  async function resetDomain(domain) {
    epochs[domain] = await ctx.services.get('config').bumpEpoch(domain);
    l1.invalidateTag(`domain:${domain}`);
    return { domain, epoch: epochs[domain] };
  }

  /** Pull domain epochs; a changed epoch drops the local entries of that domain. */
  async function syncEpochs() {
    const latest = await ctx.services.get('config').epochs();
    for (const [domain, epoch] of Object.entries(latest)) {
      if (epochs[domain] !== undefined && epochs[domain] !== epoch) l1.invalidateTag(`domain:${domain}`);
    }
    epochs = latest;
  }

  /** @param {string} key */
  async function get(key) {
    const local = l1.get(key);
    if (local !== undefined) return stats.hits++, local;
    if (l2) {
      const remote = await l2.get(key);
      if (remote !== undefined) {
        l1.set(key, remote, defaultTtl);
        return stats.hits++, remote;
      }
    }
    stats.misses++;
    return undefined;
  }

  /**
   * @param {string} key
   * @param {any} value
   * @param {{ ttl?: number, tags?: string[] }} [opts]
   */
  async function set(key, value, opts = {}) {
    const ttl = opts.ttl ?? defaultTtl;
    l1.set(key, value, ttl, opts.tags);
    await l2?.set(key, value, ttl, opts.tags);
  }

  return {
    name: 'cache',
    provides: 'cache',
    dependsOn: ['config-store'],

    async init(c) {
      ctx = c;
      const { l1: l1Cfg = {}, l2: l2Cfg = {} } = ctx.globalConfig.cache ?? {};
      defaultTtl = l1Cfg.ttlSeconds ?? defaultTtl;
      l1 = new LruStore(l1Cfg.maxEntries ?? 10000);
      if (l2Cfg.driver === 'redis') l2 = await createRedisStore(l2Cfg, ctx.logger);
    },

    async start() {
      await syncEpochs();
      const seconds = ctx.globalConfig.cache?.epochPollSeconds ?? 10;
      poller = setInterval(() => syncEpochs().catch((err) => ctx.logger.warn('epoch sync failed', { error: String(err) })), seconds * 1000);
      poller.unref();
    },

    async stop() {
      clearInterval(poller);
      await l2?.close();
    },

    async health() {
      return { status: 'ok', l1Size: l1.size, l2: l2 ? 'redis' : 'none', ...stats, epochs };
    },

    routes: [
      {
        method: 'POST',
        path: '/cache/reset',
        level: 'admin',
        async handler({ body, session }) {
          const domains = body?.domain === 'all' ? ['views', 'items', 'data', 'grants'] : [String(body?.domain ?? '')];
          if (!domains.every((d) => /^[a-z][a-z0-9-]{0,31}$/.test(d))) throw Object.assign(new Error('invalid domain'), { status: 400 });
          ctx.logger.info('cache domain reset', { user: session.user, domains });
          return Promise.all(domains.map(resetDomain));
        },
      },
    ],

    api: {
      get,
      set,
      /**
       * Current epoch of a cache domain (as last polled). Include it in keys of that domain.
       * @param {string} domain
       */
      epoch: (domain) => epochs[domain] ?? 0,
      resetDomain,
      /** Re-read domain epochs now (after this instance changed configuration). */
      refreshEpochs: () => syncEpochs(),
      /** @param {string} key */
      async del(key) {
        l1.delete(key);
        await l2?.del(key);
      },
      /** @param {string} tag */
      async invalidate(tag) {
        l1.invalidateTag(tag);
        await l2?.invalidateTag(tag);
      },
      /**
       * Get or load. Concurrent misses for the same key share one load.
       * @template T
       * @param {string} key
       * @param {{ ttl?: number, tags?: string[] }} opts
       * @param {() => Promise<T>} load
       * @returns {Promise<T>}
       */
      async wrap(key, opts, load) {
        const cached = await get(key);
        if (cached !== undefined) return cached;
        let pending = inflight.get(key);
        if (!pending) {
          pending = load()
            .then(async (value) => (await set(key, value, opts), value))
            .finally(() => inflight.delete(key));
          inflight.set(key, pending);
        }
        return pending;
      },
    },
  };
}
