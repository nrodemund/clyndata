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

    async init(ctx) {
      const { l1: l1Cfg = {}, l2: l2Cfg = {} } = ctx.globalConfig.cache ?? {};
      defaultTtl = l1Cfg.ttlSeconds ?? defaultTtl;
      l1 = new LruStore(l1Cfg.maxEntries ?? 10000);
      if (l2Cfg.driver === 'redis') l2 = await createRedisStore(l2Cfg, ctx.logger);
    },

    async stop() {
      await l2?.close();
    },

    async health() {
      return { status: 'ok', l1Size: l1.size, l2: l2 ? 'redis' : 'none', ...stats };
    },

    api: {
      get,
      set,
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
