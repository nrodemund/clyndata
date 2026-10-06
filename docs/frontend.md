# Frontend

HTML5 single-page application in `frontend/`, built with **Vue 3**, **Vite**,
**TypeScript**, **Vue Router** and **Pinia**.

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
│   ├── views/              page-level components
│   └── components/         reusable UI (timeline, flowsheet grid, …)
└── public/
```

## Principles

- **Backend agnostic as well.** The frontend only knows the clyndata view
  model returned by content-delivery. It never sees table names or SQL.
- **Configuration-driven views.** Flowsheet rows, groupings, units and colors
  come from view definitions in the config store.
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
- Planned (M1): a recursive renderer, selection publishing, a window manager
  for views opened as windows, and the view editor in config mode.

## Config mode

The header shows the current mode. Users whose maximum level is above `user`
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
| Config mode | view editor (editor), departments and data definitions (admin), data sources (superadmin), all inside the frontend |
