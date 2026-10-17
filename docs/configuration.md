# Configuration

All configuration lives in the **`config/` folder**. There are two layers:

1. **Core config file:** `config/clyndata.json`, read by the
   [core process](core.md) at start. It holds what the system needs *before*
   anything else works, plus everything security-critical: server and run
   mode, modules, config store, cache, **auth** (superuser), **admin
   console**, named **connections** with their **credentials**, and **data
   sources**.
2. **Config store:** a database (SQLite by default, PostgreSQL for shared
   setups) holding what privileged users edit **in the frontend**: views, data
   definitions, departments, users, UI settings.

Modules never read the file themselves. They get their configuration and, if
granted, credentials from the core (see [core.md](core.md)).

```
config/
├── clyndata.json               core config file (committed defaults for minimal mode)
├── local.json                  optional local overrides (git-ignored)
├── clyndata.config.sqlite      default config store (git-ignored, created on first start)
├── profiles/
│   └── omop-cdm-5.4.json       data-model profile shipped with clyndata
└── examples/                   reference configs: production core config, items, views
```

## Resolution order

Each step overrides the one before it:

1. Built-in defaults (in `@clyndata/core`)
2. `config/clyndata.json`
3. `config/local.json` (if present)
4. Environment variables `CLYNDATA_<PATH>`, with path segments separated by
   `__`, for example `CLYNDATA_SERVER__PORT=9000` or
   `CLYNDATA_CONFIGSTORE__DRIVER=postgres`. Values are parsed as JSON when
   possible.
5. CLI flags (`--modules`, `--port`, `--config <dir>`)

You can move the config directory with `CLYNDATA_CONFIG_DIR` or `--config`.
A production setup can therefore be configured entirely through environment
variables, without any edits in the frontend or admin console.

## Secrets

Any secret value (password, token, connection URL) can be:

| Form | Example | Use |
| --- | --- | --- |
| literal | `"password": "s3cret"` | local development only |
| environment | `"password": { "env": "CLYNDATA_ICU_DB_PASSWORD" }` | containers, systemd |
| file | `"password": { "file": "secrets/icu.password" }` | Docker/Kubernetes secrets (path relative to config dir) |
| secret store | planned (Vault, cloud KMS) | |

The admin console and frontend only ever show masked values.

## Core config file reference (`clyndata.json`)

```jsonc
{
  "instance": { "name": "clyndata-local" },
  "server":   { "host": "127.0.0.1", "port": 8080,
                "tls": { "cert": { "file": "tls/server.crt" }, "key": { "file": "tls/server.key" } } },   // optional HTTPS
  "mode": "minimal",                       // "minimal" | "standard" | "distributed"

  "modules": {
    "enabled": ["*"],                      // modules in THIS process ("*" = all)
    "content-delivery": { "maxConcurrentQueries": 16 },
    "pacs": { "url": "http://pacs.internal:8095" }   // "url" = remote module
  },

  "configStore": { "driver": "sqlite", "file": "clyndata.config.sqlite", "url": null },
  "cache": {
    "l1": { "maxEntries": 10000, "ttlSeconds": 300 },
    "l2": { "driver": "none", "url": null },          // "none" | "redis"
    "epochPollSeconds": 10                            // how fast instances follow cache domain resets
  },

  "internal": { "enabled": false, "token": { "env": "CLYNDATA_INTERNAL_TOKEN" } },  // module-to-module REST API
  "executors": { "trusted": { "enabled": false, "items": [] } },                    // non-sandboxed item code
  "audit": { "file": "audit.jsonl" },                                               // audit events (JSON lines)

  "auth": {
    "superuser": { "name": "admin", "password": { "env": "CLYNDATA_SUPERUSER_PASSWORD" } },
    "autoLogin": false,                    // true only honored in "minimal" mode
    "configModeIdleMinutes": 30,           // planned
    "grantTtlSeconds": 28800               // lifetime of context grants
  },

  "admin": { "enabled": true, "host": "127.0.0.1", "port": 8090, "token": { "env": "CLYNDATA_ADMIN_TOKEN" } },

  "connections": {
    "icu-mssql": { "kind": "sql", "dialect": "mssql", "host": "…", "user": "…",
                   "password": { "env": "CLYNDATA_ICU_DB_PASSWORD" } },
    "pacs-main": { "kind": "dicomweb", "url": "…", "grants": ["pacs"] },
    "clyndata-store": { "kind": "sql", "dialect": "sqlite", "file": "clyndata.data.sqlite", "writable": true }
  },
  "dataSources": {
    "icu":  { "label": "ICU (OMOP)", "connection": "icu-mssql", "profile": "omop-cdm-5.4",
              "schemas": { "cdm": "cdm", "vocabulary": "vocab" } },
    "pacs": { "label": "Radiology", "connection": "pacs-main", "profile": "dicom-study" }
  },

  "logging": { "level": "info", "format": "pretty" }
}
```

The shipped `clyndata.json` is set up for a **local demo**: it binds to
`127.0.0.1`, uses `autoLogin: true`, has no connections, and generates a
superuser password on first start. A complete production example is
[`config/examples/core-config.production.json`](../config/examples/core-config.production.json).

Details: [core.md](core.md) (core, secrets, module registration),
[data-sources.md](data-sources.md) (connections, data sources),
[items.md](items.md) (items, executors, trusted code),
[access-levels.md](access-levels.md) (auth, levels, config mode),
[access-control.md](access-control.md) (grants, audit),
[security.md](security.md) (TLS, internal API), [caching.md](caching.md),
[admin-console.md](admin-console.md).

## Config store content

The config store keeps versioned documents in a portable schema
(`config_entries(namespace, key, value_json, version, updated_at, updated_by)`)
plus a global `config_version` counter and one **epoch per cache domain**.
Saving an entry bumps the epoch of its namespace (`items`, `views`, …), and
other instances drop the affected cache entries within seconds (see
[caching.md](caching.md)).

| Namespace | Content | Edited by (level) |
| --- | --- | --- |
| `views` | view documents: draft + published versions, see [views.md](views.md) | editor |
| `items` | items, see [items.md](items.md) | code: superadmin, children without code: admin |
| `datatypes` | custom item datatypes (extend a built-in, add a schema) | superadmin |
| `departments` | departments: members, data sources, views, patient scope | admin |
| `users` | users and their maximum level (default: only the superuser) | admin (up to editor), superadmin |
| `dataSources` | additional data sources created in the frontend (planned) | superadmin |
| `profiles` | per-data-source overrides of profile mappings | superadmin |
| `security` | superuser password hash, audit log references | system |
| `ui` | default layouts, locale, branding | admin |
| `personal` | per-user favorites and window layouts | viewer |
