import { reactive, ref, watch, onUnmounted, toRaw } from 'vue';
import { queryItems, itemInfo } from '@/items/client';
import type { ItemInfo, ItemResult } from '@/items/types';
import type { ItemBinding } from './types';
import { useScope } from './scope';
import { resolveValue } from './context';

/**
 * Load the items (traces) of an element with the scope's context and grant.
 * Results arrive one by one (streamed); reloads on context, grant or trace changes.
 */
export function useItems(traces: () => ItemBinding[] | undefined, opts: { maxPoints?: () => number | undefined } = {}) {
  const scope = useScope();
  const results = reactive(new Map<string, ItemResult>());
  const infos = reactive(new Map<string, ItemInfo>());
  const loading = ref(false);
  const error = ref<string | null>(null);
  let controller: AbortController | null = null;

  async function load() {
    const list = traces() ?? [];
    if (!scope || !list.length) return;
    controller?.abort();
    const ctrl = new AbortController();
    controller = ctrl;
    loading.value = true;
    error.value = null;
    const context = toRaw(scope.context.value);
    const maxPoints = opts.maxPoints?.();
    const requests = list.map((t) => ({
      key: t.key ?? t.item,
      item: t.item,
      params: t.params ? (resolveValue(t.params, context) as Record<string, unknown>) : undefined,
      maxPoints,
    }));
    for (const t of list) {
      itemInfo(t.item)
        .then((info) => infos.set(t.key ?? t.item, info))
        .catch(() => undefined);
    }
    try {
      await queryItems(scope.grant.value, context, requests, (r) => ctrl.signal.aborted || results.set(r.key, r), {
        preview: scope.preview,
        signal: ctrl.signal,
      });
    } catch (e) {
      if (!ctrl.signal.aborted) error.value = e instanceof Error ? e.message : String(e);
    } finally {
      if (controller === ctrl) loading.value = false;
    }
  }

  if (scope) {
    // Reload only when the request would actually differ (objects are often recreated with equal content).
    watch(
      () => JSON.stringify([scope.context.value, scope.grant.value, scope.reloadToken.value, traces() ?? []]),
      () => void load(),
      { immediate: true },
    );
  }
  onUnmounted(() => controller?.abort());
  return { results, infos, loading, error, reload: load };
}
