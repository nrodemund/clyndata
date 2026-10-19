<script setup lang="ts">
import { computed, reactive } from 'vue';
import type { ElementConfig } from '../types';
import type { ItemResult } from '@/items/types';
import { useItems } from '../useItems';
import { useScope } from '../scope';
import { resolveValue } from '../context';
import { displayTimeZone, formatDateTime, isIsoInstant } from '@/time';
import { knownIcon } from '@/icons';

/**
 * Document list: shows the rows of a table item as documents (clinical notes),
 * with highlighted spans (e.g. NLP findings) and search hits.
 *
 * Options (column names of the item's table):
 *   title ("title"), date ("date"), text ("text"), meta (columns shown as badges),
 *   highlights (column with [{ start?, end?, text?, label?, kind?, title? }]),
 *   highlightQuery (e.g. "$context.q"), collapsedChars (600), empty (text).
 * kind: "present" | "absent" | "possible" | "hit" | any (color classes).
 */
interface Span { start?: number | string | null; end?: number | string | null; text?: string | null; label?: string | null; kind?: string | null; title?: string | null }
interface Piece { text: string; mark?: { kind: string; title: string } }

const props = defineProps<{ el: ElementConfig }>();
const scope = useScope();
const { results, infos, error, loading } = useItems(() => props.el.traces);
const icon = computed(() => knownIcon(props.el.icon) ?? 'file-lines');
const col = (name: string, fallback: string) => String((props.el as any)[name] ?? fallback);
const metaCols = computed(() => (Array.isArray(props.el.meta) ? (props.el.meta as string[]) : []));
const collapsedChars = computed(() => Number(props.el.collapsedChars ?? 600));
const query = computed(() => {
  const q = resolveValue(props.el.highlightQuery, scope?.context.value ?? {});
  return typeof q === 'string' ? q.trim() : '';
});
const expanded = reactive(new Set<string>());

function rowsOf(r: ItemResult | undefined): Record<string, unknown>[] {
  if (!r?.ok || r.datatype !== 'table') return [];
  const t = r.data as { columns: string[]; rows: unknown[][] };
  return t.rows.map((row) => Object.fromEntries(t.columns.map((c, i) => [c, row[i]])));
}

const fmt = (v: unknown) => {
  void displayTimeZone.value;
  if (v === null || v === undefined || v === '') return null;
  return isIsoInstant(v) ? formatDateTime(v) : String(v);
};

function spansOf(v: unknown): Span[] {
  if (Array.isArray(v)) return v as Span[];
  if (typeof v === 'string' && v.startsWith('[')) {
    try {
      return JSON.parse(v);
    } catch {
      return [];
    }
  }
  return [];
}

/** Split the text into plain and highlighted pieces. */
function pieces(text: string, spans: Span[], q: string): Piece[] {
  const ranges: { a: number; z: number; kind: string; title: string }[] = [];
  const lower = text.toLowerCase();
  for (const s of spans) {
    const snippet = s.text ?? '';
    let a = s.start === null || s.start === undefined || s.start === '' ? NaN : Number(s.start);
    let z = s.end === null || s.end === undefined || s.end === '' ? NaN : Number(s.end);
    if (Number.isFinite(a) && !Number.isFinite(z) && snippet) z = a + snippet.length;
    // Offsets that do not match the snippet: look for the snippet itself (nearest to the offset).
    if (snippet && !(Number.isFinite(a) && text.slice(a, z).toLowerCase() === snippet.toLowerCase())) {
      const found = lower.indexOf(snippet.toLowerCase(), Number.isFinite(a) ? Math.max(0, a - 40) : 0);
      const any = found >= 0 ? found : lower.indexOf(snippet.toLowerCase());
      if (any < 0) continue;
      a = any;
      z = any + snippet.length;
    }
    if (!(Number.isFinite(a) && Number.isFinite(z) && z > a)) continue;
    ranges.push({ a, z: Math.min(z, text.length), kind: s.kind ?? 'present', title: [s.label, s.title].filter(Boolean).join(' · ') });
  }
  if (q.length >= 2) {
    const ql = q.toLowerCase();
    for (let i = lower.indexOf(ql); i >= 0; i = lower.indexOf(ql, i + ql.length)) ranges.push({ a: i, z: i + ql.length, kind: 'hit', title: `search: ${q}` });
  }
  ranges.sort((x, y) => x.a - y.a || y.z - x.z);
  const out: Piece[] = [];
  let pos = 0;
  for (const r of ranges) {
    if (r.a < pos) continue; // overlapping: keep the first
    if (r.a > pos) out.push({ text: text.slice(pos, r.a) });
    out.push({ text: text.slice(r.a, r.z), mark: { kind: r.kind, title: r.title } });
    pos = r.z;
  }
  if (pos < text.length) out.push({ text: text.slice(pos) });
  return out;
}

const docs = computed(() =>
  (props.el.traces ?? []).flatMap((t) => {
    const key = t.key ?? t.item;
    return rowsOf(results.get(key)).map((row, i) => {
      const id = `${key}:${row.id ?? row.note_id ?? i}`;
      const text = String(row[col('text', 'text')] ?? '');
      const spans = spansOf(row[col('highlights', 'highlights')]);
      const long = text.length > collapsedChars.value;
      const open = expanded.has(id) || !long;
      // Collapsed: start shortly before the first highlight, so the finding is visible.
      const all = pieces(text, spans, query.value);
      let shown = all;
      if (!open) {
        let first = 0;
        let offset = 0;
        for (const p of all) {
          if (p.mark) {
            first = offset;
            break;
          }
          offset += p.text.length;
        }
        const from = Math.max(0, Math.min(first - 120, text.length - collapsedChars.value));
        shown = pieces(text.slice(from, from + collapsedChars.value), spans.map((s) => ({ ...s, start: null, end: null })), query.value);
        if (from > 0) shown.unshift({ text: '… ' });
        shown.push({ text: ' …' });
      }
      const terms = spans.filter((s) => s.label).map((s) => ({ label: String(s.label), kind: s.kind ?? 'present', title: s.title ?? '' }));
      return {
        id,
        title: fmt(row[col('title', 'title')]) ?? 'Note',
        date: fmt(row[col('date', 'date')]),
        meta: metaCols.value.map((c) => fmt(row[c])).filter((v): v is string => Boolean(v)),
        pieces: shown,
        long,
        open,
        terms,
      };
    });
  }),
);
const failures = computed(() =>
  (props.el.traces ?? []).map((t) => results.get(t.key ?? t.item)).filter((r) => r && !r.ok).map((r) => `${infos.get(r!.key)?.label ?? r!.item}: ${r!.error?.message}`),
);
const ready = computed(() => (props.el.traces ?? []).every((t) => results.has(t.key ?? t.item)));
const toggle = (id: string) => (expanded.has(id) ? expanded.delete(id) : expanded.add(id));
</script>

<template>
  <section class="card cd-docs fade-up">
    <header v-if="el.label" class="card-head">
      <span class="icon-badge"><FaIcon :icon="icon" /></span>
      <span class="title">{{ el.label }}</span>
      <FaIcon v-if="loading" icon="spinner" spin class="muted" />
      <span v-if="ready" class="badge">{{ docs.length }}</span>
    </header>
    <div class="card-body">
      <p v-if="error" class="cd-error"><FaIcon icon="triangle-exclamation" /> {{ error }}</p>
      <p v-for="f in failures" :key="f" class="cd-error"><FaIcon icon="circle-exclamation" /> {{ f }}</p>
      <div v-if="!ready" class="sk"><span class="skeleton" /><span class="skeleton" /><span class="skeleton short" /></div>
      <p v-else-if="!docs.length" class="muted empty">{{ String(el.empty ?? 'No documents') }}</p>
      <article v-for="d in docs" :key="d.id" class="doc">
        <header>
          <strong>{{ d.title }}</strong>
          <span v-if="d.date" class="muted date"><FaIcon :icon="['far', 'calendar']" /> {{ d.date }}</span>
          <span v-for="m in d.meta" :key="m" class="badge">{{ m }}</span>
        </header>
        <div v-if="d.terms.length" class="terms">
          <span v-for="(t, i) in d.terms" :key="i" class="term" :class="t.kind" :title="t.title">{{ t.label }}</span>
        </div>
        <p class="text"><template v-for="(p, i) in d.pieces" :key="i"><mark v-if="p.mark" :class="p.mark.kind" :title="p.mark.title">{{ p.text }}</mark><template v-else>{{ p.text }}</template></template></p>
        <button v-if="d.long" class="more" @click="toggle(d.id)">{{ d.open ? 'Show less' : 'Show whole note' }}</button>
      </article>
    </div>
  </section>
</template>

<style scoped>
.cd-docs { min-width: 0; }
.title { flex: 1; }
.doc { padding: 0.8rem 0; border-bottom: 1px solid color-mix(in srgb, var(--cd-border) 70%, transparent); }
.doc:last-child { border-bottom: none; }
.doc header { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.35rem; }
.date { font-size: 0.85rem; display: inline-flex; gap: 0.3rem; align-items: center; }
.text { white-space: pre-wrap; margin: 0; line-height: 1.55; font-size: 0.92rem; overflow-wrap: anywhere; }
mark { border-radius: 4px; padding: 0 2px; color: inherit; }
mark.present, .term.present { background: color-mix(in srgb, var(--cd-accent) 22%, transparent); }
mark.absent, .term.absent { background: color-mix(in srgb, var(--cd-muted) 22%, transparent); text-decoration: line-through; text-decoration-color: var(--cd-muted); }
mark.possible, .term.possible { background: color-mix(in srgb, var(--cd-warn) 25%, transparent); }
mark.hit { background: color-mix(in srgb, #facc15 55%, transparent); box-shadow: 0 0 0 1px #eab308; }
.terms { display: flex; flex-wrap: wrap; gap: 0.3rem; margin-bottom: 0.45rem; }
.term { font-size: 0.78rem; padding: 0.1rem 0.45rem; border-radius: 999px; cursor: default; }
.more { margin-top: 0.4rem; font-size: 0.82rem; padding: 0.2rem 0.6rem; }
.empty { margin: 0.5rem 0; }
.sk { display: grid; gap: 0.5rem; }
.sk .skeleton { height: 0.9rem; }
.sk .skeleton.short { width: 60%; }
.cd-error { color: var(--cd-danger); }
</style>
