// Typed client for the clyndata gateway (/api). The frontend only knows the
// clyndata view model, never table names or SQL.

export interface Dataset {
  id: string;
  label: string;
  profile: string;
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

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path} failed: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<Health>('GET', '/health'),
  login: (user?: string) => request<{ token: string; user: string }>('POST', '/session', { user }),
  datasets: () => request<Dataset[]>('GET', '/datasets'),
  patients: (dataset: string, limit = 50, offset = 0) =>
    request<Page<PatientListItem>>('GET', `/datasets/${encodeURIComponent(dataset)}/patients?limit=${limit}&offset=${offset}`),
  timeline: (dataset: string, patientId: string) =>
    request<{ patientId: string; tracks: unknown[] }>(
      'GET',
      `/datasets/${encodeURIComponent(dataset)}/patients/${encodeURIComponent(patientId)}/timeline`,
    ),
};
