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

## M1 – Minimal viewer on SQLite/OMOP
- [ ] view engine: renderer, containers (vbox/hbox/tabs), label, plot (traces), table, selections
- [ ] window manager adapters: in-app and browser windows (BroadcastChannel)
- [ ] views from the config store: draft / publish / history, `patient-overview` default view
- [ ] built-in items: patient list (department context), cases, vitals (OMOP measurement)
- [ ] sample dataset (e.g. Eunomia / synthetic OMOP in SQLite) + example items loaded on first start
- [ ] postgres adapter (with TLS)

## M2 – Production basics
- [ ] Item Studio: catalog, forms, Monaco editors, test runner, live preview
- [ ] writable items: write executor, clyndata store, audit before/after
- [ ] users and departments, grant policies (department membership), audit sink + viewer
- [ ] session-orchestrator: OIDC / LDAP, config-mode idle timeout
- [ ] mssql and mysql adapters, http executor (REST, Typesense, LLM endpoints)
- [ ] cache L2 (Redis), pub/sub for faster domain resets
- [ ] config-store PostgreSQL driver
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
- Item versioning: drafts + published versions like views, or versioned on every save?
- Stronger sandbox (isolated-vm, container per run) vs. permission model + network-less container
- Query builder for generic SQL items: Kysely vs. Knex vs. own minimal renderer
- Inter-module transport beyond HTTP (NATS, Redis streams, gRPC)
- Frontend component library and charting library
