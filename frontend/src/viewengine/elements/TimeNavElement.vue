<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue';
import type { ElementConfig } from '../types';
import { useScope } from '../scope';
import { resolveValue } from '../context';
import {
  displayTimeZone,
  formatDateTime,
  formatDuration,
  fromWallTime,
  parseDuration,
  resolveInstant,
  toInputValue,
} from '@/time';

/**
 * Time navigator: shows and sets the view's timerange. With `bounds` (e.g. the
 * selected stay, "$context.timebounds") it works relative to that range: window
 * presets from the start, step back/forward, the whole range, and an overview
 * strip to drag the window. Publishes { timerange: { from, to } } (UTC ISO) into
 * the enclosing view, so every plot and table below follows.
 *
 * Options: bounds, margin (e.g. "6h": the strip and the steps reach that far beyond the
 * bounds, to see before / after a short stay), presets (["1h", "6h", "24h", "3d", "7d"]),
 * defaultWindow ("24h"; capped at the bounds), wholeLabel ("Whole stay").
 */
const props = defineProps<{ el: ElementConfig }>();
const scope = useScope();

const presets = computed(() => (Array.isArray(props.el.presets) ? (props.el.presets as string[]) : ['1h', '6h', '24h', '3d', '7d']));
const defaultWindow = computed(() => parseDuration(String(props.el.defaultWindow ?? '24h')));

/** Bounds (e.g. a stay) in epoch ms, or null. */
const stay = computed<[number, number] | null>(() => {
  const b = resolveValue(props.el.bounds, scope?.context.value ?? {}) as { from?: unknown; to?: unknown } | undefined;
  if (!b || typeof b !== 'object') return null;
  const a = resolveInstant(b.from);
  const z = resolveInstant(b.to);
  return Number.isFinite(a) && Number.isFinite(z) && z > a ? [a, z] : null;
});
const margin = computed(() => {
  const m = parseDuration(String(props.el.margin ?? '0s'));
  return Number.isFinite(m) ? m : 0;
});
/** The navigable range: the bounds plus the margin on both sides. */
const bounds = computed<[number, number] | null>(() => (stay.value ? [stay.value[0] - margin.value, stay.value[1] + margin.value] : null));

// Relative ranges ("-24h", "now") are resolved once per minute for display.
const now = ref(Date.now());
const clock = setInterval(() => (now.value = Date.now()), 60_000);
onUnmounted(() => clearInterval(clock));

const range = computed<[number, number] | null>(() => {
  const tr = scope?.context.value.timerange as { from?: unknown; to?: unknown } | undefined;
  if (!tr) return null;
  const a = resolveInstant(tr.from, now.value);
  const z = resolveInstant(tr.to, now.value);
  return Number.isFinite(a) && Number.isFinite(z) && z > a ? [a, z] : null;
});
const span = computed(() => (range.value ? range.value[1] - range.value[0] : 0));

function publish(a: number, z: number) {
  if (!scope || !(z > a)) return;
  scope.publish({ timerange: { from: new Date(a).toISOString(), to: new Date(z).toISOString() } });
}

/** Keep a window of length d inside the bounds where possible. */
function place(a: number, d: number) {
  const b = bounds.value;
  if (b) {
    if (d >= b[1] - b[0]) return publish(b[0], b[0] + Math.max(d, 60_000));
    a = Math.min(Math.max(a, b[0]), b[1] - d);
  }
  publish(a, a + d);
}

// A new bounds value (another stay selected) opens its default window.
let applied = '';
watch(
  stay,
  (b) => {
    const key = b ? b.join('-') : '';
    if (!b || key === applied) return;
    const first = applied === '';
    applied = key;
    // When the navigator (re)mounts on an already chosen window inside the bounds, keep it.
    if (first && range.value && range.value[0] >= b[0] && range.value[1] <= b[1] && scope?.selected('timerange')) return;
    const d = Number.isFinite(defaultWindow.value) ? Math.min(defaultWindow.value, b[1] - b[0]) : b[1] - b[0];
    publish(b[0], b[0] + d);
  },
  { immediate: true },
);

const setPreset = (p: string) => {
  const d = parseDuration(p);
  if (!Number.isFinite(d)) return;
  place(range.value ? range.value[0] : (bounds.value?.[0] ?? now.value - d), d);
};
const step = (dir: -1 | 1) => range.value && place(range.value[0] + dir * span.value, span.value);
const toStart = () => stay.value && place(stay.value[0], span.value || defaultWindow.value);
const toEnd = () => stay.value && place(stay.value[1] - (span.value || defaultWindow.value), span.value || defaultWindow.value);
const whole = () => stay.value && publish(stay.value[0], stay.value[1]);
function zoom(factor: number) {
  if (!range.value) return;
  const mid = (range.value[0] + range.value[1]) / 2;
  const d = Math.max(5 * 60_000, span.value * factor);
  place(mid - d / 2, d);
}

const activePreset = computed(() => presets.value.find((p) => Math.abs(parseDuration(p) - span.value) < 60_000) ?? null);
const isWhole = computed(() => Boolean(stay.value && range.value && range.value[0] === stay.value[0] && range.value[1] === stay.value[1]));
const atStart = computed(() => Boolean(stay.value && range.value && range.value[0] === stay.value[0]));
const atEnd = computed(() => Boolean(stay.value && range.value && range.value[1] === stay.value[1]));

// Inputs in the display time zone.
const fromInput = computed(() => (void displayTimeZone.value, range.value ? toInputValue(range.value[0]) : ''));
const toInput = computed(() => (void displayTimeZone.value, range.value ? toInputValue(range.value[1]) : ''));
function onInput(which: 'from' | 'to', v: string) {
  const ms = fromWallTime(v);
  if (!Number.isFinite(ms) || !range.value) return;
  if (which === 'from') publish(ms, Math.max(range.value[1], ms + 60_000));
  else publish(Math.min(range.value[0], ms - 60_000), ms);
}

/** Offset of the window relative to the stay start, e.g. "+2 h → +26 h of 3 d". */
const relative = computed(() => {
  if (!stay.value || !range.value) return '';
  const rel = (ms: number) => {
    const d = ms - stay.value![0];
    return (d < 0 ? '−' : '+') + formatDuration(Math.abs(d)).replace('–', '0 min');
  };
  return `${rel(range.value[0])} → ${rel(range.value[1])} from start of ${formatDuration(stay.value[1] - stay.value[0])} stay`;
});
/** Position of a [from, to] range on the strip, in percent. */
function pos(a: number, z: number) {
  if (!bounds.value) return { display: 'none' };
  const total = bounds.value[1] - bounds.value[0];
  const left = Math.max(0, ((a - bounds.value[0]) / total) * 100);
  const right = Math.min(100, ((z - bounds.value[0]) / total) * 100);
  return { left: `${left}%`, width: `${Math.max(0.8, right - left)}%` };
}
const stayStyle = computed(() => (stay.value && margin.value ? pos(stay.value[0], stay.value[1]) : { display: 'none' }));

// Overview strip: the window inside the bounds; click or drag to move it.
const strip = ref<HTMLElement | null>(null);
const windowStyle = computed(() => (range.value ? pos(range.value[0], range.value[1]) : { display: 'none' }));
let dragging = false;
function moveTo(ev: PointerEvent) {
  if (!strip.value || !bounds.value) return;
  const r = strip.value.getBoundingClientRect();
  const f = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
  const d = span.value || defaultWindow.value;
  place(bounds.value[0] + f * (bounds.value[1] - bounds.value[0]) - d / 2, d);
}
function down(ev: PointerEvent) {
  dragging = true;
  (ev.target as HTMLElement).setPointerCapture?.(ev.pointerId);
  moveTo(ev);
}
const move = (ev: PointerEvent) => dragging && moveTo(ev);
const up = () => (dragging = false);
</script>

<template>
  <section class="card cd-timenav fade-up" aria-label="Time range">
    <div class="row">
      <span class="icon-badge"><FaIcon icon="clock" /></span>
      <div class="summary">
        <strong v-if="range">{{ formatDateTime(range[0]) }} – {{ formatDateTime(range[1]) }}</strong>
        <strong v-else>No time range</strong>
        <span class="muted">
          {{ range ? formatDuration(span) : '' }}<template v-if="relative"> · {{ relative }}</template>
          · {{ displayTimeZone }}
        </span>
      </div>
      <div class="presets segmented" role="group" aria-label="Window length">
        <button v-for="p in presets" :key="p" :class="{ active: activePreset === p && !isWhole }" @click="setPreset(p)">{{ p }}</button>
        <button v-if="stay" :class="{ active: isWhole }" title="Whole selected range" @click="whole">{{ String(el.wholeLabel ?? 'Whole stay') }}</button>
      </div>
    </div>
    <div class="row">
      <div class="steps">
        <button v-if="stay" class="icon" title="Go to start of stay" :disabled="atStart" @click="toStart"><FaIcon icon="backward-step" /></button>
        <button class="icon" title="Previous window" :disabled="!range" @click="step(-1)"><FaIcon icon="chevron-left" /></button>
        <label class="dt">
          <span class="muted">from</span>
          <input type="datetime-local" :value="fromInput" @change="onInput('from', ($event.target as HTMLInputElement).value)" />
        </label>
        <label class="dt">
          <span class="muted">to</span>
          <input type="datetime-local" :value="toInput" @change="onInput('to', ($event.target as HTMLInputElement).value)" />
        </label>
        <button class="icon" title="Next window" :disabled="!range" @click="step(1)"><FaIcon icon="chevron-right" /></button>
        <button v-if="stay" class="icon" title="Go to end of stay" :disabled="atEnd" @click="toEnd"><FaIcon icon="forward-step" /></button>
        <button class="icon" title="Zoom in (half the window)" :disabled="!range" @click="zoom(0.5)"><FaIcon icon="magnifying-glass-plus" /></button>
        <button class="icon" title="Zoom out (double the window)" :disabled="!range" @click="zoom(2)"><FaIcon icon="magnifying-glass-minus" /></button>
      </div>
      <span class="hint muted">Tip: drag across a plot to zoom into that period.</span>
    </div>
    <div
      v-if="bounds"
      ref="strip"
      class="strip"
      title="Click or drag to move the window"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
    >
      <span class="stay" :style="stayStyle" title="selected stay" />
      <span class="edge left">{{ formatDateTime(bounds[0]) }}</span>
      <span class="window" :style="windowStyle" />
      <span class="edge right">{{ formatDateTime(bounds[1]) }}</span>
    </div>
  </section>
</template>

<style scoped>
.cd-timenav { padding: 0.75rem 1rem; display: grid; gap: 0.6rem; position: sticky; top: 0.5rem; z-index: 5; }
.row { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
.summary { display: flex; flex-direction: column; flex: 1; min-width: 14rem; }
.summary .muted { font-size: 0.82rem; }
.presets button { min-width: 2.6rem; }
.steps { display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap; }
.dt { display: flex; align-items: center; gap: 0.35rem; font-size: 0.82rem; }
.dt input { padding: 0.3rem 0.45rem; font: inherit; font-size: 0.85rem; }
.icon:disabled { opacity: 0.35; cursor: default; }
.hint { font-size: 0.78rem; margin-left: auto; }
.strip {
  position: relative; height: 1.6rem; border-radius: 8px; cursor: grab; touch-action: none; user-select: none;
  background: repeating-linear-gradient(90deg, var(--cd-surface-2) 0 calc(100% / 24 - 1px), var(--cd-border) calc(100% / 24 - 1px) calc(100% / 24));
  border: 1px solid var(--cd-border);
}
.strip:active { cursor: grabbing; }
.window {
  position: absolute; top: -1px; bottom: -1px; border-radius: 8px;
  background: color-mix(in srgb, var(--cd-accent) 28%, transparent); border: 2px solid var(--cd-accent);
  transition: left 0.15s var(--cd-ease), width 0.15s var(--cd-ease);
}
.stay { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--cd-accent-2) 14%, transparent); border-left: 1px dashed var(--cd-accent-2); border-right: 1px dashed var(--cd-accent-2); pointer-events: none; }
.edge { position: absolute; top: 50%; transform: translateY(-50%); font-size: 0.7rem; color: var(--cd-muted); pointer-events: none; }
.edge.left { left: 0.4rem; }
.edge.right { right: 0.4rem; }
@media (max-width: 640px) { .hint { display: none; } }
</style>
