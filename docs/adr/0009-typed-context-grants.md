# 0009 – Typed context grants: narrow, never expand

**Status:** accepted

## Context
Access to patient data must be limitable and auditable as required by law.
Different kinds of context (patient, case, department, PACS study) have
different rules, and some of them cannot be left to configuration.

## Decision
Parent contexts have a **type**, defined in code with its keys, its allowed
narrowing keys and the types it may derive. A grant for a typed context is
requested, decided by a policy (allow-all in first versions), cached, and
audited. Item requests carry the grant. The effective context contains only the
granted keys plus allowed narrowing, so a request can narrow (e.g. a time
range) but never expand. Items declare the context type they need. Contexts
produced by items (e.g. the PACS studies of a patient) become **derived
grants**, linked to their parent.

## Consequences
- Every data access already goes through the path that later carries real
  policies (department, treatment relationship, break-the-glass).
- Items can only bind granted values.
- A context always includes its data source.
