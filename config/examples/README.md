# Configuration examples

Not loaded automatically, these files are references.

| File | Shows |
| --- | --- |
| `core-config.production.json` | core config file with several named connections (MSSQL, PostgreSQL, PACS) and data sources, secrets via env/file |
| `views/patient-overview.json` | patient view: navigation view, case list publishing `caseid`, tabs with embedded `bp-plot` (context override), inline plot, PACS study list |
| `views/patient-nav.json` | navigation bar opening views as windows |
| `views/bp-plot.json` | reusable plot view bound to the `vitals.bp` data definition |
| `datadefs/*.json` | named data definitions: OMOP measurement query, DICOMweb QIDO study search |

See [docs/views.md](../../docs/views.md) and [docs/data-sources.md](../../docs/data-sources.md).
