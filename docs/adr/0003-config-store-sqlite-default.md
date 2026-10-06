# 0003 – SQLite as default config store, PostgreSQL for shared setups

**Status:** accepted

## Context
Configuration (views, data definitions, departments, users) has to be stored
persistently and edited at runtime. Single-node installs should not need a
database server. Multi-node installs need one shared, consistent store.

## Decision
The config-store module supports two drivers behind one interface:
- **SQLite** (default) via the built-in `node:sqlite`, as a file in `config/`.
- **PostgreSQL** via `pg` (optional dependency) for shared and HA setups.

Entries are versioned. A global config version lets instances detect changes.

## Consequences
- Zero-dependency default.
- The schema must stay portable between SQLite and PostgreSQL, so it uses
  JSON stored as text and no engine-specific features.
- A migration/export tool from SQLite to PostgreSQL is needed (roadmap).
