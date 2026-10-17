// @ts-check
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { isAccessLevel, levelAtLeast, normalLevel, resolveSecret, resolveTime, coerceKey, DEFAULT_KEY_TYPES, httpError } from '@clyndata/core';
import { CONTEXT_TYPES, narrow } from './context-types.js';

/**
 * session-orchestrator: login, sessions, access levels and config mode.
 * Default user management: one superuser (docs/access-levels.md).
 * Further users, departments and identity providers follow in M2.
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createSessionOrchestrator() {
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;
  /** @type {{ name: string, hash: string }} */
  let superuser;
  let autoLogin = false;
  let sessionTtl = 8 * 3600;
  let grantTtl = 8 * 3600;

  /**
   * Sessions and grants live in the config store's state table: never evicted by
   * cached data, survive restarts, shared between instances (PostgreSQL). A short
   * local memo avoids a database round trip on every request.
   */
  const MEMO_MS = 2000;
  /** @type {Map<string, { value: any, until: number }>} */
  const memo = new Map();
  const state = {
    /** @param {string} key */
    async get(key) {
      const hit = memo.get(key);
      if (hit && hit.until > Date.now()) return hit.value;
      const value = (await ctx.services.get('config').stateGet(key)) ?? null;
      memo.set(key, { value, until: Date.now() + MEMO_MS });
      if (memo.size > 10000) memo.delete(/** @type {string} */ (memo.keys().next().value));
      return value;
    },
    /** @param {string} key @param {any} value @param {number} ttl */
    async set(key, value, ttl) {
      await ctx.services.get('config').stateSet(key, value, ttl);
      memo.set(key, { value, until: Date.now() + MEMO_MS });
    },
    /** @param {string} key */
    async del(key) {
      await ctx.services.get('config').stateDel(key);
      memo.delete(key);
    },
  };

  /**
   * Type and validate the keys of a context (docs/access-control.md#typed-keys).
   * @param {string} type  context type
   * @param {Record<string, any>} keys
   * @param {boolean} requireKnownDataSource
   */
  async function typedKeys(type, keys, requireKnownDataSource) {
    const dataSource = keys?.dataSource;
    if (typeof dataSource !== 'string' || !dataSource) throw httpError(400, 'invalid_context_key', 'Context key "dataSource" is required');
    let declared = {};
    try {
      declared = await ctx.services.get('mapping').contextKeyTypes(dataSource);
    } catch (err) {
      if (requireKnownDataSource) throw err;
    }
    /** @type {Record<string, any>} */
    const out = { dataSource };
    for (const key of CONTEXT_TYPES[type].keys) {
      if (key === 'dataSource') continue;
      if (keys[key] === undefined || keys[key] === null) throw httpError(400, 'invalid_context_key', `Context key "${key}" is required for type "${type}"`);
      const keyType = /** @type {any} */ (declared)[key] ?? /** @type {any} */ (DEFAULT_KEY_TYPES)[key] ?? 'string';
      out[key] = coerceKey(keyType, keys[key], key);
    }
    return out;
  }

  /**
   * Grant policy per context type. Skeleton: every authenticated user is granted,
   * and every grant is audited. TODO(M2+): department membership, treatment
   * relationship, break-the-glass with reason, roles (docs/access-control.md).
   * @param {any} _session
   * @param {{ type: string, keys: Record<string, any> }} _request
   */
  async function policy(_session, _request) {
    return { allowed: true, rule: 'allow-all' };
  }

  /**
   * @param {any} session
   * @param {{ type: string, keys: Record<string, any>, bounds?: any }} request
   * @param {string | null} parentId
   * @param {string} rule
   */
  async function storeGrant(session, request, parentId, rule) {
    const id = randomBytes(18).toString('base64url');
    const grant = {
      id,
      type: request.type,
      keys: request.keys, // already typed by typedKeys()
      bounds: request.bounds ?? null,
      parent: parentId,
      user: session.user,
      expiresAt: new Date(Date.now() + grantTtl * 1000).toISOString(),
    };
    await state.set(`grant:${id}`, grant, grantTtl);
    await ctx.services.get('core').audit({ action: 'grant', user: session.user, grant: id, type: grant.type, keys: grant.keys, parent: parentId, rule });
    return grant;
  }

  /**
   * Request a typed context grant.
   * @param {any} session
   * @param {{ type: string, keys: Record<string, any>, bounds?: any }} request
   */
  async function requestGrant(session, request) {
    if (!CONTEXT_TYPES[request?.type]) throw httpError(400, 'unknown_context_type', `Unknown context type "${request?.type}"`);
    const typed = { type: request.type, keys: await typedKeys(request.type, request.keys, true), bounds: request.bounds };
    const decision = await policy(session, typed);
    if (!decision.allowed) {
      await ctx.services.get('core').audit({ action: 'grant-denied', user: session.user, type: typed.type, keys: typed.keys });
      throw httpError(403, 'grant_denied', 'access to this context was denied');
    }
    return storeGrant(session, typed, null, decision.rule);
  }

  /**
   * Validate a grant for a request and return the effective (narrowed) context.
   * @param {any} session
   * @param {string} grantId
   * @param {string} contextType  context type the item requires
   * @param {Record<string, any>} context  requested context
   */
  async function checkGrant(session, grantId, contextType, context) {
    const grant = typeof grantId === 'string' && grantId ? await state.get(`grant:${grantId}`) : null;
    if (!grant || grant.user !== session.user) throw httpError(403, 'grant_missing', 'missing or expired context grant');
    if (grant.type !== contextType) {
      throw httpError(403, 'grant_type_mismatch', `item requires a "${contextType}" context, grant is "${grant.type}"`);
    }
    return narrow(grant, context ?? {}, (t) => String(resolveTime(t)));
  }

  /**
   * Derive child grants from a parent grant, for contexts produced by an item
   * (e.g. the PACS studies of a granted patient). Only types listed in the parent type's `derives`.
   * @param {any} session
   * @param {string} parentId
   * @param {{ type: string, dataSource?: string, keys: Record<string, any> }[]} contexts
   */
  async function deriveGrants(session, parentId, contexts) {
    const parent = await state.get(`grant:${parentId}`);
    if (!parent || parent.user !== session.user) throw httpError(403, 'grant_missing', 'missing or expired parent grant');
    const out = [];
    for (const c of contexts) {
      if (!CONTEXT_TYPES[c.type] || !CONTEXT_TYPES[parent.type].derives.includes(c.type)) {
        throw httpError(403, 'derive_not_allowed', `a "${parent.type}" grant cannot derive "${c.type}" contexts`);
      }
      // Derived contexts may live in another data source (e.g. the PACS); it need not be configured here.
      const keys = await typedKeys(c.type, { dataSource: c.dataSource ?? parent.keys.dataSource, ...c.keys }, false);
      out.push(await storeGrant(session, { type: c.type, keys }, parentId, `derived-from-${parent.type}`));
    }
    return out;
  }

  /** @param {string | undefined} token */
  async function validate(token) {
    if (!token || token.length > 128) return null;
    return state.get(`session:${token}`);
  }

  /** @param {string} token @param {any} session */
  async function save(token, session) {
    await state.set(`session:${token}`, session, sessionTtl);
  }

  /** @param {Record<string, any>} headers */
  function tokenOf(headers) {
    const auth = headers.authorization;
    return typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : undefined;
  }

  return {
    name: 'session-orchestrator',
    provides: 'session',
    dependsOn: ['config-store', 'schema-mapping'],

    async init(c) {
      ctx = c;
      const auth = ctx.globalConfig.auth ?? {};
      grantTtl = auth.grantTtlSeconds ?? grantTtl;
      sessionTtl = auth.sessionTtlSeconds ?? sessionTtl;
      const name = auth.superuser?.name ?? 'admin';
      autoLogin = auth.autoLogin === true && ctx.runtime.mode === 'minimal';

      if (auth.superuser?.password) {
        superuser = { name, hash: hashPassword(resolveSecret(auth.superuser.password, { configDir: ctx.runtime.configDir })) };
      } else {
        // No password configured: generate one on first start, show it once, store only the hash.
        const store = ctx.services.get('config');
        const stored = await store.get('security', 'superuser');
        if (stored?.hash) {
          superuser = { name, hash: stored.hash };
        } else {
          const password = randomBytes(12).toString('base64url');
          superuser = { name, hash: hashPassword(password) };
          await store.set('security', 'superuser', { hash: superuser.hash }, 'system');
          ctx.logger.warn(`generated superuser password (shown once): user "${name}", password "${password}"`);
        }
      }
      if (autoLogin) ctx.logger.warn('auth.autoLogin is on: every browser is logged in as the superuser (minimal mode only)');
    },

    api: { validate, requestGrant, checkGrant, deriveGrants },

    routes: [
      {
        // Request a typed parent context, e.g. { type: "patient", keys: { dataSource: "icu", patientid: "7" } }.
        method: 'POST',
        path: '/grants',
        async handler({ body, session }) {
          return requestGrant(session, body);
        },
      },
      {
        method: 'POST',
        path: '/session',
        public: true,
        async handler({ body }) {
          const credentials = body?.user !== undefined || body?.password !== undefined;
          if (credentials || !autoLogin) {
            if (body?.user !== superuser.name || !verifyPassword(String(body?.password ?? ''), superuser.hash)) {
              throw httpError(401, 'invalid_credentials', 'invalid credentials');
            }
          }
          const maxLevel = 'superadmin';
          const token = randomBytes(24).toString('base64url');
          const session = { user: superuser.name, maxLevel, activeLevel: normalLevel(maxLevel), configMode: false };
          await save(token, session);
          return { token, ...session };
        },
      },
      {
        method: 'GET',
        path: '/session',
        async handler({ session }) {
          return session;
        },
      },
      {
        method: 'DELETE',
        path: '/session',
        async handler({ headers, session }) {
          await state.del(`session:${tokenOf(headers)}`);
          ctx.logger.info('logout', { user: session.user });
          return { loggedOut: true };
        },
      },
      {
        // Enter config mode ({ level: "editor" }) or leave it ({ level: null }). No re-auth (decision).
        method: 'POST',
        path: '/session/mode',
        async handler({ headers, body, session }) {
          const level = body?.level ?? null;
          if (level !== null && (!isAccessLevel(level) || !levelAtLeast(session.maxLevel, level))) {
            throw httpError(403, 'level_not_allowed', `level "${level}" not allowed`);
          }
          const next = {
            ...session,
            activeLevel: level ?? normalLevel(session.maxLevel),
            configMode: level !== null && level !== normalLevel(session.maxLevel),
          };
          await save(/** @type {string} */ (tokenOf(headers)), next);
          ctx.logger.info('config mode changed', { user: session.user, level: next.activeLevel });
          return next;
        },
      },
    ],
  };
}

/** @param {string} password */
function hashPassword(password) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64url')}$${scryptSync(password, salt, 32).toString('base64url')}`;
}

/** @param {string} password @param {string} stored */
function verifyPassword(password, stored) {
  const [, salt, hash] = stored.split('$');
  const expected = Buffer.from(hash, 'base64url');
  const actual = scryptSync(password, Buffer.from(salt, 'base64url'), expected.length);
  return timingSafeEqual(actual, expected);
}
