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

/** @param {string} tz */
function formatter(tz) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
/** @type {Map<string, Intl.DateTimeFormat>} */
const formatters = new Map();

/**
 * Offset of `tz` from UTC at the instant `utcMs`, in ms (e.g. +7200000 for CEST).
 * @param {number} utcMs
 * @param {string} tz
 */
export function tzOffsetMs(utcMs, tz) {
  if (tz === 'UTC') return 0;
  let f = formatters.get(tz);
  if (!f) formatters.set(tz, (f = formatter(tz)));
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - (utcMs - (((utcMs % 1000) + 1000) % 1000));
}

const NAIVE = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,6}))?)?)?\s*(Z|[+-]\d\d(?::?\d\d)?)?$/;

/**
 * Convert a value from a data source into a UTC ISO string. Strings with an
 * explicit zone are converted directly; naive local strings ("2026-01-01 08:00")
 * are interpreted in the data source time zone `tz`. Dates and epoch ms are UTC already.
 * @param {unknown} value
 * @param {string} [tz]  IANA time zone of naive timestamps (default UTC)
 * @returns {string | null}
 */
export function toUtcIso(value, tz = 'UTC') {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'number') return new Date(value).toISOString();
  if (typeof value !== 'string') return null;
  const m = NAIVE.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h = '0', mi = '0', s = '0', frac = '0', zone] = m;
  const ms = Number(frac.padEnd(3, '0').slice(0, 3));
  const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s, ms);
  if (zone) {
    if (zone === 'Z') return new Date(wall).toISOString();
    const sign = zone[0] === '-' ? -1 : 1;
    const [zh, zm = '0'] = zone.slice(1).replace(':', '').match(/^(\d\d)(\d\d)?$/)?.slice(1) ?? ['0'];
    return new Date(wall - sign * (+zh * 3600e3 + +zm * 60e3)).toISOString();
  }
  // Naive local time. Around DST changes a wall time can exist twice (autumn: the
  // earlier instant is used) or not at all (spring gap: shifted by the old offset).
  const before = tzOffsetMs(wall - 864e5, tz);
  const after = tzOffsetMs(wall + 864e5, tz);
  const candidates = [...new Set([before, after])]
    .map((o) => wall - o)
    .filter((utc) => utc + tzOffsetMs(utc, tz) === wall)
    .sort((a, b) => a - b);
  return new Date(candidates[0] ?? wall - before).toISOString();
}

/**
 * UTC instant → naive local timestamp string in `tz` ("YYYY-MM-DD HH:MM:SS.mmm"),
 * for binding into queries on columns that store local time without a zone.
 * @param {string} iso
 * @param {string} tz
 */
export function utcToZonedNaive(iso, tz) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new Error(`invalid time "${iso}"`);
  return new Date(ms + tzOffsetMs(ms, tz)).toISOString().replace('T', ' ').replace('Z', '');
}
