// @ts-check
const LEVELS = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, silent: 100 };

/**
 * @typedef {{ [K in 'trace'|'debug'|'info'|'warn'|'error']: (msg: string, data?: Record<string, any>) => void } & { child: (bindings: Record<string, any>) => Logger }} Logger
 */

/**
 * Minimal structured logger (no dependencies). Swap for pino later if needed.
 * @param {{ level?: string, format?: 'pretty'|'json' }} [opts]
 * @param {Record<string, any>} [bindings]
 * @returns {Logger}
 */
export function createLogger(opts = {}, bindings = {}) {
  const threshold = LEVELS[/** @type {keyof LEVELS} */ (opts.level ?? 'info')] ?? LEVELS.info;
  const format = opts.format ?? 'pretty';

  /** @param {keyof LEVELS} level */
  const write = (level) => (/** @type {string} */ msg, /** @type {Record<string, any>} */ data = {}) => {
    if (LEVELS[level] < threshold) return;
    const entry = { time: new Date().toISOString(), level, ...bindings, msg, ...data };
    const stream = LEVELS[level] >= LEVELS.warn ? process.stderr : process.stdout;
    if (format === 'json') {
      stream.write(JSON.stringify(entry) + '\n');
    } else {
      const mod = bindings.module ? `[${bindings.module}] ` : '';
      const extra = Object.keys(data).length ? ' ' + JSON.stringify(data) : '';
      stream.write(`${entry.time} ${level.toUpperCase().padEnd(5)} ${mod}${msg}${extra}\n`);
    }
  };

  return {
    trace: write('trace'),
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
    child: (more) => createLogger(opts, { ...bindings, ...more }),
  };
}
