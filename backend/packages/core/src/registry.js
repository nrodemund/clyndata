// @ts-check

/**
 * Service registry. Resolves a service name to either a local module API
 * (same process) or a remote proxy (module configured with a `url`).
 */
export class ServiceRegistry {
  /** @type {Map<string, Record<string, any>>} */
  #local = new Map();
  /** @type {Record<string, any>} */
  #modulesConfig;

  /** @type {string | null} */
  #internalToken;

  /**
   * @param {Record<string, any>} modulesConfig the `modules` config section
   * @param {string | null} [internalToken] token for calls to other nodes' internal API
   */
  constructor(modulesConfig = {}, internalToken = null) {
    this.#modulesConfig = modulesConfig;
    this.#internalToken = internalToken;
  }

  /**
   * @param {string} name
   * @param {Record<string, any>} api
   */
  register(name, api) {
    this.#local.set(name, api);
  }

  /** @param {string} name */
  has(name) {
    return this.#local.has(name) || Boolean(this.#modulesConfig[name]?.url);
  }

  /**
   * @param {string} name
   * @returns {Record<string, any>}
   */
  get(name) {
    const local = this.#local.get(name);
    if (local) return local;
    const url = this.#modulesConfig[name]?.url;
    if (url) return createRemoteProxy(name, url, this.#internalToken);
    throw new Error(`Service "${name}" is neither loaded locally nor configured as remote (modules.${name}.url)`);
  }

  list() {
    return [...this.#local.keys()];
  }
}

/**
 * Remote transport: REST/JSON calls to `${url}/internal/v1/services/<service>/<method>`
 * (HTTPS + token / mTLS in production). Retries, timeouts and discovery come later.
 * @param {string} name
 * @param {string} baseUrl
 * @param {string | null} token
 */
function createRemoteProxy(name, baseUrl, token) {
  return new Proxy(
    {},
    {
      get(_t, method) {
        if (typeof method !== 'string' || method === 'then') return undefined;
        return async (/** @type {any[]} */ ...args) => {
          const res = await fetch(`${baseUrl.replace(/\/$/, '')}/internal/v1/services/${name}/${method}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
            body: JSON.stringify({ args }),
          });
          if (!res.ok) throw new Error(`Remote ${name}.${method} failed: HTTP ${res.status}`);
          const { result } = /** @type {any} */ (await res.json());
          return result;
        };
      },
    },
  );
}
