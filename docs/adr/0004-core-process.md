# 0004 – Core process owns configuration and credentials

**Status:** accepted

## Context
Installations have several named connections (SQL databases, PACS, …) with
credentials. Modules may run on other servers. Credentials must be stored in
one place and handed out only to modules that need them.

## Decision
There is one logical **core process**. It reads the core config file
(`config/clyndata.json`) with connections, credentials, data sources, auth and
admin console settings. Modules get configuration and connections through the
`core` service. Credentials are resolved only for modules **granted** for the
connection (explicitly, or as the default handler of the connection's
`kind`). Remote modules register with the core using a module credential and
receive their config and granted secrets in memory.

## Consequences
- One place for secrets. Rotating them means changing env vars or files and
  restarting or reloading the core.
- The core becomes a dependency for remote modules. It must be highly
  available in large setups (replicas + PostgreSQL config store).
- New kinds of systems (PACS, FHIR) need no core changes, only a module that
  handles the kind.
