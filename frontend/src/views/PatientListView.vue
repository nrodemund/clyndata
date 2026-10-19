<script setup lang="ts">
import { computed, ref, watch, onMounted } from 'vue';
import { api, type DataSource, type PatientListItem } from '@/api/client';
import { useSessionStore } from '@/stores/session';

const session = useSessionStore();
const dataSources = ref<DataSource[]>([]);
const dataSource = ref<string>('');
const patients = ref<PatientListItem[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);
const search = ref('');

onMounted(async () => {
  try {
    await session.ensureSession();
    dataSources.value = await api.dataSources();
    dataSource.value = dataSources.value[0]?.id ?? '';
    if (!dataSource.value) loading.value = false;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
    loading.value = false;
  }
});

watch(dataSource, async (id) => {
  if (!id) return;
  loading.value = true;
  try {
    patients.value = (await api.patients(id, 200)).items;
    error.value = null;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    loading.value = false;
  }
});

const year = new Date().getFullYear();
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return q ? patients.value.filter((p) => String(p.id).includes(q) || String(p.birth_year ?? '').includes(q)) : patients.value;
});
const current = computed(() => dataSources.value.find((d) => d.id === dataSource.value));
const label = computed(() => current.value?.label ?? dataSource.value);
/** Pinned patients / index cases of the data source (dataSources.<id>.pinnedPatients). */
const pinned = computed(() => {
  const q = search.value.trim().toLowerCase();
  const entries = current.value?.pinnedPatients?.entries ?? [];
  return q ? entries.filter((e) => [e.patientid, e.label, e.description, ...Object.values(e.context ?? {})].some((v) => String(v ?? '').toLowerCase().includes(q))) : entries;
});
const pinnedTo = (e: { patientid: string | number; view?: string; context?: Record<string, string | number | boolean> }) => ({
  name: 'patient',
  params: { dataSource: dataSource.value, patientId: String(e.patientid) },
  query: { ...Object.fromEntries(Object.entries(e.context ?? {}).map(([k, v]) => [k, String(v)])), ...(e.view ? { view: e.view } : {}) },
});
/** A numeric search that is not in the (first page of the) list can still be opened directly. */
const openId = computed(() => {
  const q = search.value.trim();
  return /^\d+$/.test(q) && !filtered.value.some((p) => String(p.id) === q) ? q : null;
});
</script>

<template>
  <section class="page">
    <header class="page-head">
      <span class="icon-badge big"><FaIcon icon="hospital-user" /></span>
      <div class="titles">
        <h1>Patients</h1>
        <p class="muted">{{ label ? `${patients.length} patients in ${label}` : 'Select a data source' }}</p>
      </div>
      <div class="tools">
        <label class="search">
          <FaIcon icon="magnifying-glass" class="muted" />
          <input v-model="search" type="search" placeholder="Search or open a patient id…" aria-label="Search patients" />
        </label>
        <label v-if="dataSources.length > 1" class="ds">
          <FaIcon icon="database" class="muted" />
          <select v-model="dataSource" aria-label="Data source">
            <option v-for="d in dataSources" :key="d.id" :value="d.id">{{ d.label }}</option>
          </select>
        </label>
        <span v-else-if="dataSources.length" class="badge accent"><FaIcon icon="database" /> {{ label }}</span>
      </div>
    </header>

    <div v-if="error" class="card notice danger"><FaIcon icon="triangle-exclamation" /> {{ error }}</div>

    <template v-if="pinned.length">
      <h2 class="section"><FaIcon icon="star" /> {{ current?.pinnedPatients?.label ?? 'Pinned patients' }}</h2>
      <div class="grid pinned">
        <RouterLink v-for="e in pinned" :key="`${e.patientid}:${JSON.stringify(e.context ?? {})}`" :to="pinnedTo(e)" class="card hover patient">
          <span class="avatar pin"><FaIcon icon="bed-pulse" /></span>
          <span class="info">
            <strong>{{ e.label ?? `Patient ${e.patientid}` }}</strong>
            <span class="muted">{{ e.description ?? `patient ${e.patientid}` }}</span>
          </span>
          <FaIcon icon="chevron-right" class="chev" />
        </RouterLink>
      </div>
      <h2 class="section"><FaIcon icon="users" /> All patients</h2>
    </template>

    <RouterLink v-if="openId" :to="{ name: 'patient', params: { dataSource, patientId: openId } }" class="card hover patient open-id">
      <span class="avatar"><FaIcon icon="magnifying-glass" /></span>
      <span class="info"><strong>Open patient {{ openId }}</strong><span class="muted">by id, in {{ label }}</span></span>
      <FaIcon icon="chevron-right" class="chev" />
    </RouterLink>

    <div v-if="loading" class="grid">
      <div v-for="i in 8" :key="i" class="card patient"><span class="skeleton avatar-sk" /><span class="skeleton line" /><span class="skeleton line short" /></div>
    </div>
    <div v-else-if="!dataSources.length && !error" class="card empty-state">
      <span class="icon-badge"><FaIcon icon="database" /></span>
      <strong>No data source configured</strong>
      <span>Add a connection and a data source to the core config file (<code>connections</code>, <code>dataSources</code>).</span>
    </div>
    <div v-else-if="!filtered.length && !openId && !pinned.length" class="card empty-state">
      <span class="icon-badge"><FaIcon icon="magnifying-glass" /></span>
      <strong>No patients found</strong>
    </div>
    <TransitionGroup v-else name="list" tag="div" class="grid">
      <RouterLink
        v-for="(p, i) in filtered"
        :key="p.id"
        :to="{ name: 'patient', params: { dataSource, patientId: String(p.id) } }"
        class="card hover patient"
        :style="{ animationDelay: `${Math.min(i, 20) * 18}ms` }"
      >
        <span class="avatar">{{ String(p.id).slice(-2) }}</span>
        <span class="info">
          <strong>Patient {{ p.id }}</strong>
          <span class="muted"><FaIcon :icon="['far', 'calendar']" /> {{ p.birth_year ?? '–' }}<template v-if="p.birth_year"> · {{ year - p.birth_year }} y</template></span>
        </span>
        <FaIcon icon="chevron-right" class="chev" />
      </RouterLink>
    </TransitionGroup>
  </section>
</template>

<style scoped>
.page-head { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 1.25rem; }
.icon-badge.big { width: 3rem; height: 3rem; font-size: 1.3rem; border-radius: 14px; background: var(--cd-grad); color: #fff; box-shadow: var(--cd-shadow); }
.titles { flex: 1; min-width: 12rem; }
h1 { margin: 0; font-size: 1.6rem; }
.titles p { margin: 0.1rem 0 0; }
.tools { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
.search, .ds { display: flex; align-items: center; gap: 0.5rem; background: var(--cd-surface); border: 1px solid var(--cd-border); border-radius: 10px; padding: 0 0.7rem; box-shadow: var(--cd-shadow-sm); }
.search input, .ds select { border: none; box-shadow: none; background: transparent; padding: 0.5rem 0; min-width: 16rem; }
.ds select { min-width: 10rem; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 0.85rem; }
.patient { display: flex; align-items: center; gap: 0.8rem; padding: 0.85rem 1rem; color: var(--cd-text); animation: cd-fade-up 0.4s var(--cd-ease) both; }
.avatar { display: grid; place-items: center; width: 2.6rem; height: 2.6rem; border-radius: 12px; flex: none; font-weight: 700; color: var(--cd-accent); background: color-mix(in srgb, var(--cd-accent) 13%, transparent); }
.info { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.info .muted { font-size: 0.85rem; display: flex; gap: 0.35rem; align-items: center; }
.chev { color: var(--cd-muted); transition: transform 0.2s var(--cd-ease), color 0.2s; }
.patient:hover .chev { transform: translateX(3px); color: var(--cd-accent); }
.section { display: flex; align-items: center; gap: 0.5rem; font-size: 0.95rem; color: var(--cd-muted); font-weight: 600; margin: 0.4rem 0 0.7rem; text-transform: uppercase; letter-spacing: 0.04em; }
.grid.pinned { margin-bottom: 1.4rem; }
.avatar.pin { background: var(--cd-grad); color: #fff; }
.open-id { margin-bottom: 0.85rem; max-width: 420px; }
.avatar-sk { width: 2.6rem; height: 2.6rem; border-radius: 12px; flex: none; }
.line { flex: 1; height: 0.9rem; }
.line.short { flex: 0 0 25%; }
.notice { padding: 0.75rem 1rem; margin-bottom: 1rem; display: flex; gap: 0.5rem; align-items: center; }
.notice.danger { color: var(--cd-danger); border-color: color-mix(in srgb, var(--cd-danger) 40%, var(--cd-border)); }
.list-enter-from { opacity: 0; transform: translateY(6px); }
@media (max-width: 640px) { .search input { min-width: 0; width: 100%; } .tools { width: 100%; } .search { flex: 1; } }
</style>
