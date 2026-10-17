<script setup lang="ts">
import type { ElementConfig } from '../types';

const props = defineProps<{ el: ElementConfig; direction?: 'row' | 'column' }>();
const childStyle = (c: ElementConfig) => {
  const l = (c.layout ?? {}) as { width?: string; grow?: number; height?: string };
  return { flex: l.grow !== undefined ? `${l.grow} 1 0` : l.width ? `0 0 ${l.width}` : props.direction === 'row' ? '1 1 0' : undefined, height: l.height, minWidth: 0 };
};
</script>

<template>
  <div class="cd-box" :class="direction ?? 'column'">
    <div v-if="el.label" class="cd-box-label">{{ el.label }}</div>
    <div class="cd-box-items" :class="direction ?? 'column'">
      <div v-for="(c, i) in el.children ?? []" :key="i" :style="childStyle(c)">
        <CdElement :el="c" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.cd-box-items { display: flex; gap: 1rem; }
.cd-box-items.column { flex-direction: column; }
.cd-box-items.row { flex-direction: row; flex-wrap: wrap; }
.cd-box-label { font-weight: 600; margin-bottom: 0.5rem; }
</style>
