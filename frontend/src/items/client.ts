import { request, authHeaders, apiError } from '@/api/client';
import type { Grant, ItemInfo, ItemRequest, ItemResult } from './types';
import { runPostprocess } from './postprocess';

/**
 * F5 as admin/superadmin bypasses backend caches (docs/caching.md). The flag is
 * sent for requests in the first seconds after a reload; the backend ignores it
 * below admin level.
 */
const reloadUntil = (() => {
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  return nav?.type === 'reload' ? Date.now() + 10_000 : 0;
})();

const infoCache = new Map<string, Promise<ItemInfo>>();

/** Item metadata (display, datatype, client post-process); cached until reload. */
export function itemInfo(id: string): Promise<ItemInfo> {
  let p = infoCache.get(id);
  if (!p) {
    p = request<ItemInfo>('GET', `/items/${encodeURIComponent(id)}`);
    p.catch(() => infoCache.delete(id));
    infoCache.set(id, p);
  }
  return p;
}

const grants = new Map<string, Promise<Grant>>();

/**
 * Request a typed parent context, e.g. { type: "patient", keys: { dataSource, patientid } }.
 * Grants are reused for the same typed context (each new grant is audited) until they expire.
 */
export function requestGrant(type: string, keys: Record<string, string | number>): Promise<Grant> {
  const id = `${type}:${JSON.stringify(Object.entries(keys).sort())}`;
  const existing = grants.get(id);
  if (existing) {
    return existing.then((g) => {
      if (Date.parse(g.expiresAt) - Date.now() > 60_000) return g;
      grants.delete(id);
      return requestGrant(type, keys);
    });
  }
  const p = request<Grant>('POST', '/grants', { type, keys });
  p.catch(() => grants.delete(id));
  grants.set(id, p);
  return p;
}

/** Forget cached grants (e.g. after a 403 "grant_missing" or logout). */
export const forgetGrants = () => grants.clear();

/**
 * Query several items for one granted context. Results arrive as they are ready
 * (cached ones first) and are passed to `onResult` after client post-processing.
 */
export async function queryItems(
  grant: string | null,
  context: Record<string, unknown>,
  requests: ItemRequest[],
  onResult: (r: ItemResult) => void,
  opts: { preview?: boolean; signal?: AbortSignal } = {},
): Promise<void> {
  const res = await fetch('/api/items/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...authHeaders(),
      ...(Date.now() < reloadUntil ? { 'x-clyndata-reload': '1' } : {}),
    },
    body: JSON.stringify({ grant, context, requests, preview: opts.preview }),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) throw await apiError(res, 'items query');

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  const pending: Promise<void>[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) pending.push(deliver(JSON.parse(line) as ItemResult, onResult));
    }
    if (done) break;
  }
  await Promise.all(pending);
}

async function deliver(result: ItemResult, onResult: (r: ItemResult) => void) {
  if (result.ok) {
    const info = await itemInfo(result.item).catch(() => null);
    if (info?.postprocess?.length) {
      try {
        result = { ...result, data: await runPostprocess(info.postprocess, result.data) };
      } catch (e) {
        result = { ...result, ok: false, error: { code: 'postprocess_failed', message: `post-process failed: ${String(e)}` } };
      }
    }
  }
  onResult(result);
}
