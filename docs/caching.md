# Caching

Clinical views are read much more often than the underlying data changes, so
caching is the main lever for speed at scale.

## Tiers

| Tier | Where | Default | Purpose |
| --- | --- | --- | --- |
| **L1** | in-process LRU (per instance) | on | sub-millisecond hits for hot keys, no network |
| **L2** | Redis (or compatible, e.g. Valkey/KeyDB) | off | shared between instances; sessions, view payloads |
| *(L3)* | target DB / read replicas | — | source of truth |

Lookup order is L1 → L2 → loader. A value loaded from L2 is copied into L1.

## API

```js
const cache = ctx.services.get('cache');

await cache.get(key);
await cache.set(key, value, { ttl: 60, tags: ['patient:42'] });
await cache.del(key);
await cache.invalidate('patient:42');            // by tag
await cache.wrap(key, { ttl: 60 }, () => load()); // get-or-load, single-flight
```

## Keys

Keys are namespaced and deterministic:

```
cd:{configVersion}:{dataSource}:{definition|view}:{scopeHash}:{paramsHash}
```

- `configVersion`: when the configuration changes, keys change too, so old
  entries simply expire.
- `scopeHash`: the user's permission scope. A cached payload is only served
  to users with the same scope.

## Invalidation

- **TTL** is the baseline for every entry. Clinical data is "near real-time",
  and TTLs are configured per view.
- **Tags** allow targeted invalidation, for example when a change-data feed
  reports new data for a patient (planned).
- **Config changes** bump `configVersion`, which implicitly invalidates
  everything.
- With L2 enabled, invalidations are broadcast over Redis pub/sub so that all
  instances drop their L1 entries.

## Safety

- Cache entries contain patient data. Run Redis in a private network with
  authentication and TLS, and use encryption at rest where required.
- Never cache across permission scopes (see `scopeHash`).
