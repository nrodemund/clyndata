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

  /** @param {Record<string, any>} modulesConfig the `modules` config section */
  constructor(modulesConfig = {}) {
    this.#modulesConfig = modulesConfig;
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
    if (url) return createRemoteProxy(name, url);
    throw new Error(`Service "${name}" is neither loaded locally nor configured as remote (modules.${name}.url)`);
  }

  list() {
    return [...this.#local.keys()];
  }
}

/**
 * Remote transport: HTTP/JSON RPC to `${url}/rpc/<service>/<method>`.
 * Skeleton implementation; retries, timeouts, auth and discovery come later.
 * @param {string} name
 * @param {string} baseUrl
 */
function createRemoteProxy(name, baseUrl) {
  return new Proxy(
    {},
    {
      get(_t, method) {
        if (typeof method !== 'string' || method === 'then') return undefined;
        return async (/** @type {any[]} */ ...args) => {
          const res = await fetch(`${baseUrl.replace(/\/$/, '')}/rpc/${name}/${method}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ args }),
          });
          if (!res.ok) throw new Error(`Remote ${name}.${method} failed: HTTP ${res.status}`);
          const { result } = await res.json();
          return result;
        };
      },
    },
  );
}
