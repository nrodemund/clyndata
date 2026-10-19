<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { resolveValue } from '../context';
import type { ElementConfig } from '../types';
import type { ItemResult } from '@/items/types';
import { useItems } from '../useItems';
import { useScope } from '../scope';
import { formatDateTime, isIsoInstant, displayTimeZone } from '@/time';
import { knownIcon } from '@/icons';

const props = defineProps<{ el: ElementConfig }>();
const scope = useScope();
const { results, infos, error } = useItems(() => props.el.traces);
const icon = computed(() => knownIcon(props.el.icon) ?? 'table-list');

const fmt = (v: unknown) => {
  void displayTimeZone.value; // re-render when the display time zone changes
  if (v === null || v === undefined) return '–';
  return isIsoInstant(v) ? formatDateTime(v) : typeof v === 'object' ? JSON.stringify(v) : String(v);
};

/** Normalize any datatype into { columns, rows }. */
function asTable(r: ItemResult): { columns: string[]; rows: unknown[][] } {
  const d = r.data as any;
  if (r.datatype === 'table') return d;
  if (r.datatype === 'irregular-time-series') return { columns: ['time', 'value'], rows: d };
  if (r.datatype === 'context-list') return { columns: ['label', 'type'], rows: d.map((c: any) => [c.label ?? JSON.stringify(c.keys), c.type]) };
  return { columns: ['value'], rows: [[d]] };
}

/** Columns that are published or used internally but not shown (option "hide"). */
const hidden = computed(() => new Set(Array.isArray(props.el.hide) ? (props.el.hide as string[]) : []));

const blocks = computed(() =>
  (props.el.traces ?? []).map((t) => {
    const key = t.key ?? t.item;
    const r = results.get(key);
    const info = infos.get(key);
    const keyvalue = (props.el.layout as any)?.mode === 'keyvalue' || info?.display?.layout === 'keyvalue';
    const table = r?.ok ? asTable(r) : null;
    const shown = table ? table.columns.map((c, i) => [c, i] as const).filter(([c]) => !hidden.value.has(c)) : [];
    return { key, label: t.label ?? info?.label ?? t.item, result: r, table, shown, keyvalue };
  }),
);

const selectedRow = ref<string | null>(null);

/** Selections: a row click publishes into the enclosing view's context (master-detail). */
function select(r: ItemResult | undefined, rowIndex: number, blockKey: string) {
  const publish = props.el.publish;
  if (!publish || !scope || !r?.ok) return;
  const raw = r.datatype === 'context-list' ? (r.data as any[])[rowIndex] : null;
  const t = asTable(r);
  const row = Object.fromEntries(t.columns.map((c, i) => [c, t.rows[rowIndex][i]]));
  const pick = (path: string) => (path.startsWith('row.') ? row[path.slice(4)] : path);
  const values: Record<string, unknown> = {};
  for (const [ctxKey, path] of Object.entries(publish)) {
    if (path === 'row' && raw) Object.assign(values, { dataSource: raw.dataSource, ...raw.keys, grant: raw.grant });
    else if (typeof path === 'string') values[ctxKey] = pick(path);
    else values[ctxKey] = Object.fromEntries(Object.entries(path).map(([k, p]) => [k, pick(p)]));
  }
  selectedRow.value = `${blockKey}:${rowIndex}`;
  scope.publish(values);
}

/** autoSelect: once data arrives and nothing is selected yet, select the configured (or first) row. */
const autoDone = ref(false);
watch(
  () => blocks.value.map((b) => b.result?.ok && b.table?.rows.length),
  () => {
    const auto = props.el.autoSelect;
    if (!auto || autoDone.value || !scope || !props.el.publish) return;
    const b = blocks.value.find((x) => x.result?.ok && x.table?.rows.length);
    if (!b || !b.table) return;
    autoDone.value = true;
    if (Object.keys(props.el.publish).some((k) => scope.selected(k))) return;
    let index = 0;
    if (typeof auto === 'object') {
      const col = b.table.columns.indexOf(auto.column);
      const want = resolveValue(auto.value, scope.context.value);
      const found = col >= 0 && want !== undefined && want !== null ? b.table.rows.findIndex((row) => String(row[col]) === String(want)) : -1;
      if (found >= 0) index = found;
    }
    select(b.result, index, b.key);
  },
  { immediate: true },
);
</script>

<template>
  <section class="card cd-table fade-up">
    <header v-if="el.label" class="card-head">
      <span class="icon-badge"><FaIcon :icon="icon" /></span>
      <span>{{ el.label }}</span>
    </header>
    <div class="card-body">
    <p v-if="error" class="cd-error"><FaIcon icon="triangle-exclamation" /> {{ error }}</p>
    <div v-for="b in blocks" :key="b.key" class="cd-block">
      <div v-if="!b.result" class="sk"><span class="skeleton" /><span class="skeleton" /><span class="skeleton short" /></div>
      <p v-else-if="!b.result.ok" class="cd-error"><FaIcon icon="circle-exclamation" /> {{ b.label }}: {{ b.result.error?.message }}</p>
      <dl v-else-if="b.keyvalue && b.table && b.table.rows.length === 1" class="cd-kv">
        <template v-for="[c, i] in b.shown" :key="c">
          <dt>{{ c }}</dt>
          <dd>{{ fmt(b.table.rows[0][i]) }}</dd>
        </template>
      </dl>
      <table v-else-if="b.table">
        <thead><tr><th v-for="[c] in b.shown" :key="c">{{ c }}</th></tr></thead>
        <tbody>
          <tr
            v-for="(row, ri) in b.table.rows"
            :key="ri"
            :class="{ clickable: el.publish, selected: selectedRow === `${b.key}:${ri}` }"
            @click="select(b.result, ri, b.key)"
          >
            <td v-for="[c, ci] in b.shown" :key="c">{{ fmt(row[ci]) }}</td>
          </tr>
          <tr v-if="!b.table.rows.length"><td :colspan="b.shown.length || 1" class="cd-muted">no data</td></tr>
        </tbody>
      </table>
    </div>
    </div>
  </section>
</template>

<style scoped>
.cd-table { overflow: auto; height: 100%; }
.sk { display: grid; gap: 0.5rem; }
.sk .skeleton { height: 0.9rem; }
.sk .skeleton.short { width: 60%; }
table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
th { text-align: left; padding: 0.35rem 0.75rem 0.35rem 0; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--cd-muted); font-weight: 600; border-bottom: 1px solid var(--cd-border); }
td { text-align: left; padding: 0.4rem 0.75rem 0.4rem 0; border-bottom: 1px solid color-mix(in srgb, var(--cd-border) 60%, transparent); font-size: 0.9rem; }
tbody tr { transition: background 0.12s; }
tbody tr:hover td { background: color-mix(in srgb, var(--cd-accent) 5%, transparent); }
tr.clickable { cursor: pointer; }
tr.clickable:hover td { background: var(--cd-bg); }
tr.selected td { background: color-mix(in srgb, var(--cd-accent) 12%, transparent); }
tr.selected td:first-child { box-shadow: inset 3px 0 0 var(--cd-accent); padding-left: 0.5rem; }
.cd-kv { display: grid; grid-template-columns: max-content 1fr; gap: 0.25rem 1rem; margin: 0; }
.cd-kv dt { color: var(--cd-muted); font-size: 0.85rem; }
.cd-kv dd { font-weight: 600; }
.cd-kv dd { margin: 0; }
.cd-muted { color: var(--cd-muted); }
.cd-error { color: #dc2626; }
</style>
