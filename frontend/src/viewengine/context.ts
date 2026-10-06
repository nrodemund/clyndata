import type { Context, ContextKeySpec } from './types';

/** Keys set by the system; views can read but never override them. */
export const SYSTEM_KEYS = ['userid', 'departmentid'] as const;

const REF = /^\$context\.([A-Za-z_][\w]*)$/;

/** Resolve a literal or "$context.key" reference against a context. Objects are resolved deeply. */
export function resolveValue(value: unknown, ctx: Context): unknown {
  if (typeof value === 'string') {
    const m = REF.exec(value);
    return m ? ctx[m[1]] : value;
  }
  if (Array.isArray(value)) return value.map((v) => resolveValue(v, ctx));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveValue(v, ctx)]));
  }
  return value;
}

/**
 * Context of a child: the parent's context plus the child's overrides
 * (references are resolved against the parent). System keys cannot be overridden.
 */
export function deriveContext(parent: Context, overrides?: Record<string, unknown>): Context {
  if (!overrides) return parent;
  const next: Context = { ...parent };
  for (const [key, value] of Object.entries(overrides)) {
    if ((SYSTEM_KEYS as readonly string[]).includes(key)) continue;
    next[key] = resolveValue(value, parent);
  }
  return next;
}

/** Apply a view's declared defaults; returns the keys that are required but missing. */
export function applyDeclaration(ctx: Context, spec: Record<string, ContextKeySpec>): { context: Context; missing: string[] } {
  const context: Context = { ...ctx };
  const missing: string[] = [];
  for (const [key, s] of Object.entries(spec)) {
    if (context[key] === undefined && s.default !== undefined) context[key] = s.default;
    if (context[key] === undefined && s.required) missing.push(key);
  }
  return { context, missing };
}

/** Bind data-definition parameters to the current context. */
export function bindParams(params: Record<string, unknown>, ctx: Context): Record<string, unknown> {
  return resolveValue(params, ctx) as Record<string, unknown>;
}
