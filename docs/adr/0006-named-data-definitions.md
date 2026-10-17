# 0006 – Views read data only through named data definitions

**Status:** superseded by [ADR-0007](0007-items.md)

## Context
Views are edited in the frontend. Letting views contain queries would expose
schema details, break backend agnosticism and create injection and data-leak
risks.

## Decision
Views reference named, parameterized data definitions and never contain
queries.

## Consequences
The core idea (no queries in views) remains. Data definitions became
**items**, which add datatypes, inheritance, code with sandboxing, and writes.
