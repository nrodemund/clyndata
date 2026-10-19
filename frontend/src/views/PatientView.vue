<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import ViewHost from '@/viewengine/ViewHost.vue';
import type { ViewDocument } from '@/viewengine/types';
import { api, type DataSource } from '@/api/client';
import { useSessionStore } from '@/stores/session';
import { displayTimeZone } from '@/time';

const props = defineProps<{ dataSource: string; patientId: string }>();
const route = useRoute();
const session = useSessionStore();

// The data source may name its default view (dataSources.<id>.defaultView) and pinned patients.
const ds = ref<DataSource | null>(null);
const dsLoaded = ref(false);
onMounted(async () => {
  try {
    await session.ensureSession();
    ds.value = (await api.dataSources()).find((d) => d.id === props.dataSource) ?? null;
  } catch {
    /* fall back to the default view */
  } finally {
    dsLoaded.value = true;
  }
});
const pinned = computed(() => ds.value?.pinnedPatients?.entries.find((e) => String(e.patientid) === props.patientId) ?? null);

// The page only sets the root context; everything else is the configured view.
const viewId = computed(() => (route.query.view as string) || pinned.value?.view || ds.value?.defaultView || 'PatientOverview');
/** Further query parameters become context keys (e.g. ?stay=37838 preselects a stay). */
const RESERVED = new Set(['view', 'preview', 'dataSource', 'patientid', 'timerange', 'userid', 'departmentid', 'grant']);
const extra = computed(() =>
  Object.fromEntries(Object.entries(route.query).filter(([k, v]) => !RESERVED.has(k) && typeof v === 'string')) as Record<string, string>,
);
// Views with their own time navigation (timeNavigation: "view") hide the page's relative range buttons.
const viewDoc = ref<ViewDocument | null>(null);
const pageRange = computed(() => viewDoc.value?.timeNavigation !== 'view');
const RANGES = [
  { label: '6 h', from: '-6h' },
  { label: '24 h', from: '-24h' },
  { label: '3 d', from: '-3d' },
  { label: '7 d', from: '-7d' },
];
const range = ref('-24h');
const preview = computed(() => session.configMode && route.query.preview === '1');
const context = computed(() => ({
  ...extra.value,
  dataSource: props.dataSource,
  patientid: props.patientId,
  timerange: { from: range.value, to: 'now' },
}));
const host = ref<InstanceType<typeof ViewHost> | null>(null);
const spinning = ref(false);
function reload() {
  host.value?.reload();
  spinning.value = false;
  requestAnimationFrame(() => (spinning.value = true));
  setTimeout(() => (spinning.value = false), 700);
}
</script>

<template>
  <section class="patient">
    <header class="bar card">
      <RouterLink to="/" class="back" title="Back to patients"><FaIcon icon="chevron-right" flip="horizontal" /></RouterLink>
      <span class="avatar"><FaIcon icon="user" /></span>
      <div class="titles">
        <h1>{{ pinned?.label ?? `Patient ${patientId}` }}<span v-if="pinned?.label" class="pid muted"> · patient {{ patientId }}</span></h1>
        <div class="chips">
          <span class="badge accent"><FaIcon icon="database" /> {{ dataSource }}</span>
          <span class="badge"><FaIcon icon="clock" /> {{ displayTimeZone }}</span>
          <span v-if="preview" class="badge warn"><FaIcon icon="flask" /> preview (drafts)</span>
        </div>
      </div>
      <div v-if="pageRange" class="segmented" role="group" aria-label="Time range">
        <button v-for="r in RANGES" :key="r.from" :class="{ active: range === r.from }" @click="range = r.from">{{ r.label }}</button>
      </div>
      <button class="icon" :class="{ spinning }" title="Reload data" @click="reload"><FaIcon icon="rotate-right" /></button>
    </header>
    <ViewHost
      v-if="dsLoaded"
      ref="host"
      :key="`${viewId}:${preview}`"
      :view-id="viewId"
      :context="context"
      :preview="preview"
      @loaded="viewDoc = $event"
    />
  </section>
</template>

<style scoped>
.bar { display: flex; align-items: center; gap: 0.9rem; flex-wrap: wrap; padding: 0.8rem 1rem; margin-bottom: 1.1rem; }
.back { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 9px; color: var(--cd-muted); transition: background 0.15s, color 0.15s; }
.back:hover { background: color-mix(in srgb, var(--cd-accent) 10%, transparent); color: var(--cd-accent); }
.avatar { display: grid; place-items: center; width: 2.8rem; height: 2.8rem; border-radius: 14px; background: var(--cd-grad); color: #fff; font-size: 1.1rem; box-shadow: var(--cd-shadow); }
.titles { flex: 1; min-width: 12rem; }
h1 { margin: 0; font-size: 1.35rem; }
.pid { font-size: 0.95rem; font-weight: 500; }
.chips { display: flex; gap: 0.4rem; margin-top: 0.2rem; flex-wrap: wrap; }
.spinning :deep(svg) { animation: spin 0.7s var(--cd-ease); }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
