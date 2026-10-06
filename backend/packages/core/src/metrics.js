// @ts-check

/**
 * Lightweight in-memory metrics: counters and timing summaries over a rolling
 * window of the last N samples per name. Good enough for the admin console;
 * a Prometheus exporter can read the same data later.
 */
export class Metrics {
  /** @type {Map<string, number>} */
  #counters = new Map();
  /** @type {Map<string, { samples: number[], count: number, errors: number, max: number }>} */
  #timings = new Map();

  constructor(windowSize = 1000) {
    this.windowSize = windowSize;
  }

  /** @param {string} name @param {number} [by] */
  count(name, by = 1) {
    this.#counters.set(name, (this.#counters.get(name) ?? 0) + by);
  }

  /** @param {string} name @param {number} ms @param {boolean} [error] */
  timing(name, ms, error = false) {
    let t = this.#timings.get(name);
    if (!t) this.#timings.set(name, (t = { samples: [], count: 0, errors: 0, max: 0 }));
    t.count++;
    if (error) t.errors++;
    t.max = Math.max(t.max, ms);
    t.samples.push(ms);
    if (t.samples.length > this.windowSize) t.samples.shift();
  }

  snapshot() {
    /** @type {Record<string, any>} */
    const timings = {};
    for (const [name, t] of this.#timings) {
      const sorted = [...t.samples].sort((a, b) => a - b);
      const pct = (/** @type {number} */ p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
      timings[name] = { count: t.count, errors: t.errors, p50: round(pct(0.5)), p95: round(pct(0.95)), max: round(t.max) };
    }
    return { counters: Object.fromEntries(this.#counters), timings };
  }
}

/** @param {number} n */
const round = (n) => Math.round(n * 100) / 100;
