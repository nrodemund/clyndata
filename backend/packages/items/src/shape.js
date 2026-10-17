// @ts-check

/**
 * Shape raw rows (from a SQL or other row-based executor) into an item datatype.
 * `mapping` names the columns, e.g. { t: "time", v: "value" } for time series.
 * @param {string} datatype
 * @param {Record<string, any>[]} rows
 * @param {Record<string, string>} [mapping]
 */
export function shapeRows(datatype, rows, mapping = {}) {
  const col = (/** @type {string} */ k, /** @type {string} */ dflt) => mapping[k] ?? dflt;
  switch (datatype) {
    case 'irregular-time-series':
      return rows.map((r) => [r[col('t', 'time')], r[col('v', 'value')]]);
    case 'table': {
      const columns = rows.length ? Object.keys(rows[0]) : [];
      return { columns, rows: rows.map((r) => columns.map((c) => r[c])) };
    }
    case 'context-list':
      return rows; // already shaped by the executor / transform
    case 'number':
    case 'integer':
    case 'string':
    case 'boolean':
    case 'datetime':
      return rows.length ? rows[0][col('v', 'value')] ?? null : null;
    default:
      return rows;
  }
}
