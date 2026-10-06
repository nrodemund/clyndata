<script setup lang="ts">
import { computed } from 'vue';
import type { Context } from '@/viewengine/types';

const props = defineProps<{ dataSource: string; patientId: string }>();

// The root context of the patient view; the view engine (M1) renders the
// configured "patient-overview" view with it (see docs/views.md).
const context = computed<Context>(() => ({
  patientid: props.patientId,
  timerange: { from: '-24h', to: 'now' },
}));
</script>

<template>
  <section>
    <h1>Patient {{ patientId }}</h1>
    <p class="muted">View engine not implemented yet. Root context:</p>
    <pre>{{ context }}</pre>
  </section>
</template>

<style scoped>
.muted { color: var(--cd-muted); }
</style>
