// @ts-check
import { timingSafeEqual } from 'node:crypto';
import { resolveSecret, createServer } from '@clyndata/core';
import { PAGE } from './page.js';

const LOCAL_HOSTS = ['127.0.0.1', '::1', 'localhost'];

/**
 * admin-console: optional web console of the core process on its own port.
 * Independent of the frontend and its users; access by admin token from the
 * core config file. See docs/admin-console.md.
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createAdminConsole() {
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;
  /** @type {import('node:http').Server | undefined} */
  let server;
  /** @type {Record<string, any>} */
  let cfg = {};
  /** @type {string | null} */
  let token = null;

  return {
    name: 'admin-console',

    async init(c) {
      ctx = c;
      cfg = { enabled: true, host: '127.0.0.1', port: 8090, ...ctx.globalConfig.admin };
      if (!cfg.enabled) return;
      token = cfg.token ? resolveSecret(cfg.token, { configDir: ctx.runtime.configDir }) : null;
      if (!token && !LOCAL_HOSTS.includes(cfg.host)) {
        throw new Error('admin.token is required when the admin console listens on a non-local host');
      }
    },

    async start() {
      if (!cfg.enabled) return ctx.logger.info('admin console disabled');
      const created = createServer((req, res) => handle(req, res).catch((err) => {
        ctx.logger.error('admin request failed', { url: req.url, error: String(err) });
        if (!res.headersSent) send(res, 500, { error: 'internal_error' });
      }), cfg.tls, ctx.runtime.configDir);
      server = created.server;
      await new Promise((ok) => server?.listen(cfg.port, cfg.host, () => ok(undefined)));
      ctx.logger.info(`admin console on ${created.protocol}://${cfg.host}:${cfg.port}`, { auth: token ? 'token' : 'none (localhost)' });
    },

    async stop() {
      await new Promise((ok) => (server ? server.close(() => ok(undefined)) : ok(undefined)));
    },

    async health() {
      return { status: !cfg.enabled || server?.listening ? 'ok' : 'down', enabled: cfg.enabled };
    },
  };

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method !== 'GET') return send(res, 405, { error: 'method_not_allowed' });
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(PAGE);
    }
    if (!authorized(req.headers.authorization)) return send(res, 401, { error: 'unauthorized' });

    const runtime = ctx.services.get('runtime');
    switch (url.pathname) {
      case '/admin/api/stats':
        return send(res, 200, {
          info: runtime.info(),
          health: await runtime.health(),
          metrics: ctx.services.get('metrics').snapshot(),
          process: { uptimeSeconds: Math.round(process.uptime()), memory: process.memoryUsage(), node: process.version },
        });
      case '/admin/api/config':
        return send(res, 200, ctx.services.get('core').maskedConfig());
      default:
        return send(res, 404, { error: 'not_found' });
    }
  }

  /** @param {string | undefined} header */
  function authorized(header) {
    if (!token) return true;
    const given = Buffer.from(header?.startsWith('Bearer ') ? header.slice(7) : '');
    const expected = Buffer.from(token);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} data
 */
function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}
