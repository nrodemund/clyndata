# Modules

Every backend capability is a **module**. Modules live in `backend/modules/<name>`
and are npm workspaces (`@clyndata/<name>`). Python modules live in
`backend/python/` and expose the same contract over HTTP.

## Module contract

A module's entry point (`src/index.js`) default-exports a factory:

```js
/** @type {import('@clyndata/core').ModuleFactory} */
export default function createModule() {
  return {
    name: 'cache',                 // unique, kebab-case
    dependsOn: ['config-store'],   // started first, resolvable via ctx.services
    provides: 'cache',             // service name other modules can request

    async init(ctx) {},            // read config, create resources
    async start() {},              // begin serving (listen, connect, warm up)
    async stop() {},               // release resources, drain connections
    async health() { return { status: 'ok' }; },

    api: { /* service methods exposed to other modules */ },
    routes: [ /* optional HTTP routes mounted by the gateway */ ],
  };
}
```

`ctx` contains:

| Field | Purpose |
| --- | --- |
| `ctx.config` | the module's config section (`modules.<name>`) merged with defaults |
| `ctx.globalConfig` | the full resolved configuration (read-only) |
| `ctx.services` | service registry: `get(name)` returns a local or remote proxy |
| `ctx.logger` | structured logger with the module name attached |
| `ctx.runtime` | runtime info: instance id, run mode, loaded modules |

Lifecycle: the runtime orders modules by `dependsOn`, calls `init()` on all
of them, then `start()`. On shutdown it calls `stop()` in reverse order.

## Module overview

### gateway
HTTP endpoint of **every** node, so it is always loaded, even with
`--modules`. It owns the HTTP server, mounts the `routes` of all locally
loaded modules under `/api`, answers `/rpc/<service>/<method>` calls from
remote proxies, checks session tokens, applies rate
limits and serves the built frontend (`frontend/dist`) in minimal mode. In
production you can put the SPA on a CDN or reverse proxy instead.

### session-orchestrator
User sessions and authentication. Supports local users in the config store
and OIDC/SAML later. Issues and validates session tokens, stores session
state in the cache (L2 in multi-instance setups), and resolves a user's
**permission scope**, i.e. which datasets, units and patients the user may
see. The scope is part of every content cache key.

### content-delivery
Builds the **view payloads** the frontend renders: patient lists, patient
header, timeline, flowsheet (vitals or labs grid), medication chart and
documents. It is the only module that combines schema-mapping, data-connector
and cache. It is stateless and CPU-light, so it is the main module to scale
out.

### cache
Tiered cache service with `get`, `set`, `del`, `wrap(key, ttl, fn)` and
`invalidate(tag)`. L1 is an in-process LRU (always on). L2 is Redis
(optional) and is shared between instances. It also supports single-flight
request coalescing, so concurrent misses on the same key trigger only one
query. See [caching.md](caching.md).

### config-store
Persistent, versioned configuration: datasets, connection definitions, active
profile, view definitions, users and roles, UI settings. Drivers: **SQLite**
(default, file in `config/`) and **PostgreSQL** (shared, for
multi-instance setups). It exposes a config version so that other instances
can detect changes and hot-reload.

### data-connector
Connects to the **target dataset** through a dialect adapter
(`mssql`, `postgres`, `mysql`, `sqlite`). It handles pooling, statement
timeouts, read-only enforcement, parameter binding and paging. Native drivers
load lazily, so you only install the driver you use. See
[data-sources.md](data-sources.md).

### schema-mapping
Loads **data-model profiles** such as OMOP CDM 5.4 and translates the
abstract clyndata view model (patient, encounter, observation, measurement,
medication, …) into dialect-neutral query definitions. A profile is
configuration (JSON) and can be extended or overridden per installation.

### Python modules (optional)
These are for workloads that suit Python: analytics, scores (SOFA, APACHE),
NLP on notes, ML. They implement the contract as a small HTTP service
(`/health`, `/rpc/<method>`) and are registered in the config as remote
modules. See `backend/python/README.md`.

## Adding a module

1. Copy `backend/modules/cache` as a template to `backend/modules/<name>`.
2. Set `"name": "@clyndata/<name>"` in its `package.json`.
3. Implement the factory in `src/index.js`.
4. Add the module to `modules.enabled` in `config/clyndata.json`.
5. Document it in this file.
