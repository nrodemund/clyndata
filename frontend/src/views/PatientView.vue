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
</script>

<template>
  <section class="patient">
    <header class="bar">
      <h1>Patient {{ patientId }} <span class="muted">· {{ dataSource }}</span></h1>
      <div class="ranges" role="group" aria-label="Time range">
        <button v-for="r in RANGES" :key="r.from" :class="{ active: range === r.from }" @click="range = r.from">{{ r.label }}</button>
      </div>
      <button class="reload" title="Reload data" @click="host?.reload()">↻</button>
      <span class="muted tz">{{ displayTimeZone }}</span>
    </header>
    <ViewHost ref="host" :key="`${viewId}:${preview}`" :view-id="viewId" :context="context" :preview="preview" />
  </section>
</template>

<style scoped>
.bar { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; }
h1 { margin: 0; font-size: 1.4rem; flex: 1; }
.muted { color: var(--cd-muted); font-weight: 400; }
.ranges { display: flex; border: 1px solid var(--cd-border); border-radius: 6px; overflow: hidden; }
.ranges button, .reload { background: var(--cd-surface); color: var(--cd-text); border: none; padding: 0.35rem 0.75rem; cursor: pointer; font: inherit; }
.ranges button + button { border-left: 1px solid var(--cd-border); }
.ranges button.active { background: var(--cd-accent); color: #fff; }
.reload { border: 1px solid var(--cd-border); border-radius: 6px; }
.tz { font-size: 0.8rem; }
</style>
