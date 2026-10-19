<script setup lang="ts">
import { computed } from 'vue';
import type { ElementConfig, ViewRefConfig } from './types';
import { elementComponent } from './registry';
import { deriveContext, resolveValue } from './context';
import { useScope, provideScope } from './scope';
import ViewHost from './ViewHost.vue';

const props = defineProps<{ el: ElementConfig }>();
const scope = useScope();

// Element-level context overrides apply to the element and its subtree.
if (scope && props.el.context && props.el.type !== 'view') {
  const context = computed(() => deriveContext(scope.context.value, props.el.context));
  provideScope({ ...scope, context });
}

const visible = computed(() => {
  if (props.el.visibleIf === undefined) return true;
  return Boolean(resolveValue(props.el.visibleIf, scope?.context.value ?? {}));
});
const component = computed(() => elementComponent(props.el.type));
const viewRef = computed(() => (props.el.type === 'view' ? (props.el as ViewRefConfig) : null));
</script>

<template>
  <template v-if="visible">
    <ViewHost v-if="viewRef" :view-id="viewRef.ref" :context="viewRef.context" :preview="scope?.preview" :exports="viewRef.export" />
    <component :is="component" v-else-if="component" :el="el" />
    <div v-else class="cd-unknown">Unknown element type “{{ el.type }}”</div>
  </template>
</template>

<style scoped>
.cd-unknown { padding: 0.5rem; border: 1px dashed var(--cd-border); color: var(--cd-muted); font-size: 0.85rem; }
</style>
