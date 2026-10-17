// @ts-check

/**
 * Typed contexts ("parent contexts") that can be granted. Rules per type are
 * code on purpose: some of them follow from law and must not be configurable
 * away. See docs/access-control.md.
 *
 * - keys:       identify the context; a request may never change them (no expansion)
 * - narrowing:  extra keys a request may add to narrow the context (e.g. a time range)
 * - derives:    context types that items may produce from a grant of this type
 *               (e.g. a patient grant → the patient's PACS studies)
 *
 * @type {Record<string, { keys: string[], narrowing: string[], derives: string[] }>}
 */
export const CONTEXT_TYPES = {
  department: { keys: ['dataSource', 'departmentid'], narrowing: ['timerange'], derives: ['patient'] },
  patient: { keys: ['dataSource', 'patientid'], narrowing: ['timerange'], derives: ['case', 'pacs-study'] },
  case: { keys: ['dataSource', 'caseid'], narrowing: ['timerange'], derives: ['pacs-study'] },
  'pacs-study': { keys: ['dataSource', 'studyuid'], narrowing: [], derives: ['pacs-series'] },
  'pacs-series': { keys: ['dataSource', 'seriesuid'], narrowing: [], derives: [] },
};

/**
 * Check that `request` only narrows `grant`. Returns the effective context:
 * granted keys plus allowed narrowing keys. Everything else is dropped, so an
 * item can never bind a value that was not granted.
 * @param {{ type: string, keys: Record<string, any>, bounds?: { timerange?: { from: string, to: string } } }} grant
 * @param {Record<string, any>} request
 * @param {(t: any) => string} resolveTime
 */
export function narrow(grant, request, resolveTime) {
  const type = CONTEXT_TYPES[grant.type];
  if (!type) throw Object.assign(new Error(`Unknown context type "${grant.type}"`), { status: 400 });
  /** @type {Record<string, any>} */
  const out = { ...grant.keys };
  for (const key of type.keys) {
    if (request[key] !== undefined && String(request[key]) !== String(grant.keys[key])) {
      throw Object.assign(new Error(`Context key "${key}" differs from the granted context`), { status: 403, code: 'context_expansion' });
    }
  }
  for (const key of type.narrowing) {
    if (request[key] !== undefined) out[key] = request[key];
  }
  const bound = grant.bounds?.timerange;
  if (bound) {
    const req = out.timerange ?? bound;
    const [from, to, bFrom, bTo] = [req.from, req.to, bound.from, bound.to].map((t) => Date.parse(resolveTime(t)));
    if (from < bFrom || to > bTo) throw Object.assign(new Error('Time range exceeds the granted time range'), { status: 403, code: 'context_expansion' });
    out.timerange = req;
  }
  return out;
}
