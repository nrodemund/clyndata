// @ts-check

const UNITS = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 };

/**
 * "now", "-24h", "+15m" or an ISO string → ISO string. Absolute times are returned unchanged.
 * With `quantumMs`, relative times are rounded (`round: "floor" | "ceil"`) so that repeated
 * requests within the quantum produce identical values (and thus cache keys).
 * @param {unknown} t
 * @param {{ now?: number, quantumMs?: number, round?: 'floor' | 'ceil' } | number} [opts]
 */
export function resolveTime(t, opts = {}) {
  const { now = Date.now(), quantumMs = 0, round = 'floor' } = typeof opts === 'number' ? { now: opts } : opts;
  let ms;
  if (t === 'now') ms = now;
  else {
    const m = typeof t === 'string' ? /^([+-])(\d+)([smhdw])$/.exec(t) : null;
    if (!m) return t;
    const delta = Number(m[2]) * UNITS[/** @type {keyof UNITS} */ (m[3])];
    ms = m[1] === '-' ? now - delta : now + delta;
  }
  if (quantumMs > 0) ms = Math[round](ms / quantumMs) * quantumMs;
  return new Date(ms).toISOString();
}
