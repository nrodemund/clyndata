<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import { api, type Health } from '@/api/client';
import { displayTimeZone, setDisplayTimeZone } from '@/time';

const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? ['UTC'];

const health = ref<Health | null>(null);
const error = ref<string | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;

async function load() {
  try {
    health.value = await api.health();
    error.value = null;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
onMounted(() => {
  void load();
  timer = setInterval(load, 10_000);
});
onUnmounted(() => clearInterval(timer));

const MODULE_ICONS: Record<string, string> = {
  'config-store': 'database',
  cache: 'bolt',
  'data-connector': 'server',
  'schema-mapping': 'layer-group',
  'script-runner': 'code',
  'session-orchestrator': 'user-shield',
  'content-delivery': 'cubes',
  gateway: 'shield-halved',
  'admin-console': 'gauge',
};
const details = (m: Record<string, unknown>) =>
  Object.entries(m)
    .filter(([k]) => k !== 'status')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
    .join(' · ');
</script>

<template>
  <section>
    <header class="page-head">
      <span class="icon-badge big"><FaIcon icon="server" /></span>
      <div class="titles">
        <h1>System</h1>
        <p v-if="health" class="muted">
          <span class="dot" :class="health.status" /> {{ health.status }} · instance <code>{{ health.instanceId }}</code> · mode {{ health.mode }}
        </p>
      </div>
    </header>

    <div class="grid">
      <div class="card settings">
        <div class="card-head"><span class="icon-badge"><FaIcon icon="clock" /></span> Display time zone</div>
        <div class="card-body">
          <select :value="displayTimeZone" aria-label="Display time zone" @change="setDisplayTimeZone(($event.target as HTMLSelectElement).value)">
            <option v-for="z in zones" :key="z" :value="z">{{ z }}</option>
          </select>
          <p class="muted small">Stored in this browser. The backend works in UTC.</p>
        </div>
      </div>
    </div>

    <h2 class="section"><FaIcon icon="cubes" /> Modules</h2>
    <p v-if="error" class="card notice"><FaIcon icon="triangle-exclamation" /> {{ error }}</p>
    <div v-if="health" class="grid modules">
      <div v-for="(m, name, i) in health.modules" :key="name" class="card hover module" :style="{ animationDelay: `${i * 30}ms` }">
        <span class="icon-badge"><FaIcon :icon="MODULE_ICONS[name] ?? 'cubes'" /></span>
        <div class="info">
          <strong>{{ name }}</strong>
          <span class="muted small">{{ details(m) || '–' }}</span>
        </div>
        <span class="badge" :class="m.status === 'ok' ? 'ok' : m.status === 'down' ? 'danger' : 'warn'"><span class="dot" :class="m.status" /> {{ m.status }}</span>
      </div>
    </div>
    <div v-else-if="!error" class="grid modules">
      <div v-for="i in 6" :key="i" class="skeleton" style="height: 4.5rem" />
    </div>
  </section>
</template>

<style scoped>
.page-head { display: flex; align-items: center; gap: 1rem; margin-bottom: 1.25rem; }
.icon-badge.big { width: 3rem; height: 3rem; font-size: 1.3rem; border-radius: 14px; background: var(--cd-grad); color: #fff; box-shadow: var(--cd-shadow); }
h1 { margin: 0; font-size: 1.6rem; }
.titles p { margin: 0.15rem 0 0; display: flex; gap: 0.4rem; align-items: center; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 0.85rem; }
.settings select { width: 100%; }
.section { display: flex; gap: 0.5rem; align-items: center; font-size: 1.05rem; margin: 1.75rem 0 0.75rem; color: var(--cd-muted); }
.module { display: flex; gap: 0.8rem; align-items: center; padding: 0.85rem 1rem; animation: cd-fade-up 0.4s var(--cd-ease) both; }
.info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.info .small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.small { font-size: 0.8rem; }
.notice { padding: 0.75rem 1rem; color: var(--cd-danger); display: flex; gap: 0.5rem; }
</style>
