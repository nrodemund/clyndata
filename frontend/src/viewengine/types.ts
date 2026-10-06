// View configuration model. See docs/views.md.

/** Relative ("-24h", "now") or absolute ISO time. */
export interface TimeRange {
  from: string;
  to: string;
}

/** Context values: well-known keys (patientid, caseid, userid, departmentid, timerange) plus custom ones. */
export type Context = Record<string, unknown> & {
  patientid?: string | number;
  caseid?: string | number;
  userid?: string;
  departmentid?: string;
  timerange?: TimeRange;
};

/** A literal value or a reference like "$context.caseid". */
export type Bindable = unknown;

export interface ContextKeySpec {
  type: 'id' | 'string' | 'number' | 'timerange' | 'boolean';
  required?: boolean;
  default?: unknown;
}

export interface DataBinding {
  /** id of a named data definition */
  def: string;
  params: Record<string, Bindable>;
}

export interface OpenAction {
  open: string;
  as: 'window' | 'replace';
  context?: Record<string, Bindable>;
  /** window keeps following the opener's context */
  linked?: boolean;
}

export interface ElementConfig {
  type: string;
  id?: string;
  label?: string;
  layout?: Record<string, unknown>;
  /** overrides for this element and its subtree */
  context?: Record<string, Bindable>;
  data?: DataBinding;
  /** context key -> path in the selected item, e.g. { caseid: "row.case_id" } */
  publish?: Record<string, string>;
  visibleIf?: Bindable;
  action?: OpenAction;
  children?: ElementConfig[];
  [option: string]: unknown;
}

/** Element of type "view": embeds another view by reference. */
export interface ViewRefConfig extends ElementConfig {
  type: 'view';
  ref: string;
  /** pin a published version; default: latest published */
  version?: number;
  /** keys a child view may publish into this view's context */
  export?: string[];
}

export interface ViewDocument {
  id: string;
  label: string;
  context: Record<string, ContextKeySpec>;
  body: ElementConfig;
}

export interface StoredView {
  id: string;
  draft: ViewDocument | null;
  published: { version: number; doc: ViewDocument; publishedAt: string; publishedBy: string }[];
}
