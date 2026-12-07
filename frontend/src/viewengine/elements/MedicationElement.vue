<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { ElementConfig } from '../types';
import type { ItemResult, TimePoint } from '@/items/types';
import { useItems } from '../useItems';
import { useScope } from '../scope';
import { knownIcon } from '@/icons';
import { displayTimeZone, formatDateTime, formatDuration, resolveInstant } from '@/time';
import {
  bolusText,
  buildLanes,
  fluidBoli,
  fluidInput,
  fmtAmount,
  fmtNumber,
  fmtRate,
  laneRate,
  rateParts,
  toExposures,
  volumeIn,
  type Lane,
  type Segment,
} from '../medication';

/**
 * Medication element: a Gantt chart of drug exposures. Infusions (longer than
 * options.bolusMaxSeconds, default 60) are bars whose height follows the rate,
 * labelled with dose/h, dose/kg/h (mass units, needs a weight trace) and ml/h;
 * boli are syringe symbols. On top, the combined fluid input of all infusions
 * with a known volume. Traces: a table item with drug exposures (DrugExposures)
 * and optionally a time series with the body weight (the latest value is used).
 */
const props = defineProps<{ el: ElementConfig }>();
const scope = useScope();
const { results, infos, error, loading } = useItems(() => props.el.traces);
const opts = computed(() => (props.el.options ?? {}) as { bolusMaxSeconds?: number; fluids?: string; fluidTotal?: boolean; labelWidth?: number });
const icon = computed(() => knownIcon(props.el.icon) ?? 'pills');
const title = computed(() => (props.el.title as string) || props.el.label || 'Medication');

const root = ref<HTMLElement | null>(null);
const width = ref(900);
let observer: ResizeObserver | undefined;
onMounted(() => {
  if (!root.value) return;
  width.value = root.value.clientWidth || 900;
  observer = new ResizeObserver(([e]) => (width.value = Math.round(e.contentRect.width)));
  observer.observe(root.value);
});
onUnmounted(() => observer?.disconnect());

const LABEL_W = computed(() => opts.value.labelWidth ?? (width.value < 640 ? 130 : 200));
const trackW = computed(() => Math.max(100, width.value - LABEL_W.value));
const SUB_ROW = 30; // label strip + bar
const CHAR_W = 6.1; // approx. width of a label character (11px)

const allResults = computed(() => (props.el.traces ?? []).map((t) => results.get(t.key ?? t.item)).filter((r): r is ItemResult => !!r));
const ready = computed(() => (props.el.traces ?? []).every((t) => results.has(t.key ?? t.item)));
const problems = computed(() => allResults.value.filter((r) => !r.ok).map((r) => `${infos.get(r.key)?.label ?? r.item}: ${r.error?.message}`));

const weight = computed<{ kg: number; at: number } | null>(() => {
  const r = allResults.value.find((x) => x.ok && x.datatype === 'irregular-time-series');
  const pts = (r?.data as TimePoint[] | undefined)?.filter(([, v]) => typeof v === 'number' && v > 0) ?? [];
  if (!pts.length) return null;
  const [t, v] = pts.reduce((a, b) => (Date.parse(String(b[0])) > Date.parse(String(a[0])) ? b : a));
  return { kg: v as number, at: typeof t === 'number' ? t : Date.parse(t) };
});

const lanes = computed<Lane[]>(() => {
  const r = allResults.value.find((x) => x.ok && x.datatype === 'table');
  if (!r) return [];
  return buildLanes(toExposures(r.data as { columns: string[]; rows: unknown[][] }), opts.value);
});

/** Time axis: the context's time range, or the data extent. */
const range = computed<[number, number]>(() => {
  const tr = scope?.context.value.timerange as { from?: unknown; to?: unknown } | undefined;
  const a = resolveInstant(tr?.from);
  const z = resolveInstant(tr?.to);
  if (Number.isFinite(a) && Number.isFinite(z) && z > a) return [a, z];
  const all = lanes.value.flatMap((l) => l.segments.flatMap((s) => [s.start, s.end]));
  return all.length ? [Math.min(...all), Math.max(...all) + 60e3] : [Date.now() - 86400e3, Date.now()];
});
const x = (t: number) => ((t - range.value[0]) / (range.value[1] - range.value[0])) * trackW.value;
const clampX = (t: number) => Math.min(trackW.value, Math.max(0, x(t)));
const tAt = (px: number) => range.value[0] + (px / trackW.value) * (range.value[1] - range.value[0]);

// --- axis ---------------------------------------------------------------------
const STEPS_H = [0.25, 0.5, 1, 2, 3, 6, 12, 24, 48, 168];
const ticks = computed(() => {
  void displayTimeZone.value;
  const [a, z] = range.value;
  const hours = (z - a) / 3600e3;
  const step = STEPS_H.find((s) => (trackW.value / hours) * s >= 64) ?? 168;
  const out: { x: number; label: string; day: boolean }[] = [];
  const stepMs = step * 3600e3;
  const first = Math.ceil(a / Math.min(stepMs, 3600e3)) * Math.min(stepMs, 3600e3);
  for (let t = first; t <= z && out.length < 200; t += Math.min(stepMs, 3600e3)) {
    const [date, time] = formatDateTime(t).split(' ');
    const [hh, mm] = time.split(':').map(Number);
    if (step >= 1 && (mm !== 0 || (hh % Math.min(step, 24)) !== 0)) continue;
    if (step >= 48 && Math.floor(t / 86400e3) % (step / 24) !== 0) continue;
    const day = hh === 0 && mm === 0;
    const [, mo, d] = date.split('-');
    out.push({ x: x(t), label: day || step >= 24 ? `${d}.${mo}.` : time, day });
  }
  return out;
});
const nowX = computed(() => {
  const n = Date.now();
  return n > range.value[0] && n < range.value[1] ? x(n) : null;
});

// --- lanes → drawable rows ------------------------------------------------------
const PALETTE = ['#2563eb', '#db2777', '#7c3aed', '#ea580c', '#0d9488', '#9333ea', '#ca8a04', '#dc2626', '#0891b2', '#65a30d'];
const FLUID_COLORS = ['#0ea5e9', '#38bdf8', '#0284c7', '#7dd3fc'];

interface Bar { key: string; left: number; width: number; height: number; row: number; color: string; seg: Segment; lane: Lane; openLeft: boolean; openRight: boolean }
interface Label { key: string; left: number; row: number; text: string }
interface Bolus { key: string; left: number; row: number; color: string; text: string; seg: Segment; lane: Lane }

/** Fit as many label parts as the space allows. */
function fit(parts: string[], space: number): string {
  let text = '';
  for (const p of parts) {
    const next = text ? `${text} · ${p}` : p;
    if (next.length * CHAR_W > space) break;
    text = next;
  }
  return text;
}

/**
 * Place labels left to right: a label is shown if it starts after the previous
 * one ended; changes in between stay readable through bar height and tooltip.
 */
function place<T extends { left: number; parts: string[] }>(cands: T[]): (T & { text: string })[] {
  const out: (T & { text: string })[] = [];
  let free = -Infinity;
  for (const c of cands) {
    if (c.left < free) continue;
    const text = fit(c.parts, trackW.value - c.left);
    if (!text) continue;
    out.push({ ...c, text });
    free = c.left + text.length * CHAR_W + 10;
  }
  return out;
}

/**
 * Single short infusions (e.g. 1 g in 100 ml over 15 min) read better as amount
 * and duration than as a rate; parts of a running infusion always show the rate.
 */
const SHORT_MS = 60 * 60e3;
function segmentParts(lane: Lane, s: Segment, running = false): string[] {
  if (running || s.end - s.start >= SHORT_MS) return rateParts(lane, s, weight.value?.kg ?? null);
  const e = s.exposure;
  const amount = !lane.fluid && e.dose !== null && lane.kind !== 'volume' ? fmtAmount(e.dose, lane.unit) : e.volumeMl !== null ? `${fmtNumber(e.volumeMl)} ml` : '';
  const parts = [`${amount} in ${formatDuration(s.end - s.start)}`.trim()];
  if (amount && !lane.fluid && e.volumeMl !== null && lane.kind !== 'volume') parts.push(`${fmtNumber(e.volumeMl)} ml`);
  return parts;
}

const rows = computed(() => {
  let drugIndex = 0;
  let fluidIndex = 0;
  return lanes.value.map((lane) => {
    const color = lane.fluid ? FLUID_COLORS[fluidIndex++ % FLUID_COLORS.length] : PALETTE[drugIndex++ % PALETTE.length];
    const bars: Bar[] = [];
    const boli: Bolus[] = [];
    const labels: Label[] = [];
    const [a, z] = range.value;
    for (let row = 0; row < lane.rows; row++) {
      const segs = lane.segments.filter((s) => !s.bolus && s.row === row && s.end > a && s.start < z).sort((p, q) => p.start - q.start);
      // Label where the rate changes (or after a gap); repeated rates stay unlabelled.
      const cands: { left: number; parts: string[]; key: string; row: number }[] = [];
      let prev: Segment | null = null;
      const touches = (p: Segment | undefined, q: Segment | undefined) => !!p && !!q && q.start - p.end < 60e3;
      for (const [i, s] of segs.entries()) {
        const left = clampX(s.start);
        const rate = laneRate(lane, s);
        bars.push({
          key: s.exposure.id,
          left,
          width: Math.max(2, clampX(s.end) - left),
          height: 4 + 11 * (lane.maxRate > 0 && rate !== null ? Math.min(1, rate / lane.maxRate) : 0.5),
          row,
          color,
          seg: s,
          lane,
          openLeft: s.start < a,
          openRight: s.end > z,
        });
        const contiguous = touches(prev ?? undefined, s);
        const parts = segmentParts(lane, s, contiguous || touches(s, segs[i + 1]));
        if (!contiguous || parts.join() !== segmentParts(lane, prev!, true).join()) cands.push({ left, parts, key: s.exposure.id, row });
        prev = s;
      }
      labels.push(...place(cands));
    }
    const bol = lane.segments.filter((s) => s.bolus && s.start >= a && s.start < z).sort((p, q) => p.start - q.start);
    bol.forEach((s, i) => {
      const left = x(s.start);
      const space = (bol[i + 1] ? x(bol[i + 1].start) : trackW.value) - left;
      const text = bolusText(lane, s);
      boli.push({ key: s.exposure.id, left, row: 0, color, text: text.length * CHAR_W + 4 < space ? text : '', seg: s, lane });
    });
    return { lane, color, bars, boli, labels, height: lane.rows * SUB_ROW + 6 };
  });
});

// --- combined fluid input -------------------------------------------------------
/** Totals in whole ml/h from 10 ml/h on. */
const fmtMl = (v: number) => (v >= 10 ? fmtNumber(Math.round(v)) : fmtNumber(v));
const fluid = computed(() => {
  if (opts.value.fluidTotal === false) return null;
  const segs = fluidInput(lanes.value);
  const boli = fluidBoli(lanes.value);
  if (!segs.length && !boli.length) return null;
  const [a, z] = range.value;
  const vis = segs.filter((s) => s.end > a && s.start < z);
  // Scale on rates that last at least 1 h, so short infusions (spikes) do not flatten the rest.
  const steady = vis.filter((s) => s.end - s.start >= 60 * 60e3);
  const max = Math.max(1, ...(steady.length ? steady : vis).map((s) => s.mlPerHour));
  const bars = vis.map((s) => ({
    s,
    left: clampX(s.start),
    width: Math.max(2, clampX(s.end) - clampX(s.start)),
    height: 4 + 13 * Math.min(1, s.mlPerHour / max),
    spike: s.mlPerHour > max,
  }));
  // Labels at changes of the steady rate: "90 → 110 ml/h" reads as the step. Runs of similar
  // rates (< 5 % apart, e.g. a titrated drug) are one step; short spikes only show in the tooltip.
  const runs: { start: number; end: number; rate: number; left: number }[] = [];
  for (const b of bars) {
    const run = runs.at(-1);
    const short = b.s.end - b.s.start < 60 * 60e3;
    const joins = run && b.s.start - run.end < 60e3;
    if (joins && (Math.abs(b.s.mlPerHour - run.rate) < Math.max(1, 0.05 * run.rate) || (short && b.s.mlPerHour > 1.5 * run.rate))) run.end = b.s.end;
    else runs.push({ start: b.s.start, end: b.s.end, rate: b.s.mlPerHour, left: b.left });
  }
  const cands: { key: string; left: number; parts: string[] }[] = [];
  let prev: (typeof runs)[number] | null = null;
  for (const r of runs) {
    if (r.end - r.start < 45 * 60e3 && runs.length > 1) continue;
    const now = fmtMl(r.rate);
    const step = prev && r.start - prev.end < 90 * 60e3 ? `${fmtMl(prev.rate)} → ${now} ml/h` : `${now} ml/h`;
    if (!prev || fmtMl(prev.rate) !== now) cands.push({ key: String(r.start), left: r.left, parts: [step] });
    prev = r;
  }
  const labels = place(cands);
  const markers = boli.filter((b) => b.time >= a && b.time < z).map((b) => ({ ...b, left: x(b.time) }));
  return { bars, labels, markers, total: volumeIn(lanes.value, a, Math.min(z, Date.now())) };
});

// --- interaction: tooltip, crosshair, drag to zoom ------------------------------
const hover = ref<{ x: number; y: number; lines: string[]; title: string } | null>(null);
const cross = ref<number | null>(null);
const drag = ref<{ from: number; to: number } | null>(null);

function local(e: MouseEvent) {
  const box = root.value!.getBoundingClientRect();
  return { px: e.clientX - box.left, py: e.clientY - box.top };
}
function span(s: { start: number; end: number }) {
  return `${formatDateTime(s.start)} – ${formatDateTime(s.end).slice(11)} (${formatDuration(s.end - s.start)})`;
}
function showBar(e: MouseEvent, b: Bar) {
  const { seg: s, lane } = b;
  const w = weight.value?.kg ?? null;
  const lines = [span(s)];
  if (!lane.fluid && s.dosePerHour !== null && lane.kind !== 'volume') {
    lines.push(`Dose rate: ${fmtRate(s.dosePerHour, lane.unit)}`);
    if (lane.kind === 'mass') lines.push(w ? `Per kg: ${fmtRate(s.dosePerHour, lane.unit, w)} (${fmtNumber(w)} kg)` : 'Per kg: no body weight');
  }
  if (s.mlPerHour !== null) lines.push(`Infusion rate: ${fmtNumber(s.mlPerHour)} ml/h`);
  if (s.exposure.dose !== null && lane.kind !== 'volume') lines.push(`Total: ${fmtAmount(s.exposure.dose, lane.unit)}${s.exposure.volumeMl !== null ? ` in ${fmtNumber(s.exposure.volumeMl)} ml` : ''}`);
  else if (s.exposure.volumeMl !== null) lines.push(`Total: ${fmtNumber(s.exposure.volumeMl)} ml`);
  lines.push(...meta(s, lane));
  show(e, lane.label, lines);
}
function showBolus(e: MouseEvent, b: Bolus) {
  const { seg: s, lane } = b;
  const lines = [`Bolus at ${formatDateTime(s.start)}`];
  if (s.exposure.dose !== null && lane.kind !== 'volume') lines.push(`Dose: ${fmtAmount(s.exposure.dose, lane.unit)}`);
  if (s.exposure.dose !== null && lane.kind === 'mass' && weight.value) lines.push(`Per kg: ${fmtAmount(s.exposure.dose / weight.value.kg, lane.unit)}/kg`);
  if (s.exposure.volumeMl !== null) lines.push(`Volume: ${fmtNumber(s.exposure.volumeMl)} ml`);
  lines.push(...meta(s, lane));
  show(e, lane.label, lines);
}
function meta(s: Segment, lane: Lane) {
  const out = [s.exposure.drug];
  if (s.exposure.more.length) out.push(`Ingredients: ${[s.exposure.ingredient, ...s.exposure.more].join(', ')}`);
  if (lane.route) out.push(`Route: ${lane.route}`);
  out.push(`drug_exposure_id ${s.exposure.id}`);
  return out;
}
function showFluid(e: MouseEvent, s: { start: number; end: number; mlPerHour: number; parts: { label: string; mlPerHour: number }[] }) {
  show(e, `Fluid input ${fmtMl(s.mlPerHour)} ml/h`, [span(s), ...s.parts.map((p) => `${p.label}: ${fmtNumber(p.mlPerHour)} ml/h`), `= ${fmtNumber((s.mlPerHour * (s.end - s.start)) / 3600e3)} ml in this period`]);
}
function show(e: MouseEvent, t: string, lines: string[]) {
  const { px, py } = local(e);
  hover.value = { x: px, y: py, title: t, lines };
}
function onMove(e: MouseEvent) {
  const { px, py } = local(e);
  const tx = px - LABEL_W.value;
  cross.value = tx >= 0 && tx <= trackW.value ? tx : null;
  if (drag.value) drag.value.to = Math.min(trackW.value, Math.max(0, tx));
  if (hover.value) hover.value = { ...hover.value, x: px, y: py };
}
function onDown(e: MouseEvent) {
  if (e.button !== 0) return;
  const tx = local(e).px - LABEL_W.value;
  if (tx >= 0 && tx <= trackW.value) drag.value = { from: tx, to: tx };
}
function onUp() {
  const d = drag.value;
  drag.value = null;
  if (!d || Math.abs(d.to - d.from) < 6 || !scope || (props.el.options as any)?.zoom === false) return;
  const [p, q] = [Math.min(d.from, d.to), Math.max(d.from, d.to)];
  scope.publish({ timerange: { from: new Date(tAt(p)).toISOString(), to: new Date(tAt(q)).toISOString() } });
}
function onLeave() {
  cross.value = null;
  hover.value = null;
  drag.value = null;
}
const crossLabel = computed(() => (cross.value === null ? '' : formatDateTime(tAt(cross.value))));
const tipStyle = computed(() => {
  const h = hover.value;
  if (!h) return {};
  const right = h.x > width.value - 280;
  return { top: `${h.y + 14}px`, ...(right ? { right: `${width.value - h.x + 12}px` } : { left: `${h.x + 12}px` }) };
});
</script>

<template>
  <section class="card cd-med fade-up">
    <header class="card-head">
      <span class="icon-badge"><FaIcon :icon="icon" /></span>
      <span class="title">{{ title }}</span>
      <FaIcon v-if="loading" icon="spinner" spin class="muted" />
      <span v-if="weight" class="badge" :title="`latest body weight, ${formatDateTime(weight.at)}`"><FaIcon icon="weight-scale" /> {{ fmtNumber(weight.kg) }} kg</span>
      <span v-else-if="ready" class="badge warn" title="no body weight: doses per kg are not shown"><FaIcon icon="weight-scale" /> no weight</span>
      <span v-if="fluid" class="badge" title="fluid given in the shown period (until now)"><FaIcon icon="droplet" /> Σ {{ fmtNumber(fluid.total) }} ml</span>
    </header>
    <div
      ref="root"
      class="card-body med-body"
      :style="{ '--label-w': `${LABEL_W}px` }"
      @mousemove="onMove"
      @mousedown="onDown"
      @mouseup="onUp"
      @mouseleave="onLeave"
    >
      <div v-if="!ready" class="skeleton" style="height: 180px" />
      <template v-else>
        <!-- time axis -->
        <div class="lane axis">
          <div class="lane-label" />
          <div class="track">
            <span v-for="t in ticks" :key="t.x" class="tick" :class="{ day: t.day }" :style="{ left: `${t.x}px` }">{{ t.label }}</span>
          </div>
        </div>

        <!-- combined fluid input -->
        <div v-if="fluid" class="lane fluid" :style="{ height: `${SUB_ROW + 8}px` }">
          <div class="lane-label">
            <span class="name"><FaIcon icon="droplet" class="fluid-icon" /> Fluid input</span>
            <span class="detail">all infusions with volume, ml/h</span>
          </div>
          <div class="track">
            <span v-for="l in fluid.labels" :key="l.key" class="rate" :style="{ left: `${l.left}px`, top: '2px' }">{{ l.text }}</span>
            <div
              v-for="b in fluid.bars"
              :key="b.s.start"
              class="bar fluid-bar"
              :class="{ spike: b.spike }"
              :style="{ left: `${b.left}px`, width: `${b.width}px`, height: `${b.height}px`, top: `${15 + 17 - b.height}px` }"
              @mouseenter="showFluid($event, b.s)"
              @mouseleave="hover = null"
            />
            <span
              v-for="m in fluid.markers"
              :key="`${m.time}-${m.label}`"
              class="bolus fluid-bolus"
              :style="{ left: `${m.left}px`, top: '16px' }"
              :title="`${m.label}: ${fmtNumber(m.ml)} ml bolus, ${formatDateTime(m.time)}`"
            ><FaIcon icon="droplet" /></span>
          </div>
        </div>

        <div v-if="!lanes.length" class="empty-state"><FaIcon icon="pills" size="lg" /> No drug exposures in this period.</div>

        <!-- one lane per drug (ingredient) -->
        <div v-for="r in rows" :key="r.lane.key" class="lane" :class="{ 'is-fluid': r.lane.fluid }" :style="{ height: `${r.height}px` }">
          <div class="lane-label" :title="`${r.lane.label}${r.lane.detail ? ` – ${r.lane.detail}` : ''}${r.lane.route ? ` (${r.lane.route})` : ''}`">
            <span class="name">
              <FaIcon v-if="!r.lane.continuous" icon="syringe" :style="{ color: r.color }" />
              <span v-else class="swatch" :style="{ background: r.color }" />
              {{ r.lane.label }}
            </span>
            <span class="detail">{{ [r.lane.detail, r.lane.route].filter(Boolean).join(' · ') }}</span>
          </div>
          <div class="track">
            <span v-for="l in r.labels" :key="`l${l.key}`" class="rate" :style="{ left: `${l.left}px`, top: `${l.row * SUB_ROW + 2}px` }">{{ l.text }}</span>
            <div
              v-for="b in r.bars"
              :key="b.key"
              class="bar"
              :class="{ 'open-left': b.openLeft, 'open-right': b.openRight }"
              :style="{ left: `${b.left}px`, width: `${b.width}px`, height: `${b.height}px`, top: `${b.row * SUB_ROW + 15 + 15 - b.height}px`, background: b.color }"
              @mouseenter="showBar($event, b)"
              @mouseleave="hover = null"
            />
            <span
              v-for="b in r.boli"
              :key="`b${b.key}`"
              class="bolus"
              :style="{ left: `${b.left}px`, top: '14px', color: b.color }"
              @mouseenter="showBolus($event, b)"
              @mouseleave="hover = null"
            >
              <FaIcon icon="syringe" />
              <span v-if="b.text" class="bolus-text">{{ b.text }}</span>
            </span>
          </div>
        </div>

        <!-- overlay: now, crosshair, drag selection -->
        <div class="overlay">
          <div v-if="nowX !== null" class="now" :style="{ left: `${nowX}px` }" />
          <div v-if="cross !== null" class="cross" :style="{ left: `${cross}px` }"><span>{{ crossLabel }}</span></div>
          <div v-if="drag" class="drag" :style="{ left: `${Math.min(drag.from, drag.to)}px`, width: `${Math.abs(drag.to - drag.from)}px` }" />
        </div>

        <div v-if="hover" class="tip" :style="tipStyle">
          <strong>{{ hover.title }}</strong>
          <span v-for="(l, i) in hover.lines" :key="i" :class="{ muted: i >= hover.lines.length - 3 && i > 1 }">{{ l }}</span>
        </div>
      </template>
      <p v-if="error" class="cd-error"><FaIcon icon="triangle-exclamation" /> {{ error }}</p>
      <p v-for="p in problems" :key="p" class="cd-error"><FaIcon icon="circle-exclamation" /> {{ p }}</p>
    </div>
  </section>
</template>

<style scoped>
.cd-med { min-width: 0; overflow: hidden; }
.title { flex: 1; }
.badge.warn { color: var(--cd-warn); }
.med-body { position: relative; padding: 0.5rem 0.75rem 0.75rem; user-select: none; cursor: crosshair; }
.lane { display: grid; grid-template-columns: var(--label-w) 1fr; border-bottom: 1px solid color-mix(in srgb, var(--cd-border) 70%, transparent); }
.lane:last-of-type { border-bottom: 0; }
.lane:hover:not(.axis) { background: color-mix(in srgb, var(--cd-accent) 4%, transparent); }
.lane-label { display: flex; flex-direction: column; justify-content: center; min-width: 0; padding-right: 0.6rem; line-height: 1.2; cursor: default; }
.name { font-weight: 600; font-size: 0.84rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 0.4rem; }
.detail { font-size: 0.7rem; color: var(--cd-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.swatch { width: 0.6rem; height: 0.6rem; border-radius: 3px; flex: none; }
.track { position: relative; overflow: hidden; }
.axis { height: 22px; border-bottom: 1px solid var(--cd-border); }
.tick { position: absolute; top: 3px; transform: translateX(-50%); font-size: 11px; color: var(--cd-muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.tick.day { color: var(--cd-text); font-weight: 600; }
.rate { position: absolute; font-size: 11px; line-height: 12px; white-space: nowrap; color: var(--cd-text); font-variant-numeric: tabular-nums; padding-left: 2px; pointer-events: none; }
.bar { position: absolute; border-radius: 3px; opacity: 0.88; transition: opacity 0.12s, filter 0.12s; box-shadow: inset -1px 0 0 rgba(255, 255, 255, 0.55); }
.bar:hover { opacity: 1; filter: brightness(1.1); }
.bar.open-left { border-top-left-radius: 0; border-bottom-left-radius: 0; }
.bar.open-right { border-top-right-radius: 0; border-bottom-right-radius: 0; }
.fluid { background: color-mix(in srgb, #0ea5e9 6%, transparent); border-bottom: 1px solid var(--cd-border); }
.fluid-icon { color: #0284c7; }
.fluid-bar { background: linear-gradient(180deg, #38bdf8, #0284c7); box-shadow: none; border-radius: 0; }
.fluid-bar.spike { background: linear-gradient(180deg, #0369a1, #0284c7); border-top: 2px dotted #0369a1; }
.bolus { position: absolute; transform: translateX(-50%); font-size: 13px; display: flex; align-items: center; gap: 3px; cursor: default; }
.bolus-text { position: absolute; left: 50%; top: -13px; transform: translateX(-2px); font-size: 11px; color: var(--cd-text); white-space: nowrap; pointer-events: none; }
.fluid-bolus { color: #0284c7; }
.overlay { position: absolute; top: 0.5rem; bottom: 0.75rem; left: calc(0.75rem + var(--label-w)); right: 0.75rem; pointer-events: none; }
.now { position: absolute; top: 0; bottom: 0; width: 0; border-left: 1.5px dashed color-mix(in srgb, var(--cd-danger) 70%, transparent); }
.cross { position: absolute; top: 0; bottom: 0; width: 0; border-left: 1px solid color-mix(in srgb, var(--cd-text) 35%, transparent); }
.cross span { position: absolute; top: 2px; left: 4px; font-size: 11px; background: var(--cd-surface); border: 1px solid var(--cd-border); border-radius: 5px; padding: 0 4px; white-space: nowrap; }
.drag { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--cd-accent-2) 15%, transparent); border-inline: 1px solid var(--cd-accent-2); }
.tip {
  position: absolute; z-index: 5; display: flex; flex-direction: column; gap: 1px; max-width: 300px; padding: 0.5rem 0.65rem;
  background: var(--cd-surface); border: 1px solid var(--cd-border); border-radius: var(--cd-radius-sm); box-shadow: var(--cd-shadow-lg);
  font-size: 0.78rem; pointer-events: none; font-variant-numeric: tabular-nums;
}
.tip strong { font-size: 0.85rem; margin-bottom: 2px; }
.cd-error { color: #dc2626; margin: 0.25rem 0 0; font-size: 0.85rem; }
</style>
