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
    routes: [ /* optional HTTP routes mounted by the gateway;
                 { method, path, handler, public?, level? } — level = minimum active access level */ ],
  };
}
```

`ctx` contains:

| Field | Purpose |
| --- | --- |
| `ctx.config` | the module's config section (`modules.<name>`) merged with defaults |
| `ctx.globalConfig` | the full resolved configuration (read-only) |
| `ctx.services` | service registry: `get(name)` returns a local or remote proxy; always contains `core`, `metrics` and `runtime` |
| `ctx.logger` | structured logger with the module name attached |
| `ctx.runtime` | runtime info: instance id, run mode, loaded modules |

Lifecycle: the runtime orders modules by `dependsOn`, calls `init()` on all
of them, then `start()`. On shutdown it calls `stop()` in reverse order.

## Core services

The runtime registers these services before any module starts:

| Service | Purpose |
| --- | --- |
| `core` | named data sources and connections from the core config file; credentials only for granted modules (`connection(id, moduleName)`); masked config. See [core.md](core.md) |
| `metrics` | `count(name)`, `timing(name, ms, error?)`, `snapshot()`, shown in the admin console |
| `runtime` | instance info, loaded modules, aggregated health |

## Module overview

| Module | Service | Status |
| --- | --- | --- |
| gateway | – | HTTP server, router, session + level check, internal REST API (`/internal/v1`), NDJSON streaming, TLS, static frontend |
| admin-console | – | own port, token auth, overview page, stats and masked config |
| session-orchestrator | `session` | superuser login, autoLogin (minimal), config mode / levels, context grants |
| script-runner | `scripts` | sandboxed item code; trusted mode / cli only if enabled in the core config |
| content-delivery | `content` | items: batch query (NDJSON), grants, cache, executors, save rules, tests; views API |
| cache | `cache` | L1 LRU + single-flight; Redis L2 basic |
| config-store | `config` | SQLite driver; PostgreSQL stub |
| data-connector | `data` | connections of kind `sql`: sqlite works; pg / mssql / mysql stubs |
| schema-mapping | `mapping` | profile loading, entity resolution per data source |
| pacs *(planned)* | `pacs` | connections of kind `dicomweb`/`dimse` |

### gateway
HTTP endpoint of **every** node, so it is always loaded, even with
`--modules`. It owns the HTTP server and mounts the `routes` of all locally
loaded modules under `/api`. For each route it checks the session and the
required **active access level** (`route.level`). It also answers
`/internal/v1/services/<service>/<method>` calls from other nodes (off by default; token and/or mTLS), streams NDJSON results, records request timings,
and serves the built frontend (`frontend/dist`) in minimal mode.

### admin-console
Optional web console of the **core process** on its own port, independent of
the frontend. It provides basic config (masked) and profiling/statistics. See
[admin-console.md](admin-console.md).

### session-orchestrator
Login, sessions and **access levels** (viewer → superadmin). Also **typed
context grants**: request, narrowing check, derived grants and audit (see
[access-control.md](access-control.md)). It handles
entering and leaving **config mode**. By default there is a single superuser.
Departments, further users and OIDC/LDAP come later. Sessions are stored in
the cache (L2 in multi-instance setups). See [access-levels.md](access-levels.md).

### content-delivery
Serves **items** and **views** to the frontend (see [items.md](items.md)).
`POST /api/items/query` takes a batch of item requests for one granted
context and streams the results as NDJSON in completion order. For each item
it resolves the inheritance chain, checks the grant (narrowing only), binds
parameters, looks up the cache, and dispatches to the module handling the
item's read kind (`sql` → data-connector, `script`/`cli` → script-runner,
`dicomweb` → pacs, …). It then applies filters and sandboxed transforms,
validates the datatype, derives grants for produced contexts, caches and
audits. It also enforces the item save rules (code only by superadmins) and
runs item tests. It is stateless and the main module to scale out.

### script-runner
Runs item code (server transforms, `script` items) in **sandboxed child
processes**: Node's permission model (no file system, no child processes), a
fresh `vm` context per call, an empty environment, and time and memory limits.
**Trusted** (non-sandboxed) code and `cli` items run only for items listed in
`executors.trusted` in the core config file. Run it without network access in
production (see [items.md](items.md#code-and-sandboxing)).

### cache
Tiered cache service with `get`, `set`, `del`, `wrap(key, ttl, fn)` and
`invalidate(tag)`. L1 is an in-process LRU (always on). L2 is Redis
(optional) and is shared between instances. It also supports single-flight
request coalescing, so concurrent misses on the same key trigger only one
query. See [caching.md](caching.md).

### config-store
Persistent, versioned configuration edited in the frontend: views, data
definitions, departments, users, UI settings. Drivers: **SQLite** (default,
file in `config/`) and **PostgreSQL** (shared). A global config version lets
instances detect changes and hot-reload.

### data-connector
Handles connections of kind **`sql`** through dialect adapters (`mssql`,
`postgres`, `mysql`, `sqlite`). It gets data sources and credentials from
the `core` service, with one pool per connection. It handles statement
timeouts, read-only enforcement, parameter binding and paging. Native
drivers load lazily. See [data-sources.md](data-sources.md).

### schema-mapping
Loads **data-model profiles** such as OMOP CDM 5.4 and resolves entities
(patient, measurement, …) to physical tables and columns of a data source.
Profiles are configuration (JSON) and can be overridden per data source.

### Further kinds of data (e.g. PACS)
A new kind of system becomes a new module that registers for a connection
`kind` (for example `pacs` for `dicomweb`). It gets its connections from
`core`, and executes items whose `read` format fits that kind
(for example QIDO searches). Frontend element types such as an `image`/DICOM
viewer are added the same way, as plugins. Nothing in the core needs to
change.

### Python modules (optional)
These are for workloads that suit Python: analytics, scores (SOFA, APACHE),
NLP on notes, ML. They implement the contract as a small HTTP service
(`/health`, `/internal/v1/services/<service>/<method>`) and are registered as remote modules.
See `backend/python/README.md`.

## Adding a module

1. Copy `backend/modules/cache` as a template to `backend/modules/<name>`.
2. Set `"name": "@clyndata/<name>"` in its `package.json`.
3. Implement the factory in `src/index.js`.
4. Add it to `KNOWN_MODULES` (`backend/packages/core/src/runtime.js`) or list
   it in `modules.enabled`.
5. Document it in this file.
