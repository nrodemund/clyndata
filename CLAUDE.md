# CLAUDE.md

Guidance for AI agents working in this repository.

- Read `README.md` and `docs/architecture.md` first. Module details are in `docs/modules.md`,
  the core data model in `docs/items.md`, the view/context model in `docs/views.md`,
  grants in `docs/access-control.md`.
- Backend: plain ESM JavaScript with JSDoc + `// @ts-check`, no build step (ADR-0002).
  Modules talk only via `ctx.services.get(name)`, never by importing each other.
- The minimal path must stay dependency-free: optional drivers (`pg`, `mssql`, `mysql2`,
  `ioredis`) are optional peer deps loaded with dynamic `import()`.
- Views never contain queries; they request **items** (ADR-0007). Item code fields (`read`, `write`,
  `transforms`, `postprocess`, `trust`) are superadmin-only and run sandboxed; trusted code only
  when enabled per item in the core config (ADR-0008).
- Item reads are parameterized `SELECT`s; writes only via item `write` on connections marked `writable`.
- Every data access goes through a typed context grant; the effective context may only narrow the
  grant, never expand it (ADR-0009). Audit grants, reads, writes and config changes via `core.audit`.
- Credentials come only from the `core` service (`connection(id, moduleName)`), never from
  reading config files in modules; never log or return unmasked secrets (ADR-0004).
- Access levels (viewer < contributor < editor < admin < superadmin) are enforced in the backend
  via `route.level`; the frontend only mirrors them.
- Connections must support TLS; module-to-module calls are REST/JSON on `/internal/v1` (token/mTLS).
- Checks: `npm run check` (lint, type check incl. backend `checkJs`, tests, frontend build);
  `npm run test:pg` with a PostgreSQL URL for the PostgreSQL variants. Keep all of them clean.
- Backend works in UTC only; data sources declare `timezone` for naive timestamps (ADR-0011).
- Items/views/datatypes are versioned documents validated by JSON schemas in
  `backend/packages/core/src/schemas/`; the shipped configuration lives in `config/seed/` (ADR-0012).
- Throw `httpError(status, code, message)` for expected errors; never leak internals in responses.
- Use only synthetic data (`npm run demo:data`); never commit data files.
- Program vs. project: anything project-specific is resolved against the config dir
  (`--config` / `CLYNDATA_CONFIG_DIR`); program defaults (built-in profiles, frontend build)
  are resolved against the install dir. `config/` in the repo is only the demo project.
- Update the docs in `docs/` when behavior or configuration changes.
