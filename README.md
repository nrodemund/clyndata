# clyndata

**clyndata** is a data-backend-agnostic, PDMS-like clinical data viewer
(PDMS = Patient Data Management System).

It connects to an existing clinical dataset, such as an **OMOP CDM** database on
**MS SQL Server, PostgreSQL, MySQL or SQLite**, and shows it the way clinicians
know from a PDMS: patient lists, timelines, flowsheets of vitals, labs,
medication and documentation.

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
│   │   ├── core/             module contract, runtime, config bootstrap, logger, service registry
│   │   └── cli/              `clyndata start` launcher (all-in-one or selected modules)
│   ├── modules/
│   │   ├── gateway/          HTTP entry point / REST API, serves the frontend build
│   │   ├── session-orchestrator/  user sessions, auth, routing of requests to workers
│   │   ├── content-delivery/ assembles view payloads (patient timeline, flowsheets…)
│   │   ├── cache/            tiered cache: L1 in-process LRU, L2 Redis (optional)
│   │   ├── config-store/     persistent configuration (SQLite default, PostgreSQL)
│   │   ├── data-connector/   target-dataset adapters: mssql, postgres, mysql, sqlite
│   │   └── schema-mapping/   data-model profiles (OMOP CDM …) → clyndata view model
│   └── python/               optional Python modules (analytics, NLP, heavy compute)
├── config/                   bootstrap config, profiles, local SQLite config store
└── docs/                     architecture, configuration, modules, deployment, ADRs
```

## Quick start (minimal mode)

Requirements: Node.js ≥ 22.13 (uses the built-in `node:sqlite`).

```bash
npm install
npm start                 # all backend modules in one process on :8080
npm run dev:frontend      # Vite dev server on :5173, proxies /api to :8080
```

Then open <http://localhost:5173>. Check the backend with
`curl localhost:8080/api/health`.

Run only some modules in this process (for example on a dedicated cache or
data node):

```bash
npm run start:module -- data-connector,cache
```

## Documentation

| Document | Content |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | Overall architecture, run modes, request flow |
| [docs/modules.md](docs/modules.md) | Module contract and description of each module |
| [docs/configuration.md](docs/configuration.md) | `config/` folder, bootstrap file, config store, env overrides |
| [docs/data-sources.md](docs/data-sources.md) | Database adapters, data-model profiles, OMOP mapping |
| [docs/caching.md](docs/caching.md) | Cache tiers, keys, invalidation |
| [docs/deployment.md](docs/deployment.md) | From single process to multi-server deployments |
| [docs/frontend.md](docs/frontend.md) | Frontend structure and conventions |
| [docs/development.md](docs/development.md) | Dev setup, conventions, adding a module |
| [docs/roadmap.md](docs/roadmap.md) | Planned milestones |
| [docs/adr/](docs/adr/) | Architecture Decision Records |
