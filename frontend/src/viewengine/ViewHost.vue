<script setup lang="ts">
import { ref, computed, watch, onUnmounted, toRaw } from 'vue';
import { api, ApiError } from '@/api/client';
import { requestGrant } from '@/items/client';
import type { Context, ElementConfig, ViewDocument } from './types';
import { applyDeclaration, deriveContext } from './context';
import { provideScope, useScope, CONTEXT_TYPE_KEYS } from './scope';

type ResolvedView = ViewDocument & { abstract?: boolean; lineage?: { id: string; version: number | null }[] };

const props = defineProps<{
  viewId: string;
  /** context overrides from the embedding element or the page */
  context?: Record<string, unknown>;
  preview?: boolean;
  /** keys this (embedded) view publishes into its parent's context instead of its own (view ref "export") */
  exports?: string[];
}>();
const emit = defineEmits<{ loaded: [doc: ViewDocument] }>();

const parent = useScope();
const view = ref<ResolvedView | null>(null);
const error = ref<string | null>(null);
const grant = ref<string | null>(null);
const selections = ref<Record<string, unknown>>({});
const reloadToken = ref(0);
let configJson = '';
let timer: ReturnType<typeof setInterval> | undefined;

async function loadView() {
  try {
    const doc = await api.view<ResolvedView>(props.viewId, { draft: props.preview });
    const json = JSON.stringify(doc);
    if (json !== configJson) {
      configJson = json;
      view.value = doc;
      emit('loaded', doc);
    }
    error.value = doc.abstract ? `View "${props.viewId}" is abstract (a template); open a view derived from it.` : null;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}

// Effective context: parent's context, then overrides (resolved against the parent), declared defaults, selections.
const declared = computed(() => {
  const base = deriveContext((parent?.context.value ?? {}) as Context, props.context);
  return applyDeclaration(base, view.value?.context ?? {});
});
const context = computed<Context>(() => ({ ...declared.value.context, ...selections.value }));
const missing = computed(() => declared.value.missing.filter((k) => context.value[k] === undefined));

// Grant for the view's context type (reused while the typed keys stay the same).
watch(
  () => {
    const type = view.value?.contextType;
    if (!type || missing.value.length) return null;
    const keys = CONTEXT_TYPE_KEYS[type];
    if (!keys) return `unknown:${type}`;
    return JSON.stringify([type, keys.map((k) => context.value[k])]);
  },
  async (id) => {
    grant.value = null;
    if (!id) return;
    const type = view.value!.contextType!;
    if (id.startsWith('unknown:')) return void (error.value = `Unknown context type "${type}"`);
    // A context adopted from a selection may carry its derived grant (e.g. a PACS study).
    if (typeof context.value.grant === 'string' && selections.value.grant === context.value.grant) {
      return void (grant.value = context.value.grant);
    }
    const keys = Object.fromEntries(CONTEXT_TYPE_KEYS[type].map((k) => [k, context.value[k] as string | number]));
    try {
      grant.value = (await requestGrant(type, keys)).id;
    } catch (e) {
      error.value = e instanceof ApiError ? `Access to this ${type} was not granted: ${e.message}` : String(e);
    }
  },
  { immediate: true },
);

provideScope({
  viewId: props.viewId,
  context,
  get contextType() {
    return view.value?.contextType ?? null;
  },
  grant,
  publish(values) {
    // Exported keys go to the embedding view (e.g. a plot zoom sets the parent's timerange).
    const up = Object.fromEntries(Object.entries(values).filter(([k]) => parent && props.exports?.includes(k)));
    const own = Object.fromEntries(Object.entries(values).filter(([k]) => !(k in up)));
    if (Object.keys(up).length) parent!.publish(up);
    if (Object.keys(own).length) selections.value = { ...selections.value, ...own };
  },
  selected(key) {
    if (key in selections.value) return true;
    return Boolean(parent && props.exports?.includes(key) && parent.selected(key));
  },
  preview: Boolean(props.preview),
  reloadToken,
});

watch(() => props.viewId, () => void loadView(), { immediate: true });
// Live configuration without push: the view polls its own configuration.
watch(
  () => view.value?.reloadSeconds,
  (seconds) => {
    clearInterval(timer);
    if (seconds) timer = setInterval(() => void loadView(), seconds * 1000);
  },
  { immediate: true },
);
onUnmounted(() => clearInterval(timer));

defineExpose({ reload: () => reloadToken.value++, context: () => toRaw(context.value), view });
const body = computed(() => view.value?.body as ElementConfig | undefined);
</script>

<template>
  <div class="cd-view" :data-view="viewId">
    <div v-if="error" class="card cd-view-error"><FaIcon icon="triangle-exclamation" /> {{ error }}</div>
    <div v-else-if="missing.length" class="card cd-view-missing"><FaIcon icon="circle-exclamation" /> Missing context: {{ missing.join(', ') }}</div>
    <template v-else-if="body && (!view?.contextType || grant)">
      <CdElement :el="body" />
    </template>
    <div v-else class="cd-view-loading" :aria-label="`Loading ${viewId}`">
      <div class="skeleton" style="height: 7rem" />
      <div class="skeleton" style="height: 20rem" />
    </div>
  </div>
</template>

<style scoped>
.cd-view { min-width: 0; }
.cd-view-error, .cd-view-missing { padding: 0.8rem 1rem; display: flex; gap: 0.5rem; align-items: center; color: var(--cd-danger); }
.cd-view-missing { color: var(--cd-muted); }
.cd-view-loading { display: grid; gap: 1rem; }
</style>
