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
