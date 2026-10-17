// @ts-check
import { httpError } from '@clyndata/core';

/** Namespaces whose documents are versioned (draft + immutable published versions). */
export const VERSIONED = ['items', 'views', 'datatypes'];

/**
 * Versioned documents on top of the key/value config store.
 * Stored entry: { id, draft: doc | null, published: [{ version, doc, publishedAt, publishedBy }] }.
 * Readers get the latest published version unless they ask for a version or the draft.
 * @param {import('./drivers/sqlite.js').ConfigDriver} driver
 */
export function createVersionedDocs(driver) {
  /** @param {string} ns */
  const assertNs = (ns) => {
    if (!VERSIONED.includes(ns)) throw httpError(400, null, `"${ns}" is not a versioned namespace`);
  };
  /** @param {string} ns @param {string} id */
  const load = async (ns, id) => (await driver.get(ns, id)) ?? null;

  return {
    /**
     * @param {string} ns
     * @param {string} id
     * @param {{ version?: number, draft?: boolean }} [opts]
     * @returns {Promise<{ doc: any, version: number | null, draft: boolean } | null>}
     */
    async get(ns, id, opts = {}) {
      assertNs(ns);
      const entry = await load(ns, id);
      if (!entry) return null;
      if (opts.draft && entry.draft) return { doc: entry.draft, version: null, draft: true };
      const pub = opts.version
        ? entry.published.find((/** @type {any} */ p) => p.version === opts.version)
        : entry.published.at(-1);
      return pub ? { doc: pub.doc, version: pub.version, draft: false } : null;
    },

    /** @param {string} ns @param {string} id @param {any} doc @param {string} user */
    async saveDraft(ns, id, doc, user) {
      assertNs(ns);
      const entry = (await load(ns, id)) ?? { id, draft: null, published: [] };
      entry.draft = { ...doc, id };
      await driver.set(ns, id, entry, user);
      return { id, draft: true, latestVersion: entry.published.at(-1)?.version ?? null };
    },

    /** @param {string} ns @param {string} id @param {string} user */
    async publish(ns, id, user) {
      assertNs(ns);
      const entry = await load(ns, id);
      if (!entry?.draft) throw httpError(400, 'nothing_to_publish', `"${id}" has no draft`);
      const version = (entry.published.at(-1)?.version ?? 0) + 1;
      entry.published.push({ version, doc: entry.draft, publishedAt: new Date().toISOString(), publishedBy: user });
      entry.draft = null;
      await driver.set(ns, id, entry, user);
      return { id, version };
    },

    /** @param {string} ns @param {string} id @param {string} user */
    async discardDraft(ns, id, user) {
      assertNs(ns);
      const entry = await load(ns, id);
      if (!entry?.draft) return { id, discarded: false, deleted: false };
      // A document that was never published only exists as its draft: discarding deletes it.
      if (!entry.published.length) {
        await driver.del(ns, id, user);
        return { id, discarded: true, deleted: true };
      }
      entry.draft = null;
      await driver.set(ns, id, entry, user);
      return { id, discarded: true, deleted: false };
    },

    /** @param {string} ns @param {string} id */
    async history(ns, id) {
      assertNs(ns);
      const entry = await load(ns, id);
      if (!entry) throw httpError(404, null, `unknown ${ns.slice(0, -1)} "${id}"`);
      return {
        id,
        hasDraft: Boolean(entry.draft),
        versions: entry.published.map((/** @type {any} */ p) => ({ version: p.version, publishedAt: p.publishedAt, publishedBy: p.publishedBy })),
      };
    },

    /** @param {string} ns */
    async list(ns) {
      assertNs(ns);
      return (await driver.list(ns)).map(({ key, value }) => {
        const latest = value.published.at(-1);
        const doc = latest?.doc ?? value.draft ?? {};
        return {
          id: key,
          label: doc.label,
          category: doc.category,
          extends: doc.extends,
          abstract: doc.abstract === true,
          datatype: doc.datatype,
          latestVersion: latest?.version ?? null,
          hasDraft: Boolean(value.draft),
        };
      });
    },
  };
}
