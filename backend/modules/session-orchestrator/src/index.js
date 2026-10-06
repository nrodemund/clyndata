// @ts-check
import { randomBytes } from 'node:crypto';

/**
 * session-orchestrator: sessions, authentication, permission scopes.
 * Skeleton: issues anonymous dev sessions in "minimal" mode. Local users,
 * OIDC and role-based scopes follow in M2.
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createSessionOrchestrator() {
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;
  const SESSION_TTL = 8 * 3600;

  /** @param {string | undefined} token */
  async function validate(token) {
    if (!token) return ctx.runtime.mode === 'minimal' ? anonymous() : null;
    return (await ctx.services.get('cache').get(`session:${token}`)) ?? null;
  }

  function anonymous() {
    return { user: 'anonymous', roles: ['viewer'], scope: { datasets: ['*'] } };
  }

  return {
    name: 'session-orchestrator',
    provides: 'session',
    dependsOn: ['cache', 'config-store'],

    async init(c) {
      ctx = c;
      if (ctx.runtime.mode === 'minimal') ctx.logger.warn('minimal mode: anonymous sessions are allowed');
    },

    api: { validate },

    routes: [
      {
        method: 'POST',
        path: '/session',
        public: true,
        async handler({ body }) {
          // TODO(M2): verify credentials against config store "security" / OIDC.
          if (ctx.runtime.mode !== 'minimal') throw new Error('login not implemented yet');
          const token = randomBytes(24).toString('base64url');
          const session = { ...anonymous(), user: body?.user ?? 'anonymous' };
          await ctx.services.get('cache').set(`session:${token}`, session, { ttl: SESSION_TTL });
          return { token, ...session };
        },
      },
      {
        method: 'GET',
        path: '/session',
        async handler({ headers }) {
          const auth = headers.authorization;
          return validate(auth?.startsWith('Bearer ') ? auth.slice(7) : undefined);
        },
      },
    ],
  };
}
