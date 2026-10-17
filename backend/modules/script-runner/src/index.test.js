import { test } from 'node:test';
import assert from 'node:assert/strict';
import createScriptRunner from './index.js';

const logger = { info() {}, warn() {}, error() {}, debug() {}, child() { return this; } };

async function runner(globalConfig = {}) {
  const mod = createScriptRunner();
  await mod.init({ config: { poolSize: 1, timeoutMs: 500 }, globalConfig, logger });
  await mod.start();
  return mod;
}

test('runs transforms in the sandbox', async (t) => {
  const mod = await runner();
  t.after(() => mod.stop());
  const out = await mod.api.transform({
    itemId: 'BodyTemperature',
    transforms: [{ lang: 'js', code: 'return data.map(([t, v]) => [t, Math.round((v - 32) / 1.8 * 10) / 10])' }],
    data: [['2026-01-01T00:00:00Z', 98.6]],
    context: {},
  });
  assert.deepEqual(out, [['2026-01-01T00:00:00Z', 37]]);
});

test('sandbox has no require, process, eval or file access', async (t) => {
  const mod = await runner();
  t.after(() => mod.stop());
  const run = (code) => mod.api.transform({ itemId: 'x', transforms: [{ lang: 'js', code }], data: null, context: {} });
  assert.equal(await run('return typeof require + typeof process + typeof fetch'), 'undefinedundefinedundefined');
  await assert.rejects(run('return eval("1")'), /Code generation from strings disallowed/);
  // Escaping the vm context reaches the host process, but the permission model still blocks the fs.
  const escape = 'const p = this.constructor.constructor("return process")(); ';
  await assert.rejects(run(escape + 'return p.getBuiltinModule("fs").readFileSync("/etc/passwd", "utf8")'), /ERR_ACCESS_DENIED|Access to this API has been restricted/);
  await assert.rejects(run(escape + 'return p.getBuiltinModule("child_process").execSync("id").toString()'), /ERR_ACCESS_DENIED|Access to this API has been restricted/);
  assert.deepEqual(await run(escape + 'return Object.keys(p.env)'), []);
  await assert.rejects(run('while (true) {}'), /timed out/);
});

test('trusted execution must be enabled per item in the core config', async (t) => {
  const mod = await runner();
  t.after(() => mod.stop());
  await assert.rejects(mod.api.execute({ itemId: 'Lab', read: { kind: 'cli', command: 'echo' }, values: {} }), /trusted execution/);

  const trusted = await runner({ executors: { trusted: { enabled: true, items: ['Lab'] } } });
  t.after(() => trusted.stop());
  const out = await trusted.api.execute({ itemId: 'Lab', read: { kind: 'cli', command: 'echo', args: ['{"n": {n}}'] }, values: { n: 5 } });
  assert.deepEqual(out, { n: 5 });
});
