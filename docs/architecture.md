# Architecture

## Goals

1. **Read-mostly clinical viewer.** clyndata shows data from an existing
   clinical dataset. It does not own the clinical data, and the target
   dataset is read-only by default.
2. **Backend agnostic.** The storage engine (MSSQL, PostgreSQL, MySQL, SQLite)
   and the data model (OMOP CDM, custom schemas) are configuration.
3. **Fully modular.** Every capability is a module behind one contract.
   Modules can be replaced, removed or added.
4. **Horizontal scalability.** Any module can run as several stateless
   instances on several servers. Shared state lives only in the cache (Redis)
   and the config store (PostgreSQL).
5. **Scalable complexity.** The minimal setup is one process with no external
   services. Every external dependency is opt-in.

## High-level view

```
                ┌────────────────────────────────────────────┐
  Browser ───▶  │  frontend (Vue SPA, static files / CDN)    │
                └───────────────┬────────────────────────────┘
                                │ HTTPS  /api/*
                ┌───────────────▼────────────────┐
                │ gateway  (N instances, LB)     │  auth check, routing, rate limits
                └───────┬───────────────┬────────┘
                        │               │
       ┌────────────────▼──┐   ┌────────▼─────────────┐
       │ session-          │   │ content-delivery     │  builds view payloads
       │ orchestrator      │   │ (N instances)        │  (timeline, flowsheet…)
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
      │ config-store   │     │ Redis    │  │ target dataset   │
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

## Request flow (example: open a patient timeline)

1. The SPA calls `GET /api/patients/:id/timeline?from=…&to=…`.
2. **gateway** validates the session token with **session-orchestrator**.
   The result is cached, so this is usually an L1 hit.
3. **gateway** forwards the request to **content-delivery**.
4. **content-delivery** builds a cache key from the dataset, profile, view,
   patient, time window and the user's permission scope, then checks
   **cache**.
5. On a miss, it asks **schema-mapping** for the queries of the view in the
   active profile (for example OMOP `measurement`, `drug_exposure`,
   `visit_occurrence`).
6. **data-connector** runs the queries on the target dataset through the
   dialect adapter, with pooling, timeouts and read-only access.
7. The rows are mapped into the clyndata view model, cached, and returned.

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
