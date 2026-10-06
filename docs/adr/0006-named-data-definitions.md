# 0006 – Views read data only through named data definitions

**Status:** accepted

## Context
Views are edited by editors in the frontend. Letting views contain queries,
let alone SQL, would expose schema details, break backend agnosticism and
create injection and data-leak risks.

## Decision
Admins and superadmins define **named data definitions**: a data source, typed
parameters, and a profile-based (not SQL) query whose format depends on the
data source's kind. Views reference a definition and bind context values to
its parameters. The backend validates parameters, enforces access and caches
results. Raw SQL definitions are not supported.

## Consequences
- Editors cannot write arbitrary queries. New data needs an admin to add a
  definition.
- The same view works on any backend that provides the definition.
- Definitions are natural units for caching, profiling (admin console) and
  access control.
