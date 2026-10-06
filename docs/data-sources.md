# Data sources: adapters and profiles

clyndata separates two concerns:

- **Dialect adapters** (`data-connector`) handle *how* to talk to a database
  engine.
- **Data-model profiles** (`schema-mapping`) define *where* the clinical
  concepts are stored in a schema.

Any profile can run on any supported engine.

## Dialect adapters

| Dialect | Driver (lazy, optional dependency) | Notes |
| --- | --- | --- |
| `postgres` | `pg` | recommended for large OMOP instances |
| `mssql` | `mssql` (tedious) | common for hospital data warehouses |
| `mysql` | `mysql2` | MySQL / MariaDB |
| `sqlite` | `node:sqlite` (built in) | demo datasets, tests, small exports |

Adapter interface (`backend/modules/data-connector/src/adapters/*.js`):

```js
{
  dialect: 'postgres',
  async connect(datasetConfig) {},       // create pool
  async query(sql, params, options) {},  // → { rows, fields }
  async stream(sql, params, options) {}, // async iterator for large results
  quoteIdent(name) {},
  paginate(sql, { limit, offset }) {},   // dialect-specific paging
  async close() {},
}
```

Rules for every adapter:

- Use **parameterized queries only.** Profiles never build SQL from string
  concatenation of user input.
- **Read-only by default.** Use a read-only DB user, read-only transactions
  where the engine supports them, and reject non-`SELECT` statements.
- Apply **statement timeouts** and **row limits** to every query.
- Use **connection pooling** per dataset and per instance.

Query building: profiles are written in a small dialect-neutral query
description. The adapter, or a query builder such as Kysely or Knex (to be
decided, see roadmap), renders it into the dialect.

## Data-model profiles

A profile maps the **clyndata view model** onto a concrete schema.

### clyndata view model (initial)

| Entity | Meaning |
| --- | --- |
| `patient` | demographics, identifiers |
| `encounter` | hospital stay / ICU stay / visit, with care site |
| `measurement` | numeric/time-stamped values: vitals, labs, device data |
| `observation` | non-numeric clinical facts, scores, assessments |
| `medication` | orders and administrations, infusion rates |
| `procedure` | procedures and interventions |
| `condition` | diagnoses |
| `note` | clinical documents |
| `concept` | vocabulary lookup (codes → labels, units) |

### OMOP CDM 5.4 (first profile)

Shipped as `config/profiles/omop-cdm-5.4.json`. Mapping overview:

| View entity | OMOP tables |
| --- | --- |
| `patient` | `person` |
| `encounter` | `visit_occurrence`, `visit_detail` (ICU stays) |
| `measurement` | `measurement` |
| `observation` | `observation` |
| `medication` | `drug_exposure` |
| `procedure` | `procedure_occurrence` |
| `condition` | `condition_occurrence` |
| `note` | `note` |
| `concept` | `concept`, `concept_relationship` (vocabulary schema) |

A profile can be **extended per installation** in the config store. For
example, you can map local `measurement_concept_id`s to flowsheet rows or
add site-specific tables, without changing code.

### Further profiles (planned)

- custom / proprietary PDMS exports (pure configuration)
- FHIR-flattened relational schemas
- i2b2 star schema
