# Architecture Decision Records

Short records of significant decisions. File name: `NNNN-title.md`.
Each record has the sections Status, Context, Decision and Consequences.

| ADR | Title | Status |
| --- | --- | --- |
| [0001](0001-modular-runtime.md) | One module contract, local or remote | accepted |
| [0002](0002-backend-plain-esm.md) | Backend in plain ESM JavaScript, no build step | accepted |
| [0003](0003-config-store-sqlite-default.md) | SQLite as default config store, PostgreSQL for shared setups | accepted |
| [0004](0004-core-process.md) | Core process owns configuration and credentials | accepted |
| [0005](0005-views-as-versioned-json.md) | Views are versioned JSON documents with inherited context | accepted |
| [0006](0006-named-data-definitions.md) | Views read data only through named data definitions | accepted |
