# Users, access levels and config mode

Configuration happens primarily **in the frontend**, by privileged users. There is
no separate admin UI for day-to-day configuration. The
[admin console](admin-console.md) is only for basic backend config and
profiling.

## Access levels

There are five fixed, ordered levels. Each level includes everything the
levels below it can do.

| Level | Can | Typical person |
| --- | --- | --- |
| **viewer** | **read-only** access to data through the views available to them. May save personal settings (favorites, window layout), but never anything in source data | consultant, auditor |
| **contributor** | viewer + **write access**: write values through writable items (documentation, annotations, scores) | clinician |
| **editor** | contributor + create, edit, preview and publish **views** | power user, clinical IT |
| **admin** | editor + "semi-dangerous" things: **departments**, users up to editor, **items without code** (children of code items: parameters, display, filters), assigning views and data sources to departments, cache resets | clinical IT lead |
| **superadmin** | everything: connections, data sources, modules, admins, **item code** (SQL, scripts, transforms), global settings | system administrator |

Viewer and contributor are both ordinary users. The only difference is
read-only versus write access to data. Personal settings are not data and
can be saved by both.

Levels decide *what kind of action* is allowed. *Which data* (which
patient, study, department) is decided by **context grants**, see
[access-control.md](access-control.md). **Roles** (fine-grained permission
sets, for example "may see psychiatry notes") are a later feature. They refine
both, but never grant more than the level allows.

## Config mode

- Every user has a **maximum level**. Normal work runs at a low level:
  `contributor`, or `viewer` if that is the user's maximum.
- Higher levels are only active in **config mode**, which the user has to
  **enter actively** with a toggle in the frontend. The user can pick any
  level up to their maximum. No re-authentication is required (decision).
- The backend enforces the **active level** on every request. The session
  carries `maxLevel` and `activeLevel`, and the frontend UI is only a mirror.
- Leaving config mode, logging out, or an idle timeout
  (`auth.configModeIdleMinutes`, planned) returns the session to the normal level.
- Every change made in config mode is **audit-logged**: who, when, level, and
  before/after.

API (session-orchestrator):

```
POST /api/session                 login → { token, user, maxLevel, activeLevel }
GET  /api/session                 current session
POST /api/session/mode            { "level": "editor" }  enter config mode (≤ maxLevel)
POST /api/session/mode            { "level": null }      leave config mode
```

## Default: a single superuser

If nothing else is configured, there is exactly **one superuser**
(`maxLevel = superadmin`) and no other users:

```json
"auth": {
  "superuser": { "name": "admin", "password": { "env": "CLYNDATA_SUPERUSER_PASSWORD" } }
}
```

If no password is configured, the core generates one on first start, prints
it once to the log, and stores only its hash. For local demos,
`auth.autoLogin: true` logs every browser in as the superuser at normal level,
so entering config mode still requires the toggle. This is allowed only in
`minimal` mode.

Further users, departments and identity providers (LDAP, OIDC/SAML) are added
later by admins and superadmins in the frontend.

## Departments

Departments (organizational units such as "ICU 1" or "Cardiology") group:

- **users** (members),
- **data sources** they may use,
- **views** available in the department (for example the department's default
  patient view),
- optionally a **patient scope** (for example care sites or units in the data
  source). This is open and will be refined together with roles.

A user can belong to several departments and switches the active department
in the frontend. `departmentid` is then a system context key.
