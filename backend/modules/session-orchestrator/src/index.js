// @ts-check
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { isAccessLevel, levelAtLeast, normalLevel, resolveSecret, resolveTime } from '@clyndata/core';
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
  const SESSION_TTL = 8 * 3600;

  let grantTtl = 8 * 3600;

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
      keys: Object.fromEntries(CONTEXT_TYPES[request.type].keys.map((k) => [k, request.keys[k]])),
      bounds: request.bounds ?? null,
      parent: parentId,
      user: session.user,
      expiresAt: new Date(Date.now() + grantTtl * 1000).toISOString(),
    };
    await ctx.services.get('cache').set(`grant:${id}`, grant, { ttl: grantTtl, tags: ['domain:grants'] });
    await ctx.services.get('core').audit({ action: 'grant', user: session.user, grant: id, type: grant.type, keys: grant.keys, parent: parentId, rule });
    return grant;
  }

  /**
   * Request a typed context grant.
   * @param {any} session
   * @param {{ type: string, keys: Record<string, any>, bounds?: any }} request
   */
  async function requestGrant(session, request) {
    const type = CONTEXT_TYPES[request?.type];
    if (!type) throw Object.assign(new Error(`Unknown context type "${request?.type}"`), { status: 400 });
    for (const key of type.keys) {
      if (request.keys?.[key] === undefined) throw Object.assign(new Error(`Context key "${key}" is required for type "${request.type}"`), { status: 400 });
    }
    const decision = await policy(session, request);
    if (!decision.allowed) {
      await ctx.services.get('core').audit({ action: 'grant-denied', user: session.user, type: request.type, keys: request.keys });
      throw Object.assign(new Error('access to this context was denied'), { status: 403 });
    }
    return storeGrant(session, request, null, decision.rule);
  }

  /**
   * Validate a grant for a request and return the effective (narrowed) context.
   * @param {any} session
   * @param {string} grantId
   * @param {string} contextType  context type the item requires
   * @param {Record<string, any>} context  requested context
   */
  async function checkGrant(session, grantId, contextType, context) {
    const grant = grantId ? await ctx.services.get('cache').get(`grant:${grantId}`) : null;
    if (!grant || grant.user !== session.user) throw Object.assign(new Error('missing or expired context grant'), { status: 403 });
    if (grant.type !== contextType) {
      throw Object.assign(new Error(`item requires a "${contextType}" context, grant is "${grant.type}"`), { status: 403 });
    }
    return narrow(grant, context ?? {}, resolveTime);
  }

  /**
   * Derive child grants from a parent grant, for contexts produced by an item
   * (e.g. the PACS studies of a granted patient). Only types listed in the parent type's `derives`.
   * @param {any} session
   * @param {string} parentId
   * @param {{ type: string, keys: Record<string, any> }[]} contexts
   */
  async function deriveGrants(session, parentId, contexts) {
    const parent = await ctx.services.get('cache').get(`grant:${parentId}`);
    if (!parent || parent.user !== session.user) throw Object.assign(new Error('missing or expired parent grant'), { status: 403 });
    const out = [];
    for (const c of contexts) {
      if (!CONTEXT_TYPES[parent.type].derives.includes(c.type)) {
        throw Object.assign(new Error(`a "${parent.type}" grant cannot derive "${c.type}" contexts`), { status: 403 });
      }
      const keys = { dataSource: c.dataSource ?? parent.keys.dataSource, ...c.keys };
      out.push(await storeGrant(session, { type: c.type, keys }, parentId, `derived-from-${parent.type}`));
    }
    return out;
  }

  /** @param {string | undefined} token */
  async function validate(token) {
    if (!token) return null;
    return (await ctx.services.get('cache').get(`session:${token}`)) ?? null;
  }

  /** @param {string} token @param {any} session */
  async function save(token, session) {
    await ctx.services.get('cache').set(`session:${token}`, session, { ttl: SESSION_TTL });
  }

  /** @param {Record<string, any>} headers */
  function tokenOf(headers) {
    const auth = headers.authorization;
    return typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : undefined;
  }

  return {
    name: 'session-orchestrator',
    provides: 'session',
    dependsOn: ['cache', 'config-store'],

    async init(c) {
      ctx = c;
      const auth = ctx.globalConfig.auth ?? {};
      grantTtl = auth.grantTtlSeconds ?? grantTtl;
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
              throw Object.assign(new Error('invalid credentials'), { status: 401 });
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
        // Enter config mode ({ level: "editor" }) or leave it ({ level: null }). No re-auth (decision).
        method: 'POST',
        path: '/session/mode',
        async handler({ headers, body, session }) {
          const level = body?.level ?? null;
          if (level !== null && (!isAccessLevel(level) || !levelAtLeast(session.maxLevel, level))) {
            throw Object.assign(new Error(`level "${level}" not allowed`), { status: 403 });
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
