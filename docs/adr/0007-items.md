# 0007 – Items are the core data model

**Status:** accepted (supersedes 0006)

## Context
clyndata must show values from very different systems: SQL databases, PACS,
CLIs, search engines, LLMs and small scripts. Views must stay free of queries,
and value definitions must be reusable and specializable (a generic vital
signal → blood pressure, body temperature).

## Decision
An **item** is anything that holds a value. It has a datatype (built-in or
custom), metadata, display defaults, parameters, and a backend definition of
how to read it (and optionally write it), where the `read.kind` selects the
executing module. Items are transferred as JSON. Items can **extend** other
items: objects are merged, parameters merged, transforms, post-processing and
filters chained, and everything else replaced. Views request items
asynchronously, in batches per granted context, and results are streamed as
NDJSON.

## Consequences
- One model for all sources. New kinds of sources are new executor modules.
- Generic code-bearing base items can be specialized without code.
- Results are cacheable per item definition and bound inputs.
- Writable items need contributor level, an explicitly writable connection or
  clyndata's own store, and an audit.
