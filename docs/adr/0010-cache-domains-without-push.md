# 0010 – Cache domains with epochs, no push to the frontend

**Status:** accepted

## Context
Configuration (views, items) should be updatable live, but pushing changes to
browsers and coordinating invalidation across instances adds complexity. A
delay of seconds to a minute is acceptable.

## Decision
- Cache entries belong to **domains** (`views`, `items`, `data`, `grants`).
  Each domain has an epoch in the config store, and keys include it.
- Saving configuration bumps the epoch of its namespace, and admins can reset
  domains explicitly. Instances poll epochs (default every 10 s) and drop
  local entries of changed domains.
- The frontend is not pushed. It picks up configuration on reload or by
  polling (`reloadSeconds` per view). After F5, admin and superadmin sessions
  bypass cache reads for a few seconds.

## Consequences
- No message bus is required. Redis pub/sub can shorten the delay later.
- Relative time ranges are quantized so that cache keys are stable.
