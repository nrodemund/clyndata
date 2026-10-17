<script setup lang="ts">
import { computed } from 'vue';
import type { ElementConfig } from '../types';
import type { ItemResult } from '@/items/types';
import { useItems } from '../useItems';
import { useScope } from '../scope';
import { formatDateTime, isIsoInstant, displayTimeZone } from '@/time';

const props = defineProps<{ el: ElementConfig }>();
const scope = useScope();
const { results, infos, error } = useItems(() => props.el.traces);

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

const blocks = computed(() =>
  (props.el.traces ?? []).map((t) => {
    const key = t.key ?? t.item;
    const r = results.get(key);
    const info = infos.get(key);
    const keyvalue = (props.el.layout as any)?.mode === 'keyvalue' || info?.display?.layout === 'keyvalue';
    return { key, label: t.label ?? info?.label ?? t.item, result: r, table: r?.ok ? asTable(r) : null, keyvalue };
  }),
);

/** Selections: a row click publishes into the enclosing view's context (master-detail). */
function select(r: ItemResult | undefined, rowIndex: number) {
  const publish = props.el.publish;
  if (!publish || !scope || !r?.ok) return;
  const raw = r.datatype === 'context-list' ? (r.data as any[])[rowIndex] : null;
  const t = asTable(r);
  const row = Object.fromEntries(t.columns.map((c, i) => [c, t.rows[rowIndex][i]]));
  const values: Record<string, unknown> = {};
  for (const [ctxKey, path] of Object.entries(publish)) {
    if (path === 'row' && raw) Object.assign(values, { dataSource: raw.dataSource, ...raw.keys, grant: raw.grant });
    else values[ctxKey] = path.startsWith('row.') ? row[path.slice(4)] : path;
  }
  scope.publish(values);
}
</script>

<template>
  <section class="cd-table">
    <div v-if="el.label" class="cd-title">{{ el.label }}</div>
    <p v-if="error" class="cd-error">{{ error }}</p>
    <div v-for="b in blocks" :key="b.key" class="cd-block">
      <p v-if="!b.result" class="cd-muted">Loading {{ b.label }} …</p>
      <p v-else-if="!b.result.ok" class="cd-error">{{ b.label }}: {{ b.result.error?.message }}</p>
      <dl v-else-if="b.keyvalue && b.table && b.table.rows.length === 1" class="cd-kv">
        <template v-for="(c, i) in b.table.columns" :key="c">
          <dt>{{ c }}</dt>
          <dd>{{ fmt(b.table.rows[0][i]) }}</dd>
        </template>
      </dl>
      <table v-else-if="b.table">
        <thead><tr><th v-for="c in b.table.columns" :key="c">{{ c }}</th></tr></thead>
        <tbody>
          <tr v-for="(row, ri) in b.table.rows" :key="ri" :class="{ clickable: el.publish }" @click="select(b.result, ri)">
            <td v-for="(v, ci) in row" :key="ci">{{ fmt(v) }}</td>
          </tr>
          <tr v-if="!b.table.rows.length"><td :colspan="b.table.columns.length" class="cd-muted">no data</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.cd-table { background: var(--cd-surface); border: 1px solid var(--cd-border); border-radius: 8px; padding: 0.75rem 1rem; overflow: auto; }
.cd-title { font-weight: 600; margin-bottom: 0.5rem; }
table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 0.3rem 0.75rem 0.3rem 0; border-bottom: 1px solid var(--cd-border); font-size: 0.9rem; }
tr.clickable { cursor: pointer; }
tr.clickable:hover td { background: var(--cd-bg); }
.cd-kv { display: grid; grid-template-columns: max-content 1fr; gap: 0.25rem 1rem; margin: 0; }
.cd-kv dt { color: var(--cd-muted); }
.cd-kv dd { margin: 0; }
.cd-muted { color: var(--cd-muted); }
.cd-error { color: #dc2626; }
</style>
