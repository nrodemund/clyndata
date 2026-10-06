# Configuration

All configuration lives in the **`config/` folder**. There are two layers:

1. **Bootstrap config:** `config/clyndata.json`, a small file that is read
   at process start. It holds the settings needed *before* the config store is
   reachable: server port, run mode, which modules run here, how to reach the
   config store, cache tiers, and remote module URLs.
2. **Config store:** the database behind the config-store module. It holds
   everything managed at runtime: dataset connections, active profile, view
   definitions, users and roles, UI preferences. Default is
   `config/clyndata.config.sqlite`. PostgreSQL is used for shared or
   multi-instance setups.

```
config/
├── clyndata.json               bootstrap config (committed defaults)
├── local.json                  optional local overrides (git-ignored)
├── clyndata.config.sqlite      default config store (git-ignored, created on first start)
└── profiles/
    └── omop-cdm-5.4.json       data-model profile shipped with clyndata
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

The config directory itself can be moved with `CLYNDATA_CONFIG_DIR` or
`--config`.

## Bootstrap file reference (`clyndata.json`)

```jsonc
{
  "instance": { "name": "clyndata-local" },
  "server":   { "host": "0.0.0.0", "port": 8080 },

  // "minimal" | "standard" | "distributed"  (informational; behavior follows the settings below)
  "mode": "minimal",

  "modules": {
    // modules loaded in THIS process ("*" = all known modules)
    "enabled": ["*"],
    // per-module settings; "url" marks a module as remote (served elsewhere)
    "content-delivery": { "maxConcurrentQueries": 16 },
    "cache": {}
  },

  "configStore": {
    "driver": "sqlite",                      // "sqlite" | "postgres"
    "file": "clyndata.config.sqlite",        // sqlite: relative to config dir
    "url": null                              // postgres: connection string
  },

  "cache": {
    "l1": { "maxEntries": 10000, "ttlSeconds": 300 },
    "l2": { "driver": "none", "url": null }   // "none" | "redis"
  },

  "logging": { "level": "info", "format": "pretty" }  // "pretty" | "json"
}
```

## Config store content

The config store keeps versioned documents in a simple schema
(`config_entries(namespace, key, value_json, version, updated_at, updated_by)`)
plus a global `config_version` counter. Namespaces:

| Namespace | Examples |
| --- | --- |
| `datasets` | target connection: dialect, host, database, schema, credentials ref, read-only flag |
| `profiles` | active data-model profile per dataset, local overrides of profile mappings |
| `views` | view definitions: flowsheet rows, groupings, units, normal ranges, colors |
| `security` | users, roles, permission scopes |
| `ui` | default layouts, locale, branding |

Secrets such as database passwords should not be stored in plain text. A
dataset references a secret (`"password": {"env": "CLYNDATA_DS_ICU_PASSWORD"}`
or a secret-store key), and the secret is resolved at runtime.

## Example: dataset definition (stored in `datasets/icu-omop`)

```json
{
  "id": "icu-omop",
  "label": "ICU – OMOP CDM",
  "dialect": "postgres",
  "connection": {
    "host": "db.example.org",
    "port": 5432,
    "database": "omop",
    "user": "clyndata_ro",
    "password": { "env": "CLYNDATA_DS_ICU_PASSWORD" }
  },
  "schemas": { "cdm": "cdm", "vocabulary": "vocab" },
  "profile": "omop-cdm-5.4",
  "readOnly": true,
  "pool": { "min": 0, "max": 10 },
  "statementTimeoutMs": 15000
}
```
