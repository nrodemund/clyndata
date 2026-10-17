import type { ItemCode } from './types';

/**
 * Client-side item post-processing in a sandboxed Web Worker: no DOM, and the
 * worker removes network and storage APIs before running item code. Code is
 * authored by superadmins only (ADR-0008). Each run has a timeout; a hanging
 * worker is terminated.
 */
const WORKER_SOURCE = `
  for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel']) {
    try { Object.defineProperty(self, k, { value: undefined, configurable: false, writable: false }); } catch {}
  }
  self.onmessage = async (e) => {
    const { chain, data } = e.data;
    try {
      let value = data;
      for (const code of chain) value = await new Function('data', '"use strict";\\n' + code)(value);
      self.postMessage({ ok: true, value });
    } catch (err) {
      self.postMessage({ ok: false, error: String(err && err.message || err) });
    }
  };
`;

let workerUrl: string | null = null;

export function runPostprocess(chain: ItemCode[], data: unknown, timeoutMs = 2000): Promise<unknown> {
  workerUrl ??= URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
  const worker = new Worker(workerUrl);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error(`timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    worker.onmessage = (e: MessageEvent<{ ok: boolean; value?: unknown; error?: string }>) => {
      clearTimeout(timer);
      worker.terminate();
      if (e.data.ok) resolve(e.data.value);
      else reject(new Error(e.data.error));
    };
    worker.postMessage({ chain: chain.map((c) => c.code), data });
  });
}
