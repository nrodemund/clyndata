# Access control: typed contexts, grants and audit

clyndata is built so that access to patient data can be **limited and logged
as required by law**. First versions grant everything to authenticated users,
but every request already goes through the same grant and audit path.

Two independent checks apply to every data request:

1. **Access level** of the session (viewer … superadmin, see
   [access-levels.md](access-levels.md)). This decides *what kind of action*
   is allowed: read, write, configure.
2. **Context grant.** This decides *which data*: a specific patient, study,
   department, …

## Typed parent contexts

A **parent context** has a **type**. Some rules must be fixed by law, so the
types and their rules are **code**
(`backend/modules/session-orchestrator/src/context-types.js`), not
configuration.

| Type | Keys | May be narrowed by | May derive |
| --- | --- | --- | --- |
| `department` | `dataSource`, `departmentid` | `timerange` | `patient` |
| `patient` | `dataSource`, `patientid` | `timerange` | `case`, `pacs-study` |
| `case` | `dataSource`, `caseid` | `timerange` | `pacs-study` |
| `pacs-study` | `dataSource`, `studyuid` | – | `pacs-series` |
| `pacs-series` | `dataSource`, `seriesuid` | – | – |

## Grants

```
POST /api/grants { "type": "patient", "keys": { "dataSource": "icu", "patientid": "7" } }
→ { "id": "…", "type": "patient", "keys": {…}, "bounds": null, "expiresAt": "…" }
```

- The **policy** for the type decides. The skeleton allows everything. The
  planned policies are department membership, treatment relationship,
  time-limited access, and break-the-glass with a mandatory reason.
- Grant keys are **typed** per data source (`integer`, `string`, DICOM `uid`)
  and checked when the grant is created. An id like `"1 OR 1=1"` is rejected
  with `400 invalid_context_key`.
- A grant is bound to the user, stored in the state table (it survives
  restarts and is shared between instances) and expires
  (`auth.grantTtlSeconds`, default 8 h).
- Every grant and every denied request is **audited**.

### Narrowing, never expanding

Each item request carries the grant and a requested context. The backend
computes the **effective context**:

- the grant's keys (`dataSource`, `patientid`, …). A request that tries to
  change them is **rejected**,
- plus the keys the type allows for narrowing (e.g. `timerange`). With a
  time-bounded grant, the time range must stay inside the bounds,
- **nothing else.** Other keys are dropped, so an item can never bind a
  value that was not granted (e.g. a `caseid` under a patient grant).

An item declares the context type it needs (`contextType`). A `pacs-study`
item cannot run under a `patient` grant, and vice versa. Items without
`contextType` are global (e.g. the list of departments) and need no grant.

### Derived grants

Items can **produce contexts** (datatype `context-list`, `produces: true`).
Examples: the PACS studies of a granted patient, the cases of a patient, the
patients of a department. The backend turns each produced context into a
**derived grant**, if the parent type may derive that type. The derived grant
is linked to its parent grant and audited. A PACS study context
(`studyuid`) obtained this way automatically permits the DICOM resources of
that study.

```
patient grant (icu, 7) ──ImagingStudies──▶ pacs-study grant (pacs, 1.2.840…) ──▶ series, instances
```

Contexts that are not derived have to be requested on their own and go
through the policy of their type.

## Audit

The core service records audit events (`core.audit(event)`) as JSON lines, to
the log and to `audit.file` if it is configured:

| Event | When |
| --- | --- |
| `grant`, `grant-denied` | a context was granted (incl. derived, with parent) or denied |
| `read` | an item was read under a grant (user, item, grant, cached) |
| `write` | an item value was written (planned: before/after) |
| `item-save`, `view-publish` | configuration changes |

Planned: pluggable audit sinks (database, SIEM), retention rules, and an
audit viewer for authorized roles.

## Roles (later)

**Roles** will refine what a level and a grant allow, for example by data
category (psychiatry notes, genetics) or by item category. They will be
evaluated in the grant policy and on item categories. They never widen what
the level allows.
