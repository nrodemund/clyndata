<script setup lang="ts">
import { ref, watch, onUnmounted } from 'vue';
import type { ElementConfig } from '../types';
import { useScope } from '../scope';

/**
 * Search box: publishes its text into the enclosing view's context under `key`
 * (default "q"), debounced. Items read it through trace params, e.g.
 * { "item": "NoteSearch", "params": { "query": "$context.q" } }.
 *
 * Options: key, placeholder, label, debounceMs (300), minLength (2).
 */
const props = defineProps<{ el: ElementConfig }>();
const scope = useScope();
const key = String(props.el.key ?? 'q');
const minLength = Number(props.el.minLength ?? 2);
const text = ref(typeof scope?.context.value[key] === 'string' ? (scope.context.value[key] as string) : '');
let timer: ReturnType<typeof setTimeout> | undefined;

function commit() {
  clearTimeout(timer);
  const q = text.value.trim();
  scope?.publish({ [key]: q.length >= minLength ? q : '' });
}
watch(text, () => {
  clearTimeout(timer);
  timer = setTimeout(commit, Number(props.el.debounceMs ?? 300));
});
onUnmounted(() => clearTimeout(timer));
// Others may set the key too (e.g. a click on a finding): show it in the box.
watch(
  () => scope?.context.value[key],
  (v) => {
    if (typeof v === 'string' && v !== text.value.trim()) {
      text.value = v;
      clearTimeout(timer);
    }
  },
);
function clear() {
  text.value = '';
  commit();
}
</script>

<template>
  <label class="card cd-search fade-up">
    <FaIcon icon="magnifying-glass" class="muted" />
    <span v-if="el.label" class="lbl">{{ el.label }}</span>
    <input
      v-model="text"
      type="search"
      :placeholder="String(el.placeholder ?? 'Search…')"
      :aria-label="String(el.label ?? el.placeholder ?? 'Search')"
      @keydown.enter.prevent="commit"
      @keydown.esc="clear"
    />
    <button v-if="text" class="icon" title="Clear" @click.prevent="clear"><FaIcon icon="xmark" /></button>
  </label>
</template>

<style scoped>
.cd-search { display: flex; align-items: center; gap: 0.6rem; padding: 0.35rem 0.6rem 0.35rem 0.9rem; }
.cd-search input { flex: 1; border: none; box-shadow: none; background: transparent; padding: 0.45rem 0; font-size: 1rem; min-width: 0; }
.cd-search input:focus { outline: none; }
.cd-search:focus-within { border-color: var(--cd-accent); }
.lbl { font-weight: 600; white-space: nowrap; }
</style>
