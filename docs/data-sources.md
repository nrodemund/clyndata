# Connections and data sources

clyndata separates four layers. The lower ones are more technical and more
privileged:

| Layer | What it is | Example | Who manages it | Stored in |
| --- | --- | --- | --- | --- |
| **Connection** | technical access to a system: kind, endpoint, credentials | `icu-mssql` (MSSQL server, user, password) | superadmin | core config file (or encrypted in config store, planned) |
| **Data source** | named logical source on a connection, with a profile | `icu` = OMOP CDM 5.4 on `icu-mssql`, schema `cdm` | superadmin | core config file or config store |
| **Item** | anything that holds a value, with the backend definition of how to get (and save) it | `RR_Art_Syst` = systolic BP of `patientid` in `timerange` | code: superadmin, children without code: admin | config store |
| **View** | requests items with its context | plot of `RR_Art_Syst` for `context.patientid` | editor | config store |

Editors never see SQL or credentials. They pick items, and the context of the
view decides which data the items return (see [items.md](items.md) and
[views.md](views.md)).

## Connections

There can be any number of named connections, of different **kinds**. Each kind
is handled by a module, so new kinds can be added without touching the core.

| Kind | Handled by module | Examples | Status |
| --- | --- | --- | --- |
| `sql` | `data-connector` | dialects `postgres`, `mssql`, `mysql`, `sqlite` | sqlite works, others are stubs |
| `dicomweb` | `pacs` (planned) | PACS via QIDO-RS / WADO-RS | planned |
| `dimse` | `pacs` (planned) | classic DICOM C-FIND / C-MOVE | idea |
| `fhir` | `fhir` (planned) | FHIR R4 REST server | idea |
| `http` | http-connector (planned) | REST services, search engines (Typesense), LLM endpoints, lab systems | idea |

```json
"connections": {
  "icu-mssql": {
    "kind": "sql",
    "dialect": "mssql",
    "host": "dwh.hospital.local",
    "database": "omop",
    "user": "clyndata_ro",
    "password": { "env": "CLYNDATA_ICU_DB_PASSWORD" },
    "pool": { "min": 0, "max": 10 },
    "statementTimeoutMs": 15000
  },
  "pacs-main": {
    "kind": "dicomweb",
    "url": "https://pacs.hospital.local/dicom-web",
    "auth": { "type": "bearer", "token": { "env": "CLYNDATA_PACS_TOKEN" } },
    "grants": ["pacs"]
  }
}
```

Secret values can be literals (only for local development), `{ "env": "NAME" }`,
or `{ "file": "path" }`. Secret-store backends such as Vault are planned. See
[core.md](core.md) for how modules receive them.

## Data sources

```json
"dataSources": {
  "icu":  { "label": "ICU (OMOP)", "connection": "icu-mssql", "profile": "omop-cdm-5.4",
            "schemas": { "cdm": "cdm", "vocabulary": "vocab" }, "readOnly": true },
  "pacs": { "label": "Radiology PACS", "connection": "pacs-main", "profile": "dicom-study" }
}
```

- A data source is what departments are granted. Items read from the data
  source of their context, or from a fixed one.
- Contexts always carry their `dataSource`. A `patientid` only means something
  within its data source.
- A data source **defined in the core config file** is shown in the frontend
  as *managed by file* (read-only). A superadmin can add more data sources in
  the frontend, and these are stored in the config store.
- Several data sources may share one connection, for example two OMOP schemas
  on one server.

## Writable connections and clyndata's own store

Connections are **read-only** unless marked `"writable": true`. Writable items
(see [items.md](items.md#writable-items)) write either to such a source
connection or to **clyndata's own data store**. That store is an ordinary data
source on a writable connection (e.g. `clyndata`, SQLite in minimal setups,
PostgreSQL otherwise) for annotations, scores and documentation, and items read
it like any other source.

## Time

The backend works in **UTC**. Many clinical warehouses store local time
without a zone. For those, set the data source's `timezone`:

```json
"dataSources": { "icu": { "connection": "icu-pg", "profile": "omop-cdm-5.4", "timezone": "Europe/Berlin" } }
```

Bound times are converted to local time for queries, and time columns are
converted back to UTC ISO. Daylight-saving edges are handled deterministically:
a local time that exists twice (autumn) maps to the earlier instant, and one
that does not exist (spring) is shifted forward. Timestamps stored with a zone
(`timestamptz`, ISO with offset) are used as they are. PostgreSQL sessions run
with `TimeZone=UTC`.

## Patient list: default view and pinned patients

A data source can name the view opened for its patients and pin patients (e.g.
the index cases of a study) on top of the patient list. `context` adds keys to
the opened view's context (as URL query parameters, e.g. `?stay=37838`, which a
table can preselect with `autoSelect`):

```json
"omop": { …, "defaultView": "Omop.Case",
  "pinnedPatients": { "label": "Index cases", "entries": [
    { "patientid": 2269665, "label": "Index case 37838", "description": "unit stay 37838", "context": { "stay": 37838 } } ] } }
```

The search box of the patient list also opens any patient by id.

## Typed context keys

Context values (patient, case, study ids) are typed per data source and checked
once, when a grant is created: `integer`, `string` or `uid` (DICOM UID). The
profile declares defaults (OMOP: `patientid`, `caseid`, `departmentid` are
integers), and a data source can override them with `contextKeys`.

## Transport security

Every connection should be encrypted:

```json
"icu-mssql": { "kind": "sql", "dialect": "mssql", …, "tls": { "required": true, "ca": { "file": "tls/dwh-ca.crt" } } }
```

See [security.md](security.md).

## SQL dialect adapters (kind `sql`)

Items of kind `sql` use named parameters (`:patientid`). The adapter binds
them positionally in its dialect's style (`?`, `$1`, `@p1`). Schema roles in
item SQL (`{{cdm}}.measurement`) are replaced by the data source's schema
names (`schemas: { "cdm": "omop" }`), so one item works on every installation.

| Dialect | Driver (optional peer dependency) | Notes |
| --- | --- | --- |
| `postgres` | `pg` | **implemented**: pool, TLS, read-only sessions, statement timeout, row limit; recommended for large OMOP instances |
| `mssql` | `mssql` (tedious) | common for hospital data warehouses |
| `mysql` | `mysql2` | MySQL / MariaDB |
| `sqlite` | `node:sqlite` (built in) | **implemented**: demo data, tests, local datasets; no statement timeout (synchronous) |

Every adapter must:

- use parameterized queries only,
- keep reads read-only (read-only DB user or transactions; `read` statements
  must be `SELECT`). Writes happen only through item `write` definitions on
  connections marked `writable`,
- apply statement timeouts and row limits,
- pool connections per connection and instance.

## Data-model profiles

A profile maps the clyndata entity model onto a concrete schema. The
initial profile is **OMOP CDM 5.4**. It is built in
(`backend/modules/schema-mapping/profiles/omop-cdm-5.4.json`). A project can add
profiles or override a built-in one with the same `id` in
`<project folder>/profiles/`, e.g. for a local OMOP variant:

| Entity | OMOP tables |
| --- | --- |
| `patient` | `person` |
| `encounter` | `visit_occurrence`, `visit_detail` |
| `measurement` | `measurement` |
| `observation` | `observation` |
| `medication` | `drug_exposure` |
| `procedure` | `procedure_occurrence` |
| `condition` | `condition_occurrence` |
| `note` | `note` |
| `concept` | `concept`, `concept_relationship` |

Planned profiles: custom PDMS exports, FHIR-flattened schemas, i2b2, and
`dicom-study` for PACS.
