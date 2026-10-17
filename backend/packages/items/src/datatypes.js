// @ts-check

/**
 * Built-in item datatypes. Values travel as JSON. Custom datatypes
 * (config store namespace "datatypes") extend one of these and add a JSON schema.
 * See docs/items.md.
 */
export const DATATYPES = {
  number: 'a finite number',
  integer: 'an integer',
  string: 'a string',
  boolean: 'true / false',
  datetime: 'ISO 8601 string',
  json: 'any JSON value',
  'time-series': '{ start, end, intervalSeconds?, values: (number|null)[] }  (regular sampling)',
  'irregular-time-series': '[[time, value], ...]  (list of tuples, time ISO string or epoch ms)',
  table: '{ columns: string[], rows: any[][] }',
  'binary-ref': '{ mime, ref }  (reference to binary content, e.g. a DICOM instance; fetched separately)',
  'context-list': '[{ type, dataSource, keys }]  (contexts produced by the item, e.g. PACS studies)',
};

/**
 * Validate a value against a built-in datatype. Returns null if valid, else an error message.
 * @param {string} datatype
 * @param {unknown} v
 */
export function validateValue(datatype, v) {
  const isTime = (/** @type {unknown} */ t) => (typeof t === 'string' && !Number.isNaN(Date.parse(t))) || Number.isFinite(t);
  const isNum = (/** @type {unknown} */ x) => x === null || Number.isFinite(x);
  switch (datatype) {
    case 'number':
      return Number.isFinite(v) ? null : 'expected a finite number';
    case 'integer':
      return Number.isInteger(v) ? null : 'expected an integer';
    case 'string':
      return typeof v === 'string' ? null : 'expected a string';
    case 'boolean':
      return typeof v === 'boolean' ? null : 'expected a boolean';
    case 'datetime':
      return isTime(v) && typeof v === 'string' ? null : 'expected an ISO datetime string';
    case 'json':
      return null;
    case 'time-series': {
      const ts = /** @type {any} */ (v);
      if (!ts || !isTime(ts.start) || !isTime(ts.end) || !Array.isArray(ts.values)) return 'expected { start, end, values[] }';
      return ts.values.every(isNum) ? null : 'time-series values must be numbers or null';
    }
    case 'irregular-time-series':
      if (!Array.isArray(v)) return 'expected an array of [time, value] tuples';
      return v.every((p) => Array.isArray(p) && p.length >= 2 && isTime(p[0])) ? null : 'every entry must be [time, value]';
    case 'table': {
      const t = /** @type {any} */ (v);
      return t && Array.isArray(t.columns) && Array.isArray(t.rows) && t.rows.every(Array.isArray) ? null : 'expected { columns[], rows[][] }';
    }
    case 'binary-ref': {
      const b = /** @type {any} */ (v);
      return b && typeof b.mime === 'string' && typeof b.ref === 'string' ? null : 'expected { mime, ref }';
    }
    case 'context-list':
      return Array.isArray(v) && v.every((c) => c && typeof c.type === 'string' && typeof c.keys === 'object')
        ? null
        : 'expected [{ type, keys }]';
    default:
      return `unknown datatype "${datatype}"`;
  }
}
