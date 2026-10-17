// @ts-check
import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { resolveSecret } from './secrets.js';

/**
 * HTTP or HTTPS server depending on `tls` config:
 * { cert, key, ca?, requestClientCert? } – values are secret refs ({ file } / { env } / PEM literal).
 * With `requestClientCert` and a `ca`, clients must present a certificate signed by that CA (mTLS).
 * @param {import('node:http').RequestListener} handler
 * @param {Record<string, any> | null | undefined} tls
 * @param {string} configDir
 */
export function createServer(handler, tls, configDir) {
  if (!tls) return { server: createHttp(handler), protocol: 'http' };
  const read = (/** @type {any} */ v) => (v ? resolveSecret(v, { configDir }) : undefined);
  const server = createHttps(
    {
      cert: read(tls.cert),
      key: read(tls.key),
      ca: read(tls.ca),
      requestCert: Boolean(tls.requestClientCert),
      rejectUnauthorized: Boolean(tls.requestClientCert),
      minVersion: 'TLSv1.2',
    },
    handler,
  );
  return { server, protocol: 'https' };
}
