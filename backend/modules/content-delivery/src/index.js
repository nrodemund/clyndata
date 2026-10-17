// @ts-check
import { createHash } from 'node:crypto';
import { levelAtLeast } from '@clyndata/core';
import { resolveItem, checkAuthoring, bindValues, shapeRows, validateValue, DATATYPES } from '@clyndata/items';

/** Item read kind -> service that executes it (overridable via modules.content-delivery.executors). */
const DEFAULT_EXECUTORS = { sql: 'data', script: 'scripts', cli: 'scripts', dicomweb: 'pacs', http: 'http' };

/** Fields never sent to non-superadmins (server code, queries). */
const SERVER_ONLY = ['read', 'write', 'transforms', 'tests'];

const ID = /^[A-Za-z][\w.-]{0,127}$/;

/**
 * content-delivery: serves items and views to the frontend.
 * - POST /items/query streams item results (NDJSON) for one granted context.
 * - Items are resolved with their inheritance chain, executed by the module for
 *   their read kind, filtered, transformed (sandbox), validated and cached.
 * See docs/items.md.
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createContentDelivery() {
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;
  /** @type {Record<string, string>} */
  let executors = DEFAULT_EXECUTORS;
  let limit = createLimiter(16);

  const svc = (/** @type {string} */ name) => ctx.services.get(name);

  /** Resolved item, cached in the "items" domain. @param {string} id */
  async function loadItem(id) {
    if (!ID.test(id)) throw Object.assign(new Error(`Invalid item id "${id}"`), { status: 400 });
    const cache = svc('cache');
    const key = `items:${cache.epoch('items')}:${id}`;
    return cache.wrap(key, { ttl: 300, tags: ['domain:items'] }, () => resolveItem(id, (i) => svc('config').get('items', i)));
  }

  /**
   * Execute one item request for an already narrowed context.
   * @param {Record<string, any>} item resolved item
   * @param {Record<string, any>} context effective (granted, narrowed) context
   * @param {Record<string, any>} requestParams
   * @param {{ bypassCache: boolean }} opts
   */
  async function executeItem(item, context, requestParams, { bypassCache }) {
    if (item.abstract) throw Object.assign(new Error(`Item "${item.id}" is abstract`), { status: 400 });
    if (!item.read) throw Object.assign(new Error(`Item "${item.id}" has no read definition`), { status: 400 });
    const dataSource = item.dataSource ?? context.dataSource;
    if (item.contextType && dataSource !== context.dataSource) {
      throw Object.assign(new Error(`Item "${item.id}" reads "${dataSource}", but the context is on "${context.dataSource}"`), {
        status: 403,
      });
    }
    const quantumMs = (item.cache?.timeQuantumSeconds ?? ctx.config.timeQuantumSeconds ?? 60) * 1000;
    const { values, params } = bindValues(item.read.bind ?? {}, { context, itemParams: item.params ?? {}, requestParams, quantumMs });

    const cache = svc('cache');
    const fingerprint = hash(item);
    const key = `item:${cache.epoch('data')}:${fingerprint}:${hash({ values, params, context })}`;
    const ttl = item.cache === false ? 0 : (item.cache?.ttlSeconds ?? ctx.config.ttlSeconds ?? 60);

    const run = () => limit(async () => {
      const service = executors[item.read.kind];
      if (!service || !ctx.services.has(service)) {
        throw Object.assign(new Error(`No module handles item kind "${item.read.kind}"`), { status: 501 });
      }
      const raw = await svc(service).execute({ itemId: item.id, read: item.read, values, dataSource, context });
      let data = item.read.kind === 'sql' ? shapeRows(item.datatype, raw, item.read.result) : raw;
      data = applyFilters(item.datatype, data, item.filters ?? []);
      if (item.transforms?.length) {
        data = await svc('scripts').transform({ itemId: item.id, transforms: item.transforms, data, context: { params, context } });
      }
      const invalid = await validateDatatype(item.datatype, data);
      if (invalid) throw Object.assign(new Error(`Item "${item.id}" returned invalid ${item.datatype}: ${invalid}`), { status: 502 });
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

  /** @param {string} datatype @param {unknown} data */
  async function validateDatatype(datatype, data) {
    if (datatype in DATATYPES) return validateValue(datatype, data);
    const custom = await svc('config').get('datatypes', datatype);
    if (!custom) return `unknown datatype "${datatype}"`;
    return validateValue(custom.extends, data); // TODO(M2): validate custom.schema (JSON schema)
  }

  /**
   * Handle one entry of a query batch.
   * @param {any} session
   * @param {{ grant?: string, context?: Record<string, any> }} batch
   * @param {{ key?: string, item: string, params?: Record<string, any> }} req
   * @param {boolean} bypassCache
   */
  async function handleRequest(session, batch, req, bypassCache) {
    const started = performance.now();
    const base = { key: req.key ?? req.item, item: req.item };
    try {
      const item = await loadItem(req.item);
      const context = item.contextType
        ? await svc('session').checkGrant(session, batch.grant, item.contextType, batch.context)
        : {}; // global items (e.g. department list) need no grant
      const { data, cached } = await executeItem(item, context, req.params ?? {}, { bypassCache });
      /** @type {Record<string, any>} */
      const out = { ...base, ok: true, datatype: item.datatype, data, cached };
      if (item.produces && item.datatype === 'context-list' && batch.grant) {
        // Contexts produced by the item become derived grants (e.g. PACS studies of a granted patient).
        const grants = await svc('session').deriveGrants(session, batch.grant, data);
        out.data = data.map((/** @type {any} */ c, /** @type {number} */ i) => ({ ...c, grant: grants[i].id }));
      }
      if (item.contextType && item.audit !== false) {
        await svc('core').audit({ action: 'read', user: session.user, item: item.id, grant: batch.grant, cached });
      }
      return { ...out, ms: Math.round(performance.now() - started) };
    } catch (err) {
      const e = /** @type {any} */ (err);
      // Expected errors carry a status (4xx, 501, 502); only unexpected ones are logged with a stack and hidden.
      const expected = typeof e.status === 'number';
      if (!expected) ctx.logger.error('item failed', { item: req.item, error: String(e.stack ?? e) });
      else if (e.status >= 500) ctx.logger.warn('item failed', { item: req.item, status: e.status, error: e.message });
      return { ...base, ok: false, status: e.status ?? 500, error: expected ? e.message : 'item failed', ms: Math.round(performance.now() - started) };
    }
  }

  /**
   * Item without server-side code, for viewers / editors.
   * @param {Record<string, any>} item
   */
  function publicItem(item) {
    return Object.fromEntries(Object.entries(item).filter(([k]) => !SERVER_ONLY.includes(k)));
  }

  return {
    name: 'content-delivery',
    provides: 'content',
    dependsOn: ['cache', 'config-store', 'session-orchestrator', 'schema-mapping', 'data-connector'],

    async init(c) {
      ctx = c;
      executors = { ...DEFAULT_EXECUTORS, ...ctx.config.executors };
      limit = createLimiter(ctx.config.maxConcurrentQueries ?? 16);
    },

    routes: [
      {
        method: 'GET',
        path: '/datasources',
        async handler() {
          // TODO(M2): filter by the session's departments.
          return svc('core').listDataSources();
        },
      },
      {
        // Skeleton patient list via schema-mapping. TODO(M1): replace by an item with a "department" context.
        method: 'GET',
        path: '/datasources/:dataSource/patients',
        async handler({ params, query }) {
          const lim = Math.min(Number(query.get('limit') ?? 50), 500);
          const offset = Number(query.get('offset') ?? 0);
          const cache = svc('cache');
          const key = `patients:${cache.epoch('data')}:${params.dataSource}:${lim}:${offset}`;
          return cache.wrap(key, { ttl: ctx.config.ttlSeconds ?? 60, tags: ['domain:data'] }, async () => {
            const p = await svc('mapping').resolveEntity(params.dataSource, 'patient');
            const sql = `SELECT ${p.fields.id} AS id, ${p.fields.birthYear} AS birth_year FROM ${p.table} ORDER BY ${p.key} LIMIT ? OFFSET ?`;
            const { rows } = await svc('data').query(params.dataSource, sql, [lim, offset]);
            return { items: rows, limit: lim, offset };
          });
        },
      },
      {
        // Batch query: { grant, context, requests: [{ key, item, params }] } -> NDJSON, one line per result in completion order.
        method: 'POST',
        path: '/items/query',
        async handler({ body, session, headers }) {
          const requests = Array.isArray(body?.requests) ? body.requests : [];
          if (!requests.length || requests.length > 200) throw Object.assign(new Error('1..200 requests expected'), { status: 400 });
          // F5 as admin/superadmin: skip cache reads to simplify testing (docs/caching.md).
          const bypassCache = headers['x-clyndata-reload'] === '1' && levelAtLeast(session.activeLevel, 'admin');
          return { ndjson: completionOrder(requests.map((/** @type {any} */ r) => handleRequest(session, body, r, bypassCache))) };
        },
      },
      {
        method: 'GET',
        path: '/items/:id',
        async handler({ params, session }) {
          const item = await loadItem(params.id);
          return levelAtLeast(session.activeLevel, 'superadmin') ? item : publicItem(item);
        },
      },
      {
        // Save an item document. Admins may only derive children without code (ADR-0008).
        method: 'PUT',
        path: '/items/:id',
        level: 'admin',
        async handler({ params, body, session }) {
          if (!ID.test(params.id)) throw Object.assign(new Error('invalid item id'), { status: 400 });
          const doc = { ...body, id: params.id };
          const parent = doc.extends ? await loadItem(doc.extends) : null;
          const existing = await svc('config').get('items', params.id);
          const denied = checkAuthoring(doc, parent, session.activeLevel) ?? (existing && checkAuthoring(existing, parent, session.activeLevel));
          if (denied) throw Object.assign(new Error(denied), { status: 403 });
          const version = await svc('config').set('items', params.id, doc, session.user);
          await svc('core').audit({ action: 'item-save', user: session.user, item: params.id, level: session.activeLevel, version });
          return { id: params.id, version };
        },
      },
      {
        // Item test suite: runs fixture-based tests (no data access) through shape, filters, transforms and validation.
        method: 'POST',
        path: '/items/:id/test',
        level: 'admin',
        async handler({ params }) {
          const item = await loadItem(params.id);
          const results = [];
          for (const t of item.tests ?? []) {
            try {
              let data = item.read?.kind === 'sql' ? shapeRows(item.datatype, t.fixture?.rows ?? [], item.read.result) : t.fixture?.value;
              data = applyFilters(item.datatype, data, item.filters ?? []);
              if (item.transforms?.length) {
                data = await svc('scripts').transform({ itemId: item.id, transforms: item.transforms, data, context: { params: t.params ?? {}, context: t.context ?? {} } });
              }
              const invalid = await validateDatatype(item.datatype, data);
              const equal = t.expect?.equals === undefined || JSON.stringify(t.expect.equals) === JSON.stringify(data);
              results.push({ name: t.name, ok: !invalid && equal, error: invalid ?? (equal ? undefined : 'result differs from expect.equals'), data });
            } catch (err) {
              results.push({ name: t.name, ok: false, error: /** @type {Error} */ (err).message });
            }
          }
          return { item: item.id, passed: results.filter((r) => r.ok).length, total: results.length, results };
        },
      },
      {
        // Writable items (contributor and above). Skeleton: checks only.
        method: 'POST',
        path: '/items/:id/write',
        level: 'contributor',
        async handler({ params }) {
          const item = await loadItem(params.id);
          if (!item.write) throw Object.assign(new Error(`Item "${item.id}" is not writable`), { status: 400 });
          // TODO(M2): grant check, bind, execute write via executor (source connection must be `writable`,
          // or the clyndata store), audit with before/after.
          throw Object.assign(new Error('writing items is not implemented yet'), { status: 501 });
        },
      },
      {
        // Latest published view (or ?version=n). Drafts only for editors in config mode.
        method: 'GET',
        path: '/views/:id',
        async handler({ params, query, session }) {
          const stored = await svc('config').get('views', params.id);
          if (!stored) throw Object.assign(new Error(`Unknown view "${params.id}"`), { status: 404 });
          if (query.get('draft') === '1') {
            if (!levelAtLeast(session.activeLevel, 'editor')) throw Object.assign(new Error('drafts require editor level'), { status: 403 });
            return stored.draft;
          }
          const wanted = query.get('version');
          const pub = wanted ? stored.published.find((/** @type {any} */ p) => p.version === Number(wanted)) : stored.published.at(-1);
          if (!pub) throw Object.assign(new Error(`View "${params.id}" has no such published version`), { status: 404 });
          return { ...pub.doc, version: pub.version };
        },
      },
      {
        method: 'PUT',
        path: '/views/:id/draft',
        level: 'editor',
        async handler({ params, body, session }) {
          if (!ID.test(params.id)) throw Object.assign(new Error('invalid view id'), { status: 400 });
          const stored = (await svc('config').get('views', params.id)) ?? { id: params.id, draft: null, published: [] };
          stored.draft = { ...body, id: params.id };
          await svc('config').set('views', params.id, stored, session.user);
          return { id: params.id, draft: true };
        },
      },
      {
        method: 'POST',
        path: '/views/:id/publish',
        level: 'editor',
        async handler({ params, session }) {
          const stored = await svc('config').get('views', params.id);
          if (!stored?.draft) throw Object.assign(new Error('nothing to publish'), { status: 400 });
          const version = (stored.published.at(-1)?.version ?? 0) + 1;
          stored.published.push({ version, doc: stored.draft, publishedAt: new Date().toISOString(), publishedBy: session.user });
          await svc('config').set('views', params.id, stored, session.user);
          await svc('core').audit({ action: 'view-publish', user: session.user, view: params.id, version });
          return { id: params.id, version };
        },
      },
    ],
  };
}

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
function createLimiter(max) {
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
function hash(v) {
  return createHash('sha256').update(JSON.stringify(v)).digest('base64url').slice(0, 22);
}
