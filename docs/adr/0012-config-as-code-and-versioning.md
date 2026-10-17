# 0012 – Versioned configuration documents, editable as files

**Status:** accepted

## Context
Items and views are edited in the frontend, but installations also need
reproducible configuration (review, git, moving between environments) before
the Item Studio exists. Changes to clinical displays must be traceable.

## Decision
- Items, views and datatypes are **versioned documents**: one draft plus
  immutable published versions. Readers use the latest published version
  unless they pin one. Drafts are visible only in config mode.
- Views inherit from views (deep merge), and items inherit from items.
- Documents are validated against **JSON schemas** that are also served to
  editors.
- A **seed folder** (`config/seed/`) is imported on start (`missing` or
  `overwrite`), and the CLI exports and imports the same layout.

## Consequences
- The frontend editor and files work with the same format and schemas.
- History grows per published version. Pruning is a later concern.
