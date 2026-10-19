<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted } from 'vue';
import type { ElementConfig } from '../types';
import { knownIcon } from '@/icons';

const props = defineProps<{ el: ElementConfig }>();
const tabs = computed(() => (props.el.children ?? []).filter((c) => c.type === 'tab'));
const active = ref(0);
// A tab's own context overrides apply to its children (rendered as one column).
const panel = (tab: ElementConfig): ElementConfig => ({ type: 'vbox', context: tab.context, children: tab.children ?? [] });
// Only the active tab is rendered, so its items load when the tab is opened ("on action").

// Sliding indicator under the active tab.
const bar = ref<HTMLElement | null>(null);
const indicator = ref({ left: 0, width: 0 });
async function moveIndicator() {
  await nextTick();
  const btn = bar.value?.querySelectorAll<HTMLElement>('button')[active.value];
  if (btn) indicator.value = { left: btn.offsetLeft, width: btn.offsetWidth };
}
onMounted(moveIndicator);
watch(active, moveIndicator);
</script>

<template>
  <div class="cd-tabs">
    <div ref="bar" class="cd-tab-bar" role="tablist">
      <button
        v-for="(t, i) in tabs"
        :key="i"
        role="tab"
        :aria-selected="i === active"
        :class="{ active: i === active }"
        @click="active = i"
      >
        <FaIcon v-if="knownIcon(t.icon)" :icon="knownIcon(t.icon)!" />
        {{ t.label ?? `Tab ${i + 1}` }}
      </button>
      <span class="indicator" :style="{ transform: `translateX(${indicator.left}px)`, width: `${indicator.width}px` }" />
    </div>
    <Transition name="tab" mode="out-in">
      <div v-if="tabs[active]" :key="active" class="cd-tab-panel" role="tabpanel">
        <CdElement :el="panel(tabs[active])" />
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.cd-tab-bar { position: relative; display: flex; gap: 0.15rem; border-bottom: 1px solid var(--cd-border); margin-bottom: 1rem; flex-wrap: wrap; }
.cd-tab-bar button { background: none; border: none; box-shadow: none; border-radius: 8px 8px 0 0; padding: 0.55rem 0.95rem; color: var(--cd-muted); font-weight: 500; }
.cd-tab-bar button:hover { color: var(--cd-text); background: color-mix(in srgb, var(--cd-text) 4%, transparent); }
.cd-tab-bar button.active { color: var(--cd-accent); }
.indicator { position: absolute; left: 0; bottom: -1px; height: 2.5px; border-radius: 2px; background: var(--cd-grad); transition: transform 0.3s var(--cd-ease), width 0.3s var(--cd-ease); }
.cd-tab-panel { display: flex; flex-direction: column; gap: 1rem; }
.tab-enter-active, .tab-leave-active { transition: opacity 0.15s ease, transform 0.2s var(--cd-ease); }
.tab-enter-from { opacity: 0; transform: translateY(4px); }
.tab-leave-to { opacity: 0; }
</style>
