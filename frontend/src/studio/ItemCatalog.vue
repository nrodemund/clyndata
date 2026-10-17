<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ItemListEntry } from '@/api/client';
import { DATATYPE_ICONS } from '@/icons';

const props = defineProps<{ items: ItemListEntry[]; selected?: string }>();
const emit = defineEmits<{ select: [id: string]; create: [] }>();
const search = ref('');

interface Node { item: ItemListEntry; depth: number }

/** Inheritance tree (parents before children), or a flat filtered list while searching. */
const rows = computed<Node[]>(() => {
  const q = search.value.trim().toLowerCase();
  if (q) {
    return props.items
      .filter((i) => [i.id, i.label, i.category, i.datatype].some((v) => v?.toLowerCase().includes(q)))
      .map((item) => ({ item, depth: 0 }));
  }
  const ids = new Set(props.items.map((i) => i.id));
  const children = new Map<string, ItemListEntry[]>();
  for (const i of props.items) {
    const parent = i.extends && ids.has(i.extends) ? i.extends : '';
    children.set(parent, [...(children.get(parent) ?? []), i]);
  }
  const out: Node[] = [];
  const walk = (parent: string, depth: number) => {
    for (const item of (children.get(parent) ?? []).sort((a, b) => a.id.localeCompare(b.id))) {
      out.push({ item, depth });
      walk(item.id, depth + 1);
    }
  };
  walk('', 0);
  return out;
});
</script>

<template>
  <aside class="catalog">
    <div class="head">
      <label class="search"><FaIcon icon="magnifying-glass" class="muted" /><input v-model="search" type="search" placeholder="Search items…" aria-label="Search items" /></label>
      <button class="primary icon" title="New item" @click="emit('create')"><FaIcon icon="plus" /></button>
    </div>
    <ul>
      <li
        v-for="{ item, depth } in rows"
        :key="item.id"
        :class="{ active: item.id === selected }"
        :style="{ paddingLeft: `${0.5 + depth * 1}rem` }"
        @click="emit('select', item.id)"
      >
        <span class="id" :class="{ abstract: item.abstract }">
          <FaIcon :icon="item.abstract ? 'layer-group' : (DATATYPE_ICONS[item.datatype ?? ''] ?? (item.extends ? 'chart-line' : 'cubes'))" class="dt" />
          {{ item.id }}
        </span>
        <span class="badges">
          <span v-if="item.abstract" class="badge">abstract</span>
          <span v-if="item.hasDraft" class="badge draft">draft</span>
          <span v-if="item.latestVersion" class="badge">v{{ item.latestVersion }}</span>
        </span>
        <span class="sub">{{ item.category ?? '' }}{{ item.datatype ? ` · ${item.datatype}` : '' }}</span>
      </li>
      <li v-if="!rows.length" class="empty">No items</li>
    </ul>
  </aside>
</template>

<style scoped>
.catalog { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--cd-border); }
.head { display: flex; gap: 0.5rem; padding: 0.5rem; }
.search { flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.4rem; padding: 0 0.55rem; border: 1px solid var(--cd-border); border-radius: 9px; background: var(--cd-surface); }
.search input { flex: 1; min-width: 0; border: none; box-shadow: none; background: transparent; padding: 0.4rem 0; }
.dt { color: var(--cd-accent); width: 1rem; margin-right: 0.2rem; opacity: 0.85; }
ul { list-style: none; margin: 0; padding: 0; overflow: auto; }
li { padding: 0.45rem 0.6rem; margin: 1px 0.4rem; border-radius: 9px; cursor: pointer; border-left: 3px solid transparent; display: grid; grid-template-columns: 1fr auto; row-gap: 0.1rem; transition: background 0.12s; }
li:hover { background: var(--cd-bg); }
li.active { border-left-color: var(--cd-accent); background: color-mix(in srgb, var(--cd-accent) 10%, transparent); }
.id { font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
.id.abstract { font-style: italic; }
.sub { grid-column: 1 / -1; font-size: 0.75rem; color: var(--cd-muted); }
.badges { display: flex; gap: 0.25rem; }
.badge { font-size: 0.7rem; padding: 0 0.35rem; border-radius: 4px; border: 1px solid var(--cd-border); color: var(--cd-muted); }
.badge.draft { border-color: var(--cd-config); color: var(--cd-config); }
.empty { color: var(--cd-muted); cursor: default; }
</style>
