// @ts-check
import { timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve, extname, join, normalize } from 'node:path';
import { levelAtLeast, createServer, resolveSecret } from '@clyndata/core';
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

    async init(c) {
      ctx = c;
      const dist = resolve(ctx.runtime.configDir, ctx.config.frontendDist ?? '../frontend/dist');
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
      const created = createServer((req, res) => handle(req, res).catch((err) => {
        ctx.logger.error('request failed', { url: req.url, error: String(err) });
        if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
        else res.end();
      }), ctx.globalConfig.server?.tls, ctx.runtime.configDir);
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
   */
  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (url.pathname.startsWith('/api/')) {
      const match = router.match(req.method ?? 'GET', url.pathname.slice(4));
      if (!match) return sendJson(res, 404, { error: 'not_found' });
      const { route, params } = match;
      const started = performance.now();
      let failed = false;
      try {
        const headers = req.headers;
        let session = null;
        if (!route.public) {
          session = await ctx.services.get('session').validate(bearer(headers.authorization));
          if (!session) return sendJson(res, 401, { error: 'unauthorized' });
          if (route.level && !levelAtLeast(session.activeLevel, route.level)) {
            return sendJson(res, 403, { error: 'forbidden', requiredLevel: route.level });
          }
        }
        const body = await readBody(req);
        const result = await route.handler({ params, query: url.searchParams, body, headers, session });
        if (result && typeof result === 'object' && 'ndjson' in result) return sendNdjson(res, result.ndjson);
        return sendJson(res, 200, result);
      } catch (err) {
        // Errors with an explicit `status` are expected (400, 404, 501, ...); anything else is a 500.
        const status = /** @type {any} */ (err).status ?? 500;
        failed = status >= 500;
        if (status === 500) throw err;
        return sendJson(res, status, { error: /** @type {Error} */ (err).message });
      } finally {
        ctx.services.get('metrics').timing(`route.${route.method} ${route.path}`, performance.now() - started, failed);
      }
    }

    if (url.pathname.startsWith('/internal/v1/services/') && req.method === 'POST') {
      if (!internal.enabled) return sendJson(res, 404, { error: 'not_found' });
      if (internal.token && !tokenMatches(bearer(req.headers.authorization), internal.token)) {
        return sendJson(res, 401, { error: 'unauthorized' });
      }
      const [service, method] = url.pathname.slice('/internal/v1/services/'.length).split('/');
      if (!ctx.services.has(service)) return sendJson(res, 404, { error: 'unknown_service' });
      const api = ctx.services.get(service);
      if (typeof api[method] !== 'function') return sendJson(res, 404, { error: 'unknown_method' });
      const { args = [] } = (await readBody(req)) ?? {};
      return sendJson(res, 200, { result: await api[method](...args) });
    }

    if (frontendDir && req.method === 'GET') return serveStatic(res, frontendDir, url.pathname);
    sendJson(res, 404, { error: 'not_found' });
  }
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
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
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
