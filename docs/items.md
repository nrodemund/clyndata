# Items

**Items are clyndata's core data model.** An item is anything that holds a
value. The backend knows how to get it (and, for writable items, how to save
it). Views never contain queries. They request items with a context, and items
are transferred as JSON.

```
view (plot "Vitals")                         backend
  traces: RR_Art_Syst, RR_Art_Dia,     ──▶   POST /api/items/query { grant, context, requests[] }
          BodyTemperature, Urine, …                │
                                                    ├─ grant valid? context only narrowed?
                                                    ├─ resolve item (inheritance chain)
                                                    ├─ cache hit? ──▶ return immediately
                                                    ├─ execute read (sql | dicomweb | script | cli | http …)
                                                    ├─ shape → filters → server transforms (sandbox)
                                                    └─ validate datatype → cache → stream result
  client post-process (sandboxed worker) ◀──  NDJSON, one line per item, in completion order
```

## Anatomy of an item

```json
{
  "id": "GenericVitalSignal",
  "abstract": true,
  "category": "vitals",
  "label": "Generic vital signal",
  "description": "Irregular time series of one OMOP measurement concept …",
  "datatype": "irregular-time-series",
  "contextType": "patient",
  "metadata": { "requiredContext": ["patientid", "timerange"] },
  "params": { "conceptId": { "type": "integer", "required": true } },
  "read": {
    "kind": "sql",
    "sql": "SELECT value_as_number AS value, measurement_datetime AS time FROM {{cdm}}.measurement WHERE person_id = :patientid AND measurement_concept_id = :conceptId AND measurement_datetime >= :from AND measurement_datetime < :to ORDER BY measurement_datetime ASC",
    "bind": { "patientid": "$context.patientid", "conceptId": "$params.conceptId",
              "from": "$context.timerange.from", "to": "$context.timerange.to" },
    "result": { "t": "time", "v": "value" }
  },
  "display": { "chart": "line", "color": "#64748b" },
  "cache": { "ttlSeconds": 60 },
  "tests": [ { "name": "shapes rows", "fixture": { "rows": [ … ] }, "expect": { "equals": [ … ] } } ]
}
```

| Field | Meaning | Who may set it |
| --- | --- | --- |
| `id`, `label`, `description`, `category` | identity and catalog | admin |
| `extends` | parent item (inheritance) | admin |
| `abstract` | base item, cannot be requested directly | superadmin |
| `datatype` | built-in or custom datatype (below) | superadmin |
| `contextType` | grant type the item needs (`patient`, `pacs-study`, …); none = global item | superadmin |
| `dataSource` | fixed data source; default is the context's `dataSource` | superadmin |
| `metadata` | free metadata for views, e.g. `requiredContext` | admin |
| `params` | declared parameters; children set `value` / `default` if `overridable` (default true) | spec: superadmin, values: admin |
| `read` | **code**: how to get the value (kind + query/code + `bind`) | superadmin |
| `write` | **code**: how to save a value (writable items) | superadmin |
| `filters` | declarative value filters (`min` / `max`) | admin |
| `transforms` | **code**: server-side transforms, run in the sandbox | superadmin |
| `postprocess` | **code**: client-side transforms, run in a sandboxed Web Worker | superadmin |
| `produces` | the item's result contexts become derived grants | superadmin |
| `display` | defaults for views: chart, color, unit, normal range, axis, … | admin |
| `cache` | `false`, or `{ ttlSeconds, timeQuantumSeconds }` | admin |
| `limits` | `{ maxRows, maxPoints }`, may only lower the global limits | admin |
| `audit` | `false` to skip per-read audit (only for non-clinical items) | superadmin |
| `tests` | test cases: fixtures, params, context, expectations | admin |

## Datatypes

| Datatype | JSON shape |
| --- | --- |
| `number`, `integer`, `string`, `boolean`, `datetime`, `json` | scalar / any |
| `time-series` | `{ start, end, intervalSeconds?, values: (number\|null)[] }` (regular sampling) |
| `irregular-time-series` | `[[time, value], …]` (list of tuples) |
| `table` | `{ columns: string[], rows: any[][] }` |
| `binary-ref` | `{ mime, ref }` (e.g. a DICOM instance, fetched separately) |
| `context-list` | `[{ type, dataSource, keys, label? }]` (contexts, e.g. PACS studies) |
| custom | config store namespace `datatypes`: `{ id, extends: <built-in>, schema }` |

Results are validated against the datatype before they are cached or returned.

## Read kinds (executors)

The `read.kind` decides which module executes the item. Kinds are modular:
a new kind is a new module.

| Kind | Module | Notes |
| --- | --- | --- |
| `sql` | data-connector | named parameters (`:patientid`), bound per dialect; schema roles (`{{cdm}}`) replaced by the data source's schema names; read-only `SELECT` |
| `dicomweb` | pacs *(planned)* | QIDO/WADO; `match` values reference bound names (`":patientid"`) |
| `script` | script-runner | small Node.js code (`read.code`), sandboxed; gets bound values as `data` |
| `cli` | script-runner | **trusted only**: `execFile` without a shell, args from bound values |
| `http` | http-connector *(planned)* | REST/JSON services, search engines (e.g. Typesense), LLM endpoints |

`bind` maps query parameter names to `$context.<key>`, `$params.<name>` or
literals. Only the **granted, narrowed** context is visible to binding (see
[access-control.md](access-control.md)). Relative time ranges are resolved on
the server and quantized inward (`timeQuantumSeconds`, default 60), so repeated
requests hit the same cache entry.

## Inheritance

Items can be **extended**. A child names its parent with `extends`, and the
effective item is resolved along the chain:

- objects (`display`, `metadata`, `cache`) are **merged**, the child wins,
- `params` are merged per parameter (a child sets `value` or `default`),
- `transforms`, `postprocess` and `filters` are **chained**, base first,
- everything else (`read`, `write`, `datatype`, `tests`, …) is **replaced**.

```json
{ "id": "RR_Art_Syst", "extends": "GenericVitalSignal",
  "params": { "conceptId": { "value": 3004249 } },
  "filters": [{ "min": 0, "max": 300 }],
  "display": { "color": "#dc2626", "unit": "mmHg", "normalRange": [90, 140] } }
```

```json
{ "id": "BodyTemperature", "extends": "GenericVitalSignal",
  "params": { "conceptId": { "value": 3020891 } },
  "transforms": [{ "lang": "js",
    "code": "return data.map(([t, v]) => [t, v === null ? null : Math.round(((v - 32) / 1.8) * 10) / 10]);" }],
  "display": { "color": "#f59e0b", "unit": "°C" } }
```

`RR_Art_Syst` contains no code, so **an admin can create it**. `BodyTemperature`
adds a transform (code), so it needs a superadmin. A superadmin defines the
generic, code-bearing base items (`GenericVitalSignal`, `GenericFreeTextSignal`
with retrieval, saving, data model and limits), and exposes parameters (for
example `:name`) that admins override in children. The backend enforces this
rule on save (`PUT /api/items/:id`, see ADR-0008).

## Code and sandboxing

| Where | Runs in | Can access |
| --- | --- | --- |
| server `transforms`, `script` reads | **script-runner** sandbox: child process with Node's permission model (no file system, no child processes, no workers, no addons), a fresh `vm` context per call (no `require`, `process`, `fetch`, `eval`), empty environment, time and memory limits | `data` (input) and `ctx` (`params`, narrowed `context`) |
| client `postprocess` | dedicated Web Worker without network, storage or DOM APIs, with a timeout | `data` |
| `trusted` code (e.g. `cli`, third-party connectors) | the script-runner host, **without** sandbox | everything the process can |

Trusted code is **off by default**. It must be enabled in the core config file
for specific items:

```json
"executors": { "trusted": { "enabled": true, "items": ["LabSystemCli"] } }
```

So trusted execution needs access to the core config file, not just the
superadmin level in the frontend.

**Known limit:** Node's permission model does not restrict network sockets. If
item code escapes the `vm` context, it cannot touch files or processes, but it
could open connections. Run script-runner in a container or namespace
**without network access** in production (it needs none: data comes from the
executors, not from the scripts).

## Writable items

Items with a `write` definition can store values. This needs the
**contributor** level or higher, a valid grant, and an audit entry with
before/after values. Writes go either to the **source system**, if its
connection is explicitly `"writable": true`, or to **clyndata's own data
store**, a normal data source (e.g. `clyndata`) for annotations, scores and
documentation. Sources are read-only unless a connection says otherwise.
Status: `POST /api/items/:id/write` validates only (planned for M2).

## Time, limits and downsampling

- **UTC in the backend.** Bound time values (`$context.timerange.*`, `datetime`
  parameters) are UTC instants. If a data source stores local time without a
  zone (`dataSources.<id>.timezone`, e.g. `Europe/Berlin`), they are converted
  to local time for the query. Time columns of the result are converted back
  to UTC ISO. For time series that is the `t` column; for tables, list them in
  `read.timeColumns`. The frontend shows times in the user's display time
  zone.
- **Row limit:** `limits.maxRows` (global default 100,000; an item can lower
  it). If a query returns more rows, the item fails with `413 too_many_rows`
  instead of loading everything.
- **Result size:** `limits.maxResultBytes` (default 20 MB) after downsampling.
- **Downsampling:** time series are reduced for display to `maxPoints`
  (requested by the plot, about two points per pixel, capped by
  `limits.maxPoints`) with LTTB, which keeps peaks visible. The full-resolution
  result is cached, and each response line reports `downsampled: { from, to }`.
- **Statement timeout:** enforced by PostgreSQL (`statementTimeoutMs`). SQLite
  runs queries synchronously and cannot time out; use it for local and small
  datasets.

## Caching
## Configuring, coding and testing items (Item Studio)

Admins and superadmins work on items in the frontend, in config mode:

- **Catalog:** tree of items by category and inheritance, with search.
- **Editor:** form fields for metadata, display, params and filters. For
  superadmins there are **Monaco** editors for `read` (SQL / script), transforms
  and post-processing, with schema-based completion for item JSON.
- **Tests:** `tests` are stored with the item. `POST /api/items/:id/test` runs
  fixture-based tests (no data access) through shaping, filters, transforms
  and datatype validation. **Live preview** runs the item against a real granted
  context, as a normal (audited) query.
- **Publishing:** saving an item bumps the `items` cache domain. Other
  instances follow within seconds.

Status: implemented (`/studio/items` in the frontend, see
[frontend.md](frontend.md#item-studio)).

## Versions

Items are versioned documents, like views: one **draft** and immutable
**published versions**. Requests use the latest published version. Config-mode
previews (`preview: true` in a query, admin+) use drafts. Requests and views
can pin a version (`{ "item": "RR_Art_Syst", "version": 3 }`). Each result
line reports the version used, and audit entries record it.

## Files ("config as code")

Items, views and datatypes can live as JSON files in `config/seed/`
(`items/<id>.json`, `views/<id>.json`, `datatypes/<id>.json`). They are
imported on start (`seed.mode: "missing"` creates missing documents,
`"overwrite"` publishes new versions of changed files). Import and export work
from the CLI:

```bash
node backend/packages/cli/src/bin.js export --out my-config        # latest published versions
node backend/packages/cli/src/bin.js import --dir my-config --overwrite
```

Every file is validated against the JSON schema (`$schema` points to it, so
editors such as VS Code and Monaco complete and check fields).

## API

| Endpoint | Level | Purpose |
| --- | --- | --- |
| `POST /api/items/query` | viewer | batch query `{ grant, context, preview?, requests: [{ key, item, version?, params?, maxPoints? }] }` → NDJSON stream; `x-clyndata-reload: 1` bypasses caches for admin+ |
| `GET /api/items` | viewer | catalog (id, label, category, extends, latest version, draft flag) |
| `GET /api/items/:id` | viewer | resolved item (`?version=n`, `?draft=1` for admin+); server code only for superadmins |
| `GET /api/items/:id/history` | admin | published versions |
| `PUT /api/items/:id/draft` | admin | save draft (validated; code fields only for superadmins) |
| `POST /api/items/:id/publish` | admin | publish the draft as a new version |
| `DELETE /api/items/:id/draft` | admin | discard the draft |
| `POST /api/items/:id/test` | admin | run the item's fixture tests (`?draft=1` for the draft) |
| `POST /api/items/:id/write` | contributor | write a value (planned) |
| `GET /api/schemas/:name` | viewer | JSON schema (`item`, `view`, `datatype`, `coreConfig`) |

Result lines: `{ key, item, ok, version, datatype, data, cached, downsampled?, ms }`
or `{ key, item, ok: false, status, error: { code, message }, ms }`.
