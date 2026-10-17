import type { Context } from '@/viewengine/types';

/**
 * Where a view opened "as window" is shown. The same view/context model works on
 * every host; only the adapter differs (docs/views.md#embedding-vs-windows).
 * - inapp:   floating / docked panel inside the SPA
 * - browser: real browser window (window.open), context kept in sync via BroadcastChannel
 * - desktop: native window of the desktop app (Electron), via IPC
 */
export type WindowHost = 'inapp' | 'browser' | 'desktop';

export interface OpenWindowRequest {
  view: string;
  context: Context;
  grant: string | null;
  /** keep following the opener's context */
  linked?: boolean;
  host?: WindowHost;
  title?: string;
}

export interface WindowHandle {
  id: string;
  host: WindowHost;
  /** push a new context into a linked window */
  updateContext(context: Context, grant: string | null): void;
  close(): void;
}

export interface WindowAdapter {
  host: WindowHost;
  available(): boolean;
  open(req: OpenWindowRequest): WindowHandle;
}

const adapters = new Map<WindowHost, WindowAdapter>();

export function registerWindowAdapter(adapter: WindowAdapter) {
  adapters.set(adapter.host, adapter);
}

/** Desktop app if running inside it, else the requested host, else in-app. */
export function openWindow(req: OpenWindowRequest): WindowHandle {
  const order: WindowHost[] = [req.host ?? 'inapp', 'desktop', 'inapp'];
  for (const host of order) {
    const a = adapters.get(host);
    if (a?.available()) return a.open({ ...req, host });
  }
  throw new Error('no window adapter available');
}

/** True when running inside the desktop app (Electron preload exposes `clyndataDesktop`). */
export const isDesktop = () => typeof (globalThis as { clyndataDesktop?: unknown }).clyndataDesktop !== 'undefined';
