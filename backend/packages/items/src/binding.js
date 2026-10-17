// @ts-check
import { resolveTime } from '@clyndata/core';

export { resolveTime };

/**
 * Resolve "$context.a.b" / "$params.x" references; other values are literals.
 * Values under a "timerange" are resolved to absolute times; relative ones are quantized
 * inward (from: ceil, to: floor) by `quantumMs`, so cache keys stay stable within the quantum
 * and the window never exceeds a time-bounded grant.
 * @param {unknown} ref
 * @param {{ context: Record<string, any>, params: Record<string, any> }} scope
 * @param {number} [quantumMs]
 */
export function resolveRef(ref, scope, quantumMs = 0) {
  if (typeof ref !== 'string' || !ref.startsWith('$')) return ref;
  const [root, ...path] = ref.slice(1).split('.');
  if (root !== 'context' && root !== 'params') throw new Error(`Unknown reference root in "${ref}"`);
  let value = /** @type {any} */ (scope[root]);
  for (const key of path) value = value?.[key];
  if (path[0] === 'timerange' && path.length === 2) {
    value = resolveTime(value, { quantumMs, round: path[1] === 'to' ? 'floor' : 'ceil' });
  }
  return value;
}

/**
 * Bind an item's named query parameters: { name: "$context.x" | "$params.y" | literal }.
 * Parameter values = declared defaults < item values < request params.
 * @param {Record<string, any>} bind
 * @param {{ context: Record<string, any>, itemParams?: Record<string, any>, requestParams?: Record<string, any>, quantumMs?: number }} input
 */
export function bindValues(bind, { context, itemParams = {}, requestParams = {}, quantumMs = 0 }) {
  /** @type {Record<string, any>} */
  const params = {};
  for (const [name, spec] of Object.entries(itemParams)) {
    const value = requestParams[name] ?? spec.value ?? spec.default;
    if (value === undefined && spec.required) throw Object.assign(new Error(`Missing item parameter "${name}"`), { status: 400 });
    params[name] = value;
  }
  for (const name of Object.keys(requestParams)) {
    if (!(name in itemParams)) throw Object.assign(new Error(`Unknown item parameter "${name}"`), { status: 400 });
    if (itemParams[name].overridable === false) throw Object.assign(new Error(`Parameter "${name}" is fixed`), { status: 400 });
  }
  /** @type {Record<string, any>} */
  const values = {};
  /** Names of bound values that are instants (UTC ISO); executors convert them for the data source. */
  const timeKeys = [];
  for (const [name, ref] of Object.entries(bind ?? {})) {
    const value = resolveRef(ref, { context, params }, quantumMs);
    if (value === undefined) throw Object.assign(new Error(`Query parameter "${name}" (${ref}) has no value`), { status: 400 });
    values[name] = value;
    const isTimerange = typeof ref === 'string' && /^\$context\.timerange\.(from|to)$/.test(ref);
    const isDatetimeParam = typeof ref === 'string' && ref.startsWith('$params.') && itemParams[ref.slice(8)]?.type === 'datetime';
    if (isTimerange || isDatetimeParam) {
      if (Number.isNaN(Date.parse(value))) throw Object.assign(new Error(`Query parameter "${name}" is not a valid time`), { status: 400 });
      values[name] = new Date(value).toISOString();
      timeKeys.push(name);
    }
  }
  return { values, params, timeKeys };
}
