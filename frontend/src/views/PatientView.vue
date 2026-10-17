<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import ViewHost from '@/viewengine/ViewHost.vue';
import { useSessionStore } from '@/stores/session';
import { displayTimeZone } from '@/time';

const props = defineProps<{ dataSource: string; patientId: string }>();
const route = useRoute();
const session = useSessionStore();

// The page only sets the root context; everything else is the configured view.
const viewId = computed(() => (route.query.view as string) || 'PatientOverview');
const RANGES = [
  { label: '6 h', from: '-6h' },
  { label: '24 h', from: '-24h' },
  { label: '3 d', from: '-3d' },
  { label: '7 d', from: '-7d' },
];
const range = ref('-24h');
const preview = computed(() => session.configMode && route.query.preview === '1');
const context = computed(() => ({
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
        <h1>Patient {{ patientId }}</h1>
        <div class="chips">
          <span class="badge accent"><FaIcon icon="database" /> {{ dataSource }}</span>
          <span class="badge"><FaIcon icon="clock" /> {{ displayTimeZone }}</span>
          <span v-if="preview" class="badge warn"><FaIcon icon="flask" /> preview (drafts)</span>
        </div>
      </div>
      <div class="segmented" role="group" aria-label="Time range">
        <button v-for="r in RANGES" :key="r.from" :class="{ active: range === r.from }" @click="range = r.from">{{ r.label }}</button>
      </div>
      <button class="icon" :class="{ spinning }" title="Reload data" @click="reload"><FaIcon icon="rotate-right" /></button>
    </header>
    <ViewHost ref="host" :key="`${viewId}:${preview}`" :view-id="viewId" :context="context" :preview="preview" />
  </section>
</template>

<style scoped>
.bar { display: flex; align-items: center; gap: 0.9rem; flex-wrap: wrap; padding: 0.8rem 1rem; margin-bottom: 1.1rem; }
.back { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 9px; color: var(--cd-muted); transition: background 0.15s, color 0.15s; }
.back:hover { background: color-mix(in srgb, var(--cd-accent) 10%, transparent); color: var(--cd-accent); }
.avatar { display: grid; place-items: center; width: 2.8rem; height: 2.8rem; border-radius: 14px; background: var(--cd-grad); color: #fff; font-size: 1.1rem; box-shadow: var(--cd-shadow); }
.titles { flex: 1; min-width: 12rem; }
h1 { margin: 0; font-size: 1.35rem; }
.chips { display: flex; gap: 0.4rem; margin-top: 0.2rem; flex-wrap: wrap; }
.spinning :deep(svg) { animation: spin 0.7s var(--cd-ease); }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
