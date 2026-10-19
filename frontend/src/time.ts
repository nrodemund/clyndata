import { ref } from 'vue';

/**
 * The backend works in UTC; the frontend shows times in a display time zone:
 * the browser's zone unless the user picked another one (stored per browser).
 */
const STORAGE_KEY = 'clyndata.timezone';

function initial(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && isValidTimeZone(saved)) return saved;
  } catch {
    /* storage unavailable */
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const displayTimeZone = ref(initial());

export function setDisplayTimeZone(tz: string) {
  if (!isValidTimeZone(tz)) return;
  displayTimeZone.value = tz;
  try {
    localStorage.setItem(STORAGE_KEY, tz);
  } catch {
    /* ignore */
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function parts(ms: number, tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(tz, f);
  }
  return Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
}

/** "2026-10-17 09:25" in the display time zone. */
export function formatDateTime(value: string | number, tz = displayTimeZone.value, seconds = false): string {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (Number.isNaN(ms)) return String(value);
  const p = parts(ms, tz);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}${seconds ? `:${p.second}` : ''}`;
}

/** Wall-clock string in `tz` for libraries that take naive local times (Plotly). */
export function toWallTime(ms: number, tz = displayTimeZone.value): string {
  const p = parts(ms, tz);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** True for strings that look like UTC ISO instants from the backend. */
export const isIsoInstant = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/.test(v);

/** Inverse of toWallTime: a wall-clock "YYYY-MM-DDTHH:mm" (datetime-local) in `tz` → epoch ms. */
export function fromWallTime(wall: string, tz = displayTimeZone.value): number {
  const m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d))?/.exec(wall);
  if (!m) return NaN;
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  // Offset of tz at that moment; a second pass handles the DST edge.
  let ms = asUtc;
  for (let i = 0; i < 2; i++) {
    const p = parts(ms, tz);
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    ms = ms + (asUtc - shown);
  }
  return ms;
}

/** Value for <input type="datetime-local"> in `tz`. */
export function toInputValue(ms: number, tz = displayTimeZone.value): string {
  const p = parts(ms, tz);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const UNIT_MS: Record<string, number> = { s: 1e3, m: 60e3, h: 3600e3, d: 86400e3, w: 7 * 86400e3 };

/** "15m", "24h", "3d" → ms (NaN if invalid). */
export function parseDuration(d: string): number {
  const m = /^(\d+(?:\.\d+)?)([smhdw])$/.exec(d);
  return m ? Number(m[1]) * UNIT_MS[m[2]] : NaN;
}

/** Relative ("-24h", "now") or absolute ISO time → epoch ms (relative to `now`). */
export function resolveInstant(t: unknown, now = Date.now()): number {
  if (t === 'now') return now;
  if (typeof t !== 'string') return NaN;
  const m = /^([+-])(\d+)([smhdw])$/.exec(t);
  if (m) return now + (m[1] === '-' ? -1 : 1) * Number(m[2]) * UNIT_MS[m[3]];
  return Date.parse(t);
}

/** "3 d 4 h", "45 min" */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '–';
  const min = Math.round(ms / 60e3);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}
