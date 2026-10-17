// Item model as seen by the frontend (no server code). See docs/items.md.

export type BuiltinDatatype =
  | 'number'
  | 'integer'
  | 'string'
  | 'boolean'
  | 'datetime'
  | 'json'
  | 'time-series'
  | 'irregular-time-series'
  | 'table'
  | 'binary-ref'
  | 'context-list';

/** [time (ISO or epoch ms), value] */
export type TimePoint = [string | number, number | null];

export interface TimeSeries {
  start: string | number;
  end: string | number;
  intervalSeconds?: number;
  values: (number | null)[];
}

export interface ProducedContext {
  type: string;
  dataSource?: string;
  keys: Record<string, string | number>;
  label?: string;
  /** derived grant id, set by the backend */
  grant?: string;
}

export interface ItemCode {
  lang: 'js';
  code: string;
}

/** Public item definition (GET /api/items/:id for non-superadmins). */
export interface ItemInfo {
  id: string;
  version?: number | null;
  lineage: string[];
  abstract: boolean;
  label?: string;
  description?: string;
  category?: string;
  datatype: BuiltinDatatype | string;
  contextType?: string;
  metadata?: { requiredContext?: string[]; [k: string]: unknown };
  params?: Record<string, { type?: string; value?: unknown; default?: unknown; required?: boolean; overridable?: boolean }>;
  display?: Record<string, unknown>;
  filters?: { min?: number; max?: number }[];
  /** client-side post-process chain, run in a sandboxed worker */
  postprocess?: ItemCode[];
  produces?: boolean;
}

export interface ItemRequest {
  key?: string;
  item: string;
  /** pin a published version of the item */
  version?: number;
  params?: Record<string, unknown>;
  /** upper bound for time-series points (downsampling) */
  maxPoints?: number;
}

export interface ItemResult<T = unknown> {
  key: string;
  item: string;
  ok: boolean;
  datatype?: string;
  data?: T;
  cached?: boolean;
  ms: number;
  status?: number;
  error?: { code: string; message: string };
  version?: number | null;
  downsampled?: { from: number; to: number };
}

export interface Grant {
  id: string;
  type: string;
  keys: Record<string, string | number>;
  expiresAt: string;
}
