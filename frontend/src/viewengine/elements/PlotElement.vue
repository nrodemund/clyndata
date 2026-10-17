<script setup lang="ts">
import { computed, ref, defineAsyncComponent, onMounted, onUnmounted } from 'vue';
import type { ElementConfig } from '../types';
import type { TimePoint } from '@/items/types';
import { useItems } from '../useItems';
import type { ChartSeries, ChartOptions } from '../charts/types';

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
const { results, infos, error } = useItems(() => props.el.traces, { maxPoints: () => Math.max(200, Math.round(width.value * 2 / 100) * 100) });

const renderer = computed(() => RENDERERS[(props.el.renderer as keyof typeof RENDERERS) ?? 'uplot'] ?? RENDERERS.uplot);
const options = computed<ChartOptions>(() => ({ title: (props.el.title as string) || undefined, ...((props.el.options as object) ?? {}) }));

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
  <section ref="root" class="cd-plot">
    <component :is="renderer" :series="series" :options="options" :width="width" />
    <p v-if="error" class="cd-error">{{ error }}</p>
    <p v-for="p in problems" :key="p" class="cd-error">{{ p }}</p>
    <p v-if="downsampled.length" class="cd-note">downsampled for display: {{ downsampled.join(', ') }}</p>
  </section>
</template>

<style scoped>
.cd-plot { background: var(--cd-surface); border: 1px solid var(--cd-border); border-radius: 8px; padding: 0.75rem; min-width: 0; }
.cd-error { color: #dc2626; margin: 0.25rem 0 0; font-size: 0.85rem; }
.cd-note { color: var(--cd-muted); margin: 0.25rem 0 0; font-size: 0.75rem; }
</style>
