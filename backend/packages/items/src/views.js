// @ts-check

/**
 * Resolve a view with its `extends` chain: documents are deep-merged (objects
 * merged recursively, arrays and scalars replaced), the derived view wins.
 * This is how a derived view "further configures" a generic one, e.g.
 * { "extends": "GenericPlotView[uPlot]", "body": { "title": "Vitals", "traces": [...] } }.
 * @param {string} id
 * @param {(id: string) => Promise<{ doc: any, version: number | null } | null>} load
 * @returns {Promise<Record<string, any>>}
 */
export async function resolveView(id, load) {
  /** @type {{ doc: any, version: number | null }[]} */
  const chain = [];
  const seen = new Set();
  for (let cur = id; cur; ) {
    if (seen.has(cur)) throw Object.assign(new Error(`Circular view inheritance at "${cur}"`), { status: 400, code: 'invalid_view' });
    seen.add(cur);
    const got = await load(cur);
    if (!got) throw Object.assign(new Error(`Unknown view "${cur}"`), { status: 404, code: 'unknown_view' });
    chain.unshift(got);
    cur = got.doc.extends;
  }
  /** @type {Record<string, any>} */
  let out = {};
  for (const { doc } of chain) {
    const { extends: _e, abstract: _a, ...rest } = doc;
    out = deepMerge(out, rest);
  }
  out.id = id;
  out.abstract = chain[chain.length - 1].doc.abstract === true;
  out.lineage = chain.map(({ doc, version }) => ({ id: doc.id, version }));
  return out;
}

/**
 * @param {any} base
 * @param {any} over
 * @returns {any}
 */
export function deepMerge(base, over) {
  if (!isObject(base) || !isObject(over)) return structuredClone(over);
  /** @type {Record<string, any>} */
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = k in base ? deepMerge(base[k], v) : structuredClone(v);
  return out;
}

/** @param {unknown} v */
function isObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
