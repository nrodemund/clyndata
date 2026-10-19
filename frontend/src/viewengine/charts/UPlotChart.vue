<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from 'vue';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { displayTimeZone } from '@/time';
import { themeColors, withAlpha, type ChartOptions, type ChartSeries } from './types';

/** GenericPlotView renderer: uPlot (fast canvas, large time series). */
const props = defineProps<{ series: ChartSeries[]; options: ChartOptions; width: number }>();
/** zoom: the user dragged across the plot; [from, to] in epoch ms */
const emit = defineEmits<{ zoom: [range: [number, number]] }>();
const el = ref<HTMLElement | null>(null);
let plot: uPlot | null = null;

/**
 * Time axis labels: 24-hour clock, day.month dates (second line only when the date changes).
 * Format: [min tick spacing (s), tick label, first-line date, …] as documented by uPlot.
 */
const TIME_VALUES: uPlot.Axis.Values = [
  [3600 * 24 * 365, '{YYYY}', null, null, null, null, null, null, 1],
  [3600 * 24 * 28, '{MM}.{YYYY}', null, null, null, null, null, null, 1],
  [3600 * 24, '{DD}.{MM}.', '\n{YYYY}', null, null, null, null, null, 1],
  [3600, '{HH}:{mm}', '\n{DD}.{MM}.{YYYY}', null, '\n{DD}.{MM}.', null, null, null, 1],
  [60, '{HH}:{mm}', '\n{DD}.{MM}.{YYYY}', null, '\n{DD}.{MM}.', null, null, null, 1],
  [1, '{HH}:{mm}:{ss}', '\n{DD}.{MM}.{YYYY}', null, '\n{DD}.{MM}.', null, null, null, 1],
] as unknown as uPlot.Axis.Values;

/** uPlot needs one shared x axis: merge all timestamps, align values (null where a series has none). */
function alignedData(series: ChartSeries[]): uPlot.AlignedData {
  const xs = [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b);
  const index = new Map(xs.map((x, i) => [x, i]));
  const columns = series.map((s) => {
    const col: (number | null)[] = new Array(xs.length).fill(null);
    for (const [t, v] of s.points) col[index.get(t)!] = v;
    return col;
  });
  return [xs.map((x) => x / 1000), ...columns] as uPlot.AlignedData;
}

function build() {
  if (!el.value) return;
  plot?.destroy();
  const colors = themeColors();
  const tz = displayTimeZone.value;
  const series = props.series;
  const hasRight = series.some((s) => s.axis === 'right');
  const font = '12px "Inter Variable", system-ui, sans-serif'; // integer px: uPlot derives line height from it
  const axis = (label?: string): uPlot.Axis => ({
    stroke: colors.muted,
    grid: { stroke: colors.grid, width: 1 },
    ticks: { stroke: colors.grid },
    label,
    font,
    labelFont: `600 ${font}`,
  });
  const bars = uPlot.paths.bars?.({ size: [0.6, 40, 6] }); // [fraction of spacing, max px, min px]

  const opts: uPlot.Options = {
    width: Math.max(300, props.width - 24),
    height: props.options.height ?? 320,
    title: props.options.title,
    tzDate: (ts) => uPlot.tzDate(new Date(ts * 1e3), tz),
    legend: { show: props.options.legend !== false },
    cursor: {
      drag: { x: true, y: false, setScale: false },
      ...(props.options.sync === false ? {} : { sync: { key: props.options.sync ?? 'clyndata' } }),
    },
    scales: {
      x: props.options.xRange
        ? { time: true, range: () => [props.options.xRange![0] / 1000, props.options.xRange![1] / 1000] }
        : { time: true },
      y: {},
      ...(hasRight ? { y2: {} } : {}),
    },
    hooks: {
      // Drag to zoom: report the selected period (the view decides what to do with it).
      setSelect: [
        (u) => {
          if (u.select.width < 4) return;
          const a = u.posToVal(u.select.left, 'x');
          const z = u.posToVal(u.select.left + u.select.width, 'x');
          u.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
          if (z > a) emit('zoom', [Math.round(a * 1000), Math.round(z * 1000)]);
        },
      ],
    },
    axes: [
      { stroke: colors.muted, grid: { stroke: colors.grid, width: 1 }, ticks: { stroke: colors.grid }, font, values: TIME_VALUES, size: 52 },
      { ...axis(props.options.axes?.left?.label), scale: 'y' },
      ...(hasRight ? [{ ...axis(props.options.axes?.right?.label), scale: 'y2', side: 1 as const, grid: { show: false } }] : []),
    ],
    series: [
      {},
      ...series.map((s) => ({
        label: s.unit ? `${s.label} [${s.unit}]` : s.label,
        stroke: s.color,
        width: s.chart === 'bar' ? 0 : 1.75,
        scale: s.axis === 'right' ? 'y2' : 'y',
        spanGaps: s.chart !== 'bar',
        dash: s.dash ? [6, 4] : undefined,
        fill: s.chart === 'bar' ? withAlpha(s.color, 0.6) : undefined,
        paths: s.chart === 'bar' ? bars : undefined,
        points: { show: false },
      })),
    ],
    // connectTo: fill between two series (e.g. systolic / diastolic)
    bands: series.flatMap((s, i) => {
      const j = s.connectTo ? series.findIndex((o) => o.key === s.connectTo) : -1;
      return j >= 0 ? [{ series: [j + 1, i + 1] as [number, number], fill: withAlpha(s.color, 0.12) }] : [];
    }),
  };
  plot = new uPlot(opts, alignedData(series), el.value);
}

onMounted(build);
onUnmounted(() => plot?.destroy());
watch(() => [props.series, props.options, displayTimeZone.value], build, { deep: true });
watch(
  () => props.width,
  (w) => plot?.setSize({ width: Math.max(300, w - 24), height: props.options.height ?? 320 }),
);
</script>

<template>
  <div ref="el" class="cd-uplot" />
</template>

<style>
.cd-uplot .u-title { font-size: 1rem; font-weight: 600; color: var(--cd-text); }
.cd-uplot .u-legend { color: var(--cd-text); font-size: 0.82rem; }
.cd-uplot .u-legend .u-marker { border-radius: 3px; }
.cd-uplot .u-legend tr { transition: opacity 0.15s; }
.cd-uplot .u-legend .u-off { opacity: 0.35; }
.cd-uplot .u-select { background: rgba(100, 116, 139, 0.15); }
</style>
