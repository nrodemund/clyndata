# Views, elements and context

Everything the frontend shows is a **view**. A view is a versioned JSON
document. Its body is a tree of **elements**: containers (vbox, tabs, …),
leaf elements (label, plot, table, …) and **references to other views**.
Every view runs with a **context**, a set of values such as `patientid`,
`caseid` or `timerange` that its elements use for data access.

## Example: patient view

The patient view contains a vertical box with a navigation view and a tab view.
One of the tabs holds a vertical box with a plot of the blood pressure of
`context.patientid`.

```
view patient-overview            context: { patientid, caseid?, timerange }
└─ vbox
   ├─ view patient-nav            (reference, inherits context)
   └─ tabs
      ├─ tab "Vitals"
      │  └─ vbox
      │     ├─ view bp-plot       (reference, inherits patientid, overrides timerange)
      │     └─ plot (inline)      heart rate
      └─ tab "Lab"
         └─ view lab-flowsheet
```

```json
{
  "id": "patient-overview",
  "label": "Patient overview",
  "context": {
    "patientid": { "type": "id", "required": true },
    "caseid":    { "type": "id" },
    "timerange": { "type": "timerange", "default": { "from": "-24h", "to": "now" } }
  },
  "body": {
    "type": "vbox",
    "children": [
      { "type": "view", "ref": "patient-nav" },
      {
        "type": "tabs",
        "children": [
          {
            "type": "tab", "label": "Vitals",
            "children": [{
              "type": "vbox",
              "children": [
                { "type": "view", "ref": "bp-plot",
                  "context": { "timerange": { "from": "-72h", "to": "now" } } },
                { "type": "plot", "title": "Heart rate",
                  "data": { "def": "vitals.hr",
                            "params": { "patientid": "$context.patientid",
                                        "timerange": "$context.timerange" } } }
              ]
            }]
          },
          { "type": "tab", "label": "Lab",
            "children": [{ "type": "view", "ref": "lab-flowsheet" }] }
        ]
      }
    ]
  }
}
```

Complete examples are in [`config/examples/views/`](../config/examples/views/).

## Elements

Each element is a JSON object with a `type`. Element types are a **plugin
registry** in the frontend: each type has a Vue component and a config schema.
New types (for example a DICOM viewer) are added as modules without changing
the view engine.

| Group | Types (initial set) |
| --- | --- |
| Containers | `vbox`, `hbox`, `flex`, `grid`, `tabs` / `tab`, `split`, `panel` |
| Content | `label`, `value`, `plot`, `table`, `flowsheet`, `timeline`, `image` |
| Navigation | `nav` (icon/link bar), `button` (actions such as opening a window) |
| Composition | `view` (embeds another view by reference) |

Common element properties: `id` (optional, needed for selections), `type`,
`label`, `style`/`layout` hints, `context` (overrides), `data` (data
binding), `children` (containers only), `visibleIf` (optional condition on
the context).

## Context

The context is a flat object of named values:

| Key | Meaning |
| --- | --- |
| `patientid`, `caseid` | clinical identifiers, as used by the data source |
| `userid`, `departmentid` | the current user and department (set by the system, read-only) |
| `timerange` | `{ from, to }`, absolute ISO times or relative (`-24h`, `now`) |
| *custom* | any further key, e.g. `studyuid` for a PACS view |

### Resolution rules

1. **Declaration.** A view declares the context keys it uses (`context` in the
   view document) with type, `required` and `default`. If a required key is
   missing when the view is opened, the frontend asks for it, for example with
   a patient picker.
2. **Inheritance.** An element or child view inherits the context of its
   parent.
3. **Override.** Any element or view reference can override keys for itself
   and its subtree: `"context": { "timerange": { "from": "-72h", "to": "now" } }`.
   Values can be literals or references (`"$context.caseid"`).
4. **Selections.** An element can **publish** a selection into the context of
   its enclosing view, for example a case list that publishes the selected
   case:

   ```json
   { "type": "table", "id": "cases",
     "data": { "def": "cases.byPatient", "params": { "patientid": "$context.patientid" } },
     "publish": { "caseid": "row.case_id" } }
   ```

   Every element in that view that reads `$context.caseid` updates
   automatically (master-detail). Selections never travel upward beyond the
   enclosing view instance, so embedded views stay encapsulated. A view
   reference can map a child's published key explicitly with
   `"export": ["caseid"]`.
5. **System keys** (`userid`, `departmentid`) cannot be overridden.

### Data binding

Elements never contain queries. They reference a **data definition** and bind
parameters to the context:

```json
"data": { "def": "vitals.bp",
          "params": { "patientid": "$context.patientid", "timerange": "$context.timerange" } }
```

The backend validates the parameters against the definition and checks the
user's access. See [data-sources.md](data-sources.md#data-definitions).

## Embedding vs. windows

A view can be shown in two ways:

- **Embedded** in a parent through a `view` element (`"ref": "bp-plot"`). It
  inherits the parent's context, with overrides.
- **As a window**, opened by an action, for example a button or a row click:

  ```json
  { "type": "button", "label": "BP details",
    "action": { "open": "bp-plot", "as": "window",
                "context": { "timerange": { "from": "-7d", "to": "now" } },
                "linked": true } }
  ```

  The window gets a **copy** of the current context plus overrides.
  `"linked": true` makes it keep following later changes of the opener's
  context, for example a newly selected case. Windows are in-app windows
  (floating or docked) managed by the frontend's window manager.

## Versioning

- Each view has one **draft** (editable by editors) and a series of immutable
  **published versions** (`1, 2, 3, …`).
- A reference without a version (`"ref": "bp-plot"`) resolves to the **latest
  published** version. You can pin a version optionally:
  `{ "ref": "bp-plot", "version": 3 }`.
- Drafts are only visible to editors in config mode (preview).
- History is kept, so for audits you can reconstruct which version of a view
  was active at a given time.
- Views can be exported and imported as JSON files, for example to keep them
  in git or move them between installations.

Storage: config store, namespace `views` (`id` → `{ draft, published:
[{version, body, publishedAt, publishedBy}] }`).
