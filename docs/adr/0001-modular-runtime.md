# 0001 – One module contract, local or remote

**Status:** accepted

## Context
clyndata must run as one process with minimal dependencies, and also as
many processes on many servers under heavy load. Maintaining two code
paths for these setups is costly and error-prone.

## Decision
Every backend capability is a module with one contract (`init`, `start`,
`stop`, `health`, `api`, `routes`). Modules reach each other only through a
service registry (`ctx.services.get(name)`). The registry returns either the
local instance or a remote proxy with the same interface. Which one depends
on the configuration (`modules.enabled`, `modules.<name>.url`).

## Consequences
- Deployment topology is configuration only.
- Module APIs must be serializable (JSON-friendly arguments and results),
  even when they are used locally.
- Remote calls add latency. Content-delivery should therefore usually run
  together with cache and schema-mapping.
