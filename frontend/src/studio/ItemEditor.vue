<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { api, ApiError, type ItemDocResponse, type ItemTestReport } from '@/api/client';
import { useSessionStore } from '@/stores/session';
import { formatDateTime } from '@/time';
import CodeEditor from './CodeEditor.vue';
import PreviewPanel from './PreviewPanel.vue';
import { ITEM_MODEL_URI } from './monaco';

type Doc = Record<string, any>;
/** Documents are plain JSON; structuredClone cannot clone Vue's reactive proxies. */
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v ?? null));

const props = defineProps<{ id: string; createFrom?: { extends?: string } | null }>();
const emit = defineEmits<{ changed: []; deleted: [] }>();
const session = useSessionStore();
const isSuper = computed(() => session.can('superadmin'));

const DATATYPES = ['number', 'integer', 'string', 'boolean', 'datetime', 'json', 'time-series', 'irregular-time-series', 'table', 'binary-ref', 'context-list'];
const CONTEXT_TYPES = ['', 'patient', 'case', 'department', 'pacs-study', 'pacs-series'];
const KINDS = ['sql', 'script', 'cli', 'dicomweb', 'http'];
const TABS = ['Definition', 'Code', 'Document', 'Tests', 'Preview', 'History'] as const;
const TAB_ICONS: Record<string, string> = {
  Definition: 'sliders',
  Code: 'code',
  Document: 'file-code',
  Tests: 'flask',
  Preview: 'play',
  History: 'clock-rotate-left',
};
type Tab = (typeof TABS)[number];

const doc = ref<Doc>({});
const info = ref<Omit<ItemDocResponse, 'doc'> | null>(null);
const serverCode = ref<ItemDocResponse['doc']['serverCode'] | null>(null);
const parent = ref<Doc | null>(null);
const savedJson = ref('');
const tab = ref<Tab>('Definition');
const message = ref<{ kind: 'ok' | 'error'; text: string } | null>(null);
const busy = ref(false);
const testReport = ref<ItemTestReport | null>(null);
const history = ref<{ version: number; publishedAt: string; publishedBy: string }[]>([]);
const isNew = ref(false);

const clean = (d: Doc) => {
  const { serverCode: _s, ...rest } = d;
  return rest;
};
const dirty = computed(() => JSON.stringify(clean(doc.value)) !== savedJson.value);

async function load() {
  if (props.createFrom) {
    isNew.value = true;
    doc.value = { id: props.id, ...(props.createFrom.extends ? { extends: props.createFrom.extends } : { datatype: 'number' }), label: '' };
    info.value = null;
    serverCode.value = null;
    savedJson.value = '';
  } else {
    isNew.value = false;
    const resp = await api.itemDoc(props.id, { draft: true });
    serverCode.value = resp.doc.serverCode ?? null;
    doc.value = clone(clean(resp.doc));
    const { doc: _d, ...rest } = resp;
    info.value = rest;
    savedJson.value = JSON.stringify(doc.value);
  }
  parent.value = doc.value.extends ? await api.item(doc.value.extends, { draft: true }).catch(() => null) : null;
  jsonText.value = JSON.stringify(doc.value, null, 2);
}
watch(
  () => [props.id, props.createFrom],
  () => {
    message.value = null;
    testReport.value = null;
    void load().catch(showError);
  },
  { immediate: true },
);

function showError(e: unknown) {
  message.value = { kind: 'error', text: e instanceof ApiError ? `${e.message}${e.requestId ? `  (request ${e.requestId})` : ''}` : String(e) };
}

/** Save the draft; returns false on validation / permission errors. */
async function save(): Promise<boolean> {
  busy.value = true;
  try {
    await api.saveItemDraft(props.id, clean(doc.value));
    message.value = { kind: 'ok', text: 'Draft saved.' };
    await load();
    emit('changed');
    return true;
  } catch (e) {
    showError(e);
    return false;
  } finally {
    busy.value = false;
  }
}
const saveIfDirty = async () => (dirty.value || isNew.value ? save() : true);

async function publish() {
  if (!(await saveIfDirty())) return;
  busy.value = true;
  try {
    const r = await api.publishItem(props.id);
    message.value = { kind: 'ok', text: `Published version ${r.version}.` };
    await load();
    emit('changed');
  } catch (e) {
    showError(e);
  } finally {
    busy.value = false;
  }
}

async function discard() {
  if (!confirm(info.value?.latestVersion ? 'Discard the draft and return to the published version?' : 'This item was never published. Discarding deletes it.')) return;
  try {
    const r = await api.discardItemDraft(props.id);
    emit('changed');
    if (r.deleted) emit('deleted');
    else await load();
  } catch (e) {
    showError(e);
  }
}

async function runTests() {
  if (!(await saveIfDirty())) return;
  try {
    testReport.value = await api.testItem(props.id, { draft: info.value?.hasDraft });
  } catch (e) {
    showError(e);
  }
}

async function loadHistory() {
  history.value = (await api.itemHistory(props.id).catch(() => ({ versions: [] }))).versions.slice().reverse();
}
watch(tab, (t) => {
  if (t === 'History' && !isNew.value) void loadHistory();
  if (t === 'Document') jsonText.value = JSON.stringify(doc.value, null, 2);
});

async function restoreVersion(version: number) {
  const resp = await api.itemDoc(props.id, { version });
  doc.value = clone(clean(resp.doc));
  tab.value = 'Definition';
  message.value = { kind: 'ok', text: `Loaded version ${version} into the editor. Save to make it the draft.` };
}

// ---- Document (JSON) tab: the whole document in Monaco, validated by the item schema ----
const jsonText = ref('');
const jsonError = ref<string | null>(null);
function onJson(text: string) {
  jsonText.value = text;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed !== 'object' || !parsed || Array.isArray(parsed)) throw new Error('the document must be an object');
    jsonError.value = null;
    doc.value = { ...parsed, id: props.id };
  } catch (e) {
    jsonError.value = String(e instanceof Error ? e.message : e);
  }
}

// ---- helpers for nested optional fields ----
function field(path: string): any {
  return path.split('.').reduce<any>((o, k) => (o == null ? undefined : o[k]), doc.value);
}
function setField(path: string, value: unknown) {
  const keys = path.split('.');
  const next = clone(doc.value);
  let o: any = next;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  const last = keys[keys.length - 1];
  if (value === '' || value === undefined || value === null || (typeof value === 'number' && Number.isNaN(value))) delete o[last];
  else o[last] = value;
  // drop empty containers
  for (let i = keys.length - 1; i > 0; i--) {
    const container = keys.slice(0, i).reduce<any>((x, k) => x?.[k], next);
    if (container && typeof container === 'object' && !Array.isArray(container) && !Object.keys(container).length) {
      const holder = keys.slice(0, i - 1).reduce<any>((x, k) => x?.[k], next);
      delete holder[keys[i - 1]];
    }
  }
  doc.value = next;
}
const num = (v: string) => (v === '' ? undefined : Number(v));

// ---- parameters: inherited spec + this document's values ----
const paramRows = computed(() => {
  const merged: Record<string, any> = { ...(parent.value?.params ?? {}) };
  for (const [k, v] of Object.entries(doc.value.params ?? {})) merged[k] = { ...(merged[k] ?? {}), ...(v as object) };
  return Object.entries(merged).map(([name, spec]) => ({
    name,
    spec,
    own: (doc.value.params ?? {})[name] ?? {},
    inherited: parent.value?.params?.[name]?.value ?? parent.value?.params?.[name]?.default,
    locked: spec.overridable === false && !!parent.value,
  }));
});
function setParam(name: string, raw: string) {
  const type = paramRows.value.find((p) => p.name === name)?.spec.type;
  let value: unknown = raw;
  if (raw === '') value = undefined;
  else if (type === 'integer' || type === 'number') value = Number(raw);
  else if (type === 'boolean') value = raw === 'true';
  setField(`params.${name}.value`, value);
}

// ---- filters ----
const filters = computed<{ min?: number; max?: number }[]>(() => doc.value.filters ?? []);
function setFilter(i: number, key: 'min' | 'max', v: string) {
  const list = clone(filters.value);
  list[i] = { ...list[i], [key]: num(v) };
  if (list[i][key] === undefined) delete list[i][key];
  setField('filters', list);
}
const addFilter = () => setField('filters', [...filters.value, {}]);
const removeFilter = (i: number) => setField('filters', filters.value.filter((_, j) => j !== i).length ? filters.value.filter((_, j) => j !== i) : undefined);

// ---- code lists (transforms / postprocess) ----
function codeList(key: 'transforms' | 'postprocess'): { lang: 'js'; code: string }[] {
  return doc.value[key] ?? [];
}
function setCode(key: 'transforms' | 'postprocess', i: number, code: string) {
  const list = clone(codeList(key));
  list[i] = { ...list[i], code };
  setField(key, list);
}
const addCode = (key: 'transforms' | 'postprocess') =>
  setField(key, [...codeList(key), { lang: 'js', code: key === 'transforms' ? '// data: item value, ctx: { params, context }\nreturn data;' : 'return data;' }]);
const removeCode = (key: 'transforms' | 'postprocess', i: number) => {
  const rest = codeList(key).filter((_, j) => j !== i);
  setField(key, rest.length ? rest : undefined);
};
const jsonField = (path: string) => JSON.stringify(field(path) ?? {}, null, 2);
function setJsonField(path: string, text: string) {
  try {
    const v = JSON.parse(text);
    setField(path, Object.keys(v ?? {}).length ? v : undefined);
  } catch {
    /* keep editing until valid */
  }
}

// ---- tests ----
const testsText = computed(() => JSON.stringify(doc.value.tests ?? [], null, 2));
function setTests(text: string) {
  try {
    const v = JSON.parse(text);
    if (Array.isArray(v)) setField('tests', v.length ? v : undefined);
  } catch {
    /* keep editing */
  }
}

const status = computed(() => {
  if (isNew.value) return 'new item (not saved)';
  const parts = [info.value?.latestVersion ? `published v${info.value.latestVersion}` : 'never published'];
  if (info.value?.hasDraft) parts.push('draft saved');
  if (dirty.value) parts.push('unsaved changes');
  return parts.join(' · ');
});
const effectiveContextType = computed(() => doc.value.contextType ?? parent.value?.contextType);
const effectiveDisplay = computed(() => ({ ...(parent.value?.display ?? {}), ...(doc.value.display ?? {}) }));
</script>

<template>
  <section class="editor">
    <header class="top">
      <div class="title">
        <h2>{{ id }}</h2>
        <span class="muted">{{ status }}</span>
        <span v-if="doc.extends" class="muted">· extends <strong>{{ doc.extends }}</strong></span>
      </div>
      <div class="actions">
        <button :disabled="busy || (!dirty && !isNew)" @click="save"><FaIcon icon="floppy-disk" /> Save draft</button>
        <button class="primary" :disabled="busy || (!info?.hasDraft && !dirty && !isNew)" @click="publish"><FaIcon icon="cloud-arrow-up" /> Publish</button>
        <button class="danger" :disabled="busy || isNew || (!info?.hasDraft && !dirty)" @click="discard"><FaIcon icon="trash-can" /> Discard</button>
      </div>
    </header>
    <Transition name="msg">
      <p v-if="message" :key="message.text" :class="message.kind" class="msg">
        <FaIcon :icon="message.kind === 'ok' ? 'circle-check' : 'circle-xmark'" /> {{ message.text }}
      </p>
    </Transition>

    <nav class="tabs">
      <button v-for="t in TABS" :key="t" :class="{ active: tab === t }" :disabled="isNew && (t === 'History' || t === 'Preview')" @click="tab = t"><FaIcon :icon="TAB_ICONS[t]" /> {{ t }}</button>
    </nav>

    <!-- Definition -->
    <div v-if="tab === 'Definition'" class="panel form">
      <fieldset>
        <legend>Catalog</legend>
        <label>Label <input :value="field('label')" @input="setField('label', ($event.target as HTMLInputElement).value)" /></label>
        <label>Category <input :value="field('category')" @input="setField('category', ($event.target as HTMLInputElement).value)" /></label>
        <label class="wide">Description <textarea rows="2" :value="field('description')" @input="setField('description', ($event.target as HTMLTextAreaElement).value)" /></label>
      </fieldset>

      <fieldset>
        <legend>Type <span v-if="!isSuper" class="muted">(superadmin)</span></legend>
        <label>Datatype
          <select :disabled="!isSuper" :value="field('datatype') ?? ''" @change="setField('datatype', ($event.target as HTMLSelectElement).value)">
            <option value="">{{ parent?.datatype ? `inherited: ${parent.datatype}` : '–' }}</option>
            <option v-for="d in DATATYPES" :key="d" :value="d">{{ d }}</option>
          </select>
        </label>
        <label>Context type
          <select :disabled="!isSuper" :value="field('contextType') ?? ''" @change="setField('contextType', ($event.target as HTMLSelectElement).value)">
            <option v-for="c in CONTEXT_TYPES" :key="c" :value="c">{{ c || (parent?.contextType ? `inherited: ${parent.contextType}` : 'global') }}</option>
          </select>
        </label>
        <label>Data source <input :disabled="!isSuper" placeholder="from context" :value="field('dataSource')" @input="setField('dataSource', ($event.target as HTMLInputElement).value)" /></label>
        <label class="check"><input type="checkbox" :disabled="!isSuper" :checked="field('abstract') === true" @change="setField('abstract', ($event.target as HTMLInputElement).checked || undefined)" /> abstract (template)</label>
      </fieldset>

      <fieldset v-if="paramRows.length">
        <legend>Parameters</legend>
        <table>
          <thead><tr><th>Name</th><th>Type</th><th>Inherited</th><th>Value</th><th></th></tr></thead>
          <tbody>
            <tr v-for="p in paramRows" :key="p.name">
              <td><strong>{{ p.name }}</strong><div class="muted small">{{ p.spec.description }}</div></td>
              <td>{{ p.spec.type ?? 'any' }}{{ p.spec.required ? ' · required' : '' }}</td>
              <td class="muted">{{ p.inherited ?? '–' }}</td>
              <td><input :disabled="p.locked" :value="p.own.value ?? ''" @input="setParam(p.name, ($event.target as HTMLInputElement).value)" /></td>
              <td class="muted small">{{ p.locked ? 'fixed' : '' }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!parent" class="muted small">Parameter definitions of root items are edited in the Document tab (superadmin).</p>
      </fieldset>

      <fieldset>
        <legend>Display defaults</legend>
        <label>Color
          <span class="row">
            <input type="color" :value="field('display.color') ?? effectiveDisplay.color ?? '#64748b'" @input="setField('display.color', ($event.target as HTMLInputElement).value)" />
            <input size="8" :placeholder="effectiveDisplay.color" :value="field('display.color')" @input="setField('display.color', ($event.target as HTMLInputElement).value)" />
          </span>
        </label>
        <label>Unit <input size="8" :placeholder="effectiveDisplay.unit" :value="field('display.unit')" @input="setField('display.unit', ($event.target as HTMLInputElement).value)" /></label>
        <label>Chart
          <select :value="field('display.chart') ?? ''" @change="setField('display.chart', ($event.target as HTMLSelectElement).value)">
            <option value="">{{ effectiveDisplay.chart ? `inherited: ${effectiveDisplay.chart}` : '–' }}</option><option>line</option><option>bar</option>
          </select>
        </label>
        <label>Axis
          <select :value="field('display.axis') ?? ''" @change="setField('display.axis', ($event.target as HTMLSelectElement).value)">
            <option value="">{{ effectiveDisplay.axis ? `inherited: ${effectiveDisplay.axis}` : 'left' }}</option><option>left</option><option>right</option>
          </select>
        </label>
        <label>Line
          <select :value="field('display.line') ?? ''" @change="setField('display.line', ($event.target as HTMLSelectElement).value)">
            <option value="">solid</option><option>dashed</option>
          </select>
        </label>
        <label>Normal range
          <span class="row">
            <input type="number" class="short" :value="field('display.normalRange')?.[0]" @input="setField('display.normalRange', [num(($event.target as HTMLInputElement).value), field('display.normalRange')?.[1]].some((x) => x !== undefined) ? [num(($event.target as HTMLInputElement).value) ?? null, field('display.normalRange')?.[1] ?? null] : undefined)" />
            –
            <input type="number" class="short" :value="field('display.normalRange')?.[1]" @input="setField('display.normalRange', [field('display.normalRange')?.[0] ?? null, num(($event.target as HTMLInputElement).value) ?? null])" />
          </span>
        </label>
      </fieldset>

      <fieldset>
        <legend>Filters <span class="muted small">(values outside are dropped)</span></legend>
        <div v-for="(f, i) in filters" :key="i" class="row">
          min <input type="number" class="short" :value="f.min" @input="setFilter(i, 'min', ($event.target as HTMLInputElement).value)" />
          max <input type="number" class="short" :value="f.max" @input="setFilter(i, 'max', ($event.target as HTMLInputElement).value)" />
          <button class="link" @click="removeFilter(i)">remove</button>
        </div>
        <button class="link" @click="addFilter"><FaIcon icon="plus" /> add filter</button>
        <p v-if="parent?.filters?.length" class="muted small">Inherited filters (applied first): {{ JSON.stringify(parent.filters) }}</p>
      </fieldset>

      <fieldset>
        <legend>Cache and limits</legend>
        <label class="check"><input type="checkbox" :checked="field('cache') === false" @change="setField('cache', ($event.target as HTMLInputElement).checked ? false : undefined)" /> no caching</label>
        <label>TTL (s) <input type="number" class="short" :disabled="field('cache') === false" :value="field('cache.ttlSeconds')" @input="setField('cache.ttlSeconds', num(($event.target as HTMLInputElement).value))" /></label>
        <label>Max rows <input type="number" class="short" :value="field('limits.maxRows')" @input="setField('limits.maxRows', num(($event.target as HTMLInputElement).value))" /></label>
        <label>Max points <input type="number" class="short" :value="field('limits.maxPoints')" @input="setField('limits.maxPoints', num(($event.target as HTMLInputElement).value))" /></label>
      </fieldset>
    </div>

    <!-- Code -->
    <div v-else-if="tab === 'Code'" class="panel">
      <template v-if="isSuper">
        <fieldset>
          <legend>Read</legend>
          <div class="row">
            <label>Kind
              <select :value="field('read.kind') ?? ''" @change="setField('read.kind', ($event.target as HTMLSelectElement).value)">
                <option value="">{{ parent?.read?.kind ? `inherited: ${parent.read.kind}` : '–' }}</option>
                <option v-for="k in KINDS" :key="k" :value="k">{{ k }}</option>
              </select>
            </label>
            <span v-if="!doc.read && parent?.read" class="muted small">Inherited from {{ doc.extends }}. Set a kind to override the read definition.</span>
          </div>
          <template v-if="doc.read?.kind === 'sql'">
            <p class="muted small">Named parameters <code>:name</code> (bound below), schema roles <code v-pre>{{cdm}}</code>; SELECT only.</p>
            <CodeEditor language="pgsql" height="180px" :model-value="field('read.sql') ?? ''" @update:model-value="setField('read.sql', $event)" />
          </template>
          <template v-else-if="doc.read?.kind === 'script'">
            <p class="muted small">Sandboxed JavaScript; bound values are <code>data</code>, return the item value.</p>
            <CodeEditor language="javascript" height="180px" :model-value="field('read.code') ?? ''" @update:model-value="setField('read.code', $event)" />
          </template>
          <div v-if="doc.read" class="grid2">
            <div>
              <div class="sub">bind <span class="muted small">name → $context.x / $params.y</span></div>
              <CodeEditor language="json" height="120px" :model-value="jsonField('read.bind')" @update:model-value="setJsonField('read.bind', $event)" />
            </div>
            <div>
              <div class="sub">result <span class="muted small">column mapping, e.g. { "t": "time", "v": "value" }</span></div>
              <CodeEditor language="json" height="120px" :model-value="jsonField('read.result')" @update:model-value="setJsonField('read.result', $event)" />
            </div>
          </div>
        </fieldset>
        <fieldset v-for="key in ['transforms', 'postprocess'] as const" :key="key">
          <legend>{{ key === 'transforms' ? 'Server transforms (sandbox)' : 'Client post-process (browser worker)' }}</legend>
          <p v-if="parent?.[key]?.length" class="muted small">{{ parent[key].length }} inherited, run first.</p>
          <div v-for="(c, i) in codeList(key)" :key="i" class="code-item">
            <CodeEditor language="javascript" height="140px" :model-value="c.code" @update:model-value="setCode(key, i, $event)" />
            <button class="link" @click="removeCode(key, i)">remove</button>
          </div>
          <button class="link" @click="addCode(key)"><FaIcon icon="plus" /> add {{ key === 'transforms' ? 'transform' : 'post-process step' }}</button>
        </fieldset>
      </template>
      <template v-else>
        <p class="muted">Code (queries, scripts, transforms) is managed by superadmins. You can change everything else; the code of this item stays as it is.</p>
        <ul v-if="serverCode" class="summary">
          <li>Read: {{ serverCode.read ? `${serverCode.read.kind}, binds ${serverCode.read.binds.join(', ') || '–'}` : parent ? 'inherited' : '–' }}</li>
          <li>Server transforms: {{ serverCode.transforms }}</li>
          <li v-if="serverCode.trusted">Runs as trusted code</li>
        </ul>
        <template v-if="codeList('postprocess').length">
          <div class="sub">Client post-process (read-only)</div>
          <CodeEditor v-for="(c, i) in codeList('postprocess')" :key="i" language="javascript" height="120px" read-only :model-value="c.code" />
        </template>
      </template>
    </div>

    <!-- Document -->
    <div v-else-if="tab === 'Document'" class="panel">
      <p class="muted small">The complete item document, validated against the item schema (hover for help, Ctrl+Space for completion).</p>
      <CodeEditor language="json" height="520px" :path="ITEM_MODEL_URI" :model-value="jsonText" @update:model-value="onJson" />
      <p v-if="jsonError" class="error small">{{ jsonError }}</p>
    </div>

    <!-- Tests -->
    <div v-else-if="tab === 'Tests'" class="panel">
      <p class="muted small">
        Fixture tests run without data access: rows go through shaping, filters, transforms and datatype validation.
        Format: <code>[{ "name", "fixture": { "rows": [...] }, "expect": { "equals": ... } }]</code>
      </p>
      <CodeEditor language="json" height="220px" :model-value="testsText" @update:model-value="setTests" />
      <button class="primary spaced" :disabled="busy" @click="runTests"><FaIcon icon="flask" /> Save and run tests</button>
      <div v-if="testReport" class="report">
        <p :class="testReport.passed === testReport.total ? 'ok' : 'error'">
          {{ testReport.passed }} / {{ testReport.total }} passed{{ testReport.version ? ` (version ${testReport.version})` : ' (draft)' }}
        </p>
        <details v-for="r in testReport.results" :key="r.name" :open="!r.ok">
          <summary :class="r.ok ? 'ok' : 'error'">{{ r.ok ? '✓' : '✗' }} {{ r.name }}<span v-if="r.error"> – {{ r.error }}</span></summary>
          <pre>{{ JSON.stringify(r.data, null, 2) }}</pre>
        </details>
      </div>
    </div>

    <!-- Preview -->
    <div v-else-if="tab === 'Preview'" class="panel">
      <PreviewPanel :item-id="id" :context-type="effectiveContextType" :display="effectiveDisplay" :before-run="saveIfDirty" />
    </div>

    <!-- History -->
    <div v-else-if="tab === 'History'" class="panel">
      <table v-if="history.length">
        <thead><tr><th>Version</th><th>Published</th><th>By</th><th></th></tr></thead>
        <tbody>
          <tr v-for="h in history" :key="h.version">
            <td>v{{ h.version }}</td>
            <td>{{ formatDateTime(h.publishedAt) }}</td>
            <td>{{ h.publishedBy }}</td>
            <td><button class="link" @click="restoreVersion(h.version)"><FaIcon icon="clock-rotate-left" /> load into editor</button></td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">Not published yet.</p>
    </div>
  </section>
</template>

<style scoped>
.editor { display: flex; flex-direction: column; min-width: 0; padding: 0 1rem 2rem; overflow: auto; }
.top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; position: sticky; top: 0; background: var(--cd-bg); padding: 0.75rem 0; z-index: 2; }
.title { display: flex; gap: 0.5rem; align-items: baseline; flex-wrap: wrap; }
h2 { margin: 0; font-size: 1.25rem; }
.actions { display: flex; gap: 0.5rem; }
.tabs { display: flex; gap: 0.25rem; border-bottom: 1px solid var(--cd-border); margin-bottom: 1rem; flex-wrap: wrap; }
.tabs button { background: none; border: none; border-bottom: 2px solid transparent; padding: 0.45rem 0.8rem; cursor: pointer; color: var(--cd-muted); font: inherit; }
.tabs button.active { color: var(--cd-text); border-bottom-color: var(--cd-accent); }
.tabs button:disabled { opacity: 0.4; cursor: default; }
.panel { display: flex; flex-direction: column; gap: 1rem; }
fieldset { border: 1px solid var(--cd-border); border-radius: 8px; padding: 0.75rem 1rem; display: flex; flex-wrap: wrap; gap: 0.75rem 1.25rem; background: var(--cd-surface); }
legend { font-weight: 600; padding: 0 0.25rem; }
.form label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.85rem; color: var(--cd-muted); }
.form label.wide { flex-basis: 100%; }
.form label.check { flex-direction: row; align-items: center; gap: 0.4rem; }
input, select, textarea { font: inherit; color: var(--cd-text); background: var(--cd-bg); border: 1px solid var(--cd-border); border-radius: 5px; padding: 0.3rem 0.45rem; }
textarea { width: 100%; resize: vertical; }
input.short { width: 6.5rem; }
input[type='color'] { padding: 0; width: 2.2rem; height: 2rem; }
.row { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; padding: 0.3rem 0.75rem 0.3rem 0; border-bottom: 1px solid var(--cd-border); font-size: 0.9rem; vertical-align: top; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; flex-basis: 100%; }
fieldset > :deep(.cd-code), .code-item { flex-basis: 100%; }
.sub { font-size: 0.85rem; margin: 0.25rem 0; }
.small { font-size: 0.78rem; }
.muted { color: var(--cd-muted); }
.ok { color: #16a34a; }
.error { color: #dc2626; white-space: pre-wrap; }
.msg { margin: 0 0 0.75rem; padding: 0.5rem 0.75rem; border-radius: 6px; background: var(--cd-surface); border: 1px solid var(--cd-border); }
.link { background: none; border: none; color: var(--cd-accent); cursor: pointer; padding: 0; font: inherit; }
.spaced { align-self: flex-start; }
.report pre { background: var(--cd-bg); padding: 0.5rem; border-radius: 6px; font-size: 0.8rem; max-height: 240px; overflow: auto; }
.summary { margin: 0; }
/* modern look */
.top { background: color-mix(in srgb, var(--cd-bg) 88%, transparent); backdrop-filter: blur(8px); }
.tabs button { display: inline-flex; align-items: center; gap: 0.4rem; box-shadow: none; border-radius: 8px 8px 0 0; }
.tabs button.active { color: var(--cd-accent); border-bottom-color: var(--cd-accent); }
fieldset { border-radius: var(--cd-radius); box-shadow: var(--cd-shadow-sm); }
.link { display: inline-flex; align-items: center; gap: 0.35rem; box-shadow: none; border: none; background: none; padding: 0; }
.msg { display: flex; gap: 0.5rem; align-items: center; box-shadow: var(--cd-shadow-sm); }
.msg.ok { border-color: color-mix(in srgb, var(--cd-ok) 40%, var(--cd-border)); color: var(--cd-ok); }
.msg.error { border-color: color-mix(in srgb, var(--cd-danger) 40%, var(--cd-border)); }
.msg-enter-active, .msg-leave-active { transition: opacity 0.2s, transform 0.25s var(--cd-ease); }
.msg-enter-from, .msg-leave-to { opacity: 0; transform: translateY(-4px); }
</style>
