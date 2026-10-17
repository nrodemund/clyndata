# backend

Node.js (ESM, no build step) modules plus optional Python workers.
See [docs/modules.md](../docs/modules.md) and
[docs/architecture.md](../docs/architecture.md).

```
packages/core     module contract, Runtime, ServiceRegistry, loadConfig, logger,
                  core service (data sources, connections, secrets), access levels, metrics
packages/cli      `clyndata start [--modules a,b] [--port] [--config]`
modules/*         one npm workspace per module (@clyndata/<name>)
python/           optional Python modules (same contract over HTTP)
```

| Module | Service name | Depends on | Status |
| --- | --- | --- | --- |
| *(runtime)* | `core`, `metrics`, `runtime` | – | data sources, connections + secret grants, metrics |
| gateway | – | (all local modules' routes) | HTTP(S) server, router, level check, internal REST API, NDJSON, static frontend |
| admin-console | – | – | own port, token auth, stats, masked config |
| session-orchestrator | `session` | config-store, schema-mapping | superuser login, logout, config mode / access levels; sessions and typed grants in the state table |
| content-delivery | `content` | cache, config-store, session-orchestrator, schema-mapping, data-connector | items: batch query (NDJSON), grants, cache, executors, time zones, limits, downsampling; versioned items/views API, view inheritance |
| script-runner | `scripts` | – | sandboxed item code (permission model + vm), trusted mode + cli only if enabled |
| cache | `cache` | – | L1 LRU + single-flight; Redis L2 basic |
| config-store | `config` | – | SQLite and PostgreSQL drivers; versioned documents; state table; seed import/export |
| data-connector | `data` | – (uses `core`) | kind `sql`: sqlite and postgres adapters (limits, TLS, read-only); mssql / mysql stubs |
| schema-mapping | `mapping` | – (uses `core`) | profile loading, entity resolution |

Run:

```bash
npm start                                      # all modules
npm run start:module -- data-connector,cache   # selection (+ gateway)
npm test                                       # node --test
```
