# Configuration examples

These files are references and are not loaded automatically.

| File | Shows |
| --- | --- |
| `core-config.production.json` | core config file: several named connections (MSSQL, PostgreSQL, PACS), data sources, TLS, internal API, secrets via env/file |
| `items/ImagingStudies.json` | context-producing item: PACS studies of a patient become derived `pacs-study` grants |
| `views/patient-overview.json` | patient view with navigation, case list publishing `caseid`, PACS study list + DICOM viewer |
| `views/patient-nav.json`, `views/bp-plot.json` | reusable views, opening views as windows |

The configuration loaded by default (vital-sign items, generic and derived
plot views, `PatientOverview`) is in [`config/seed/`](../seed/).

See [docs/items.md](../../docs/items.md), [docs/views.md](../../docs/views.md) and
[docs/access-control.md](../../docs/access-control.md).
