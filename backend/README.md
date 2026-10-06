# backend

Node.js (ESM, no build step) modules plus optional Python workers.
See [docs/modules.md](../docs/modules.md) and
[docs/architecture.md](../docs/architecture.md).

```
packages/core     module contract, Runtime, ServiceRegistry, loadConfig, logger
packages/cli      `clyndata start [--modules a,b] [--port] [--config]`
modules/*         one npm workspace per module (@clyndata/<name>)
python/           optional Python modules (same contract over HTTP)
```

| Module | Service name | Depends on | Status |
| --- | --- | --- | --- |
| gateway | – | (all local modules' routes) | HTTP server, router, /rpc, static frontend |
| session-orchestrator | `session` | cache, config-store | anonymous dev sessions only |
| content-delivery | `content` | cache, config-store, schema-mapping, data-connector | dataset & patient list, timeline stub |
| cache | `cache` | – | L1 LRU + single-flight; Redis L2 basic |
| config-store | `config` | – | SQLite driver; PostgreSQL stub |
| data-connector | `data` | config-store | sqlite adapter; pg / mssql / mysql stubs |
| schema-mapping | `mapping` | config-store | profile loading, entity resolution |

Run:

```bash
npm start                                      # all modules
npm run start:module -- data-connector,cache   # selection (+ gateway)
npm test                                       # node --test
```
