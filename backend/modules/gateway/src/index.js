// @ts-check
import { timingSafeEqual, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Frontend build next to the program (independent of where the project config lives). */
const BUILTIN_FRONTEND = fileURLToPath(new URL('../../../../frontend/dist', import.meta.url));
import { levelAtLeast, createServer, resolveSecret, describeError } from '@clyndata/core';
import { createRouter } from './router.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/**
 * gateway: the HTTP endpoint of every node.
 * - /api/*            routes of all locally loaded modules
 * - /api/health       aggregated health of this instance
 * - /internal/v1/services/:svc/:method  service calls from other nodes (REST/JSON). Disabled
 *                     unless `internal.enabled`; requires the internal token and/or mTLS.
 * - everything else   frontend build (optional)
 * @type {import('@clyndata/core').ModuleFactory}
 */
export default function createGateway() {
  /** @type {import('node:http').Server | undefined} */
  let server;
  /** @type {import('@clyndata/core').ModuleContext} */
  let ctx;
  const router = createRouter();
  /** @type {string | null} */
  let frontendDir = null;
  /** @type {{ enabled: boolean, token: string | null }} */
  let internal = { enabled: false, token: null };

  return {
    name: 'gateway',
    provides: 'gateway',

    api: {
      /** Bound address (useful with port 0 in tests). */
      address: () => server?.address(),
    },

    async init(c) {
      ctx = c;
      // An explicit `frontendDist` is relative to the config dir; the default is the program's own build.
      const dist = ctx.config.frontendDist ? resolve(ctx.runtime.configDir, ctx.config.frontendDist) : BUILTIN_FRONTEND;
      if (ctx.config.serveFrontend !== false && existsSync(join(dist, 'index.html'))) frontendDir = dist;
      const icfg = ctx.globalConfig.internal ?? {};
      internal = { enabled: icfg.enabled === true, token: icfg.token ? resolveSecret(icfg.token, { configDir: ctx.runtime.configDir }) : null };
      if (internal.enabled && !internal.token && !ctx.globalConfig.server?.tls?.requestClientCert) {
        throw new Error('internal.enabled requires internal.token or mTLS (server.tls.requestClientCert)');
      }
    },

    async start() {
      const runtime = ctx.services.get('runtime');
      router.add({ method: 'GET', path: '/health', public: true, handler: () => runtime.health() });
      router.add({ method: 'GET', path: '/info', public: true, handler: () => runtime.info() });
      for (const mod of runtime.modules()) for (const route of mod.routes ?? []) router.add(route);

      const { host, port } = ctx.globalConfig.server;
      const created = createServer((req, res) => {
        // Request id: taken from a trusted upstream (reverse proxy) or generated; returned and logged.
        const incoming = req.headers['x-request-id'];
        const requestId = typeof incoming === 'string' && /^[\w.-]{1,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader('x-request-id', requestId);
        const logger = ctx.logger.child({ requestId });
        handle(req, res, requestId, logger).catch((err) => {
          logger.error('request failed', { method: req.method, url: req.url, error: String(err?.stack ?? err) });
          if (!res.headersSent) sendError(res, err, requestId);
          else res.end();
        });
      }, ctx.globalConfig.server?.tls, ctx.runtime.configDir);
      server = created.server;
      await new Promise((ok) => server?.listen(port, host, () => ok(undefined)));
      ctx.logger.info(`listening on ${created.protocol}://${host}:${port}`, {
        frontend: frontendDir ?? 'not served',
        internalApi: internal.enabled,
      });
      if (created.protocol === 'http' && !['127.0.0.1', '::1', 'localhost'].includes(host)) {
        ctx.logger.warn('serving plain HTTP on a non-local interface; configure server.tls or terminate TLS in a reverse proxy');
      }
    },

    async stop() {
      await new Promise((ok) => (server ? server.close(() => ok(undefined)) : ok(undefined)));
    },

    async health() {
      return { status: server?.listening ? 'ok' : 'down' };
    },
  };

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string} requestId
   * @param {import('@clyndata/core').ModuleContext['logger']} logger
   */
  async function handle(req, res, requestId, logger) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const fail = (/** @type {number} */ status, /** @type {string} */ code, /** @type {string} */ message, /** @type {any} */ details = undefined) =>
      sendJson(res, status, { error: { code, message, ...(details ? { details } : {}) }, requestId });

    if (url.pathname.startsWith('/api/')) {
      const match = router.match(req.method ?? 'GET', url.pathname.slice(4));
      if (!match) return fail(404, 'not_found', `no route ${req.method} ${url.pathname}`);
      const { route, params } = match;
      const started = performance.now();
      let failed = false;
      try {
        const headers = req.headers;
        let session = null;
        if (!route.public) {
          session = await ctx.services.get('session').validate(bearer(headers.authorization));
          if (!session) return fail(401, 'unauthorized', 'missing or expired session');
          if (route.level && !levelAtLeast(session.activeLevel, route.level)) {
            return fail(403, 'level_required', `requires access level "${route.level}" (config mode)`, { requiredLevel: route.level });
          }
        }
        const body = await readBody(req);
        const result = await route.handler({ params, query: url.searchParams, body, headers, session, requestId, logger });
        if (result && typeof result === 'object' && 'ndjson' in result) return sendNdjson(res, result.ndjson);
        return sendJson(res, 200, result);
      } catch (err) {
        // Errors with an explicit `status` are expected (400, 404, 501, ...); anything else is a 500.
        const e = describeError(err);
        failed = e.status >= 500;
        if (!e.expected) throw err;
        return fail(e.status, e.code, e.message, e.details);
      } finally {
        ctx.services.get('metrics').timing(`route.${route.method} ${route.path}`, performance.now() - started, failed);
      }
    }

    if (url.pathname.startsWith('/internal/v1/services/') && req.method === 'POST') {
      if (!internal.enabled) return fail(404, 'not_found', 'not found');
      if (internal.token && !tokenMatches(bearer(req.headers.authorization), internal.token)) {
        return fail(401, 'unauthorized', 'invalid internal token');
      }
      const [service, method] = url.pathname.slice('/internal/v1/services/'.length).split('/');
      if (!ctx.services.has(service)) return fail(404, 'unknown_service', `unknown service "${service}"`);
      const api = ctx.services.get(service);
      if (typeof api[method] !== 'function') return fail(404, 'unknown_method', `unknown method "${method}"`);
      const { args = [] } = (await readBody(req)) ?? {};
      return sendJson(res, 200, { result: await api[method](...args) });
    }

    if (frontendDir && req.method === 'GET') return serveStatic(res, frontendDir, url.pathname);
    if (!frontendDir && req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(NO_FRONTEND_PAGE);
    }
    fail(404, 'not_found', 'not found');
  }
}

/** Shown on "/" when no frontend build is available (development). */
const NO_FRONTEND_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>clyndata API</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:640px;margin:3rem auto;padding:0 1rem;color:#0f172a}
code{background:#f1f5f9;padding:.1rem .3rem;border-radius:4px}@media(prefers-color-scheme:dark){body{background:#0b1220;color:#e2e8f0}code{background:#1e293b}}</style>
</head><body><h1>clyndata backend is running</h1>
<p>This port serves the API (<a href="/api/health">/api/health</a>). The web frontend is not built yet:</p>
<ul><li>Development: run <code>npm run dev:frontend</code> and open <a href="http://localhost:5173">http://localhost:5173</a></li>
<li>Or build it once with <code>npm run build:frontend</code> and restart; then this port serves the frontend too.</li></ul>
</body></html>`;

/**
 * @param {import('node:http').ServerResponse} res
 * @param {unknown} err
 * @param {string} requestId
 */
function sendError(res, err, requestId) {
  const e = describeError(err);
  sendJson(res, e.status, { error: { code: e.code, message: e.message }, requestId });
}

/** @param {string | undefined} given @param {string} expected */
function tokenMatches(given, expected) {
  const a = Buffer.from(given ?? '');
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Stream an async iterable as newline-delimited JSON.
 * @param {import('node:http').ServerResponse} res
 * @param {AsyncIterable<unknown>} items
 */
async function sendNdjson(res, items) {
  res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
  for await (const item of items) res.write(JSON.stringify(item) + '\n');
  res.end();
}

/** @param {string | undefined} header */
function bearer(header) {
  return header?.startsWith('Bearer ') ? header.slice(7) : undefined;
}

/** @param {import('node:http').IncomingMessage} req */
async function readBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('request body is not valid JSON'), { status: 400, code: 'invalid_json' });
  }
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} data
 */
function sendJson(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data ?? null));
}

/**
 * Static files with SPA fallback to index.html.
 * @param {import('node:http').ServerResponse} res
 * @param {string} root
 * @param {string} pathname
 */
function serveStatic(res, root, pathname) {
  let file = normalize(join(root, decodeURIComponent(pathname)));
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
  res.writeHead(200, { 'content-type': MIME[/** @type {keyof MIME} */ (extname(file))] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}
