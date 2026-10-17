# 0008 – Item code: superadmin-authored, sandboxed, trusted only by config

**Status:** accepted

## Context
Items contain code (SQL, scripts, transforms, CLI calls, client
post-processing). Code decides which data is read and runs next to patient
data. Some third-party connectors need full system access.

## Decision
- Only **superadmins** may set code fields (`read`, `write`, `transforms`,
  `postprocess`, `trust`). **Admins** may derive children without code
  (parameter values, metadata, display, filters, tests). The backend enforces
  this on save.
- Server code runs in **script-runner** child processes with Node's
  permission model, a fresh `vm` context per call (no require/process/fetch,
  no code generation from strings), an empty environment, and time and memory
  limits. Client code runs in a Web Worker without network or storage APIs.
- **Trusted** (non-sandboxed) execution, including `cli` items, requires an
  explicit per-item opt-in in the core config file (`executors.trusted`).

## Consequences
- A compromised frontend superadmin session cannot enable trusted code by
  itself.
- Node's permission model does not block network sockets. script-runner must
  run without network access in production. A stronger isolate (e.g.
  isolated-vm, separate container per run) can replace the sandbox without
  changing items.
