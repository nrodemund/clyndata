<script setup lang="ts">
import { ref, watch, onMounted } from 'vue';
import { api, type DataSource, type PatientListItem } from '@/api/client';
import { useSessionStore } from '@/stores/session';

const session = useSessionStore();
const dataSources = ref<DataSource[]>([]);
const dataSource = ref<string>('');
const patients = ref<PatientListItem[]>([]);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    await session.ensureSession();
    dataSources.value = await api.dataSources();
    dataSource.value = dataSources.value[0]?.id ?? '';
  } catch (e) {
    error.value = String(e);
  }
});

watch(dataSource, async (id) => {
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
    <p v-if="!dataSources.length && !error" class="muted">
      No data source configured yet. Add a connection and a data source to the core config file
      (<code>connections</code>, <code>dataSources</code>), see docs/data-sources.md.
    </p>
    <label v-if="dataSources.length">
      Data source
      <select v-model="dataSource">
        <option v-for="d in dataSources" :key="d.id" :value="d.id">{{ d.label }}</option>
      </select>
    </label>
    <p v-if="error" class="error">{{ error }}</p>
    <ul>
      <li v-for="p in patients" :key="p.id">
        <RouterLink :to="{ name: 'patient', params: { dataSource, patientId: String(p.id) } }">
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
