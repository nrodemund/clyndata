// @ts-check

/** Tiny method + path router with `:param` segments. */
export function createRouter() {
  /** @type {{ route: import('@clyndata/core').Route, parts: string[] }[]} */
  const routes = [];

  return {
    /** @param {import('@clyndata/core').Route} route */
    add(route) {
      routes.push({ route, parts: split(route.path) });
    },

    /**
     * @param {string} method
     * @param {string} path
     */
    match(method, path) {
      const parts = split(path);
      for (const { route, parts: pattern } of routes) {
        if (route.method !== method || pattern.length !== parts.length) continue;
        /** @type {Record<string, string>} */
        const params = {};
        const ok = pattern.every((seg, i) => {
          if (seg.startsWith(':')) return (params[seg.slice(1)] = decodeURIComponent(parts[i])), true;
          return seg === parts[i];
        });
        if (ok) return { route, params };
      }
      return null;
    },
  };
}

/** @param {string} p */
const split = (p) => p.split('/').filter(Boolean);
