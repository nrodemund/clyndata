# Development

## Requirements

- Node.js ≥ 22.13 (built-in `node:sqlite`, `node --test`)
- npm ≥ 10 (workspaces)
- Optional: Docker (Redis, PostgreSQL, sample OMOP DBs), Python ≥ 3.11

## Setup

```bash
npm install
npm start               # backend, all modules, http://localhost:8080
npm run dev:frontend    # frontend, http://localhost:5173
npm test                # backend unit tests (node --test)
```

## Conventions

- **Backend:** ESM JavaScript with JSDoc types (`// @ts-check`). There is no
  build step, so `node` runs the sources directly. See
  [ADR-0002](adr/0002-backend-plain-esm.md).
- **Frontend:** TypeScript and Vue SFCs with `<script setup>`.
- **No hard dependencies in the minimal path.** Optional drivers (`pg`,
  `mssql`, `mysql2`, `ioredis`) are loaded with dynamic `import()` only when
  configured. They are declared as *optional* `peerDependencies` of the
  module that needs them, so npm does not install them automatically. To
  install the one you need: `npm install pg`.
- **Modules talk only through `ctx.services`**, never via direct
  cross-module imports. Shared code goes into `@clyndata/core`.
- **Config keys** use camelCase in JSON and `CLYNDATA_A__B` in the
  environment.
- **Commits:** small, descriptive, imperative mood.

## Workspace layout

npm workspaces are declared in the root `package.json`:
`frontend`, `backend/packages/*`, `backend/modules/*`.

Add a dependency to a single workspace:

```bash
npm install pg --workspace @clyndata/data-connector
```
