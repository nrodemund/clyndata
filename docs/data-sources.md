# Connections, data sources and data definitions

clyndata separates four layers. The lower ones are more technical and more
privileged:

| Layer | What it is | Example | Who manages it | Stored in |
| --- | --- | --- | --- | --- |
| **Connection** | technical access to a system: kind, endpoint, credentials | `icu-mssql` (MSSQL server, user, password) | superadmin | core config file (or encrypted in config store, planned) |
| **Data source** | named logical source on a connection, with a profile | `icu` = OMOP CDM 5.4 on `icu-mssql`, schema `cdm` | superadmin | core config file or config store |
| **Data definition** | named, parameterized query on a data source | `vitals.bp` = systolic/diastolic BP of `patientid` in `timerange` | admin, superadmin | config store |
| **View** | uses data definitions and binds context to their parameters | plot of `vitals.bp` for `context.patientid` | editor | config store |

Editors never see SQL or credentials. They pick data definitions and bind
context fields to them (see [views.md](views.md)).

## Connections

There can be any number of named connections, of different **kinds**. Each kind
is handled by a module, so new kinds can be added without touching the core.

| Kind | Handled by module | Examples | Status |
| --- | --- | --- | --- |
| `sql` | `data-connector` | dialects `postgres`, `mssql`, `mysql`, `sqlite` | sqlite works, others are stubs |
| `dicomweb` | `pacs` (planned) | PACS via QIDO-RS / WADO-RS | planned |
| `dimse` | `pacs` (planned) | classic DICOM C-FIND / C-MOVE | idea |
| `fhir` | `fhir` (planned) | FHIR R4 REST server | idea |
| `http` | custom modules | lab systems, document archives | idea |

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

- A data source is what departments are granted and what data definitions
  refer to.
- A data source **defined in the core config file** is shown in the frontend
  as *managed by file* (read-only). A superadmin can add more data sources in
  the frontend, and these are stored in the config store.
- Several data sources may share one connection, for example two OMOP schemas
  on one server.

## Data definitions

A data definition is a named, typed, parameterized query on one data source.
It is the only way views read data.

```json
{
  "id": "vitals.bp",
  "label": "Blood pressure (systolic / diastolic)",
  "dataSource": "icu",
  "params": {
    "patientid": { "type": "id", "required": true },
    "timerange": { "type": "timerange", "default": { "from": "-24h", "to": "now" } }
  },
  "query": {
    "entity": "measurement",
    "where": { "concept": [3004249, 3012888] },
    "patient": "$patientid",
    "time": "$timerange"
  },
  "result": {
    "series": "concept",
    "fields": { "t": "time", "value": "value", "unit": "unit" }
  }
}
```

- `query` is **profile-based**, not SQL. Schema-mapping translates
  entity/field names into the dialect of the connection's kind. The `query`
  format depends on the kind: for `dicomweb` it describes a QIDO search, for
  example.
- Parameters are always bound. They are never concatenated into a query.
- Content-delivery runs definitions through `POST /api/data/:definitionId`
  with `{ params }`. It checks the session's departments and data-source
  grants, caches the result, and returns rows or series.
- Raw SQL definitions are **not** supported (decision, see
  [ADR-0006](adr/0006-named-data-definitions.md)).

## SQL dialect adapters (kind `sql`)

| Dialect | Driver (optional peer dependency) | Notes |
| --- | --- | --- |
| `postgres` | `pg` | recommended for large OMOP instances |
| `mssql` | `mssql` (tedious) | common for hospital data warehouses |
| `mysql` | `mysql2` | MySQL / MariaDB |
| `sqlite` | `node:sqlite` (built in) | demo data, tests, small exports |

Every adapter must:

- use parameterized queries only,
- be read-only (read-only DB user, read-only transactions, and reject
  anything that is not a `SELECT`),
- apply statement timeouts and row limits,
- pool connections per connection and instance.

## Data-model profiles

A profile maps the clyndata entity model onto a concrete schema. The
initial profile is **OMOP CDM 5.4** (`config/profiles/omop-cdm-5.4.json`):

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
