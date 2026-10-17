// @ts-check
import { createHash } from 'node:crypto';

/**
 * Declarative filters (admins may set them): drop / null values outside [min, max].
 * @param {string} datatype
 * @param {any} data
 * @param {{ min?: number, max?: number }[]} filters
 */
export function applyFilters(datatype, data, filters) {
  if (!filters.length) return data;
  const ok = (/** @type {any} */ v) => v === null || filters.every((f) => (f.min === undefined || v >= f.min) && (f.max === undefined || v <= f.max));
  if (datatype === 'irregular-time-series') return data.filter((/** @type {any[]} */ p) => ok(p[1]));
  if (datatype === 'time-series') return { ...data, values: data.values.map((/** @type {any} */ v) => (ok(v) ? v : null)) };
  return data;
}

/**
 * Yield promise results in completion order (cached items come first).
 * @template T
 * @param {Promise<T>[]} promises
 */
export async function* completionOrder(promises) {
  const pending = new Map(promises.map((p, i) => [i, p.then((value) => ({ i, value }))]));
  while (pending.size) {
    const { i, value } = await Promise.race(pending.values());
    pending.delete(i);
    yield value;
  }
}

/** Simple concurrency limiter. @param {number} max */
export function createLimiter(max) {
  let active = 0;
  /** @type {(() => void)[]} */
  const queue = [];
  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  return async (fn) => {
    if (active >= max) await new Promise((/** @type {(v?: any) => void} */ ok) => queue.push(ok));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}

/** @param {unknown} v */
export function hash(v) {
  return createHash('sha256').update(JSON.stringify(v)).digest('base64url').slice(0, 22);
}
