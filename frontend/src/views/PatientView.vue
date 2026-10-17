<script setup lang="ts">
import { ref, onMounted } from 'vue';
import type { Context } from '@/viewengine/types';
import type { ItemResult } from '@/items/types';
import { requestGrant, queryItems } from '@/items/client';

const props = defineProps<{ dataSource: string; patientId: string }>();

// Until the view engine renders configured views (M1), this page shows the raw
// flow: request a patient grant, then stream a few items for that context.
const DEMO_ITEMS = ['RR_Art_Syst', 'RR_Art_Dia', 'BodyTemperature', 'Urine'];

const context = ref<Context>({ dataSource: props.dataSource, patientid: props.patientId, timerange: { from: '-24h', to: 'now' } });
const results = ref<ItemResult[]>([]);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    const grant = await requestGrant('patient', { dataSource: props.dataSource, patientid: props.patientId });
    await queryItems(grant.id, context.value, DEMO_ITEMS.map((item) => ({ key: item, item })), (r) => results.value.push(r));
  } catch (e) {
    error.value = String(e);
  }
});

const summary = (r: ItemResult) =>
  r.ok ? (Array.isArray(r.data) ? `${r.data.length} values` : JSON.stringify(r.data)) : `${r.status}: ${r.error}`;
</script>

<template>
  <section>
    <h1>Patient {{ patientId }}</h1>
    <p class="muted">Context: <code>{{ context }}</code></p>
    <p v-if="error" class="error">{{ error }}</p>
    <table v-if="results.length">
      <thead><tr><th>Item</th><th>Result</th><th>Cached</th><th>ms</th></tr></thead>
      <tbody>
        <tr v-for="r in results" :key="r.key">
          <td>{{ r.item }}</td>
          <td :class="{ error: !r.ok }">{{ summary(r) }}</td>
          <td>{{ r.cached ? 'yes' : '' }}</td>
          <td>{{ r.ms }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.muted { color: var(--cd-muted); }
.error { color: #dc2626; }
table { border-collapse: collapse; }
th, td { text-align: left; padding: 0.35rem 1rem 0.35rem 0; border-bottom: 1px solid var(--cd-border); }
</style>
