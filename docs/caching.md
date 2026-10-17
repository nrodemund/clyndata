# Caching

Clinical views are read much more often than the underlying data changes, so
caching is the main lever for speed at scale. The invalidation model is kept
deliberately **simple**: no push to the frontend, and it is fine if caches
take a few seconds (up to a minute) to follow a change.

## Tiers

| Tier | Where | Default | Purpose |
| --- | --- | --- | --- |
| **L1** | in-process LRU (per instance) | on | sub-millisecond hits for hot keys, no network |
| **L2** | Redis (or compatible, e.g. Valkey/KeyDB) | off | shared between instances: sessions, grants, item results |
| *(L3)* | source systems / read replicas | — | source of truth |

Lookup order is L1 → L2 → loader. A value loaded from L2 is copied into L1.
Concurrent misses on the same key share one load (single-flight).

## API

```js
const cache = ctx.services.get('cache');

await cache.get(key);
await cache.set(key, value, { ttl: 60, tags: ['domain:data', 'patient:icu:42'] });
await cache.wrap(key, { ttl: 60, tags }, () => load()); // get-or-load, single-flight
await cache.invalidate('patient:icu:42');              // by tag
cache.epoch('data');                                   // current epoch of a domain
await cache.resetDomain('items');                      // reset a domain on all instances
```

## State vs. cache

**Sessions and grants are not cache entries.** They live in the config
store's state table: they are never evicted by cached data, they survive
restarts, and they are shared between instances. A short in-memory memo (2 s)
avoids a database round trip per request. The cache only holds data that can
be recomputed.

## Cache domains

Every entry belongs to a **domain** (tag `domain:<name>`):

| Domain | Content | Key contains |
| --- | --- | --- |
| `views` | view documents | epoch + view id + version |
| `items` | resolved items (inheritance applied) | epoch + item id |
| `data` | item results | epoch + item fingerprint + bound values + params + narrowed context |

Each domain has an **epoch** (a counter in the config store). A cache key
includes the epoch of its domain, so raising the epoch makes all old entries
unreachable, and they simply age out.

- **Saving configuration** bumps the epoch of the same name automatically,
  and the saving instance re-reads its epochs at once. For
  example, saving an item bumps `items`, and publishing a view bumps `views`.
  Item results also change keys automatically, because the key contains the
  item's resolved definition.
- **Domain reset:** `POST /api/cache/reset { "domain": "data" | "items" |
  "views" | "all" }` (admin) bumps the epoch and drops the local
  entries at once.
- **Other instances** poll the epochs every `cache.epochPollSeconds`
  (default 10 s) and drop the local entries of changed domains. So all
  instances follow a change within seconds, with no message bus needed. With
  Redis (L2), a pub/sub broadcast can shorten this later. That is optional.

## Frontend: reload instead of push

Configuration (views, items) is **not pushed** to browsers. It is loaded when
the page is reloaded, or when a view polls for it (`reloadSeconds` in the view
document, e.g. GenericPlotView reloads its configuration every minute).

**F5 as admin/superadmin bypasses caches:** after a browser reload, the
frontend sends `x-clyndata-reload: 1` with its first requests for about 10
seconds. For sessions at admin level or higher, the backend then skips cache
reads (results are still written). Lower levels ignore the header. This makes
testing configuration changes simple.

## Item results

- The TTL comes from the item (`cache.ttlSeconds`, default 60 s), or
  `cache: false` disables caching.
- Relative time ranges (`-24h` … `now`) are resolved on the server and
  **quantized inward** to `timeQuantumSeconds` (default 60 s). Repeated
  requests within a minute therefore produce the same key, and the window never
  exceeds a time-bounded grant. The newest data can lag by up to one quantum.
- **Access is checked before the cache lookup.** A result can be shared by
  users because its key contains exactly the narrowed context it was computed
  for, and each user must hold a grant that covers it.

## Safety

- Cache entries contain patient data. Run Redis in a private network with
  authentication and TLS, and use encryption at rest where required.
- Grants are stored per user and checked on every request, including cache
  hits.
