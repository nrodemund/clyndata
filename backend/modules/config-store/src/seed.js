// @ts-check
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validate, SCHEMAS } from '@clyndata/core';

const KINDS = /** @type {const} */ ({ items: SCHEMAS.item, views: SCHEMAS.view, datatypes: SCHEMAS.datatype });

/**
 * Import items, views and datatypes from a folder ("config as code").
 * Layout: <dir>/{items,views,datatypes}/<id>.json. Each file is validated and
 * published as a new version by user "seed".
 * - mode "missing":   only documents that do not exist yet
 * - mode "overwrite": also documents whose latest published content differs
 * @param {ReturnType<import('./versioned.js').createVersionedDocs>} docs
 * @param {string} dir
 * @param {'missing' | 'overwrite'} mode
 * @param {{ info: Function, warn: Function, error: Function }} logger
 */
export async function importSeed(docs, dir, mode, logger) {
  const result = { imported: /** @type {string[]} */ ([]), skipped: 0, invalid: /** @type {string[]} */ ([]) };
  if (!existsSync(dir)) return result;
  for (const [ns, schema] of Object.entries(KINDS)) {
    const sub = join(dir, ns);
    if (!existsSync(sub)) continue;
    for (const file of (await readdir(sub)).filter((f) => f.endsWith('.json')).sort()) {
      const path = join(sub, file);
      let doc;
      try {
        doc = JSON.parse(await readFile(path, 'utf8'));
      } catch (err) {
        result.invalid.push(path);
        logger.error('seed file is not valid JSON', { file: path, error: String(err) });
        continue;
      }
      const id = doc.id ?? file.replace(/\.json$/, '');
      const errors = validate(schema, { ...doc, id });
      if (errors.length) {
        result.invalid.push(path);
        logger.error('invalid seed file', { file: path, errors: errors.slice(0, 10).map((e) => `${e.path}: ${e.message}`) });
        continue;
      }
      const existing = await docs.get(ns, id);
      const { $schema: _, ...content } = { ...doc, id };
      if (existing && (mode === 'missing' || JSON.stringify(existing.doc) === JSON.stringify(content))) {
        result.skipped++;
        continue;
      }
      await docs.saveDraft(ns, id, content, 'seed');
      await docs.publish(ns, id, 'seed');
      result.imported.push(`${ns}/${id}`);
    }
  }
  if (result.imported.length) logger.info('seed imported', { dir, imported: result.imported });
  return result;
}

/**
 * Export the latest published (or draft) documents to a folder in seed layout.
 * @param {ReturnType<import('./versioned.js').createVersionedDocs>} docs
 * @param {string} dir
 * @param {{ drafts?: boolean }} [opts]
 */
export async function exportSeed(docs, dir, opts = {}) {
  const written = [];
  for (const ns of Object.keys(KINDS)) {
    for (const { id } of await docs.list(ns)) {
      const got = (opts.drafts && (await docs.get(ns, id, { draft: true }))) || (await docs.get(ns, id));
      if (!got) continue;
      await mkdir(resolve(dir, ns), { recursive: true });
      const file = resolve(dir, ns, `${id}.json`);
      await writeFile(file, JSON.stringify(got.doc, null, 2) + '\n');
      written.push(file);
    }
  }
  return written;
}
