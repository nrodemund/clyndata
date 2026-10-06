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

## Planned core views

| View | Description |
| --- | --- |
| Patient list | census per unit / dataset, search |
| Patient header | demographics, current encounter, allergies |
| Timeline | encounters, procedures, events on a zoomable time axis |
| Flowsheet | vitals / labs grid with configurable rows and time buckets |
| Medication chart | orders and administrations, infusion rates |
| Documents | clinical notes |
| Settings | datasets, profiles, views, users (admin) |
