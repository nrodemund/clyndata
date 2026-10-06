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
| gateway | – | (all local modules' routes) | HTTP server, router, level check, /rpc, static frontend |
| admin-console | – | – | own port, token auth, stats, masked config |
| session-orchestrator | `session` | cache, config-store | superuser login, config mode / access levels |
| content-delivery | `content` | cache, config-store, schema-mapping, data-connector | data sources, patient list, data definitions (validation) |
| cache | `cache` | – | L1 LRU + single-flight; Redis L2 basic |
| config-store | `config` | – | SQLite driver; PostgreSQL stub |
| data-connector | `data` | – (uses `core`) | kind `sql`: sqlite adapter; pg / mssql / mysql stubs |
| schema-mapping | `mapping` | – (uses `core`) | profile loading, entity resolution |

Run:

```bash
npm start                                      # all modules
npm run start:module -- data-connector,cache   # selection (+ gateway)
npm test                                       # node --test
```
