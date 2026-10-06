<script setup lang="ts">
import { ref, watch, onMounted } from 'vue';
import { api, type Dataset, type PatientListItem } from '@/api/client';
import { useSessionStore } from '@/stores/session';

const session = useSessionStore();
const datasets = ref<Dataset[]>([]);
const dataset = ref<string>('');
const patients = ref<PatientListItem[]>([]);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    await session.ensureSession();
    datasets.value = await api.datasets();
    dataset.value = datasets.value[0]?.id ?? '';
  } catch (e) {
    error.value = String(e);
  }
});

watch(dataset, async (id) => {
  if (!id) return;
  try {
    patients.value = (await api.patients(id)).items;
    error.value = null;
  } catch (e) {
    error.value = String(e);
  }
});
</script>

<template>
  <section>
    <h1>Patients</h1>
    <p v-if="!datasets.length && !error" class="muted">
      No dataset configured yet. Add one to the config store (namespace <code>datasets</code>), see
      docs/configuration.md.
    </p>
    <label v-if="datasets.length">
      Dataset
      <select v-model="dataset">
        <option v-for="d in datasets" :key="d.id" :value="d.id">{{ d.label }}</option>
      </select>
    </label>
    <p v-if="error" class="error">{{ error }}</p>
    <ul>
      <li v-for="p in patients" :key="p.id">
        <RouterLink :to="{ name: 'patient', params: { dataset, patientId: String(p.id) } }">
          Patient {{ p.id }}
        </RouterLink>
        <span v-if="p.birth_year" class="muted"> · born {{ p.birth_year }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.muted { color: var(--cd-muted); }
.error { color: #dc2626; }
</style>
