# Roadmap

## M0 – Skeleton *(current)*
- [x] Repository layout, npm workspaces
- [x] Module contract, runtime, service registry (local transport)
- [x] Bootstrap config loader with env overrides
- [x] Vue/Vite frontend shell
- [x] Documentation and ADRs
- [x] Concepts: core process, named connections/data sources, data definitions, views & context, access levels, admin console
- [x] Core service with secret grants, superuser + config mode, admin console skeleton, view engine types

## M1 – Minimal viewer on SQLite/OMOP
- [ ] config-store: SQLite driver with versioned entries and migrations
- [ ] data-connector: sqlite and postgres adapters
- [ ] schema-mapping: OMOP CDM 5.4 profile (patient, encounter, measurement)
- [ ] content-delivery: patient list and flowsheet payloads
- [ ] cache: L1 LRU with `wrap` and single-flight
- [ ] data definitions: execution for kind `sql` via schema-mapping (OMOP measurement, person, visit)
- [ ] view engine: renderer, containers (vbox/hbox/tabs), label, plot, table, selections, windows
- [ ] views in the config store: draft / publish / history, `patient-overview` default view
- [ ] frontend: patient list, patient header, basic flowsheet
- [ ] sample dataset (e.g. Eunomia / synthetic OMOP in SQLite)

## M2 – Production basics
- [ ] session-orchestrator: local users, roles, permission scopes, OIDC
- [ ] mssql and mysql adapters
- [ ] cache L2 (Redis) and pub/sub invalidation
- [ ] config-store PostgreSQL driver and hot reload by config version
- [ ] config mode in the frontend: view editor, departments, data definitions
- [ ] users and departments, audit log of config changes, config-mode idle timeout
- [ ] structured logging, metrics, health aggregation

## M3 – Scale-out
- [ ] remote transport (HTTP/JSON RPC) and service discovery config
- [ ] remote module registration with the core (join token → mTLS), secret delivery
- [ ] pacs module (DICOMweb) and image element
- [ ] container images, docker-compose, Helm chart
- [ ] load tests, benchmark suite
- [ ] Python worker modules (scores, analytics)

## Open decisions
- Is a `patientid` always relative to one data source, or is there a cross-source patient identity (e.g. OMOP person ↔ PACS PatientID mapping)?
- What exactly can `user` do beyond `reader` (personal favorites/layouts only, or also personal view copies)?
- Department patient scope: by care site / unit in the data source, by explicit lists, or both?
- Windows: in-app floating/docked windows only, or also real browser windows (multi-monitor)?
- Query builder: Kysely vs. Knex vs. own minimal renderer
- Inter-module transport beyond HTTP (NATS, Redis streams, gRPC)
- Frontend component library (own design system vs. PrimeVue / Vuetify)
- Charting library for timelines and vitals curves
