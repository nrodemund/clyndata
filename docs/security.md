# Security

clyndata handles patient data, so every connection is encrypted and every
component is modular and talks REST/JSON.

## Transport

| Connection | Protection | Config |
| --- | --- | --- |
| Browser / desktop app → gateway | HTTPS (TLS ≥ 1.2), or TLS terminated by a reverse proxy | `server.tls { cert, key }` |
| Module → module (other node) | REST/JSON over HTTPS, `/internal/v1/services/<service>/<method>`, **off by default**; internal token and/or **mTLS** | `internal { enabled, token }`, `server.tls { ca, requestClientCert: true }` |
| Remote module → core | HTTPS + module credential (join token → mTLS) | planned, see [core.md](core.md) |
| clyndata → databases | TLS per connection (`tls: { required, ca }`) | `connections.<id>.tls` |
| clyndata → PACS / HTTP services | HTTPS, bearer / client cert | `connections.<id>` |
| Admin console | localhost by default; token required otherwise; optional TLS | `admin { host, token, tls }` |

The gateway warns at startup if it serves plain HTTP on a non-local interface.
Certificates and keys are secret refs (`{ "file": … }`, `{ "env": … }`).

## Authentication and authorization

- Sessions with bearer tokens. There is a single superuser by default (generated
  password, shown once). OIDC/LDAP is planned.
- **Access levels** are enforced in the gateway per route (`route.level`).
- **Context grants** are enforced per item request (narrowing only), see
  [access-control.md](access-control.md).
- **Audit** of grants, reads, writes and configuration changes.
- **Errors** never expose internals: unexpected errors return `500
  internal_error` with a request id, and details go to the log only.
- PostgreSQL connections that are not `writable` run with
  `default_transaction_read_only=on`.

## Secrets

- Credentials live only in the core config file, environment variables or
  files, and later in secret stores.
- Modules get them from the `core` service, and only for connections they
  are granted.
- Secrets are never sent to the frontend or the admin console (masked), never
  logged, and never passed to sandboxed code (empty environment).

## Code execution

| Code | Author | Isolation |
| --- | --- | --- |
| Item `read` / `transforms` / `script` | superadmin | script-runner sandbox: permission model + `vm` + limits |
| Item `postprocess` | superadmin | Web Worker without network or storage APIs |
| Trusted code / `cli` | superadmin, **and** enabled per item in the core config file | none: runs as the clyndata process |
| Views, item children without code | editor / admin | no code, JSON only |

Network sockets are not covered by Node's permission model. Run script-runner
without network access. See [items.md](items.md#code-and-sandboxing).

## Checklist for production

- [ ] `server.tls` (or a TLS reverse proxy), no plain HTTP outside localhost
- [ ] `auth.autoLogin: false`, superuser password from env or file
- [ ] `admin.enabled: false`, or bound to a management network with a token
- [ ] `internal.enabled` only for distributed setups, with token + mTLS
- [ ] read-only database users, `tls.required` on all connections
- [ ] `audit.file` (or an audit sink) configured and retained
- [ ] script-runner without network access; `executors.trusted` empty unless needed
