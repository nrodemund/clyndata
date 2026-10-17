// Typed client for the clyndata gateway (/api). The frontend only knows the
// clyndata view model and items, never table names or SQL.

export type AccessLevel = 'viewer' | 'contributor' | 'editor' | 'admin' | 'superadmin';
export const ACCESS_LEVELS: AccessLevel[] = ['viewer', 'contributor', 'editor', 'admin', 'superadmin'];

export interface Session {
  user: string;
  maxLevel: AccessLevel;
  activeLevel: AccessLevel;
  configMode: boolean;
}

export interface DataSource {
  id: string;
  label: string;
  profile: string;
  kind?: string;
  managedBy: 'file' | 'store';
}

export interface PatientListItem {
  id: string | number;
  birth_year?: number;
}

export interface Page<T> {
  items: T[];
  limit: number;
  offset: number;
}

export interface Health {
  status: 'ok' | 'degraded' | 'down';
  instanceId: string;
  mode: string;
  modules: Record<string, { status: string; [k: string]: unknown }>;
}

let token: string | null = null;
export const setToken = (t: string | null) => (token = t);

/** Error with the backend's error code and request id ({ error: { code, message }, requestId }). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

export async function apiError(res: Response, what: string): Promise<ApiError> {
  try {
    const body = await res.json();
    return new ApiError(body?.error?.message ?? `${what}: HTTP ${res.status}`, res.status, body?.error?.code ?? 'error', body?.requestId);
  } catch {
    return new ApiError(`${what}: HTTP ${res.status}`, res.status, 'error', res.headers.get('x-request-id') ?? undefined);
  }
}

export const authHeaders = (): Record<string, string> => (token ? { authorization: `Bearer ${token}` } : {});

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...authHeaders(),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw await apiError(res, `${method} ${path}`);
  return res.json() as Promise<T>;
}

const enc = encodeURIComponent;

export const api = {
  health: () => request<Health>('GET', '/health'),
  /** Without credentials this only works with auth.autoLogin (minimal mode). */
  login: (user?: string, password?: string) =>
    request<Session & { token: string }>('POST', '/session', user ? { user, password } : {}),
  /** Enter config mode at `level`, or leave it with `null`. */
  setMode: (level: AccessLevel | null) => request<Session>('POST', '/session/mode', { level }),
  dataSources: () => request<DataSource[]>('GET', '/datasources'),
  patients: (dataSource: string, limit = 50, offset = 0) =>
    request<Page<PatientListItem>>('GET', `/datasources/${enc(dataSource)}/patients?limit=${limit}&offset=${offset}`),
  view: <T = unknown>(id: string, opts: { draft?: boolean; version?: number } = {}) =>
    request<T>('GET', `/views/${enc(id)}${opts.draft ? '?draft=1' : opts.version ? `?version=${opts.version}` : ''}`),
  views: () => request<{ id: string; label?: string; extends?: string; latestVersion: number | null; hasDraft: boolean }[]>('GET', '/views'),
  logout: () => request('DELETE', '/session'),
  resetCache: (domain: 'views' | 'items' | 'data' | 'all') => request('POST', '/cache/reset', { domain }),
};
