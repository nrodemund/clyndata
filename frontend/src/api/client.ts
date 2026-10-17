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
  if (!res.ok) throw new Error(`${method} ${path} failed: HTTP ${res.status}`);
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
  resetCache: (domain: 'views' | 'items' | 'data' | 'grants' | 'all') => request('POST', '/cache/reset', { domain }),
};
