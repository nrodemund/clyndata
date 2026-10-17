// @ts-check

/**
 * Reduce a time series to at most `maxPoints` for display, keeping its visual
 * shape (Largest-Triangle-Three-Buckets for irregular series, bucket means for
 * regular ones). Null values (gaps) are kept as gaps. Returns the input when it is
 * small enough.
 * @param {string} datatype
 * @param {any} data
 * @param {number} maxPoints
 * @returns {{ data: any, from: number, to: number } | null}  null if nothing was reduced
 */
export function downsample(datatype, data, maxPoints) {
  if (datatype === 'irregular-time-series' && Array.isArray(data) && data.length > maxPoints && maxPoints >= 3) {
    return { data: lttb(data, maxPoints), from: data.length, to: Math.min(maxPoints, data.length) };
  }
  if (datatype === 'time-series' && data?.values?.length > maxPoints && maxPoints >= 1) {
    const n = data.values.length;
    const size = Math.ceil(n / maxPoints);
    /** @type {(number|null)[]} */
    const values = [];
    for (let i = 0; i < n; i += size) {
      const chunk = data.values.slice(i, i + size).filter((/** @type {any} */ v) => v !== null);
      values.push(chunk.length ? chunk.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0) / chunk.length : null);
    }
    return { data: { ...data, intervalSeconds: data.intervalSeconds ? data.intervalSeconds * size : undefined, values }, from: n, to: values.length };
  }
  return null;
}

/**
 * Largest-Triangle-Three-Buckets on [time, value] tuples (time ISO or epoch ms).
 * Points with null values are treated as gaps: kept if they fall on a bucket
 * boundary, otherwise skipped in the area computation.
 * @param {[string | number, number | null][]} points
 * @param {number} threshold
 */
export function lttb(points, threshold) {
  const n = points.length;
  if (threshold >= n || threshold < 3) return points;
  const t = points.map((p) => (typeof p[0] === 'number' ? p[0] : Date.parse(p[0])));
  const v = points.map((p) => p[1]);
  const out = [points[0]];
  const every = (n - 2) / (threshold - 2);
  let a = 0;
  for (let i = 0; i < threshold - 2; i++) {
    // average of the next bucket
    const nextStart = Math.floor((i + 1) * every) + 1;
    const nextEnd = Math.min(Math.floor((i + 2) * every) + 1, n);
    let avgT = 0;
    let avgV = 0;
    let cnt = 0;
    for (let j = nextStart; j < nextEnd; j++) {
      if (v[j] === null) continue;
      avgT += t[j];
      avgV += /** @type {number} */ (v[j]);
      cnt++;
    }
    if (cnt) {
      avgT /= cnt;
      avgV /= cnt;
    }
    // point in this bucket with the largest triangle
    const start = Math.floor(i * every) + 1;
    const end = Math.floor((i + 1) * every) + 1;
    let best = start;
    let bestArea = -1;
    for (let j = start; j < end; j++) {
      if (v[j] === null) {
        if (bestArea < 0) best = j; // keep a gap if the bucket has nothing else
        continue;
      }
      const av = v[a] ?? /** @type {number} */ (v[j]);
      const area = Math.abs((t[a] - avgT) * (/** @type {number} */ (v[j]) - av) - (t[a] - t[j]) * (avgV - av));
      if (area > bestArea) {
        bestArea = area;
        best = j;
      }
    }
    out.push(points[best]);
    a = best;
  }
  out.push(points[n - 1]);
  return out;
}
