// View configuration model. See docs/views.md.

/** Relative ("-24h", "now") or absolute ISO time. */
export interface TimeRange {
  from: string;
  to: string;
}

/**
 * Context values: the data source plus well-known keys (patientid, caseid, studyuid,
 * userid, departmentid, timerange) and custom ones. A context is always relative to
 * its data source.
 */
export type Context = Record<string, unknown> & {
  dataSource?: string;
  patientid?: string | number;
  studyuid?: string;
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

/** One item loaded by an element (a plot trace, a table source, ...). */
export interface ItemBinding {
  key: string;
  item: string;
  /** values for overridable item parameters */
  params?: Record<string, Bindable>;
  /** display overrides (color, axis, line, connectTo, ...) on top of the item's display defaults */
  style?: Record<string, unknown>;
  axis?: string;
  label?: string;
}

export interface OpenAction {
  open: string;
  as: 'window' | 'replace';
  /** window host preference; the desktop app always uses native windows */
  host?: 'inapp' | 'browser' | 'desktop';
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
  /** items this element loads with the current context */
  traces?: ItemBinding[];
  /** when to load: on view load (default) or on a user action */
  load?: 'onLoad' | 'onAction';
  /**
   * context key -> path in the selected entry, e.g. { caseid: "row.case_id" }; { context: "row" } adopts a produced
   * context incl. its grant; an object maps several columns into one key, e.g. { timerange: { from: "row.start", to: "row.end" } }
   */
  publish?: Record<string, string | Record<string, string>>;
  /** tables: select a row when data arrives and nothing is selected yet */
  autoSelect?: 'first' | { column: string; value: Bindable };
  /** element switches to another context type (e.g. a DICOM viewer on a pacs-study) */
  contextType?: string;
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
  /** type of the parent context the view needs a grant for (patient, department, pacs-study, ...) */
  contextType?: string;
  context: Record<string, ContextKeySpec>;
  /** reload the view configuration every n seconds (no push; docs/caching.md) */
  reloadSeconds?: number;
  /** "view": the view navigates time itself (timenav element); the page hides its relative range buttons */
  timeNavigation?: 'page' | 'view';
  body: ElementConfig;
}

export interface StoredView {
  id: string;
  draft: ViewDocument | null;
  published: { version: number; doc: ViewDocument; publishedAt: string; publishedBy: string }[];
}
