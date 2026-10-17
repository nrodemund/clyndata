// @ts-check
import { httpError } from './errors.js';

/**
 * Context key types. Every context value is checked and converted once, when a
 * grant is created, so identifiers reach queries with a defined type.
 * - integer: safe integers become numbers; larger digit strings stay strings (bigint ids)
 * - string:  1..256 printable characters
 * - uid:     DICOM UID (digits and dots, max. 64)
 */
export const KEY_TYPES = ['integer', 'string', 'uid'];

/** Key types used when neither the profile nor the data source declares one. */
export const DEFAULT_KEY_TYPES = { studyuid: 'uid', seriesuid: 'uid' };

/**
 * @param {string} type
 * @param {unknown} value
 * @param {string} [name]  key name for error messages
 * @returns {number | string}
 */
export function coerceKey(type, value, name = 'value') {
  const bad = (/** @type {string} */ why) => httpError(400, 'invalid_context_key', `Context key "${name}" ${why}`);
  switch (type) {
    case 'integer': {
      if (typeof value === 'number') {
        if (!Number.isSafeInteger(value)) throw bad('must be an integer');
        return value;
      }
      if (typeof value !== 'string' || !/^-?\d{1,20}$/.test(value)) throw bad('must be an integer');
      const n = Number(value);
      return Number.isSafeInteger(n) ? n : value.replace(/^(-?)0+(?=\d)/, '$1');
    }
    case 'uid':
      if (typeof value !== 'string' || value.length > 64 || !/^\d+(\.\d+)*$/.test(value)) throw bad('must be a DICOM UID');
      return value;
    case 'string': {
      const s = typeof value === 'number' ? String(value) : value;
      if (typeof s !== 'string' || !s.length || s.length > 256 || /[\u0000-\u001f\u007f]/.test(s)) {
        throw bad('must be a non-empty string (max. 256 characters)');
      }
      return s;
    }
    default:
      throw httpError(500, 'config_error', `Unknown context key type "${type}" for "${name}"`);
  }
}
