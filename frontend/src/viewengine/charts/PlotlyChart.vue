<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from 'vue';
import { displayTimeZone, toWallTime } from '@/time';
import { themeColors, withAlpha, type ChartOptions, type ChartSeries } from './types';

/**
 * GenericPlotView renderer: Plotly (rich interaction, export). Plotly is large,
 * so it is loaded only when a view uses this renderer. Plotly has no time zone
 * support; x values are wall-clock strings in the display time zone.
 */
const props = defineProps<{ series: ChartSeries[]; options: ChartOptions; width: number }>();
const el = ref<HTMLElement | null>(null);
let Plotly: any = null;

async function render() {
  if (!el.value) return;
  Plotly ??= (await import('plotly.js-dist-min')).default;
  const colors = themeColors();
  const tz = displayTimeZone.value;
  // A series with connectTo fills down to the series drawn right before it ("tonexty").
  const ordered = [...props.series].sort((a, b) => Number(a.connectTo === b.key) - Number(b.connectTo === a.key));
  const traces = ordered.map((s) => {
    const x = s.points.map((p) => toWallTime(p[0], tz));
    const y = s.points.map((p) => p[1]);
    const name = s.unit ? `${s.label} [${s.unit}]` : s.label;
    const yaxis = s.axis === 'right' ? 'y2' : 'y';
    if (s.chart === 'bar') return { type: 'bar', x, y, name, yaxis, marker: { color: withAlpha(s.color, 0.6) } };
    return {
      type: 'scatter',
      mode: 'lines',
      x,
      y,
      name,
      yaxis,
      connectgaps: true,
      line: { color: s.color, width: 1.75, dash: s.dash ? 'dash' : 'solid' },
      ...(s.connectTo ? { fill: 'tonexty', fillcolor: withAlpha(s.color, 0.12) } : {}),
    };
  });
  const axis = (label?: string) => ({ title: { text: label ?? '' }, gridcolor: colors.grid, zerolinecolor: colors.grid, color: colors.muted });
  const layout = {
    title: props.options.title ? { text: props.options.title, font: { size: 15 } } : undefined,
    height: props.options.height ?? 320,
    width: Math.max(300, props.width - 24),
    margin: { l: 55, r: 55, t: props.options.title ? 40 : 15, b: 40 },
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: { color: colors.text, family: '"Inter Variable", system-ui, sans-serif', size: 12 },
    hoverlabel: { font: { family: '"Inter Variable", system-ui, sans-serif' } },
    showlegend: props.options.legend !== false,
    legend: { orientation: 'h', y: -0.2 },
    barmode: 'overlay',
    xaxis: { type: 'date', gridcolor: colors.grid, color: colors.muted, ...(props.options.xRange ? { range: props.options.xRange.map((ms) => toWallTime(ms)) } : {}) },
    yaxis: axis(props.options.axes?.left?.label),
    yaxis2: { ...axis(props.options.axes?.right?.label), overlaying: 'y', side: 'right', showgrid: false },
  };
  await Plotly.react(el.value, traces, layout, { displaylogo: false, responsive: false });
}

onMounted(render);
onUnmounted(() => el.value && Plotly?.purge(el.value));
watch(() => [props.series, props.options, props.width, displayTimeZone.value], render, { deep: true });
</script>

<template>
  <div ref="el" class="cd-plotly" />
</template>
