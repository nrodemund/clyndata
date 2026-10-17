# 0011 – UTC in the backend, display time zone in the frontend

**Status:** accepted

## Context
Clinical sources often store local time without a zone. Instances run on
servers in arbitrary zones, and users may sit in another zone than the data.
Mixing these leads to shifted curves, mostly around daylight saving changes.

## Decision
- The backend works exclusively with **UTC** instants (ISO strings with `Z`).
- Each data source declares the `timezone` of timestamps stored without zone
  (default UTC). Bound query times and result time columns are converted at
  the boundary to the data source. Ambiguous local times (autumn) map to the
  earlier instant, and non-existent ones (spring) are shifted forward.
- PostgreSQL sessions run with `TimeZone=UTC`, and timestamps are read as text.
- The frontend shows times in a **display time zone** (browser default,
  changeable per browser).

## Consequences
- Cache keys and audits use one time base.
- Item authors never convert time zones in SQL.
