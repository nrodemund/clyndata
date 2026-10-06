# CLAUDE.md

Guidance for AI agents working in this repository.

- Read `README.md` and `docs/architecture.md` first. Module details are in `docs/modules.md`.
- Backend: plain ESM JavaScript with JSDoc + `// @ts-check`, no build step (ADR-0002).
  Modules talk only via `ctx.services.get(name)`, never by importing each other.
- The minimal path must stay dependency-free: optional drivers (`pg`, `mssql`, `mysql2`,
  `ioredis`) are optional peer deps loaded with dynamic `import()`.
- Target datasets are read-only; only parameterized `SELECT` queries.
- Checks: `npm test` (backend, node --test) and `npm run build:frontend` (vue-tsc + vite).
- Update the docs in `docs/` when behavior or configuration changes.
