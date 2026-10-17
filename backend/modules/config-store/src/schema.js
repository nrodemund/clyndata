// Portable schema: must run unchanged on SQLite and PostgreSQL (see ADR-0003).
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS config_entries (
     namespace  VARCHAR(64)  NOT NULL,
     key        VARCHAR(255) NOT NULL,
     value_json TEXT         NOT NULL,
     version    INTEGER      NOT NULL,
     updated_at VARCHAR(32)  NOT NULL,
     updated_by VARCHAR(128),
     PRIMARY KEY (namespace, key)
   )`,
  `CREATE TABLE IF NOT EXISTS config_meta (
     name  VARCHAR(64) PRIMARY KEY,
     value INTEGER     NOT NULL
   )`,
  // Runtime state that must not be evicted by caches and should survive restarts:
  // sessions and context grants (docs/caching.md#state-vs-cache).
  `CREATE TABLE IF NOT EXISTS state_entries (
     key        VARCHAR(255) PRIMARY KEY,
     value_json TEXT         NOT NULL,
     expires_at BIGINT       NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS state_entries_expires ON state_entries (expires_at)`,
  `INSERT INTO config_meta (name, value) VALUES ('config_version', 0) ON CONFLICT (name) DO NOTHING`,
];
