# Core process

The **core** is the process that owns the configuration. Every installation has
exactly one *logical* core. It can be replicated for high availability when it
uses the PostgreSQL config store. All other modules either run inside the core
process or **connect to it**.

```
                         ┌──────────────────────────────────────────┐
  config/clyndata.json ─▶│ core process                             │
  (core config file:     │  ├─ runtime + module registry            │◀── admin console (optional, own port)
   connections,          │  ├─ config-store (views, users, …)       │
   credentials, admin)   │  ├─ core service: data sources,          │
                         │  │   connections, secret resolution      │
                         │  └─ local modules (gateway, cache, …)    │
                         └───────────▲───────────────▲──────────────┘
                                     │ register,     │ register,
                                     │ get config +  │ get config +
                                     │ granted       │ granted
                                     │ secrets       │ secrets
                           ┌─────────┴────┐   ┌──────┴───────────┐
                           │ remote module│   │ remote module    │
                           │ data-connector│  │ pacs (DICOMweb)  │
                           └──────────────┘   └──────────────────┘
```

## Responsibilities

| Responsibility | Details |
| --- | --- |
| **Core config file** | reads `config/clyndata.json` (+ `local.json`, env), see [configuration.md](configuration.md) |
| **Connections & credentials** | holds the named connections and their secrets, and resolves secret references (`{"env": …}`, later secret stores) |
| **Data sources** | the named, logical data sources that views use, built on connections, see [data-sources.md](data-sources.md) |
| **Module registry** | knows every module instance (local and remote): name, version, endpoint, health, load |
| **Config store** | runtime configuration edited in the frontend: views, data definitions, users, departments |
| **Admin console** | optional web console for basic config, profiling and statistics, see [admin-console.md](admin-console.md) |

## How modules get configuration and secrets

Modules ask the **core service** (`ctx.services.get('core')`). They never read
the config file themselves.

```js
const core = ctx.services.get('core');
const ds   = await core.dataSource('icu');                 // logical data source, no secrets
const conn = await core.connection(ds.connection, 'data-connector'); // incl. resolved credentials if granted
```

Rules:

1. **Least privilege.** A connection lists the modules that may receive its
   credentials (`grants`). If `grants` is not set, the module that handles the
   connection's `kind` is granted (`sql` → `data-connector`, `dicomweb` →
   `pacs`, …). Every other module gets the connection **without** secrets.
2. **Secrets never leave the backend.** The frontend and the admin console only
   ever see masked values (`"password": "•••"` and the source, e.g. `env`).
3. **In-process modules** call the core service directly, with no network
   involved.
4. **Remote modules** start with only `core.url` and a **module credential**
   (join token now, mTLS later). They register with the core, receive their
   config section and the connections they are granted, and re-fetch when the
   config version changes. Transport must be TLS unless it is on localhost.
5. Secrets are kept in memory only. Modules do not write them to disk or logs.

## Module registration (remote modules)

```
POST {core.url}/core/modules/register
Authorization: Bearer <module join token>
{ "name": "pacs", "version": "0.1.0", "endpoint": "http://pacs-1.internal:8095",
  "provides": ["pacs"], "kinds": ["dicomweb"] }

→ { "instanceId": "...", "config": { … modules.pacs … }, "configVersion": 12,
    "heartbeatSeconds": 15 }
```

- Heartbeats report health and basic load (requests/s, latency, in-flight).
  The core aggregates them for the admin console.
- The registry doubles as **service discovery**: `ctx.services.get('pacs')`
  resolves to a registered remote instance. Static `modules.<name>.url`
  entries still work.
- With several instances of the same module, the registry balances calls
  across them (round-robin first, load-aware later).

Status: the core service (`dataSource`, `connection`, grants and secret
resolution) exists for in-process modules. Remote registration is planned
for M3, see [roadmap.md](roadmap.md).
