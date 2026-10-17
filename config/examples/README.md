# Configuration examples

These files are references and are not loaded automatically.

| File | Shows |
| --- | --- |
| `core-config.production.json` | core config file: several named connections (MSSQL, PostgreSQL, PACS), data sources, TLS, internal API, secrets via env/file |
| `items/GenericVitalSignal.json` | abstract root item (superadmin): OMOP measurement SQL with named parameters, `conceptId` parameter, test fixture |
| `items/RR_Art_Syst.json`, `RR_Art_Dia.json` | children without code (admin): parameter value, filters, display |
| `items/BodyTemperature.json` | child with a server transform (°F → °C, superadmin) and its own test |
| `items/Urine.json` | child with a client-side post-process (hourly sums for a bar chart) |
| `items/ImagingStudies.json` | context-producing item: PACS studies of a patient become derived `pacs-study` grants |
| `views/plot-vitals.json` | GenericPlotView with five traces (items), reloading its configuration every 60 s |
| `views/patient-overview.json` | patient view: navigation, case list publishing `caseid`, tabs, embedded `bp-plot`, PACS study list + DICOM viewer |
| `views/patient-nav.json`, `views/bp-plot.json` | reusable views, opening views as windows |

See [docs/items.md](../../docs/items.md), [docs/views.md](../../docs/views.md) and
[docs/access-control.md](../../docs/access-control.md).
