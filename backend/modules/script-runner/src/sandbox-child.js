// @ts-check
// Sandbox worker process. Started by script-runner with Node's permission model
// (--permission: no file system except this file, no child processes, no workers,
// no native addons). Item code runs in a fresh vm context per call that has no
// require/import, no process, no fetch, and no code generation from strings.
// NOTE: the permission model does not restrict network sockets; production
// deployments should run script-runner without network access (container policy).
import vm from 'node:vm';

for (const name of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest']) delete globalThis[/** @type {any} */ (name)];

process.on('message', async (/** @type {any} */ msg) => {
  const { id, code, input, ctx, timeoutMs } = msg;
  try {
    const sandbox = vm.createContext(
      { data: input, ctx: Object.freeze(ctx ?? {}), result: undefined },
      { codeGeneration: { strings: false, wasm: false } },
    );
    const script = new vm.Script(`result = (async () => {\n${code}\n})();`, { filename: 'item-code.js' });
    script.runInContext(sandbox, { timeout: timeoutMs });
    const value = await Promise.race([
      sandbox.result,
      new Promise((_, reject) => setTimeout(() => reject(new Error(`item code timed out after ${timeoutMs} ms`)), timeoutMs)),
    ]);
    process.send?.({ id, ok: true, value: JSON.parse(JSON.stringify(value ?? null)) });
  } catch (err) {
    process.send?.({ id, ok: false, error: String(/** @type {Error} */ (err)?.message ?? err) });
  }
});
