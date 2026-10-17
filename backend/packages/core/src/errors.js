// @ts-check

const CODES = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'too_large',
  422: 'unprocessable',
  500: 'internal_error',
  501: 'not_implemented',
  502: 'upstream_error',
  504: 'timeout',
};

/**
 * Error with an HTTP status and a stable machine-readable code. The gateway
 * renders it as { error: { code, message, details? }, requestId }.
 * @param {number} status
 * @param {string | null} code   defaults to a code derived from the status
 * @param {string} message
 * @param {unknown} [details]
 */
export function httpError(status, code, message, details) {
  return Object.assign(new Error(message), { status, code: code ?? CODES[/** @type {keyof CODES} */ (status)] ?? 'error', details });
}

/**
 * Normalize any thrown value into { status, code, message, details, expected }.
 * `expected` errors carry an explicit status; everything else is an internal error
 * whose message is not shown to clients.
 * @param {unknown} err
 */
export function describeError(err) {
  const e = /** @type {any} */ (err);
  const expected = typeof e?.status === 'number';
  const status = expected ? e.status : 500;
  return {
    status,
    code: e?.code && typeof e.code === 'string' && expected ? e.code : (CODES[/** @type {keyof CODES} */ (status)] ?? 'error'),
    message: expected ? String(e.message) : 'internal error',
    details: expected ? e.details : undefined,
    expected,
  };
}
