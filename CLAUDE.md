# CLAUDE.md

Guidance for AI agents working in this repository.

- Read `README.md` and `docs/architecture.md` first. Module details are in `docs/modules.md`,
  the view/context model in `docs/views.md`.
- Backend: plain ESM JavaScript with JSDoc + `// @ts-check`, no build step (ADR-0002).
  Modules talk only via `ctx.services.get(name)`, never by importing each other.
- The minimal path must stay dependency-free: optional drivers (`pg`, `mssql`, `mysql2`,
  `ioredis`) are optional peer deps loaded with dynamic `import()`.
- Data sources are read-only; only parameterized `SELECT` queries. Views never contain queries,
  only references to named data definitions (ADR-0006).
- Credentials come only from the `core` service (`connection(id, moduleName)`), never from
  reading config files in modules; never log or return unmasked secrets (ADR-0004).
- Access levels (reader < user < editor < admin < superadmin) are enforced in the backend
  via `route.level`; the frontend only mirrors them.
- Checks: `npm test` (backend, node --test) and `npm run build:frontend` (vue-tsc + vite).
- Update the docs in `docs/` when behavior or configuration changes.
