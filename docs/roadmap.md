# Roadmap

## M0 – Skeleton and concepts *(current)*
- [x] Repository layout, npm workspaces, module contract, runtime, service registry
- [x] Core config file, connections/data sources, secret grants, admin console skeleton
- [x] Access levels (viewer, contributor, editor, admin, superadmin), superuser, config mode
- [x] Items: model, datatypes, inheritance, save rules, binding, shaping, fixture tests
- [x] Batch item query with NDJSON streaming, SQL executor, sandboxed script-runner, trusted gate
- [x] Typed context grants (narrowing only), derived grants, audit events
- [x] Cache domains with epochs, domain reset, admin reload bypass, time quantization
- [x] TLS support (gateway, admin console), authenticated internal REST API
- [x] Frontend: streaming item client, sandboxed post-process worker, view/window types

## M0.5 – Foundations *(done)*
- [x] sessions/grants in a persistent state table; typed context keys
- [x] UTC backend, data source time zones, display time zone in the frontend
- [x] PostgreSQL adapter and config store; query limits; LTTB downsampling
- [x] JSON schemas + validation (core config, items, views, datatypes)
- [x] versioned items and views, view inheritance; seed folder, import/export CLI
- [x] request ids, uniform errors; lint, type check, CI, integration tests, synthetic dataset
- [x] view engine (vbox/hbox/tabs/label/table/plot), GenericPlotView[uPlot] and [plotly]
- [x] Item Studio: catalog, forms, Monaco editors, test runner, live preview, history
- [x] modern UI: design tokens, Font Awesome icons, Inter, motion, dark mode

## M1 – Viewer on real datasets
- [ ] patient list as an item with a department context; department/patient search
- [ ] window manager adapters: in-app and browser windows (BroadcastChannel)
- [x] medication element: drug exposure Gantt with rates (dose/h, dose/kg/h, ml/h), boli, combined fluid input
- [ ] flowsheet element (time-bucketed grid), value element, timeline element
- [ ] selections end to end (case list → plots), context-list items with derived grants in the UI
- [ ] secure processing environment deployment (offline install, no outbound network, container images)
- [ ] mapping of the hospital's dataset (PostgreSQL OMOP variant; `measurement_series` as TimescaleDB hypertable, e.g. `time_bucket` aggregation in items)

## M2 – Production basics
- [ ] writable items: write executor, clyndata store, audit before/after
- [ ] users and departments, grant policies (department membership), audit sink + viewer
- [ ] login screen and security hardening for multi-user deployments (disabled for local dataset viewing)
- [ ] session-orchestrator: OIDC / LDAP, config-mode idle timeout
- [ ] mssql and mysql adapters, http executor (REST, Typesense, LLM endpoints)
- [ ] cache L2 (Redis), pub/sub for faster domain resets
- [ ] custom datatypes with JSON schema validation

## M3 – Scale-out and desktop
- [ ] remote module registration with the core (join token → mTLS), secret delivery
- [ ] pacs module (DICOMweb) and DICOM viewer element
- [ ] desktop app (Electron) with native windows
- [ ] roles; break-the-glass; time-bounded grants in the UI
- [ ] container images, docker-compose, Helm chart; load tests
- [ ] Python worker modules (scores, analytics)

## Open decisions
- Cross-source identity: how patient identifiers map between data sources (e.g. OMOP person ↔ PACS PatientID): items that produce contexts, an MPI, or both?
- Department patient scope: by care site / unit in the data source, by explicit lists, or both?
- Stronger sandbox (isolated-vm, container per run) vs. permission model + network-less container
- Query builder for generic SQL items: Kysely vs. Knex vs. own minimal renderer
- Inter-module transport beyond HTTP (NATS, Redis streams, gRPC)
- Frontend component library and charting library
