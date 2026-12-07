# Views, elements and context

Everything the frontend shows is a **view**. A view is a versioned JSON
document. Its body is a tree of **elements**: containers (vbox, tabs, …),
leaf elements (label, plot, table, …) and **references to other views**.
Every view runs with a **context**, for example `{ dataSource, patientid,
timerange }`. Its elements use the context to load **items** (see
[items.md](items.md)).

## Example: patient view

```
view patient-overview            contextType: patient   context: { dataSource, patientid, caseid?, timerange }
└─ vbox
   ├─ view patient-nav            (reference, inherits context)
   └─ hbox
      ├─ table "Cases"            item CasesOfPatient, publishes caseid
      └─ tabs
         ├─ tab "Vitals"
         │  └─ vbox
         │     ├─ view bp-plot    (reference, inherits patientid, overrides timerange)
         │     └─ plot            item HeartRate
         └─ tab "Imaging"
            ├─ table              item ImagingStudies (produces pacs-study contexts)
            └─ dicom-viewer       contextType pacs-study, shows the selected study
```

```json
{
  "id": "plot-vitals",
  "label": "Vitals plot (GenericPlotView)",
  "contextType": "patient",
  "context": {
    "patientid": { "type": "id", "required": true },
    "timerange": { "type": "timerange", "default": { "from": "-24h", "to": "now" } }
  },
  "reloadSeconds": 60,
  "body": {
    "type": "plot",
    "load": "onLoad",
    "traces": [
      { "key": "sys",   "item": "RR_Art_Syst" },
      { "key": "dia",   "item": "RR_Art_Dia", "style": { "connectTo": "sys" } },
      { "key": "temp",  "item": "BodyTemperature", "axis": "right" },
      { "key": "hr",    "item": "HeartRate", "style": { "color": "#16a34a" } },
      { "key": "urine", "item": "Urine", "axis": "right2" }
    ]
  }
}
```

Complete examples are in [`config/examples/views/`](../config/examples/views/).

## Inheritance: generic and derived views

A view can **extend** another view. Documents are deep-merged: objects are
merged recursively, while arrays and plain values are replaced, and the
derived view wins. Abstract views are templates and cannot be opened
directly. The renderer is chosen by the view:

```json
{ "id": "GenericPlotView[uPlot]", "abstract": true, "contextType": "patient",
  "body": { "type": "plot", "renderer": "uplot", "options": { "height": 320, "legend": true }, "traces": [] } }

{ "id": "VitalsPlot", "extends": "GenericPlotView[uPlot]",
  "body": { "title": "Vitals", "options": { "axes": { "right": { "label": "°C" } } },
            "traces": [ { "item": "RR_Art_Syst" }, { "item": "RR_Art_Dia", "style": { "connectTo": "sys" } }, … ] } }
```

| Generic view | Renderer | Strengths |
| --- | --- | --- |
| `GenericPlotView[uPlot]` | uPlot (canvas, ~50 kB) | very fast with large time series, the default for vitals |
| `GenericPlotView[plotly]` | Plotly (SVG/WebGL, ~4.6 MB, loaded on demand) | rich interaction, zoom/export, more chart types |

Plot options: `title`, `options.height`, `options.legend`,
`options.axes.left/right.label`. Per trace: `item`, `key`, `label`, `axis`
(`left`/`right`), `style` (`color`, `line: dashed`, `chart: bar`,
`connectTo: <key>` fills the area to another trace). Defaults come from the
item's `display`.

The seed (`config/seed/views`) contains both generic plot views, the derived
`VitalsPlot`, `VitalsPlot[plotly]`, `RespirationPlot` and `BalancePlot`, and
`PatientOverview`, which combines them in tabs.

## Elements

Each element is a JSON object with a `type`. Element types are a **plugin
registry** in the frontend: each type has a Vue component and a config schema.
New types (for example a DICOM viewer) are added without changing the view
engine.

| Group | Types (initial set) |
| --- | --- |
| Containers | `vbox`, `hbox`, `panel`, `tabs` / `tab` *(implemented)*; `grid`, `split` *(planned)* |
| Content | `label`, `table`, `plot`, `documents`, `medication` *(implemented)*; `value`, `flowsheet`, `timeline`, `dicom-viewer` *(planned)* |
| Input | `search`, `timenav` *(implemented)* |
| Navigation | `nav` (icon/link bar), `button` (actions such as opening a window) |
| Composition | `view` (embeds another view by reference) |

Common element properties (`icon` takes a Font Awesome icon name such as
`heart-pulse`, `lungs` or `droplet`; only icons registered in
`frontend/src/icons.ts` are bundled, and unknown names are ignored):

| Property | Meaning |
| --- | --- |
| `id` | optional, needed for selections |
| `type` | the element type |
| `label` | display label |
| `icon` | icon of a tab, table or plot card header |
| `layout` / `style` | presentation hints |
| `context` | overrides for this element and its subtree |
| `traces` | the items the element loads |
| `load` | `onLoad` (default) or `onAction` |
| `publish` | selections the element publishes into the context |
| `contextType` | switches the element to another granted context type |
| `children` | child elements (containers only) |
| `visibleIf` | optional condition on the context |

## Context

A context is a flat object of named values. **A context always includes its
data source**, because identifiers only mean something within a source.

| Key | Meaning |
| --- | --- |
| `dataSource` | the data source the identifiers belong to (e.g. `icu`, `pacs`) |
| `patientid`, `caseid` | clinical identifiers in that data source |
| `studyuid`, `seriesuid` | DICOM identifiers (PACS contexts) |
| `departmentid` | a department (e.g. for patient lists) |
| `userid` | the current user (set by the system, read-only) |
| `timerange` | `{ from, to }`, absolute ISO times or relative (`-24h`, `now`) |
| *custom* | any further key |

### Typed parent contexts and grants

A view declares a **context type** (`contextType: "patient"`). When it is
opened, the frontend requests a **grant** for that typed context, for example
`{ type: "patient", keys: { dataSource: "icu", patientid: "7" } }`. Every item
request then carries the grant. Within a grant, the UI can **narrow** the
context, for example with a time range, but it can never **expand** it, such
as by switching to another patient. Contexts produced by items (for example the
PACS studies of the patient) become **derived grants**. See
[access-control.md](access-control.md).

### Resolution rules

1. **Declaration.** A view declares the context keys it uses (with type,
   `required`, `default`). If a required key is missing when the view is
   opened, the frontend asks for it, for example with a patient picker.
2. **Inheritance.** An element or child view inherits the context of its
   parent.
3. **Override and narrowing.** Any element or view reference can override
   keys for its subtree: `"context": { "timerange": { "from": "-72h", "to": "now" } }`.
   Values can be literals or references (`"$context.caseid"`). The backend
   only accepts overrides that narrow the grant.
4. **Selections.** An element can **publish** a selection into the context of
   its enclosing view. For example, a case list publishes `caseid`
   (`"publish": { "caseid": "row.case_id" }`), and every element in the view
   that reads it updates (master-detail). Items that produce contexts let the
   selection adopt the produced context including its derived grant
   (`"publish": { "context": "row" }`), which is how a DICOM viewer receives a
   `pacs-study` context. Selections stop at the enclosing view instance,
   unless the view reference **exports** the key (`{ "type": "view", "ref":
   "VitalsPlot", "export": ["timerange"] }`): then the embedded view publishes
   it into the embedding view (e.g. a plot zoom sets the parent's time range).
   A publish value can also be an object, which builds one context value from
   several columns: `"publish": { "timebounds": { "from": "row.admitted", "to":
   "row.discharged" } }`. Tables can select a row on their own once data
   arrives (`"autoSelect": "first"` or `{ "column": "stay", "value":
   "$context.stay" }`, falling back to the first row), and hide helper columns
   (`"hide": ["concept_id"]`).
5. **System keys** (`userid`) cannot be overridden.

### Time navigation

Views over retrospective data cannot use ranges relative to *now*. Such a view
declares `"timeNavigation": "view"` (the patient page then hides its relative
range buttons) and contains a `timenav` element:

```json
{ "type": "timenav", "bounds": "$context.timebounds", "margin": "6h", "defaultWindow": "24h",
  "presets": ["30m", "1h", "2h", "6h", "24h", "3d"] }
```

- `bounds` (e.g. the stay a table row published) anchors the navigator. A new
  bounds value opens `defaultWindow` from its start (at most the whole range);
  `margin` lets the window go that far before / after it.
- Window presets keep the start, *Whole stay* shows the bounds, ◀ ▶ step by
  the window length, |◀ ▶| jump to start / end, zoom in / out halves or doubles
  the window around its center, `from` / `to` take exact times (display time
  zone), and the overview strip moves the window by click or drag.
- The navigator publishes `timerange` (UTC ISO) into its view; plots set their
  x axis to it (`options.fitData: true` shows the data extent instead), share
  the crosshair, and a drag across a plot publishes the dragged period
  (`options.zoom: false` turns that off).

### Search and documents

`search` publishes its text (debounced) under `key` (default `q`). Items get it
through trace parameters: `{ "item": "NoteSearch", "params": { "query":
"$context.q" } }`. `documents` shows the rows of a table item as documents
(`title`, `date`, `text`, `meta` columns) and highlights spans from a
`highlights` column (`[{ start?, text, label?, kind?, title? }]`, kind
`present` / `absent` / `possible`) and the `highlightQuery` text. Long texts
are collapsed around the first highlight.

### Medication (Gantt)

`medication` shows drug exposures over the context's time range, one lane per
drug (ingredient), so clinicians do not have to read OMOP rows:

```json
{ "type": "medication", "title": "Medication", "icon": "pills",
  "options": { "bolusMaxSeconds": 60, "fluidTotal": true },
  "traces": [ { "key": "drugs", "item": "DrugExposures" }, { "key": "weight", "item": "BodyWeight" } ] }
```

- **Infusions** (longer than `bolusMaxSeconds`, default 60) are bars. Bar
  height follows the rate, so titrations are visible at a glance. Above the
  bar the rate is shown where it changes: dose/h, dose/kg/h for mass units
  (mg, µg, g; needs the weight trace) and ml/h. Carrier and maintenance fluids
  (`options.fluids`, a regular expression; default: sodium chloride, Ringer,
  glucose, …) show ml/h only. A single short infusion reads as amount and
  duration ("1 g in 15 min · 100 ml").
- **Boli** are syringe symbols with the dose.
- **Fluid input** (top lane, `fluidTotal: false` hides it): the sum of all
  infusions with a known volume as steps ("90 → 110 ml/h"); the header shows
  the volume given in the shown period. Short spikes (e.g. a fluid bolus over
  30 min) are drawn but not labelled.
- Hover shows the details (times, dose and infusion rate, totals, the
  original drug name, route and `drug_exposure_id`); dragging selects a time
  range, like in plots.

The table item must deliver the columns `id`, `drug`, `ingredient`, `route`,
`start_time`, `end_time`, `dose`, `dose_unit` (UCUM code) and `volume_ml`, one
row per constant-rate exposure. The seed item `DrugExposures` derives them from
OMOP `drug_exposure`, `drug_strength` and `concept`; a site with another
convention (e.g. rates in a separate table) adapts only the item SQL. The
weight trace is a time series; its latest value is used (seed item
`BodyWeight`, OMOP concept 3025315 in kg).

### Loading data

Elements never contain queries. They list **items** (`traces`) and the
frontend loads them **asynchronously**, on view load or on an action, in one
batch per granted context:

```
POST /api/items/query
{ "grant": "<grant id>", "context": { "patientid": "7", "timerange": { "from": "-24h", "to": "now" } },
  "requests": [ { "key": "sys", "item": "RR_Art_Syst" }, { "key": "urine", "item": "Urine" } ] }
```

The results stream back as NDJSON in completion order (cached ones first), and
each trace renders as soon as its result arrives. Item display defaults
(color, unit, chart type) come from the item. The view's `style` overrides
them.

## Embedding vs. windows

A view can be shown in two ways:

- **Embedded** in a parent through a `view` element (`"ref": "bp-plot"`). It
  inherits the parent's context, with overrides.
- **As a window**, opened by an action, for example a button or a row click:

  ```json
  { "type": "button", "label": "BP details",
    "action": { "open": "bp-plot", "as": "window", "host": "browser",
                "context": { "timerange": { "from": "-7d", "to": "now" } },
                "linked": true } }
  ```

  The window gets a **copy** of the current context and grant, plus overrides.
  `"linked": true` keeps it following later changes of the opener's context.

Window hosts (all supported, chosen by `host` or automatically):

| Host | Where | Context sync for linked windows |
| --- | --- | --- |
| `inapp` | floating / docked panel inside the SPA | in memory |
| `browser` | real browser window (multi-monitor) | `BroadcastChannel` |
| `desktop` | native window of the desktop app (Electron) | IPC |

Inside the desktop app, windows always open as native windows. The frontend
code is the same in all hosts (`frontend/src/windows/manager.ts`).

## Versioning and live configuration

- Each view has one **draft** (editable by editors) and a series of immutable
  **published versions** (`1, 2, 3, …`).
- A reference without a version resolves to the **latest published** version.
  You can pin a version: `{ "ref": "bp-plot", "version": 3 }`.
- Drafts are only visible to editors in config mode (preview, `?draft=1`).
- History is kept for audits. Views can be exported and imported as JSON
  files (see [items.md](items.md#files-config-as-code)).
- **Live configuration without push:** changes take effect when the frontend
  reloads, or when a view polls for its configuration (`reloadSeconds`).
  Backend caches follow within seconds (see [caching.md](caching.md)).
- Views are validated against the view JSON schema on save.

API: `GET /api/views` (catalog), `GET /api/views/:id` (resolved, latest
published, `?version=n`, `?draft=1`), `GET /api/views/:id/history`,
`PUT /api/views/:id/draft`, `POST /api/views/:id/publish`,
`DELETE /api/views/:id/draft` (editor). Storage: config store, namespace `views`.
