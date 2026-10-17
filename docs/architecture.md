# Architecture

## Goals

1. **Read-mostly clinical viewer.** clyndata shows data from existing
   clinical systems: one or more named **data sources** (OMOP databases, PACS,
   …). It does not own the clinical data, and the sources are read-only.
2. **Backend agnostic.** The kind of system (SQL, DICOMweb, …), the
   engine (MSSQL, PostgreSQL, MySQL, SQLite) and the data model (OMOP CDM,
   custom schemas) are configuration.
3. **Fully modular.** Every capability is a module behind one contract.
   Modules can be replaced, removed or added.
4. **Horizontal scalability.** Any module can run as several stateless
   instances on several servers. Shared state lives only in the cache (Redis)
   and the config store (PostgreSQL).
5. **Scalable complexity.** The minimal setup is one process with no external
   services. Every external dependency is opt-in.
6. **Configured in the frontend.** Views are versioned JSON documents built
   from modular elements. Privileged users edit them in the frontend, in an
   explicitly entered config mode ([views.md](views.md),
   [access-levels.md](access-levels.md)).

## Core and modules

The **core process** owns the core config file (connections, credentials,
data sources, auth), the config store, the module registry and the optional
**admin console**. Every other module runs inside the core process or
connects to it. Modules receive configuration and, only if granted, the
credentials of a connection from the core. See [core.md](core.md).

```
 frontend (Vue) ──/api──▶ gateway ──▶ session-orchestrator (levels, config mode)
                                  └─▶ content-delivery ──▶ items (grant check, cache)
                                                          ├─▶ data-connector (kind sql) ──▶ OMOP DBs
                                                          ├─▶ script-runner (script / cli, sandbox)
                                                          └─▶ pacs (kind dicomweb, planned) ──▶ PACS
 admin console (own port) ──▶ core: registry, metrics, masked config

## High-level view

```
                ┌────────────────────────────────────────────┐
  Browser ───▶  │  frontend (Vue SPA, static files / CDN)    │
                └───────────────┬────────────────────────────┘
                                │ HTTPS  /api/*
                ┌───────────────▼────────────────┐
                │ gateway  (N instances, LB)     │  session + access level check, routing
                └───────┬───────────────┬────────┘
                        │               │
       ┌────────────────▼──┐   ┌────────▼─────────────┐
       │ session-          │   │ content-delivery     │  builds view payloads
       │ orchestrator      │   │ (N instances)        │  (items)             
       └────────┬──────────┘   └───┬───────────┬──────┘
                │                  │           │
                │          ┌───────▼──┐   ┌────▼──────────┐
                │          │ cache    │   │ schema-mapping│  profile: OMOP → view model
                │          │ L1 / L2  │   └────┬──────────┘
                │          └───────┬──┘        │
                │                  │      ┌────▼──────────┐
                │                  │      │ data-connector│  mssql | postgres | mysql | sqlite
                │                  │      └────┬──────────┘
                │                  │           │
      ┌─────────▼──────┐     ┌─────▼────┐  ┌───▼──────────────┐
      │ config-store   │     │ Redis    │  │ data sources     │
      │ SQLite / PG    │     │(optional)│  │ (e.g. OMOP CDM)  │
      └────────────────┘     └──────────┘  └──────────────────┘
```

## Run modes

All modes use the same code. Only the configuration differs.

| Mode | Processes | External services | Use case |
| --- | --- | --- | --- |
| **minimal** | 1 (all modules) | none (SQLite config, in-memory cache) | laptop, demo, small ward |
| **standard** | 1–n identical all-in-one processes behind a LB | Redis, PostgreSQL config store | hospital installation |
| **distributed** | modules split across servers, each scaled on its own | Redis, PostgreSQL, optional message bus | large or multi-site load |

### Service registry and transport

Modules never import each other directly. They ask the runtime for a
service:

```js
const cache = ctx.services.get('cache');
await cache.get(key);
```

The runtime chooses the transport:

- **local:** the module is loaded in this process, so you get a direct
  in-memory reference with zero overhead.
- **remote:** the module runs elsewhere, so you get a proxy with the same
  interface that calls the remote instance over HTTP/JSON. A message bus
  such as NATS or Redis streams is a possible later transport. The remote
  endpoints come from `modules.<name>.url` in the configuration.

So you can split a deployment by changing configuration only.

## Request flow (example: GenericPlotView with five traces)

1. The frontend opens a patient view. It requests a **grant** for the typed
   context `{ type: patient, dataSource: icu, patientid: 7 }`. The grant is
   audited and cached.
2. The plot element requests its items in **one batch**:
   `POST /api/items/query { grant, context: { patientid, timerange: -24h..now },
   requests: [RR_Art_Syst, RR_Art_Dia, BodyTemperature, HeartRate, Urine] }`.
3. **gateway** validates the session (a cache hit) and the route's access
   level, then hands over to **content-delivery**.
4. For each item, in parallel: resolve the item (cache domain `items`), then
   **check the grant** and narrow the context, which must not expand. Then bind
   the parameters and look up the result cache. Urine is in the cache, so it
   is streamed back immediately.
5. RR_Art_Syst is not cached. **data-connector** runs its SQL with
   credentials from the core, with TLS, pooling, timeouts and read-only
   access. The rows are shaped into an irregular time series and filtered.
   Server transforms (e.g. °F→°C for BodyTemperature) run in the
   **script-runner** sandbox. The result is validated, cached and streamed.
6. The frontend renders each trace as soon as its line arrives. Client
   post-processing (e.g. hourly sums for Urine) runs in a sandboxed Web
   Worker.

## State and scalability rules

- Modules are **stateless** between requests. Session state goes in
  session-orchestrator → cache L2. Configuration goes in config-store.
- Any instance must be able to answer any request (no sticky sessions).
- Expensive work is **cacheable by key** and **idempotent**.
- Config changes are versioned. Instances notice new versions by polling the
  config version, or through Redis pub/sub when L2 is present, and then
  reload.
- Heavy or long-running computations, for example in Python, run as separate
  worker modules so they never block the request path.

## Technology choices (summary)

| Concern | Choice | Notes |
| --- | --- | --- |
| Frontend | Vue 3, Vite, TypeScript, Vue Router, Pinia | HTML5 SPA, static deployable |
| Backend runtime | Node.js ≥ 22 (ESM) | no framework required for minimal mode |
| Optional workers | Python ≥ 3.11 | same module contract over HTTP |
| Config store | SQLite (`node:sqlite`) / PostgreSQL | see [configuration.md](configuration.md) |
| Cache | in-process LRU / Redis | see [caching.md](caching.md) |
| Target DB drivers | `mssql`/`tedious`, `pg`, `mysql2`, `node:sqlite` | loaded lazily, installed only if used |

See also the [ADRs](adr/).
