import { inject, provide, type InjectionKey, type Ref } from 'vue';
import type { Context } from './types';

/**
 * What a view instance gives its elements: its effective context, the grant for
 * its context type, and a way to publish selections into its context.
 */
export interface ViewScope {
  viewId: string;
  context: Ref<Context>;
  contextType: string | null;
  grant: Ref<string | null>;
  /** write a selection into the enclosing view's context (master-detail) */
  publish(values: Record<string, unknown>): void;
  /** whether a key was published (selected) in this view, or exported to a parent that has it */
  selected(key: string): boolean;
  /** load drafts (config mode preview) */
  preview: boolean;
  /** incremented to reload all items of the view */
  reloadToken: Ref<number>;
}

export const SCOPE: InjectionKey<ViewScope> = Symbol('clyndata.viewScope');

export const useScope = () => inject(SCOPE, null);
export const provideScope = (scope: ViewScope) => provide(SCOPE, scope);

/** Keys of each typed parent context (mirror of the backend's context types). */
export const CONTEXT_TYPE_KEYS: Record<string, string[]> = {
  department: ['dataSource', 'departmentid'],
  patient: ['dataSource', 'patientid'],
  case: ['dataSource', 'caseid'],
  'pacs-study': ['dataSource', 'studyuid'],
  'pacs-series': ['dataSource', 'seriesuid'],
};
