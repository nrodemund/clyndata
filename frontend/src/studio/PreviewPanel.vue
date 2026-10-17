<script setup lang="ts">
import { computed, ref, onMounted } from 'vue';
import { api, type DataSource } from '@/api/client';
import { requestGrant, queryItems } from '@/items/client';
import type { ItemResult, TimePoint } from '@/items/types';
import UPlotChart from '@/viewengine/charts/UPlotChart.vue';
import type { ChartSeries } from '@/viewengine/charts/types';
import { CONTEXT_TYPE_KEYS } from '@/viewengine/scope';
import { formatDateTime, isIsoInstant } from '@/time';

/**
 * Live preview: runs the item (draft if there is one) against a real granted
 * context. This is a normal, audited data access.
 */
const props = defineProps<{ itemId: string; contextType?: string; display?: Record<string, any>; beforeRun?: () => Promise<boolean> }>();

const dataSources = ref<DataSource[]>([]);
const keys = ref<Record<string, string>>({ dataSource: '', patientid: '1' });
const range = ref('-24h');
const result = ref<ItemResult | null>(null);
const error = ref<string | null>(null);
const running = ref(false);

onMounted(async () => {
  dataSources.value = await api.dataSources().catch(() => []);
  keys.value.dataSource ||= dataSources.value[0]?.id ?? '';
});

const keyNames = computed(() => (props.contextType ? (CONTEXT_TYPE_KEYS[props.contextType] ?? ['dataSource']) : []).filter((k) => k !== 'dataSource'));

async function run() {
  error.value = null;
  result.value = null;
  running.value = true;
  try {
    if (props.beforeRun && !(await props.beforeRun())) return;
    let grant: string | null = null;
    const context: Record<string, unknown> = { timerange: { from: range.value, to: 'now' } };
    if (props.contextType) {
      const typed = Object.fromEntries([['dataSource', keys.value.dataSource], ...keyNames.value.map((k) => [k, keys.value[k] ?? ''])]);
      grant = (await requestGrant(props.contextType, typed)).id;
      Object.assign(context, typed);
    }
    await queryItems(grant, context, [{ key: 'preview', item: props.itemId, maxPoints: 1500 }], (r) => (result.value = r), { preview: true });
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    running.value = false;
  }
}

const series = computed<ChartSeries[] | null>(() => {
  const r = result.value;
  if (!r?.ok || r.datatype !== 'irregular-time-series' || !Array.isArray(r.data)) return null;
  const d = props.display ?? {};
  return [
    {
      key: 'preview',
      label: props.itemId,
      unit: d.unit,
      color: d.color ?? '#2563eb',
      chart: d.chart === 'bar' ? 'bar' : 'line',
      dash: d.line === 'dashed',
      axis: 'left',
      points: (r.data as TimePoint[]).map(([t, v]) => [typeof t === 'number' ? t : Date.parse(t), v]),
    },
  ];
});
const table = computed(() => (result.value?.ok && result.value.datatype === 'table' ? (result.value.data as { columns: string[]; rows: unknown[][] }) : null));
const fmt = (v: unknown) => (isIsoInstant(v) ? formatDateTime(v, undefined, true) : typeof v === 'object' ? JSON.stringify(v) : String(v ?? '–'));
</script>

<template>
  <div class="preview">
    <div class="controls">
      <template v-if="contextType">
        <label>Data source
          <select v-model="keys.dataSource"><option v-for="d in dataSources" :key="d.id" :value="d.id">{{ d.label }}</option></select>
        </label>
        <label v-for="k in keyNames" :key="k">{{ k }} <input v-model="keys[k]" size="10" /></label>
      </template>
      <span v-else class="muted">Global item (no context)</span>
      <label>Range
        <select v-model="range"><option value="-6h">6 h</option><option value="-24h">24 h</option><option value="-3d">3 d</option><option value="-7d">7 d</option></select>
      </label>
      <button class="primary" :disabled="running" @click="run"><FaIcon :icon="running ? 'spinner' : 'play'" :spin="running" /> {{ running ? 'Running…' : 'Run preview' }}</button>
    </div>
    <p class="muted note">Uses the saved draft (unsaved changes are saved first). The access is granted and audited like any read.</p>
    <p v-if="error" class="error">{{ error }}</p>
    <template v-if="result">
      <p class="meta">
        <strong :class="result.ok ? 'ok' : 'error'">{{ result.ok ? 'OK' : `${result.status} ${result.error?.code}` }}</strong>
        · {{ result.ms }} ms<span v-if="result.version !== undefined"> · version {{ result.version ?? 'draft' }}</span>
        <span v-if="result.cached"> · cached</span>
        <span v-if="result.downsampled"> · downsampled {{ result.downsampled.from }}→{{ result.downsampled.to }}</span>
        <span v-if="result.ok && Array.isArray(result.data)"> · {{ (result.data as unknown[]).length }} values</span>
      </p>
      <p v-if="!result.ok" class="error">{{ result.error?.message }}</p>
      <UPlotChart v-if="series" :series="series" :options="{ height: 260, legend: true }" :width="900" />
      <table v-else-if="table">
        <thead><tr><th v-for="c in table.columns" :key="c">{{ c }}</th></tr></thead>
        <tbody><tr v-for="(r, i) in table.rows.slice(0, 200)" :key="i"><td v-for="(v, j) in r" :key="j">{{ fmt(v) }}</td></tr></tbody>
      </table>
      <pre v-else-if="result.ok" class="json">{{ JSON.stringify(result.data, null, 2).slice(0, 20000) }}</pre>
    </template>
  </div>
</template>

<style scoped>
.controls { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; }
.controls label { display: flex; gap: 0.35rem; align-items: center; }
.note { font-size: 0.8rem; }
.meta { font-size: 0.9rem; }
.ok { color: #16a34a; }
.error { color: #dc2626; white-space: pre-wrap; }
.muted { color: var(--cd-muted); }
.json { max-height: 360px; overflow: auto; background: var(--cd-bg); padding: 0.5rem; border-radius: 6px; font-size: 0.8rem; }
table { border-collapse: collapse; font-size: 0.85rem; }
th, td { text-align: left; padding: 0.2rem 0.75rem 0.2rem 0; border-bottom: 1px solid var(--cd-border); }
</style>
