// @ts-check
import { describeError, httpError, toUtcIso, utcToZonedNaive } from '@clyndata/core';
import { resolveItem, bindValues, shapeRows, validateValue, downsample, DATATYPES } from '@clyndata/items';
import { applyFilters, createLimiter, hash } from './util.js';

/** Item read kind -> service that executes it (overridable via modules.content-delivery.executors). */
export const DEFAULT_EXECUTORS = { sql: 'data', script: 'scripts', cli: 'scripts', dicomweb: 'pacs', http: 'http' };

const ID = /^[A-Za-z][\w.-]{0,127}$/;
const TIME_SERIES = ['irregular-time-series', 'time-series'];

/**
 * The item engine: resolve, check, bind, cache, execute, normalize, validate.
 * See docs/items.md.
 * @param {import('@clyndata/core').ModuleContext} ctx
 */
export function createItemEngine(ctx) {
  const svc = (/** @type {string} */ name) => ctx.services.get(name);
  /** @type {Record<string, string>} */
  const executors = { ...DEFAULT_EXECUTORS, ...ctx.config.executors };
  const limit = createLimiter(ctx.config.maxConcurrentQueries ?? 16);
  const limits = ctx.globalConfig.limits ?? {};

  /**
   * Resolved item (inheritance applied), cached in the "items" domain.
   * Readers get the latest published versions; `draft` (preview) uses drafts where present.
   * @param {string} id
   * @param {{ draft?: boolean, version?: number }} [opts]  version pins the leaf item only
   */
  async function loadItem(id, opts = {}) {
    if (typeof id !== 'string' || !ID.test(id)) throw httpError(400, 'invalid_item_id', `Invalid item id "${id}"`);
    const cache = svc('cache');
    const key = `items:${cache.epoch('items')}:${opts.draft ? 'draft' : 'pub'}:${opts.version ?? 'latest'}:${id}`;
    return cache.wrap(key, { ttl: 300, tags: ['domain:items'] }, async () => {
      /** @type {Record<string, number | null>} */
      const versions = {};
      const item = await resolveItem(id, async (i) => {
        const got = await svc('config').docGet('items', i, i === id ? { draft: opts.draft, version: opts.version } : { draft: opts.draft });
        if (!got) return null;
        versions[i] = got.version;
        return got.doc;
      });
      return { ...item, version: versions[id], versions };
    });
  }

  /** @param {string} datatype @param {unknown} data */
  async function validateDatatype(datatype, data) {
    if (datatype in DATATYPES) return validateValue(datatype, data);
    const custom = await svc('config').docGet('datatypes', datatype);
    if (!custom) return `unknown datatype "${datatype}"`;
    return validateValue(custom.doc.extends, data); // TODO(M2): validate custom.doc.schema
  }

  /** @param {string | undefined} id */
  async function dataSourceInfo(id) {
    if (!id) return { timezone: 'UTC' };
    try {
      return await svc('core').dataSource(id);
    } catch {
      return { timezone: 'UTC' }; // e.g. a PACS data source handled by another module
    }
  }

  /**
   * Convert time columns of raw rows from the data source's representation to UTC ISO.
   * @param {Record<string, any>} item
   * @param {any[]} rows
   * @param {string} tz
   */
  function normalizeTimes(item, rows, tz) {
    const cols = new Set(item.read.timeColumns ?? []);
    if (TIME_SERIES.includes(item.datatype)) cols.add(item.read.result?.t ?? 'time');
    if (item.datatype === 'datetime') cols.add(item.read.result?.v ?? 'value');
    if (!cols.size) return rows;
    return rows.map((r) => {
      const out = { ...r };
      for (const c of cols) if (c in out && out[c] !== null) out[c] = toUtcIso(out[c], tz) ?? out[c];
      return out;
    });
  }

  /**
   * Execute one item for an already narrowed context. Returns full-resolution data
   * (cached); downsampling for display happens per request afterwards.
   * @param {Record<string, any>} item resolved item
   * @param {Record<string, any>} context effective (granted, narrowed) context
   * @param {Record<string, any>} requestParams
   * @param {{ bypassCache: boolean }} opts
   */
  async function executeItem(item, context, requestParams, { bypassCache }) {
    if (item.abstract) throw httpError(400, 'abstract_item', `Item "${item.id}" is abstract`);
    if (!item.read) throw httpError(400, 'invalid_item', `Item "${item.id}" has no read definition`);
    const dataSource = item.dataSource ?? context.dataSource;
    if (item.contextType && dataSource !== context.dataSource) {
      throw httpError(403, 'data_source_mismatch', `Item "${item.id}" reads "${dataSource}", but the context is on "${context.dataSource}"`);
    }
    const ds = await dataSourceInfo(dataSource);
    const tz = ds.timezone ?? 'UTC';
    const quantumMs = (item.cache?.timeQuantumSeconds ?? ctx.config.timeQuantumSeconds ?? 60) * 1000;
    const { values, params, timeKeys } = bindValues(item.read.bind ?? {}, {
      context,
      itemParams: item.params ?? {},
      requestParams,
      quantumMs,
    });

    const cache = svc('cache');
    const key = `item:${cache.epoch('data')}:${hash(item)}:${hash({ values, params, context })}`;
    const ttl = item.cache === false ? 0 : (item.cache?.ttlSeconds ?? ctx.config.ttlSeconds ?? 60);

    const run = () =>
      limit(async () => {
        const service = executors[item.read.kind];
        if (!service || !ctx.services.has(service)) {
          throw httpError(501, 'no_executor', `No module handles item kind "${item.read.kind}"`);
        }
        // Instants are UTC in the backend; sources storing local time without zone get local values.
        const bound = { ...values };
        if (tz !== 'UTC') for (const k of timeKeys) bound[k] = utcToZonedNaive(bound[k], tz);
        const raw = await svc(service).execute({
          itemId: item.id,
          read: item.read,
          values: bound,
          dataSource,
          context,
          limits: { maxRows: item.limits?.maxRows },
        });
        let data = item.read.kind === 'sql' ? shapeRows(item.datatype, normalizeTimes(item, raw, tz), item.read.result) : raw;
        data = applyFilters(item.datatype, data, item.filters ?? []);
        if (item.transforms?.length) {
          data = await svc('scripts').transform({ itemId: item.id, transforms: item.transforms, data, context: { params, context } });
        }
        const invalid = await validateDatatype(item.datatype, data);
        if (invalid) throw httpError(502, 'invalid_item_result', `Item "${item.id}" returned invalid ${item.datatype}: ${invalid}`);
        return data;
      });

    if (ttl === 0) return { data: await run(), cached: false };
    if (!bypassCache) {
      const hit = await cache.get(key);
      if (hit !== undefined) return { data: hit, cached: true };
    }
    const tags = ['domain:data', `item:${item.id}`, ...(context.patientid ? [`patient:${dataSource}:${context.patientid}`] : [])];
    const data = await cache.wrap(bypassCache ? `${key}:reload:${Date.now()}` : key, { ttl, tags }, run);
    if (bypassCache) await cache.set(key, data, { ttl, tags });
    return { data, cached: false };
  }

  /**
   * Handle one entry of a query batch; never throws (errors become result lines).
   * @param {any} session
   * @param {{ grant?: string, context?: Record<string, any>, preview?: boolean }} batch
   * @param {{ key?: string, item: string, version?: number, params?: Record<string, any>, maxPoints?: number }} req
   * @param {{ bypassCache: boolean, preview: boolean, logger: import('@clyndata/core').ModuleContext['logger'] }} opts
   */
  async function handleRequest(session, batch, req, { bypassCache, preview, logger }) {
    const started = performance.now();
    const base = { key: req?.key ?? req?.item, item: req?.item };
    try {
      const item = await loadItem(req.item, { draft: preview, version: req.version });
      const context = item.contextType
        ? await svc('session').checkGrant(session, batch.grant, item.contextType, batch.context)
        : {}; // global items (e.g. department list) need no grant
      const { data, cached } = await executeItem(item, context, req.params ?? {}, { bypassCache });

      /** @type {Record<string, any>} */
      const out = { ...base, ok: true, version: item.version, datatype: item.datatype, data, cached };
      const maxPoints = Math.min(req.maxPoints ?? Infinity, item.limits?.maxPoints ?? Infinity, limits.maxPoints ?? 5000);
      const reduced = downsample(item.datatype, data, maxPoints);
      if (reduced) {
        out.data = reduced.data;
        out.downsampled = { from: reduced.from, to: reduced.to };
      }
      if (item.produces && item.datatype === 'context-list' && batch.grant) {
        // Contexts produced by the item become derived grants (e.g. PACS studies of a granted patient).
        const grants = await svc('session').deriveGrants(session, batch.grant, out.data);
        out.data = out.data.map((/** @type {any} */ c, /** @type {number} */ i) => ({ ...c, grant: grants[i].id }));
      }
      const size = JSON.stringify(out.data).length;
      if (size > (limits.maxResultBytes ?? Infinity)) {
        throw httpError(413, 'result_too_large', `Item "${item.id}" result has ${size} bytes (limits.maxResultBytes); narrow the time range or lower maxPoints`);
      }
      if (item.contextType && item.audit !== false) {
        await svc('core').audit({ action: 'read', user: session.user, item: item.id, version: item.version, grant: batch.grant, cached });
      }
      return { ...out, ms: Math.round(performance.now() - started) };
    } catch (err) {
      const e = describeError(err);
      if (!e.expected) logger.error('item failed', { item: req?.item, error: String(/** @type {any} */ (err)?.stack ?? err) });
      else if (e.status >= 500) logger.warn('item failed', { item: req?.item, status: e.status, error: e.message });
      return { ...base, ok: false, status: e.status, error: { code: e.code, message: e.message }, ms: Math.round(performance.now() - started) };
    }
  }

  return { loadItem, executeItem, handleRequest, validateDatatype, normalizeTimes };
}
