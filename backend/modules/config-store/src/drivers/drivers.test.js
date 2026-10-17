import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSqliteDriver } from './sqlite.js';
import { createPostgresDriver } from './postgres.js';
import { createVersionedDocs } from '../versioned.js';

const PG = process.env.CLYNDATA_TEST_PG_URL; // e.g. postgres://postgres@127.0.0.1:55432/clyndata_config_test

const drivers = [['sqlite', () => createSqliteDriver(':memory:')]];
if (PG) {
  drivers.push(['postgres', async () => {
    const d = await createPostgresDriver(PG);
    return d;
  }]);
}

for (const [name, make] of drivers) {
  test(`${name}: versioned entries, epochs, state`, async () => {
    const d = await make();
    try {
      const ns = `t${Date.now()}`; // unique per run (the PG database is reused)
      const v0 = await d.version();
      assert.equal(await d.set(ns, 'demo', { dialect: 'sqlite' }), v0 + 1);
      assert.deepEqual(await d.get(ns, 'demo'), { dialect: 'sqlite' });
      await d.set(ns, 'demo', { dialect: 'postgres' });
      assert.equal(await d.version(), v0 + 2);
      assert.deepEqual(await d.list(ns), [{ key: 'demo', value: { dialect: 'postgres' }, version: v0 + 2 }]);
      assert.equal((await d.epochs())[ns], 2);
      const e = await d.bumpEpoch(`${ns}-data`);
      assert.equal(e, 1);

      await d.stateSet(`${ns}:s1`, { user: 'admin' }, 60);
      await d.stateSet(`${ns}:s2`, { user: 'old' }, -1);
      assert.deepEqual(await d.stateGet(`${ns}:s1`), { user: 'admin' });
      assert.equal(await d.stateGet(`${ns}:s2`), undefined);
      assert.ok((await d.stateSweep()) >= 1);
      await d.stateDel(`${ns}:s1`);
      assert.equal(await d.stateGet(`${ns}:s1`), undefined);
    } finally {
      await d.close();
    }
  });
}

test('versioned documents: draft, publish, history, pinned versions', async () => {
  const d = createSqliteDriver(':memory:');
  const docs = createVersionedDocs(d);
  await docs.saveDraft('items', 'A', { label: 'one' }, 'ed');
  assert.equal(await docs.get('items', 'A'), null); // not published yet
  assert.deepEqual((await docs.get('items', 'A', { draft: true })).doc, { label: 'one', id: 'A' });
  assert.deepEqual(await docs.publish('items', 'A', 'ed'), { id: 'A', version: 1 });
  await docs.saveDraft('items', 'A', { label: 'two' }, 'ed');
  assert.equal((await docs.get('items', 'A')).doc.label, 'one'); // draft does not affect readers
  await docs.publish('items', 'A', 'ed');
  assert.equal((await docs.get('items', 'A')).doc.label, 'two');
  assert.equal((await docs.get('items', 'A', { version: 1 })).doc.label, 'one');
  assert.deepEqual((await docs.history('items', 'A')).versions.map((v) => v.version), [1, 2]);
  await assert.rejects(docs.publish('items', 'A', 'ed'), /no draft/);
  await assert.rejects(docs.get('secrets', 'x'), /not a versioned namespace/);
  assert.deepEqual(await docs.list('items'), [
    { id: 'A', label: 'two', category: undefined, extends: undefined, abstract: false, datatype: undefined, latestVersion: 2, hasDraft: false },
  ]);
  await docs.saveDraft('items', 'B', { label: 'new' }, 'ed');
  assert.deepEqual(await docs.discardDraft('items', 'B', 'ed'), { id: 'B', discarded: true, deleted: true });
  assert.equal((await docs.list('items')).length, 1);
  await docs.saveDraft('items', 'A', { label: 'three' }, 'ed');
  assert.deepEqual(await docs.discardDraft('items', 'A', 'ed'), { id: 'A', discarded: true, deleted: false });
  await d.close();
});
