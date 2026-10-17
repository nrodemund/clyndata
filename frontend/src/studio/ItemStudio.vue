<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, type ItemListEntry } from '@/api/client';
import { useSessionStore } from '@/stores/session';
import ItemCatalog from './ItemCatalog.vue';
import ItemEditor from './ItemEditor.vue';

/** Item Studio: catalog, editor (forms + Monaco), tests, live preview, history. Config mode, admin+. */
const route = useRoute();
const router = useRouter();
const session = useSessionStore();

const items = ref<ItemListEntry[]>([]);
const selected = computed(() => (route.params.id as string) || '');
const creating = ref<{ id: string; extends: string } | null>(null);
const createFrom = ref<{ extends?: string } | null>(null);
const error = ref<string | null>(null);

async function refresh() {
  try {
    items.value = await api.items();
  } catch (e) {
    error.value = String(e instanceof Error ? e.message : e);
  }
}
onMounted(refresh);

function select(id: string) {
  createFrom.value = null;
  router.push({ name: 'studio-items', params: { id } });
}

function startCreate() {
  creating.value = { id: '', extends: selected.value || '' };
}
const idValid = computed(() => !!creating.value && /^[A-Za-z][\w.-]{0,127}$/.test(creating.value.id) && !items.value.some((i) => i.id === creating.value!.id));
function confirmCreate() {
  if (!creating.value || !idValid.value) return;
  createFrom.value = { extends: creating.value.extends || undefined };
  const id = creating.value.id;
  creating.value = null;
  router.push({ name: 'studio-items', params: { id } });
}
function onDeleted() {
  void refresh();
  router.push({ name: 'studio-items', params: { id: '' } });
}
</script>

<template>
  <div v-if="!session.can('admin')" class="card empty-state gate">
    <span class="icon-badge"><FaIcon icon="lock" /></span>
    <h2>Item Studio</h2>
    <p>Enter config mode (header, <FaIcon icon="lock" />) as <strong>admin</strong> for items without code, or as <strong>superadmin</strong> including queries and scripts.</p>
  </div>
  <div v-else class="studio">
    <ItemCatalog :items="items" :selected="selected" @select="select" @create="startCreate" />
    <div class="main">
      <p v-if="error" class="error">{{ error }}</p>
      <div v-if="creating" class="create">
        <h3><FaIcon icon="plus" /> New item</h3>
        <label>Id <input v-model="creating.id" placeholder="e.g. RR_NonInvasive_Syst" /></label>
        <label>Extends
          <select v-model="creating.extends">
            <option value="" :disabled="!session.can('superadmin')">– root item (superadmin) –</option>
            <option v-for="i in items" :key="i.id" :value="i.id">{{ i.id }}</option>
          </select>
        </label>
        <div class="row">
          <button class="primary" :disabled="!idValid" @click="confirmCreate">Create draft</button>
          <button @click="creating = null">Cancel</button>
        </div>
        <p v-if="creating.id && !idValid" class="error small">Id must start with a letter, use letters, digits, ".", "_" or "-", and be unique.</p>
      </div>
      <ItemEditor
        v-else-if="selected"
        :id="selected"
        :key="selected + (createFrom ? ':new' : '')"
        :create-from="createFrom"
        @changed="refresh"
        @deleted="onDeleted"
      />
      <div v-else class="empty empty-state">
        <span class="icon-badge"><FaIcon icon="cubes" /></span>
        <h2>Item Studio</h2>
        <p class="muted">Select an item on the left, or create a new one with ＋. Children of an item inherit its query and code and only set parameters, display and filters.</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.studio { display: grid; grid-template-columns: 300px 1fr; height: calc(100vh - 110px); border: 1px solid var(--cd-border); border-radius: var(--cd-radius); background: var(--cd-surface); overflow: hidden; box-shadow: var(--cd-shadow); }
.main { min-width: 0; overflow: auto; background: var(--cd-bg); }
.create { padding: 1rem; display: flex; flex-direction: column; gap: 0.75rem; max-width: 520px; }
.create label { display: flex; flex-direction: column; gap: 0.25rem; }
.create input, .create select { font: inherit; padding: 0.35rem; border: 1px solid var(--cd-border); border-radius: 5px; background: var(--cd-surface); color: var(--cd-text); }
.row { display: flex; gap: 0.5rem; }
.empty, .gate { padding: 1.5rem; }
.muted { color: var(--cd-muted); }
.error { color: #dc2626; }
.small { font-size: 0.8rem; }
@media (max-width: 800px) { .studio { grid-template-columns: 1fr; height: auto; } }
</style>
