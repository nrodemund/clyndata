<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { api, type Health } from '@/api/client';
import { displayTimeZone, setDisplayTimeZone } from '@/time';

const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? ['UTC'];

const health = ref<Health | null>(null);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    health.value = await api.health();
  } catch (e) {
    error.value = String(e);
  }
});
</script>

<template>
  <section>
    <h1>System</h1>
    <label class="tz">
      Display time zone
      <select :value="displayTimeZone" @change="setDisplayTimeZone(($event.target as HTMLSelectElement).value)">
        <option v-for="z in zones" :key="z" :value="z">{{ z }}</option>
      </select>
      <span class="muted">(the backend works in UTC)</span>
    </label>
    <p v-if="error">{{ error }}</p>
    <template v-if="health">
      <p>
        Instance <code>{{ health.instanceId }}</code> · mode <strong>{{ health.mode }}</strong> · status
        <strong>{{ health.status }}</strong>
      </p>
      <table>
        <thead>
          <tr><th>Module</th><th>Status</th><th>Details</th></tr>
        </thead>
        <tbody>
          <tr v-for="(m, name) in health.modules" :key="name">
            <td>{{ name }}</td>
            <td>{{ m.status }}</td>
            <td><code>{{ JSON.stringify({ ...m, status: undefined }) }}</code></td>
          </tr>
        </tbody>
      </table>
    </template>
  </section>
</template>

<style scoped>
.tz { display: flex; gap: 0.5rem; align-items: center; margin-bottom: 1rem; }
.muted { color: var(--cd-muted); }
table { border-collapse: collapse; }
th, td { text-align: left; padding: 0.35rem 1rem 0.35rem 0; border-bottom: 1px solid var(--cd-border); }
</style>
