// @ts-check
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { isAccessLevel, levelAtLeast, normalLevel, resolveSecret } from '@clyndata/core';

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

    api: { validate },

    routes: [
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
