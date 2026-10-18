# Configuration

All configuration of a clyndata installation lives in one **project folder**
(the config dir). The program and the project are separate: one installation
can run any project folder, e.g. `/data/clyndata_omop`. The repository's own
`config/` folder is the demo project. There are two layers:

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
<project folder>/               e.g. /data/clyndata_omop (or the repo's config/ for the demo)
├── clyndata.json               core config file
├── local.json                  optional machine-specific overrides (git-ignored)
├── clyndata.config.sqlite      default config store (created on first start)
├── seed/                       items, views, datatypes as JSON files, imported on start
├── profiles/                   project data-model profiles; override built-in ones by id
└── README.md, .gitignore       created by `clyndata init`
```

Program-side defaults that do **not** belong to a project:

- built-in data-model profiles (`backend/modules/schema-mapping/profiles/`,
  e.g. `omop-cdm-5.4`)
- the frontend build (`frontend/dist`)

Relative paths in the core config (SQLite files, secret files, the audit log,
`seed.dir`) are resolved against the project folder.

## Project folders

Create a project folder outside the program folder and start clyndata with it:

```bash
# PostgreSQL OMOP dataset; a password in the URL is NOT written to the file
node backend/packages/cli/src/bin.js init /data/clyndata_omop \
  --pg postgres://reader:secret@db.hospital.local:5432/omop?sslmode=require \
  --schema cdm --timezone Europe/Berlin
export CLYNDATA_OMOP_DB_PASSWORD=…      # printed by init

node backend/packages/cli/src/bin.js start --config /data/clyndata_omop
# or: CLYNDATA_CONFIG_DIR=/data/clyndata_omop npm start
```

| `init` option | Effect |
| --- | --- |
| `--pg <url>` | adds a PostgreSQL connection and an OMOP data source (`--name`, default `omop`) |
| `--schema`, `--vocab-schema` | schema names of the OMOP and vocabulary tables (default `cdm`) |
| `--timezone` | time zone of timestamps stored without zone (default `UTC`) |
| `--demo` | adds the synthetic demo dataset of this installation |
| `--force` | overwrite an existing project (clyndata.json and seed files) |

`init` copies the shipped seed (vital-sign items, plot views, `PatientOverview`)
as a starting point. The folder is meant to be kept in its own git repository.
In a later container setup, the image contains the program and
`/data/clyndata_omop` is mounted as a volume (`CLYNDATA_CONFIG_DIR`).

## Resolution order

Each step overrides the one before it:

1. Built-in defaults (in `@clyndata/core`)
2. `config/clyndata.json`
3. `config/local.json` (if present)
4. Environment variables `CLYNDATA_<PATH>`, with path segments separated by
   `__`, for example `CLYNDATA_SERVER__PORT=9000` or
   `CLYNDATA_CONFIGSTORE__DRIVER=postgres`. Values are parsed as JSON when
   possible. Only variables whose first segment is a top-level setting
   (`SERVER`, `CACHE`, `CONFIGSTORE`, …) are overrides, so secrets such as
   `CLYNDATA_OMOP_DB_PASSWORD` can share the prefix.
5. CLI flags (`--modules`, `--port`, `--config <dir>`)

You can move the config directory with `CLYNDATA_CONFIG_DIR` or `--config`.
A production setup can therefore be configured entirely through environment
variables, without any edits in the frontend or admin console.

## Validation

The resolved core config (file + `local.json` + environment) is validated
against a JSON schema at startup (`backend/packages/core/src/schemas/`). Typos
and wrong types stop the start with a list of problems:

```
clyndata: Invalid core config (config file, local.json, CLYNDATA_* env):
  server.port: must be integer
  sever: is not a known setting (typo?)
```

Add `"$schema": "../backend/packages/core/src/schemas/core-config.schema.json"`
to get completion in editors. Items, views and datatypes are validated in the
same way on save and on seed import.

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

  "seed":   { "dir": "seed", "mode": "missing" },     // "missing" | "overwrite" | "off"
  "limits": { "maxRows": 100000, "statementTimeoutMs": 15000, "maxResultBytes": 20971520, "maxPoints": 5000 },

  "logging": { "level": "info", "format": "pretty" }
}
```

Data sources additionally take `timezone` (IANA zone of timestamps stored
without zone, default `UTC`) and `contextKeys` (types of context keys). See
[data-sources.md](data-sources.md#time).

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
| `views` | view documents: draft + published versions, inheritance, see [views.md](views.md) | editor |
| `items` | items, see [items.md](items.md) | code: superadmin, children without code: admin |
| `datatypes` | custom item datatypes (extend a built-in, add a schema) | superadmin |
| `departments` | departments: members, data sources, views, patient scope | admin |
| `users` | users and their maximum level (default: only the superuser) | admin (up to editor), superadmin |
| `dataSources` | additional data sources created in the frontend (planned) | superadmin |
| `profiles` | per-data-source overrides of profile mappings | superadmin |
| `security` | superuser password hash | system |
| `ui` | default layouts, locale, branding | admin |
| `personal` | per-user favorites and window layouts | viewer |

Besides the versioned entries, the store has a **state table** for sessions
and context grants, with expiry. These must not be evicted like cache entries,
must survive restarts, and are shared between instances when PostgreSQL is used.

The shipped `clyndata.json` uses the synthetic demo dataset
(`npm run demo:data` creates `data/demo-omop.sqlite`) as data source `demo`
and imports `config/seed/` on first start.
