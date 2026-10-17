<script setup lang="ts">
import { computed } from 'vue';
import type { ElementConfig } from '../types';
import { useScope } from '../scope';

const props = defineProps<{ el: ElementConfig }>();
const scope = useScope();
// "Patient $context.patientid" → value from the context
const text = computed(() =>
  String(props.el.text ?? props.el.label ?? '').replace(/\$context\.([A-Za-z_]\w*)/g, (_, k) => String(scope?.context.value[k] ?? '')),
);
</script>

<template>
  <div class="cd-label" :class="String(el.variant ?? '')">{{ text }}</div>
</template>

<style scoped>
.cd-label.heading { font-size: 1.25rem; font-weight: 700; }
.cd-label.muted { color: var(--cd-muted); }
</style>
