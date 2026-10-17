import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSqliteDriver } from './drivers/sqlite.js';
import { createVersionedDocs } from './versioned.js';
import { importSeed, exportSeed } from './seed.js';

const quiet = { info() {}, warn() {}, error() {} };

test('seed import (missing / overwrite) and export', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'clyndata-seed-'));
  mkdirSync(join(dir, 'items'));
  writeFileSync(join(dir, 'items', 'A.json'), JSON.stringify({ label: 'one', datatype: 'number' }));
  writeFileSync(join(dir, 'items', 'Bad.json'), JSON.stringify({ colour: 'red' }));
  const docs = createVersionedDocs(createSqliteDriver(':memory:'));

  let r = await importSeed(docs, dir, 'missing', quiet);
  assert.deepEqual(r.imported, ['items/A']);
  assert.equal(r.invalid.length, 1);

  writeFileSync(join(dir, 'items', 'A.json'), JSON.stringify({ label: 'two', datatype: 'number' }));
  r = await importSeed(docs, dir, 'missing', quiet);
  assert.deepEqual(r.imported, []); // exists: untouched
  r = await importSeed(docs, dir, 'overwrite', quiet);
  assert.deepEqual(r.imported, ['items/A']);
  assert.equal((await docs.get('items', 'A')).version, 2);
  r = await importSeed(docs, dir, 'overwrite', quiet);
  assert.deepEqual(r.imported, []); // unchanged content: no new version

  const out = mkdtempSync(join(tmpdir(), 'clyndata-export-'));
  const files = await exportSeed(docs, out);
  assert.equal(files.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(files[0], 'utf8')), { label: 'two', datatype: 'number', id: 'A' });
});
