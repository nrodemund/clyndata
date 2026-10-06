// @ts-check

/**
 * In-process LRU with per-entry TTL and tags. Uses Map insertion order:
 * the first key is the least recently used one.
 */
export class LruStore {
  /** @type {Map<string, { value: any, expires: number, tags?: string[] }>} */
  #map = new Map();
  /** @type {Map<string, Set<string>>} */
  #tags = new Map();

  /** @param {number} maxEntries */
  constructor(maxEntries) {
    this.maxEntries = maxEntries;
  }

  get size() {
    return this.#map.size;
  }

  /** @param {string} key */
  get(key) {
    const entry = this.#map.get(key);
    if (!entry) return undefined;
    if (entry.expires < Date.now()) {
      this.delete(key);
      return undefined;
    }
    this.#map.delete(key);
    this.#map.set(key, entry);
    return entry.value;
  }

  /**
   * @param {string} key
   * @param {any} value
   * @param {number} ttlSeconds
   * @param {string[]} [tags]
   */
  set(key, value, ttlSeconds, tags) {
    this.delete(key);
    this.#map.set(key, { value, expires: Date.now() + ttlSeconds * 1000, tags });
    for (const tag of tags ?? []) {
      let keys = this.#tags.get(tag);
      if (!keys) this.#tags.set(tag, (keys = new Set()));
      keys.add(key);
    }
    while (this.#map.size > this.maxEntries) {
      const oldest = this.#map.keys().next().value;
      if (oldest === undefined) break;
      this.delete(oldest);
    }
  }

  /** @param {string} key */
  delete(key) {
    const entry = this.#map.get(key);
    if (!entry) return;
    this.#map.delete(key);
    for (const tag of entry.tags ?? []) this.#tags.get(tag)?.delete(key);
  }

  /** @param {string} tag */
  invalidateTag(tag) {
    for (const key of this.#tags.get(tag) ?? []) this.delete(key);
    this.#tags.delete(tag);
  }
}
