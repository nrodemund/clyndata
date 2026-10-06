<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { api } from '@/api/client';

const props = defineProps<{ dataset: string; patientId: string }>();
const timeline = ref<{ tracks: unknown[] } | null>(null);

onMounted(async () => {
  timeline.value = await api.timeline(props.dataset, props.patientId);
});
</script>

<template>
  <section>
    <h1>Patient {{ patientId }}</h1>
    <!-- Planned: PatientHeader, Timeline, Flowsheet, MedicationChart, Documents -->
    <p v-if="timeline">Timeline tracks: {{ timeline.tracks.length }} (view not implemented yet)</p>
  </section>
</template>
