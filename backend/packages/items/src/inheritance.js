// @ts-check
import { levelAtLeast } from '@clyndata/core';

/**
 * Fields that contain executable code or queries. Only superadmins may set or
 * change them (docs/items.md, ADR-0008). Admins can derive children that only
 * change metadata, display, filters and overridable parameter values.
 */
export const CODE_FIELDS = ['read', 'write', 'transforms', 'postprocess', 'trust'];

/** Fields concatenated along the inheritance chain (base first). Everything else, incl. tests, is replaced or merged. */
const CHAINED = ['transforms', 'postprocess', 'filters'];

/**
 * Resolve an item with its `extends` chain into one effective definition.
 * @param {string} id
 * @param {(id: string) => any | Promise<any>} load  returns the stored item document
 * @returns {Promise<Record<string, any>>}
 */
export async function resolveItem(id, load) {
  /** @type {any[]} */
  const chain = [];
  const seen = new Set();
  for (let cur = id; cur; ) {
    if (seen.has(cur)) throw new Error(`Circular item inheritance at "${cur}"`);
    seen.add(cur);
    const doc = await load(cur);
    if (!doc) throw Object.assign(new Error(`Unknown item "${cur}"`), { status: 404 });
    chain.unshift(doc);
    cur = doc.extends;
  }
  /** @type {Record<string, any>} */
  const out = { id, lineage: chain.map((d) => d.id) };
  for (const doc of chain) {
    for (const [key, value] of Object.entries(doc)) {
      if (key === 'id' || key === 'extends' || key === 'abstract') continue;
      if (CHAINED.includes(key)) out[key] = [...(out[key] ?? []), ...value];
      else if (key === 'params') out.params = mergeParams(out.params ?? {}, value);
      else if (isObject(value) && isObject(out[key]) && !CODE_FIELDS.includes(key)) out[key] = { ...out[key], ...value };
      else out[key] = value;
    }
  }
  out.abstract = chain[chain.length - 1].abstract === true;
  return out;
}

/**
 * @param {Record<string, any>} base
 * @param {Record<string, any>} child
 */
function mergeParams(base, child) {
  const out = { ...base };
  for (const [name, spec] of Object.entries(child)) out[name] = { ...(base[name] ?? {}), ...spec };
  return out;
}

/**
 * Check whether `level` may save `doc` (a child of `parent`, or a root item).
 * Admins may change everything except code: code fields and parameter specs must
 * be absent or unchanged compared with `previous` (the latest published version).
 * Returns null if allowed, else the reason.
 * @param {Record<string, any>} doc       item document to be saved
 * @param {Record<string, any> | null} parent  resolved parent item (null for root items)
 * @param {string} level  active access level of the author
 * @param {Record<string, any> | null} [previous]  latest published version of this item
 */
export function checkAuthoring(doc, parent, level, previous = null) {
  if (levelAtLeast(level, 'superadmin')) return null;
  if (!levelAtLeast(level, 'admin')) return 'items can only be edited by admins and superadmins';
  if (!parent && !previous) return 'only superadmins can create root items (they contain code)';
  const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
  for (const field of CODE_FIELDS) {
    if ((field in doc || (previous && field in previous)) && !same(doc[field], previous?.[field])) {
      return `only superadmins can change "${field}" (code)`;
    }
  }
  if (!parent) {
    // Root item edited by an admin: parameter specs are code-level too.
    return same(doc.params, previous?.params) ? null : 'only superadmins can change parameters of root items';
  }
  for (const [name, spec] of Object.entries(doc.params ?? {})) {
    const base = parent.params?.[name];
    if (!base) return `parameter "${name}" is not declared by the parent`;
    const prevSpec = previous?.params?.[name] ?? {};
    const extra = Object.keys(spec).filter((k) => k !== 'value' && k !== 'default' && !same(spec[k], prevSpec[k]));
    if (extra.length) return `admins may only set value/default of parameter "${name}"`;
    const changed = !same(spec.value, prevSpec.value) || !same(spec.default, prevSpec.default);
    if (changed && base.overridable === false) return `parameter "${name}" is not overridable`;
  }
  return null;
}

/** @param {unknown} v */
function isObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
