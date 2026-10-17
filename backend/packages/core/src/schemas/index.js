// @ts-check
import { readFileSync } from 'node:fs';

const load = (/** @type {string} */ name) => JSON.parse(readFileSync(new URL(`./${name}.schema.json`, import.meta.url), 'utf8'));

/** JSON schemas of clyndata documents (also served to the frontend for editors). */
export const SCHEMAS = {
  coreConfig: load('core-config'),
  item: load('item'),
  view: load('view'),
  datatype: load('datatype'),
};
