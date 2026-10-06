# 0005 – Views are versioned JSON documents with inherited context

**Status:** accepted

## Context
The frontend must be configurable by privileged users without code: patient
views, plots, tabs, navigation. Building blocks must be reusable, and changes
must be traceable.

## Decision
- A **view** is a JSON document: declared context keys and a body tree of
  elements. Elements are containers, leaf elements and `view` references.
- **Context** is inherited downward and can be overridden per element. In
  addition, elements can **publish selections** into the context of their
  enclosing view (master-detail).
- Views can be **embedded** by reference or **opened as windows**, which get
  a copy of the context and can optionally stay linked to it.
- **Versioning:** one draft plus immutable published versions. References
  resolve to the **latest published** version unless they pin one. History is
  kept for audits.

## Consequences
- Updating a shared view (e.g. the BP plot) updates every parent after
  publishing. Pinning is available for the rare cases that need stability.
- Selection publishing stops at the enclosing view, which keeps embedded
  views encapsulated.
- Element types are a frontend plugin registry, and adding one needs no
  engine change.
