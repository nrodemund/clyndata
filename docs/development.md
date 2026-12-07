# Development

## Requirements

- Node.js ≥ 22.13 (built-in `node:sqlite`, `node --test`, permission model)
- npm ≥ 10 (workspaces)
- Optional: PostgreSQL ≥ 14 (adapter and config-store tests), Python ≥ 3.11

## Setup

```bash
npm install
npm run demo:data       # synthetic OMOP dataset → data/demo-omop.sqlite
npm start               # backend, all modules, http://localhost:8080 (imports config/seed on first start)
npm run dev:frontend    # frontend, http://localhost:5173
```

Open a patient, e.g. <http://localhost:5173/datasources/demo/patients/1>.

## Checks

| Command | What |
| --- | --- |
| `npm run lint` | ESLint (backend, scripts) |
| `npm run typecheck` | `tsc` with `checkJs` for the backend (JSDoc types), `vue-tsc` for the frontend |
| `npm test` | unit + integration tests (`node --test`), SQLite |
| `npm run test:pg` | the same plus PostgreSQL variants (`CLYNDATA_TEST_PG_URL`) |
| `npm run build:frontend` | production build |
| `npm run check` | all of the above except PostgreSQL |

CI (`.github/workflows/ci.yml`) runs lint, type check, tests with a PostgreSQL
service, and the frontend build on every push and pull request.

### Integration tests

`backend/test/integration.test.js` starts the complete backend in-process (port
0, temporary config dir). It loads the seed and a small synthetic dataset
generated with a fixed clock, then checks: typed grants, items, time-zone
conversion, transforms, downsampling, limits, caching, narrowing, versioning
and save rules, view inheritance, error format, and that sessions and grants
survive a restart. With `CLYNDATA_TEST_PG_URL` set, the same test runs against
PostgreSQL for both the config store and the data source, in schemas that are
created and dropped per run.

### Synthetic dataset

`scripts/demo-dataset.mjs` generates a deterministic OMOP CDM subset (person,
visit_occurrence, measurement, drug_exposure, drug_strength, concept): ICU
stays with vital signs every 5 minutes, temperature in °F, hourly urine, body
weight, gaps and artifacts, and medication: carrier and maintenance fluids,
titrated norepinephrine, sedation, heparin, short infusions and boli (one
drug_exposure row per constant rate). Timestamps are
stored as **local time** (`--timezone`, default Europe/Berlin), as in many
hospital warehouses.

```bash
node scripts/demo-dataset.mjs --patients 50 --days 7 --out data/demo-omop.sqlite
node scripts/demo-dataset.mjs --pg postgres://user@host/db --schema cdm
```

No real patient data is needed or allowed on development machines.

## Conventions

- **Backend:** ESM JavaScript with JSDoc types (`// @ts-check`), no build step
  (ADR-0002). `npm run typecheck` must stay clean.
- **Frontend:** TypeScript and Vue SFCs with `<script setup>`.
- **No hard dependencies in the minimal path.** Optional drivers (`pg`,
  `mssql`, `mysql2`, `ioredis`) are loaded with dynamic `import()` only when
  configured, and are declared as optional `peerDependencies`. Install the one
  you need, e.g. `npm install pg`.
- **Modules talk only through `ctx.services`.** Shared code goes into
  `@clyndata/core` or `@clyndata/items`.
- **Errors:** throw `httpError(status, code, message)` for expected errors.
  Clients get `{ error: { code, message }, requestId }`. Unexpected errors are
  logged with the request id and returned as `500 internal_error` without
  details.
- **Configuration as code:** items and views in `config/seed/` reference
  their JSON schema via `$schema`.
- **Commits:** small, descriptive, imperative mood.

## Workspace layout

npm workspaces are declared in the root `package.json`:
`frontend`, `backend/packages/*`, `backend/modules/*`.

Add a dependency to a single workspace:

```bash
npm install some-package --workspace @clyndata/data-connector
```
