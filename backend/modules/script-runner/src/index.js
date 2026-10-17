// @ts-check
import { fork, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CHILD = fileURLToPath(new URL('./sandbox-child.js', import.meta.url));

/**
 * script-runner: executes item code. See docs/items.md#code-and-sandboxing.
 * - sandboxed (default): child processes with --permission, fresh vm context per call.
 * - trusted: only for items listed in core config `executors.trusted.items`, and only
 *   if `executors.trusted.enabled` is true. Used e.g. for third-party CLI connectors.
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createScriptRunner() {
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;
  /** @type {{ proc: import('node:child_process').ChildProcess, runs: number, busy: boolean }[]} */
  const pool = [];
  /** @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void, timer: NodeJS.Timeout, worker: any }>} */
  const pending = new Map();
  let nextId = 1;
  let cfg = { poolSize: 2, timeoutMs: 2000, memoryMb: 128, recycleAfter: 200 };
  let trusted = { enabled: false, items: /** @type {string[]} */ ([]) };

  function spawn() {
    const proc = fork(CHILD, [], {
      execArgv: ['--permission', `--allow-fs-read=${CHILD}`, `--max-old-space-size=${cfg.memoryMb}`],
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: {}, // no secrets or config in the sandbox environment
    });
    const worker = { proc, runs: 0, busy: false };
    proc.on('message', (/** @type {any} */ msg) => {
      const job = pending.get(msg.id);
      if (!job) return;
      pending.delete(msg.id);
      clearTimeout(job.timer);
      worker.busy = false;
      if (msg.ok) job.resolve(msg.value);
      else job.reject(Object.assign(new Error(`item code failed: ${msg.error}`), { status: 422 }));
      if (worker.runs >= cfg.recycleAfter) replace(worker);
    });
    proc.on('exit', () => {
      for (const [id, job] of pending) {
        if (job.worker === worker) {
          pending.delete(id);
          clearTimeout(job.timer);
          job.reject(new Error('sandbox process exited'));
        }
      }
      const i = pool.indexOf(worker);
      if (i >= 0) pool.splice(i, 1);
    });
    pool.push(worker);
    return worker;
  }

  /** @param {{ proc: import('node:child_process').ChildProcess }} worker */
  function replace(worker) {
    worker.proc.kill('SIGKILL');
  }

  function acquire() {
    return pool.find((w) => !w.busy && w.proc.connected) ?? (pool.length < cfg.poolSize * 4 ? spawn() : pool[0]);
  }

  /**
   * Run code in the sandbox. `code` is a function body with `data` and `ctx` in scope; it returns the result.
   * @param {{ code: string, input?: any, context?: Record<string, any>, timeoutMs?: number }} job
   */
  function runSandboxed({ code, input, context, timeoutMs }) {
    const worker = acquire();
    worker.busy = true;
    worker.runs++;
    const id = nextId++;
    const ms = Math.min(timeoutMs ?? cfg.timeoutMs, 30000);
    return new Promise((resolve, reject) => {
      // Hard limit: kill the process if the code hangs outside the vm timeout (e.g. awaiting forever).
      const timer = setTimeout(() => {
        pending.delete(id);
        replace(worker);
        reject(Object.assign(new Error(`item code timed out after ${ms} ms`), { status: 422 }));
      }, ms + 500);
      pending.set(id, { resolve, reject, timer, worker });
      worker.proc.send({ id, code, input, ctx: context, timeoutMs: ms });
    });
  }

  /** @param {string} itemId */
  function assertTrusted(itemId) {
    if (!trusted.enabled || !trusted.items.includes(itemId)) {
      throw Object.assign(new Error(`item "${itemId}" requires trusted execution, which is not enabled for it in the core config`), {
        status: 403,
      });
    }
  }

  return {
    name: 'script-runner',
    provides: 'scripts',

    async init(c) {
      ctx = c;
      cfg = { ...cfg, ...ctx.config };
      trusted = { ...trusted, ...ctx.globalConfig.executors?.trusted };
      if (trusted.enabled) ctx.logger.warn('trusted (non-sandboxed) item execution is enabled', { items: trusted.items });
    },

    async start() {
      for (let i = 0; i < cfg.poolSize; i++) spawn();
    },

    async stop() {
      for (const w of [...pool]) w.proc.kill('SIGKILL');
    },

    async health() {
      return { status: 'ok', sandboxes: pool.length, busy: pool.filter((w) => w.busy).length, trusted: trusted.enabled };
    },

    api: {
      /**
       * Run a chain of transforms on `data`.
       * @param {{ itemId: string, transforms: { lang: string, code: string, trust?: string }[], data: any, context: Record<string, any> }} job
       */
      async transform({ itemId, transforms, data, context }) {
        let value = data;
        for (const t of transforms) {
          if (t.lang !== 'js') throw new Error(`unsupported transform language "${t.lang}"`);
          if (t.trust === 'trusted') assertTrusted(itemId);
          value = await runSandboxed({ code: t.code, input: value, context });
        }
        return value;
      },

      /**
       * Executor for item read kind "script": the code produces the value itself.
       * @param {{ itemId: string, read: { code: string }, values: Record<string, any>, context: Record<string, any> }} job
       */
      async execute({ itemId, read, values, context }) {
        if (/** @type {any} */ (read).kind === 'cli') return runCli(itemId, /** @type {any} */ (read), values);
        return runSandboxed({ code: read.code, input: values, context });
      },
    },
  };

  /**
   * Executor for read kind "cli" (always trusted): execFile without a shell, args from bound values.
   * @param {string} itemId
   * @param {{ command: string, args?: string[], parse?: 'json' | 'text', timeoutMs?: number }} read
   * @param {Record<string, any>} values
   */
  function runCli(itemId, read, values) {
    assertTrusted(itemId);
    const args = (read.args ?? []).map((a) => a.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? '')));
    return new Promise((resolve, reject) => {
      execFile(read.command, args, { timeout: read.timeoutMs ?? 10000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
        if (err) return reject(Object.assign(new Error(`cli item failed: ${err.message}`), { status: 502 }));
        try {
          resolve(read.parse === 'text' ? stdout : JSON.parse(stdout));
        } catch {
          reject(Object.assign(new Error('cli item returned invalid JSON'), { status: 502 }));
        }
      });
    });
  }
}
