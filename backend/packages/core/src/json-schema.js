// @ts-check

/**
 * Minimal JSON Schema validator (no dependency) for clyndata's own schemas.
 * Supported keywords: type, enum, const, properties, required, additionalProperties
 * (boolean or schema), items, minItems, maxItems, minLength, maxLength, pattern,
 * minimum, maximum, anyOf, oneOf, $ref ("#/$defs/name"), $defs. Annotations
 * (description, title, examples, default) are ignored. The schemas stay valid
 * standard JSON Schema, so editors (Monaco) can use them too.
 *
 * @param {any} schema
 * @param {unknown} value
 * @returns {{ path: string, message: string }[]}
 */
export function validate(schema, value) {
  /** @type {{ path: string, message: string }[]} */
  const errors = [];
  check(schema, value, '', schema, errors);
  return errors;
}

/**
 * @param {any} schema
 * @param {any} value
 * @param {string} path
 * @param {any} root
 * @param {{ path: string, message: string }[]} errors
 */
function check(schema, value, path, root, errors) {
  if (schema === true || schema === undefined) return;
  if (schema === false) return void errors.push({ path, message: 'is not allowed' });
  if (schema.$ref) {
    const name = /^#\/\$defs\/(.+)$/.exec(schema.$ref)?.[1];
    if (!name || !root.$defs?.[name]) throw new Error(`unsupported $ref ${schema.$ref}`);
    return check(root.$defs[name], value, path, root, errors);
  }
  const at = path || '(root)';
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((/** @type {string} */ t) => typeOk(t, value))) {
      return void errors.push({ path: at, message: `must be ${types.join(' or ')}` });
    }
  }
  if (schema.enum && !schema.enum.some((/** @type {any} */ e) => e === value)) {
    errors.push({ path: at, message: `must be one of ${schema.enum.map((/** @type {any} */ e) => JSON.stringify(e)).join(', ')}` });
  }
  if ('const' in schema && schema.const !== value) errors.push({ path: at, message: `must be ${JSON.stringify(schema.const)}` });

  if (schema.anyOf || schema.oneOf) {
    const options = schema.anyOf ?? schema.oneOf;
    const matching = options.filter((/** @type {any} */ s) => {
      /** @type {any[]} */
      const sub = [];
      check(s, value, path, root, sub);
      return sub.length === 0;
    }).length;
    if (matching === 0 || (schema.oneOf && matching > 1)) {
      errors.push({ path: at, message: matching ? 'matches more than one allowed form' : 'does not match any allowed form' });
    }
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push({ path: at, message: `must have at least ${schema.minLength} characters` });
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push({ path: at, message: `must have at most ${schema.maxLength} characters` });
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) errors.push({ path: at, message: `must match ${schema.pattern}` });
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push({ path: at, message: `must be >= ${schema.minimum}` });
    if (schema.maximum !== undefined && value > schema.maximum) errors.push({ path: at, message: `must be <= ${schema.maximum}` });
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push({ path: at, message: `must have at least ${schema.minItems} entries` });
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push({ path: at, message: `must have at most ${schema.maxItems} entries` });
    if (schema.items) value.forEach((v, i) => check(schema.items, v, `${path}[${i}]`, root, errors));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) errors.push({ path: at, message: `is missing required "${key}"` });
    }
    for (const [key, v] of Object.entries(value)) {
      const sub = path ? `${path}.${key}` : key;
      if (schema.properties && key in schema.properties) check(schema.properties[key], v, sub, root, errors);
      else if (schema.additionalProperties === false) errors.push({ path: sub, message: 'is not a known setting (typo?)' });
      else if (typeof schema.additionalProperties === 'object') check(schema.additionalProperties, v, sub, root, errors);
    }
  }
}

/** @param {string} t @param {unknown} v */
function typeOk(t, v) {
  switch (t) {
    case 'object':
      return typeof v === 'object' && v !== null && !Array.isArray(v);
    case 'array':
      return Array.isArray(v);
    case 'integer':
      return Number.isInteger(v);
    case 'number':
      return typeof v === 'number' && Number.isFinite(v);
    case 'null':
      return v === null;
    default:
      return typeof v === t;
  }
}

/**
 * Throw a 400 error listing all problems, if any.
 * @param {any} schema
 * @param {unknown} value
 * @param {string} what  e.g. 'item "RR_Art_Syst"'
 */
export function assertValid(schema, value, what) {
  const errors = validate(schema, value);
  if (errors.length) {
    const list = errors.slice(0, 20).map((e) => `${e.path}: ${e.message}`);
    throw Object.assign(new Error(`Invalid ${what}:\n  ${list.join('\n  ')}`), { status: 400, code: 'invalid_config', details: errors });
  }
}
