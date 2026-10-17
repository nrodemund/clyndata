<script setup lang="ts">
import { ref, computed } from 'vue';
import type { ElementConfig } from '../types';

const props = defineProps<{ el: ElementConfig }>();
const tabs = computed(() => (props.el.children ?? []).filter((c) => c.type === 'tab'));
const active = ref(0);
// Only the active tab is rendered, so its items load when the tab is opened ("on action").
</script>

<template>
  <div class="cd-tabs">
    <div class="cd-tab-bar" role="tablist">
      <button
        v-for="(t, i) in tabs"
        :key="i"
        role="tab"
        :aria-selected="i === active"
        :class="{ active: i === active }"
        @click="active = i"
      >
        {{ t.label ?? `Tab ${i + 1}` }}
      </button>
    </div>
    <div v-if="tabs[active]" class="cd-tab-panel" role="tabpanel">
      <CdElement v-for="(c, i) in tabs[active].children ?? []" :key="`${active}-${i}`" :el="c" />
    </div>
  </div>
</template>

<style scoped>
.cd-tab-bar { display: flex; gap: 0.25rem; border-bottom: 1px solid var(--cd-border); margin-bottom: 0.75rem; flex-wrap: wrap; }
.cd-tab-bar button { background: none; border: none; border-bottom: 2px solid transparent; padding: 0.5rem 0.9rem; color: var(--cd-muted); cursor: pointer; font: inherit; }
.cd-tab-bar button.active { color: var(--cd-text); border-bottom-color: var(--cd-accent); }
.cd-tab-panel { display: flex; flex-direction: column; gap: 1rem; }
</style>
