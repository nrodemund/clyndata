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
  /** view opened for a patient of this data source */
  defaultView?: string;
  /** patients / cases shown on top of the patient list */
  pinnedPatients?: { label?: string; entries: PinnedPatient[] };
}

export interface PinnedPatient {
  patientid: string | number;
  label?: string;
  description?: string;
  view?: string;
  context?: Record<string, string | number | boolean>;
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

export interface ItemListEntry {
  id: string;
  label?: string;
  category?: string;
  extends?: string;
  abstract: boolean;
  datatype?: string;
  latestVersion: number | null;
  hasDraft: boolean;
}

export interface ItemDocResponse {
  doc: Record<string, unknown> & { serverCode?: { read: { kind: string; binds: string[] } | null; write: unknown; transforms: number; trusted: boolean } };
  version: number | null;
  draft: boolean;
  hasDraft: boolean;
  latestVersion: number | null;
}

export interface ItemTestReport {
  item: string;
  version: number | null;
  passed: number;
  total: number;
  results: { name: string; ok: boolean; error?: string; data?: unknown }[];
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
  schema: (name: 'item' | 'view' | 'datatype' | 'coreConfig') => request<Record<string, unknown>>('GET', `/schemas/${name}`),

  // Item Studio (admin+, config mode)
  items: () => request<ItemListEntry[]>('GET', '/items'),
  item: (id: string, opts: { draft?: boolean } = {}) =>
    request<Record<string, unknown>>('GET', `/items/${enc(id)}${opts.draft ? '?draft=1' : ''}`),
  itemDoc: (id: string, opts: { draft?: boolean; version?: number } = {}) =>
    request<ItemDocResponse>('GET', `/items/${enc(id)}/doc${opts.version ? `?version=${opts.version}` : opts.draft ? '?draft=1' : ''}`),
  saveItemDraft: (id: string, doc: Record<string, unknown>) =>
    request<{ id: string; draft: boolean; latestVersion: number | null }>('PUT', `/items/${enc(id)}/draft`, doc),
  publishItem: (id: string) => request<{ id: string; version: number }>('POST', `/items/${enc(id)}/publish`),
  discardItemDraft: (id: string) => request<{ id: string; discarded: boolean; deleted: boolean }>('DELETE', `/items/${enc(id)}/draft`),
  itemHistory: (id: string) =>
    request<{ id: string; hasDraft: boolean; versions: { version: number; publishedAt: string; publishedBy: string }[] }>(
      'GET',
      `/items/${enc(id)}/history`,
    ),
  testItem: (id: string, opts: { draft?: boolean } = {}) =>
    request<ItemTestReport>('POST', `/items/${enc(id)}/test${opts.draft ? '?draft=1' : ''}`),
  resetCache: (domain: 'views' | 'items' | 'data' | 'all') => request('POST', '/cache/reset', { domain }),
};
