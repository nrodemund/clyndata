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
| [0006](0006-named-data-definitions.md) | Views read data only through named data definitions | superseded by 0007 |
| [0007](0007-items.md) | Items are the core data model | accepted |
| [0008](0008-item-code-authoring-and-sandbox.md) | Item code: superadmin-authored, sandboxed, trusted only by config | accepted |
| [0009](0009-typed-context-grants.md) | Typed context grants: narrow, never expand | accepted |
| [0010](0010-cache-domains-without-push.md) | Cache domains with epochs, no push to the frontend | accepted |
| [0011](0011-utc-backend-display-timezone.md) | UTC in the backend, display time zone in the frontend | accepted |
| [0012](0012-config-as-code-and-versioning.md) | Versioned configuration documents, editable as files | accepted |
| [0013](0013-plot-renderer-per-view.md) | Plot renderer is chosen by the view | accepted |
