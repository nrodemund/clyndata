# clyndata

**clyndata** is a data-backend-agnostic, PDMS-like clinical data viewer
(PDMS = Patient Data Management System).

It connects to existing clinical systems, such as **OMOP CDM** databases on
**MS SQL Server, PostgreSQL, MySQL or SQLite**, PACS, and other services, and
shows their data the way clinicians know from a PDMS: patient lists,
timelines, flowsheets of vitals, labs, medication, imaging and documentation.
Everything shown is an **item**: a typed JSON value whose backend definition
says how to get it (SQL, DICOM query, script, CLI, REST, …). Views request
items for a granted, typed context. It runs in the browser, and later as a
desktop app.

Its main strengths:

- **Backend agnostic.** Pluggable database adapters and data-model *profiles*
  (OMOP first; other schemas are added through configuration, not code).
- **Fully modular.** Every backend capability is a module with one shared
  contract.
- **Horizontally scalable.** The same modules can run in **one process** or be
  **spread over many servers** behind a load balancer, with shared caching
  (in-memory LRU → Redis).
- **Scalable complexity.** You can start it with a minimal config and almost
  no dependencies (`npm start`: SQLite config store, in-memory cache,
  single process). Redis, PostgreSQL and multi-node layouts are opt-in.
- **Simple but strong configuration.** Everything lives in the `config/`
  folder. A small bootstrap file points to the config store, which is
  SQLite (default) or PostgreSQL.

> Status: **project skeleton.** The structure, contracts and docs are in place.
> Most modules are stubs.

## Repository layout

```
clyndata/
├── frontend/                 HTML5 single-page app (Vue 3 + Vite + TypeScript)
├── backend/
│   ├── packages/
│   │   ├── core/             module contract, runtime, config, service registry, core service, access levels, TLS
│   │   ├── items/            item model: datatypes, inheritance, save rules, binding, shaping
│   │   └── cli/              `clyndata start` launcher (all-in-one or selected modules)
│   ├── modules/
│   │   ├── gateway/          HTTP entry point / REST API, serves the frontend build
│   │   ├── admin-console/    optional backend console (config, profiling, stats), own port
│   │   ├── session-orchestrator/  sessions, access levels, config mode, typed context grants
│   │   ├── content-delivery/ items (batch query, grants, cache, executors) and views API
│   │   ├── script-runner/    sandboxed item code; trusted / cli only if enabled
│   │   ├── cache/            tiered cache: L1 in-process LRU, L2 Redis (optional)
│   │   ├── config-store/     persistent configuration (SQLite default, PostgreSQL)
│   │   ├── data-connector/   connections of kind sql: mssql, postgres, mysql, sqlite
│   │   └── schema-mapping/   data-model profiles (OMOP CDM …) → clyndata view model
│   └── python/               optional Python modules (analytics, NLP, heavy compute)
├── config/                   demo project: core config file, seed (items, views), examples
├── scripts/                  synthetic OMOP dataset generator
└── docs/                     architecture, configuration, modules, deployment, ADRs
```

## Quick start (local dataset viewing)

Requirements: Node.js ≥ 22.13 (uses the built-in `node:sqlite`).

```bash
npm install
npm run demo:data         # synthetic OMOP dataset (no real patients) → data/demo-omop.sqlite
npm start                 # backend on :8080; imports config/seed (items, views) on first start
npm run dev:frontend      # Vite dev server on :5173, proxies /api to :8080
```

Open <http://localhost:5173> (the dev server; port 8080 is the API and serves the UI only after `npm run build:frontend`), pick a patient, and the configured
`PatientOverview` view shows demographics, ICU stays and vitals plots (uPlot and
Plotly). The admin console runs on <http://localhost:8090>.

In this local mode (`auth.autoLogin`, bound to 127.0.0.1), the browser is
logged in as the single superuser. Use the header switch to enter config mode.
To view your own dataset, add a connection and data source to
`config/local.json` (see [docs/data-sources.md](docs/data-sources.md)), then add
or adapt items in `config/seed/` or in config mode.

Your own project lives outside the program folder:

```bash
node backend/packages/cli/src/bin.js init /data/clyndata_omop --pg postgres://user@host/omop --schema cdm --timezone Europe/Berlin
node backend/packages/cli/src/bin.js start --config /data/clyndata_omop
```

See [docs/configuration.md](docs/configuration.md#project-folders).

```bash
npm run check             # lint, type check, tests, frontend build
npm run test:pg           # also against PostgreSQL (CLYNDATA_TEST_PG_URL)
node backend/packages/cli/src/bin.js export --out my-config   # items/views as files
```

## Documentation

| Document | Content |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | Overall architecture, run modes, request flow |
| [docs/core.md](docs/core.md) | Core process: core config file, connections & credentials, module registration |
| [docs/views.md](docs/views.md) | Views, elements, context, embedding vs. windows, versioning |
| [docs/access-levels.md](docs/access-levels.md) | Superuser, access levels (viewer → superadmin), config mode, departments |
| [docs/admin-console.md](docs/admin-console.md) | Optional backend admin console: basic config, profiling, statistics |
| [docs/modules.md](docs/modules.md) | Module contract and description of each module |
| [docs/configuration.md](docs/configuration.md) | `config/` folder, core config file, secrets, config store, env overrides |
| [docs/items.md](docs/items.md) | **Items**: the core data model: datatypes, read kinds, inheritance, sandboxed code, Item Studio |
| [docs/access-control.md](docs/access-control.md) | Typed context grants (narrow, never expand), derived grants, audit |
| [docs/security.md](docs/security.md) | TLS everywhere, internal REST API, secrets, code execution, production checklist |
| [docs/data-sources.md](docs/data-sources.md) | Connections, named data sources, writable connections, adapters, profiles |
| [docs/caching.md](docs/caching.md) | Cache tiers, keys, invalidation |
| [docs/deployment.md](docs/deployment.md) | From single process to multi-server deployments |
| [docs/frontend.md](docs/frontend.md) | Frontend structure and conventions |
| [docs/development.md](docs/development.md) | Dev setup, checks, tests, synthetic dataset, conventions |
| [docs/roadmap.md](docs/roadmap.md) | Planned milestones |
| [docs/adr/](docs/adr/) | Architecture Decision Records |
