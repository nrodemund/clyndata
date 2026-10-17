// @ts-check

/**
 * L2 store on Redis. `ioredis` is an optional peer dependency (npm install ioredis).
 * Skeleton: get/set/del work, tag invalidation and pub/sub L1 eviction are TODO (M2).
 * @param {{ url?: string }} cfg
 * @param {{ info: (msg: string, data?: object) => void }} logger
 */
export async function createRedisStore(cfg, logger) {
  let Redis;
  try {
    // @ts-ignore optional peer dependency without bundled types
    ({ default: Redis } = await import('ioredis'));
  } catch {
    throw new Error('cache.l2.driver = "redis" requires the "ioredis" package: npm install ioredis');
  }
  const client = new Redis(cfg.url ?? 'redis://localhost:6379', { lazyConnect: false });
  logger.info('cache L2 redis enabled', { url: cfg.url });

  return {
    /** @param {string} key */
    async get(key) {
      const raw = await client.get(key);
      return raw === null ? undefined : JSON.parse(raw);
    },
    /**
     * @param {string} key
     * @param {any} value
     * @param {number} ttl
     * @param {string[]} [_tags]
     */
    async set(key, value, ttl, _tags) {
      await client.set(key, JSON.stringify(value), 'EX', ttl);
    },
    /** @param {string} key */
    async del(key) {
      await client.del(key);
    },
    /** @param {string} _tag */
    async invalidateTag(_tag) {
      // TODO(M2): tag sets in Redis + pub/sub broadcast to evict L1 on all instances.
    },
    async close() {
      await client.quit();
    },
  };
}
