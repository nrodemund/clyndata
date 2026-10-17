// @ts-check
import { levelAtLeast, httpError, assertValid, SCHEMAS } from '@clyndata/core';
import { resolveItem, resolveView, checkAuthoring, shapeRows } from '@clyndata/items';
import { createItemEngine } from './engine.js';
import { applyFilters, completionOrder } from './util.js';

export { applyFilters, completionOrder } from './util.js';

/**
 * Non-secret summary of an item's server code, shown to admins instead of the code.
 * @param {Record<string, any>} item
 */
function codeSummary(item) {
  return {
    read: item.read ? { kind: item.read.kind, binds: Object.keys(item.read.bind ?? {}) } : null,
    write: item.write ? { kind: item.write.kind } : null,
    transforms: item.transforms?.length ?? 0,
    trusted: item.trust === 'trusted',
  };
}

/** Server-side code: only superadmins see it (admins get a summary). */
const SERVER_CODE = ['read', 'write', 'transforms', 'trust'];
/** Additionally hidden from viewers/editors: test fixtures. */
const ADMIN_ONLY = ['tests'];
const ITEM_ID = /^[A-Za-z][\w.-]{0,127}$/;
const VIEW_ID = /^[A-Za-z][\w.[\]-]{0,127}$/;

/**
 * content-delivery: serves items and views to the frontend.
 * - POST /items/query streams item results (NDJSON) for one granted context.
 * - Items and views are versioned documents (draft + published versions) with
 *   inheritance; drafts are visible only in config mode (preview).
 * See docs/items.md and docs/views.md.
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createContentDelivery() {
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;
  /** @type {ReturnType<typeof createItemEngine>} */
  let engine;

  const svc = (/** @type {string} */ name) => ctx.services.get(name);
  const config = () => svc('config');
  /**
   * Document writes refresh this instance's cache epochs at once (other instances
   * follow at their next epoch poll).
   * @template T @param {Promise<T>} write @returns {Promise<T>}
   */
  const written = async (write) => {
    const result = await write;
    await svc('cache').refreshEpochs();
    return result;
  };

  /**
   * What a session may see of an item document: superadmins everything, admins all
   * but server code (plus a summary of it), everyone else neither code nor tests.
   * @param {Record<string, any>} item @param {any} session
   */
  const visibleItem = (item, session) => {
    if (levelAtLeast(session.activeLevel, 'superadmin')) return item;
    const hidden = levelAtLeast(session.activeLevel, 'admin') ? SERVER_CODE : [...SERVER_CODE, ...ADMIN_ONLY];
    const out = Object.fromEntries(Object.entries(item).filter(([k]) => !hidden.includes(k)));
    if (levelAtLeast(session.activeLevel, 'admin')) out.serverCode = codeSummary(item);
    return out;
  };

  /** @param {URLSearchParams} query @param {any} session @param {import('@clyndata/core').AccessLevel} draftLevel */
  function versionOpts(query, session, draftLevel) {
    const draft = query.get('draft') === '1';
    if (draft && !levelAtLeast(session.activeLevel, draftLevel)) throw httpError(403, 'level_required', `drafts require level "${draftLevel}"`);
    const v = query.get('version');
    return { draft, version: v ? Number(v) : undefined };
  }

  /**
   * Resolved view (inheritance applied), cached in the "views" domain.
   * @param {string} id
   * @param {{ draft?: boolean, version?: number }} opts  version pins the leaf view only
   */
  async function loadView(id, opts = {}) {
    if (!VIEW_ID.test(id)) throw httpError(400, 'invalid_view_id', `Invalid view id "${id}"`);
    const cache = svc('cache');
    const key = `views:${cache.epoch('views')}:${opts.draft ? 'draft' : 'pub'}:${opts.version ?? 'latest'}:${id}`;
    return cache.wrap(key, { ttl: 300, tags: ['domain:views'] }, () =>
      resolveView(id, (i) => config().docGet('views', i, i === id ? opts : { draft: opts.draft })),
    );
  }

  /**
   * Validate and authorize an item draft. Admins do not see server code, so code
   * fields they did not send are kept from the current draft / latest version.
   * @param {string} id @param {any} body @param {any} session
   */
  async function checkItemDraft(id, body, session) {
    const { serverCode: _summary, ...rest } = body ?? {};
    const doc = { ...rest, id };
    if (!levelAtLeast(session.activeLevel, 'superadmin')) {
      const current = (await config().docGet('items', id, { draft: true }))?.doc ?? {};
      for (const f of SERVER_CODE) if (!(f in doc) && f in current) doc[f] = current[f];
    }
    assertValid(SCHEMAS.item, doc, `item "${id}"`);
    const parent = doc.extends ? await resolveItem(doc.extends, async (i) => (await config().docGet('items', i))?.doc ?? null) : null;
    const previous = (await config().docGet('items', id))?.doc ?? null;
    const denied = checkAuthoring(doc, parent, session.activeLevel, previous);
    if (denied) throw httpError(403, 'code_requires_superadmin', denied);
    return doc;
  }

  return {
    name: 'content-delivery',
    provides: 'content',
    dependsOn: ['cache', 'config-store', 'session-orchestrator', 'schema-mapping', 'data-connector'],

    async init(c) {
      ctx = c;
      engine = createItemEngine(ctx);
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
        // JSON schemas of items, views, datatypes and the core config, for editors (Monaco) and tools.
        method: 'GET',
        path: '/schemas/:name',
        async handler({ params }) {
          const schema = /** @type {any} */ (SCHEMAS)[params.name];
          if (!schema) throw httpError(404, null, `unknown schema "${params.name}"`);
          return schema;
        },
      },

      // ---- items --------------------------------------------------------------
      {
        // Batch query: { grant, context, preview?, requests: [{ key, item, version?, params?, maxPoints? }] }
        // -> NDJSON, one line per result in completion order.
        method: 'POST',
        path: '/items/query',
        async handler({ body, session, headers, logger }) {
          const requests = Array.isArray(body?.requests) ? body.requests : [];
          if (!requests.length || requests.length > 200) throw httpError(400, null, '1..200 requests expected');
          // F5 as admin/superadmin: skip cache reads to simplify testing (docs/caching.md).
          const bypassCache = headers['x-clyndata-reload'] === '1' && levelAtLeast(session.activeLevel, 'admin');
          // Preview: drafts instead of published items (config mode, admin+).
          const preview = body.preview === true && levelAtLeast(session.activeLevel, 'admin');
          return {
            ndjson: completionOrder(
              requests.map((/** @type {any} */ r) => engine.handleRequest(session, body, r, { bypassCache, preview, logger })),
            ),
          };
        },
      },
      {
        method: 'GET',
        path: '/items',
        async handler() {
          return config().docList('items');
        },
      },
      {
        method: 'GET',
        path: '/items/:id',
        async handler({ params, query, session }) {
          const item = await engine.loadItem(params.id, versionOpts(query, session, 'admin'));
          return visibleItem(item, session);
        },
      },
      {
        // Raw (unresolved) document for editing: the draft if there is one (?draft=1), a version, or the latest.
        method: 'GET',
        path: '/items/:id/doc',
        level: 'admin',
        async handler({ params, query, session }) {
          const { draft, version } = versionOpts(query, session, 'admin');
          const got = await config().docGet('items', params.id, { draft, version });
          if (!got) throw httpError(404, 'unknown_item', `Unknown item "${params.id}"`);
          const history = await config().docHistory('items', params.id);
          return {
            doc: visibleItem(got.doc, session),
            version: got.version,
            draft: got.draft,
            hasDraft: history.hasDraft,
            latestVersion: history.versions.at(-1)?.version ?? null,
          };
        },
      },
      {
        method: 'GET',
        path: '/items/:id/history',
        level: 'admin',
        async handler({ params }) {
          return config().docHistory('items', params.id);
        },
      },
      {
        // Save a draft. Admins may change everything except code (ADR-0008).
        method: 'PUT',
        path: '/items/:id/draft',
        level: 'admin',
        async handler({ params, body, session }) {
          if (!ITEM_ID.test(params.id)) throw httpError(400, 'invalid_item_id', 'invalid item id');
          const doc = await checkItemDraft(params.id, body, session);
          return written(config().docSaveDraft('items', params.id, doc, session.user));
        },
      },
      {
        method: 'POST',
        path: '/items/:id/publish',
        level: 'admin',
        async handler({ params, session }) {
          const draft = await config().docGet('items', params.id, { draft: true });
          if (!draft?.draft) throw httpError(400, 'nothing_to_publish', `item "${params.id}" has no draft`);
          await checkItemDraft(params.id, draft.doc, session); // re-check: publisher's level counts
          await resolveItem(params.id, async (i) => (await config().docGet('items', i, { draft: i === params.id }))?.doc ?? null);
          const out = await written(config().docPublish('items', params.id, session.user));
          await svc('core').audit({ action: 'item-publish', user: session.user, item: params.id, version: out.version, level: session.activeLevel });
          return out;
        },
      },
      {
        method: 'DELETE',
        path: '/items/:id/draft',
        level: 'admin',
        async handler({ params, session }) {
          return written(config().docDiscardDraft('items', params.id, session.user));
        },
      },
      {
        // Item test suite: fixture-based tests (no data access) through shape, filters, transforms, validation.
        method: 'POST',
        path: '/items/:id/test',
        level: 'admin',
        async handler({ params, query }) {
          const item = await engine.loadItem(params.id, { draft: query.get('draft') === '1' });
          const results = [];
          for (const t of item.tests ?? []) {
            try {
              let data =
                item.read?.kind === 'sql'
                  ? shapeRows(item.datatype, engine.normalizeTimes(item, t.fixture?.rows ?? [], 'UTC'), item.read.result)
                  : t.fixture?.value;
              data = applyFilters(item.datatype, data, item.filters ?? []);
              if (item.transforms?.length) {
                data = await svc('scripts').transform({
                  itemId: item.id,
                  transforms: item.transforms,
                  data,
                  context: { params: t.params ?? {}, context: t.context ?? {} },
                });
              }
              const invalid = await engine.validateDatatype(item.datatype, data);
              const equal = t.expect?.equals === undefined || JSON.stringify(t.expect.equals) === JSON.stringify(data);
              results.push({ name: t.name, ok: !invalid && equal, error: invalid ?? (equal ? undefined : 'result differs from expect.equals'), data });
            } catch (err) {
              results.push({ name: t.name, ok: false, error: /** @type {Error} */ (err).message });
            }
          }
          return { item: item.id, version: item.version, passed: results.filter((r) => r.ok).length, total: results.length, results };
        },
      },
      {
        // Writable items (contributor and above). Skeleton: checks only.
        method: 'POST',
        path: '/items/:id/write',
        level: 'contributor',
        async handler({ params }) {
          const item = await engine.loadItem(params.id);
          if (!item.write) throw httpError(400, 'not_writable', `Item "${item.id}" is not writable`);
          // TODO(M2): grant check, bind, execute write via executor (source connection must be `writable`,
          // or the clyndata store), audit with before/after.
          throw httpError(501, null, 'writing items is not implemented yet');
        },
      },

      // ---- views --------------------------------------------------------------
      {
        method: 'GET',
        path: '/views',
        async handler() {
          return config().docList('views');
        },
      },
      {
        // Resolved view (inheritance applied): latest published, ?version=n, or ?draft=1 (editor).
        method: 'GET',
        path: '/views/:id',
        async handler({ params, query, session }) {
          return loadView(params.id, versionOpts(query, session, 'editor'));
        },
      },
      {
        method: 'GET',
        path: '/views/:id/history',
        level: 'editor',
        async handler({ params }) {
          return config().docHistory('views', params.id);
        },
      },
      {
        method: 'PUT',
        path: '/views/:id/draft',
        level: 'editor',
        async handler({ params, body, session }) {
          if (!VIEW_ID.test(params.id)) throw httpError(400, 'invalid_view_id', 'invalid view id');
          const doc = { ...body, id: params.id };
          assertValid(SCHEMAS.view, doc, `view "${params.id}"`);
          return written(config().docSaveDraft('views', params.id, doc, session.user));
        },
      },
      {
        method: 'POST',
        path: '/views/:id/publish',
        level: 'editor',
        async handler({ params, session }) {
          // Resolving the draft checks that the parent chain exists and has no cycles.
          await resolveView(params.id, (i) => config().docGet('views', i, { draft: i === params.id }));
          const out = await written(config().docPublish('views', params.id, session.user));
          await svc('core').audit({ action: 'view-publish', user: session.user, view: params.id, version: out.version });
          return out;
        },
      },
      {
        method: 'DELETE',
        path: '/views/:id/draft',
        level: 'editor',
        async handler({ params, session }) {
          return written(config().docDiscardDraft('views', params.id, session.user));
        },
      },

      // ---- patient list (skeleton) -------------------------------------------
      {
        // TODO(M1): replace by an item with a "department" context.
        method: 'GET',
        path: '/datasources/:dataSource/patients',
        async handler({ params, query }) {
          const lim = Math.min(Math.max(1, Math.trunc(Number(query.get('limit') ?? 50)) || 50), 500);
          const offset = Math.max(0, Math.trunc(Number(query.get('offset') ?? 0)) || 0);
          const cache = svc('cache');
          const key = `patients:${cache.epoch('data')}:${params.dataSource}:${lim}:${offset}`;
          return cache.wrap(key, { ttl: ctx.config.ttlSeconds ?? 60, tags: ['domain:data'] }, async () => {
            const p = await svc('mapping').resolveEntity(params.dataSource, 'patient');
            const sql = `SELECT ${p.fields.id} AS id, ${p.fields.birthYear} AS birth_year FROM ${p.table} ORDER BY ${p.key} LIMIT ${lim} OFFSET ${offset}`;
            const { rows } = await svc('data').query(params.dataSource, sql, []);
            return { items: rows, limit: lim, offset };
          });
        },
      },
    ],
  };
}
