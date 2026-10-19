# Frontend

HTML5 single-page application in `frontend/`, built with **Vue 3**, **Vite**,
**TypeScript**, **Vue Router** and **Pinia**. It runs in the browser and, later,
inside a **desktop app** (Electron) that adds native windows. The code is the
same in both.

```
frontend/
├── index.html
├── vite.config.ts          dev proxy /api → http://localhost:8080
├── src/
│   ├── main.ts             app bootstrap
│   ├── App.vue             shell: top bar, navigation, router view
│   ├── router/             routes (patients, patient detail, settings)
│   ├── stores/             Pinia stores (session, ui)
│   ├── api/                typed API client (fetch wrapper)
│   ├── viewengine/         view config types, context resolution, element registry
│   ├── items/              item types, streaming item client, grants, sandboxed post-process
│   ├── windows/            window manager: in-app, browser and desktop window adapters
│   ├── views/              page-level components
│   └── components/         reusable UI (timeline, flowsheet grid, …)
└── public/
```

## Principles

- **Backend agnostic as well.** The frontend only knows views, contexts and
  **items** (JSON values with a datatype). It never sees table names or SQL.
- **Configuration-driven views.** What is shown comes from view documents, and
  display defaults (color, unit, chart type) come from items.
- **Async loading.** Views load their items on load or on action, in one
  streamed batch per granted context. Each part renders when its item arrives.
- **Large data.** Timelines and flowsheets must handle long ICU stays, so use
  virtualized rendering and time-window based loading.
- **Static deployable.** `npm run build:frontend` produces `frontend/dist`.
  The gateway can serve it, or any web server or CDN.

## View engine

Screens are **configured views**, not hard-coded pages. See [views.md](views.md).

- `viewengine/types.ts`: the view document model (`ViewDocument`,
  `ElementConfig`, `Context`, data bindings, actions).
- `viewengine/context.ts`: context inheritance and overrides, `$context.*`
  references, declared defaults and required keys, parameter binding.
- `viewengine/registry.ts`: element type registry. Each element type
  (vbox, tabs, plot, …) is a Vue component registered under its `type`.
- `viewengine/ViewHost.vue`: loads a resolved view, builds its context
  (parent, overrides, defaults, selections), requests the grant for its
  context type, polls its configuration (`reloadSeconds`), and renders the
  body.
- `viewengine/ElementRenderer.vue` (`<CdElement>`): renders any element,
  including nested `view` references and element-level context overrides.
- `viewengine/useItems.ts`: loads the items (traces) of an element as one
  streamed batch and reloads when the context or grant changes.
- Elements: `vbox`, `hbox`, `panel`, `tabs`, `label`, `table` (tables,
  key/value, selections, auto-select), `plot` (drag to zoom, shared
  crosshair), `timenav` (time navigator), `search`, `documents` (notes with
  highlights). See [views.md](views.md#time-navigation).
- **Plot renderers** (chosen by the view, `body.renderer`): `uplot`
  (`charts/UPlotChart.vue`) and `plotly` (`charts/PlotlyChart.vue`, loaded on
  demand). Both get the same normalized series. Planned: window manager, view
  editor.

## Design

- **Design tokens** in `src/styles.css` (colors, gradient accent, radii,
  shadows, motion) with a dark theme via `prefers-color-scheme`. Shared
  building blocks: `.card`, `.card-head`, `.icon-badge`, `.badge`,
  `.segmented`, `.skeleton`, `.empty-state`.
- **Icons:** Font Awesome (free solid and regular), bundled from npm and
  registered in `src/icons.ts` (tree-shaken). Use them with `<FaIcon icon="…" />`.
  View configurations reference icons by name (`"icon": "heart-pulse"`).
- **Font:** Inter (variable), bundled with `@fontsource-variable/inter`.
- **Motion:** page and tab transitions, sliding tab indicator, card hover
  lift, shimmer skeletons while items load. All of it is disabled with
  `prefers-reduced-motion`.
- Everything is bundled at build time, with no CDN or web fonts at runtime, so
  the UI works in isolated environments.

## Time zones

The backend delivers UTC ISO times. The frontend shows them in the **display
time zone**: the browser's zone, which can be changed per browser on the System
page. uPlot uses `tzDate`, and Plotly gets wall-clock strings in that zone,
because Plotly has no time zone support.

## Items in the frontend

- `items/client.ts`: `requestGrant(type, keys)` and `queryItems(grant,
  context, requests, onResult)`. The client reads the NDJSON stream, applies
  client post-processing, and calls `onResult` per item. After a browser
  reload (F5) it sends `x-clyndata-reload: 1` for about 10 s, which bypasses
  backend caches for admins (see [caching.md](caching.md)).
- `items/postprocess.ts`: runs item `postprocess` code in a dedicated Web
  Worker without network, storage or DOM APIs, with a timeout.
- `itemInfo(id)` loads item metadata (display, datatype, post-process), cached
  until reload.

## Windows and the desktop app

Views opened as windows go through `windows/manager.ts`. Adapters exist per
host: `inapp` (floating or docked panel), `browser` (`window.open`, context
sync via `BroadcastChannel`), and `desktop` (Electron `BrowserWindow` through a
preload bridge `clyndataDesktop`, IPC). Inside the desktop app, windows always
open natively. The adapters are planned (M1/M2). The interface is in place.

## Item Studio

`/studio/items` (config mode, admin+; its own lazy chunk, because Monaco is
only loaded there):

- **Catalog:** inheritance tree with search, datatype icons, draft and version
  badges, and new items (children of the selected item, or root items for
  superadmins).
- **Editor tabs:** Definition (forms for catalog fields, type, parameters,
  display, filters, cache and limits), Code (Monaco for SQL, bind/result
  JSON, server transforms and client post-processing; superadmin only, admins
  see a summary), Document (the whole item as JSON, validated and completed
  from the item schema), Tests (fixture tests), Preview (runs the draft
  against a granted context, with a chart), and History (restore a version into
  the editor).
- **Draft workflow:** save draft, publish and discard, with status and error
  messages including the request id.

See [items.md](items.md#configuring-coding-and-testing-items-item-studio).

## Config mode

The header shows the current mode. Users whose maximum level is above `contributor`
can switch into config mode and pick a level (editor, admin, superadmin). The
backend enforces the active level, and the UI only hides or shows editing
tools accordingly (`useSessionStore().can('editor')`). See
[access-levels.md](access-levels.md).

## Planned core views

| View | Description |
| --- | --- |
| Patient list | census per unit / data source, search |
| Patient header | demographics, current encounter, allergies |
| Timeline | encounters, procedures, events on a zoomable time axis |
| Flowsheet | vitals / labs grid with configurable rows and time buckets |
| Medication chart | orders and administrations, infusion rates |
| Documents | clinical notes |
| Config mode | view editor (editor), departments and items without code (admin), Item Studio with code and data sources (superadmin), all inside the frontend |
