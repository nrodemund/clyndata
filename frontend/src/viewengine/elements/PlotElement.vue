<script setup lang="ts">
import { computed, ref, defineAsyncComponent, onMounted, onUnmounted } from 'vue';
import type { ElementConfig } from '../types';
import type { TimePoint } from '@/items/types';
import { useItems } from '../useItems';
import type { ChartSeries, ChartOptions } from '../charts/types';
import { knownIcon } from '@/icons';
import { useScope } from '../scope';
import { resolveInstant } from '@/time';

/**
 * Generic plot element. The view chooses the renderer ("uplot" or "plotly");
 * both get the same normalized series. Renderers are loaded on demand.
 */
const RENDERERS = {
  uplot: defineAsyncComponent(() => import('../charts/UPlotChart.vue')),
  plotly: defineAsyncComponent(() => import('../charts/PlotlyChart.vue')),
};

const props = defineProps<{ el: ElementConfig }>();
const root = ref<HTMLElement | null>(null);
const width = ref(800);
let observer: ResizeObserver | undefined;
onMounted(() => {
  if (!root.value) return;
  width.value = root.value.clientWidth || 800;
  observer = new ResizeObserver(([e]) => (width.value = Math.round(e.contentRect.width)));
  observer.observe(root.value);
});
onUnmounted(() => observer?.disconnect());

// About two points per pixel is enough for display; the backend downsamples (LTTB).
const { results, infos, error, loading } = useItems(() => props.el.traces, { maxPoints: () => Math.max(200, Math.round(width.value * 2 / 100) * 100) });

const renderer = computed(() => RENDERERS[(props.el.renderer as keyof typeof RENDERERS) ?? 'uplot'] ?? RENDERERS.uplot);
// The title lives in the card header; renderers get the remaining options.
const title = computed(() => (props.el.title as string) || props.el.label || '');
const scope = useScope();
/** The x axis shows the context's time range (option "fitData": true shows the data extent instead). */
const xRange = computed<[number, number] | undefined>(() => {
  if ((props.el.options as any)?.fitData) return undefined;
  const tr = scope?.context.value.timerange as { from?: unknown; to?: unknown } | undefined;
  const a = resolveInstant(tr?.from);
  const z = resolveInstant(tr?.to);
  return Number.isFinite(a) && Number.isFinite(z) && z > a ? [a, z] : undefined;
});
const options = computed<ChartOptions>(() => ({ ...((props.el.options as object) ?? {}), title: undefined, xRange: xRange.value }));
/** Drag-to-zoom sets the view's time range (export "timerange" on the view reference to let it reach the parent). */
function onZoom([a, z]: [number, number]) {
  if ((props.el.options as any)?.zoom === false || !scope) return;
  scope.publish({ timerange: { from: new Date(a).toISOString(), to: new Date(z).toISOString() } });
}
const icon = computed(() => knownIcon(props.el.icon) ?? 'chart-line');
const ready = computed(() => (props.el.traces ?? []).every((t) => results.has(t.key ?? t.item)));
const height = computed(() => (options.value.height ?? 320) + 'px');

const series = computed<ChartSeries[]>(() => {
  const traces = props.el.traces ?? [];
  const keyOfItem = new Map(traces.map((t) => [t.item, t.key ?? t.item]));
  return traces.map((t) => {
    const key = t.key ?? t.item;
    const r = results.get(key);
    const display = (infos.get(key)?.display ?? {}) as Record<string, any>;
    const style = { ...display, ...(t.style ?? {}) } as Record<string, any>;
    const connect = (t.style as any)?.connectTo ?? (display.connectTo ? keyOfItem.get(display.connectTo) : undefined);
    const points: [number, number | null][] =
      r?.ok && Array.isArray(r.data) ? (r.data as TimePoint[]).map(([tt, v]) => [typeof tt === 'number' ? tt : Date.parse(tt), v]) : [];
    return {
      key,
      label: t.label ?? infos.get(key)?.label ?? t.item,
      unit: style.unit,
      color: style.color ?? '#64748b',
      chart: style.chart === 'bar' ? 'bar' : 'line',
      dash: style.line === 'dashed',
      axis: (t.axis ?? style.axis ?? 'left') === 'right' ? 'right' : 'left',
      connectTo: connect,
      normalRange: style.normalRange,
      points,
    };
  });
});

const problems = computed(() =>
  (props.el.traces ?? [])
    .map((t) => ({ t, r: results.get(t.key ?? t.item) }))
    .filter(({ r }) => r && !r.ok)
    .map(({ t, r }) => `${t.label ?? t.item}: ${r!.error?.message}`),
);
const downsampled = computed(() =>
  [...results.values()].filter((r) => r.downsampled).map((r) => `${r.item} ${r.downsampled!.from}→${r.downsampled!.to}`),
);
</script>

<template>
  <section class="card cd-plot fade-up">
    <header v-if="title" class="card-head">
      <span class="icon-badge"><FaIcon :icon="icon" /></span>
      <span class="title">{{ title }}</span>
      <FaIcon v-if="loading" icon="spinner" spin class="muted" />
      <span v-if="downsampled.length" class="badge" :title="`downsampled for display: ${downsampled.join(', ')}`"><FaIcon icon="filter" /> LTTB</span>
      <span class="badge">{{ el.renderer === 'plotly' ? 'Plotly' : 'uPlot' }}</span>
    </header>
    <div ref="root" class="card-body plot-body">
      <div v-if="!ready" class="skeleton" :style="{ height }" />
      <component :is="renderer" v-else :series="series" :options="options" :width="width" @zoom="onZoom" />
      <p v-if="error" class="cd-error"><FaIcon icon="triangle-exclamation" /> {{ error }}</p>
      <p v-for="p in problems" :key="p" class="cd-error"><FaIcon icon="circle-exclamation" /> {{ p }}</p>
    </div>
  </section>
</template>

<style scoped>
.cd-plot { min-width: 0; overflow: hidden; }
.plot-body { padding: 0.75rem; }
.title { flex: 1; }
.cd-error { color: #dc2626; margin: 0.25rem 0 0; font-size: 0.85rem; }
</style>
