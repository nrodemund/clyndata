<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted, shallowRef } from 'vue';
import type * as Monaco from 'monaco-editor';
import { loadMonaco } from './monaco';

/** Monaco editor bound with v-model. */
const props = defineProps<{
  modelValue: string;
  language: 'json' | 'javascript' | 'sql' | 'pgsql';
  /** model URI (JSON schema matching) */
  path?: string;
  readOnly?: boolean;
  height?: string;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string]; problems: [count: number] }>();

const host = ref<HTMLElement | null>(null);
const editor = shallowRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
let model: Monaco.editor.ITextModel | null = null;
let disposeMarkers: Monaco.IDisposable | null = null;
const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;

onMounted(async () => {
  const monaco = await loadMonaco();
  if (!host.value) return;
  const uri = props.path ? monaco.Uri.parse(props.path) : undefined;
  monaco.editor.getModel(uri ?? monaco.Uri.parse('inmemory://none'))?.dispose();
  model = monaco.editor.createModel(props.modelValue, props.language, uri);
  editor.value = monaco.editor.create(host.value, {
    model,
    readOnly: props.readOnly,
    minimap: { enabled: false },
    automaticLayout: true,
    scrollBeyondLastLine: false,
    fontSize: 13,
    tabSize: 2,
    wordWrap: props.language === 'sql' || props.language === 'pgsql' ? 'on' : 'off',
    theme: dark ? 'vs-dark' : 'vs',
  });
  model.onDidChangeContent(() => {
    const v = model!.getValue();
    if (v !== props.modelValue) emit('update:modelValue', v);
  });
  disposeMarkers = monaco.editor.onDidChangeMarkers((uris) => {
    if (model && uris.some((u) => u.toString() === model!.uri.toString())) {
      emit('problems', monaco.editor.getModelMarkers({ resource: model.uri }).filter((m) => m.severity >= 8).length);
    }
  });
});

watch(
  () => props.modelValue,
  (v) => {
    if (model && v !== model.getValue()) model.setValue(v);
  },
);
watch(
  () => props.readOnly,
  (ro) => editor.value?.updateOptions({ readOnly: ro }),
);

onUnmounted(() => {
  disposeMarkers?.dispose();
  editor.value?.dispose();
  model?.dispose();
});
</script>

<template>
  <div ref="host" class="cd-code" :style="{ height: height ?? '240px' }" />
</template>

<style scoped>
.cd-code { border: 1px solid var(--cd-border); border-radius: 6px; overflow: hidden; }
</style>
