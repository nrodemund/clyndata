# Roadmap

## M0 – Skeleton *(current)*
- [x] Repository layout, npm workspaces
- [x] Module contract, runtime, service registry (local transport)
- [x] Bootstrap config loader with env overrides
- [x] Vue/Vite frontend shell
- [x] Documentation and ADRs

## M1 – Minimal viewer on SQLite/OMOP
- [ ] config-store: SQLite driver with versioned entries and migrations
- [ ] data-connector: sqlite and postgres adapters
- [ ] schema-mapping: OMOP CDM 5.4 profile (patient, encounter, measurement)
- [ ] content-delivery: patient list and flowsheet payloads
- [ ] cache: L1 LRU with `wrap` and single-flight
- [ ] frontend: patient list, patient header, basic flowsheet
- [ ] sample dataset (e.g. Eunomia / synthetic OMOP in SQLite)

## M2 – Production basics
- [ ] session-orchestrator: local users, roles, permission scopes, OIDC
- [ ] mssql and mysql adapters
- [ ] cache L2 (Redis) and pub/sub invalidation
- [ ] config-store PostgreSQL driver and hot reload by config version
- [ ] admin UI for datasets, profiles and views
- [ ] structured logging, metrics, health aggregation

## M3 – Scale-out
- [ ] remote transport (HTTP/JSON RPC) and service discovery config
- [ ] container images, docker-compose, Helm chart
- [ ] load tests, benchmark suite
- [ ] Python worker modules (scores, analytics)

## Open decisions
- Query builder: Kysely vs. Knex vs. own minimal renderer
- Inter-module transport beyond HTTP (NATS, Redis streams, gRPC)
- Frontend component library (own design system vs. PrimeVue / Vuetify)
- Charting library for timelines and vitals curves
