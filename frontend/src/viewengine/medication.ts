// Medication model for the medication (Gantt) element: turns readable drug
// exposure rows (item DrugExposures, one row per constant-rate exposure) into
// lanes with rate segments, boli and a combined fluid input. Pure functions, no Vue.

/** One drug exposure as delivered by the item (column names, see DrugExposures). */
export interface Exposure {
  id: string;
  drug: string;
  ingredient: string | null;
  /** further ingredients of combination drugs */
  more: string[];
  route: string | null;
  start: number;
  end: number;
  dose: number | null;
  unit: string | null;
  volumeMl: number | null;
}

export type UnitKind = 'mass' | 'volume' | 'other';

export interface Segment {
  exposure: Exposure;
  start: number;
  end: number;
  bolus: boolean;
  /** dose per hour in `unit` (infusions) or total dose (boli) */
  dosePerHour: number | null;
  mlPerHour: number | null;
  /** sub-row within the lane (parallel exposures) */
  row: number;
}

export interface Lane {
  key: string;
  label: string;
  /** concentration / form, e.g. "0.1 mg/ml injectable solution" */
  detail: string;
  route: string | null;
  kind: UnitKind;
  unit: string | null;
  fluid: boolean;
  continuous: boolean;
  segments: Segment[];
  rows: number;
  maxRate: number;
}

export interface FluidSegment {
  start: number;
  end: number;
  mlPerHour: number;
  parts: { label: string; mlPerHour: number }[];
}

export interface MedicationOptions {
  /** exposures up to this duration are boli (symbol instead of a bar) */
  bolusMaxSeconds?: number;
  /** regular expression (case-insensitive) for carrier / maintenance fluids: shown in ml/h only */
  fluids?: string;
}

export const DEFAULT_FLUIDS =
  'sodium chloride|ringer|lactate|acetate|dextrose|glucose|plasma-?lyte|sterofundin|jonosteril|electrolyte|balanced|crystalloid|water for injection';

// --- units ---------------------------------------------------------------

/** UCUM / free text unit → mass in mg factor. */
const MASS: Record<string, number> = { kg: 1e6, g: 1e3, mg: 1, ug: 1e-3, mcg: 1e-3, 'µg': 1e-3, ng: 1e-6 };
const VOLUME: Record<string, number> = { l: 1000, dl: 100, ml: 1 };
const PRETTY: Record<string, string> = { '[iu]': 'IU', iu: 'IU', ui: 'IU', '[u]': 'U', u: 'U', unt: 'U', 'meq': 'mEq', '[meq]': 'mEq', mmol: 'mmol' };

const norm = (u: string | null | undefined) => (u ?? '').trim().toLowerCase();

export function unitKind(unit: string | null | undefined): UnitKind {
  const u = norm(unit);
  if (u in MASS) return 'mass';
  if (u in VOLUME) return 'volume';
  return 'other';
}

/** Readable unit name ("[iU]" → "IU", "ug" → "µg", "mL" → "ml"). */
export function prettyUnit(unit: string | null | undefined): string {
  const u = norm(unit);
  if (u === 'ug' || u === 'mcg') return 'µg';
  if (u in MASS || u in VOLUME) return u;
  return PRETTY[u] ?? unit ?? '';
}

/** Mass in mg → value in the unit that keeps it readable (µg below 1 mg, g from 1000 mg). */
function scaleMass(mg: number): [number, string] {
  const a = Math.abs(mg);
  if (a >= 1000) return [mg / 1000, 'g'];
  if (a >= 1 || a === 0) return [mg, 'mg'];
  if (a >= 1e-4) return [mg * 1000, 'µg'];
  return [mg * 1e6, 'ng'];
}

/** 3 significant digits at most, no trailing zeros, decimal point as in the browser locale. */
export function fmtNumber(v: number): string {
  if (!Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  const digits = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : a >= 0.1 ? 2 : 3;
  return Number(v.toFixed(digits)).toLocaleString(undefined, { maximumFractionDigits: digits });
}

/** An amount in `unit` → "20 mg", "50 µg", "500 ml", "5000 IU". */
export function fmtAmount(v: number, unit: string | null): string {
  if (unitKind(unit) === 'mass') {
    const [x, u] = scaleMass(v * MASS[norm(unit)]);
    return `${fmtNumber(x)} ${u}`;
  }
  if (unitKind(unit) === 'volume') return `${fmtNumber(v * VOLUME[norm(unit)])} ml`;
  return `${fmtNumber(v)} ${prettyUnit(unit)}`.trim();
}

/** A rate in `unit`/h → "50 µg/h"; with `perKg` "0.71 µg/kg/h". */
export function fmtRate(perHour: number, unit: string | null, perKg?: number | null): string {
  const value = perKg ? perHour / perKg : perHour;
  const amount = fmtAmount(value, unit);
  return `${amount}${perKg ? '/kg' : ''}/h`;
}

// --- rows → exposures -------------------------------------------------------

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const time = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN);

/**
 * Table result ({ columns, rows }) → exposures. Rows with the same id (combination
 * drugs with several drug_strength rows) are merged: the first ingredient carries the dose.
 */
export function toExposures(table: { columns: string[]; rows: unknown[][] }): Exposure[] {
  const c = (name: string) => table.columns.indexOf(name);
  const col = {
    id: c('id'), drug: c('drug'), ingredient: c('ingredient'), route: c('route'), start: c('start_time'),
    end: c('end_time'), dose: c('dose'), unit: c('dose_unit'), volume: c('volume_ml'),
  };
  const get = (r: unknown[], i: number) => (i >= 0 ? r[i] : null);
  const byId = new Map<string, Exposure>();
  for (const r of table.rows) {
    const id = String(get(r, col.id) ?? byId.size);
    const ingredient = (get(r, col.ingredient) as string | null) ?? null;
    const seen = byId.get(id);
    if (seen) {
      if (ingredient && ingredient !== seen.ingredient && !seen.more.includes(ingredient)) seen.more.push(ingredient);
      continue;
    }
    const start = time(get(r, col.start));
    if (!Number.isFinite(start)) continue;
    const endRaw = time(get(r, col.end));
    const dose = num(get(r, col.dose));
    const unit = (get(r, col.unit) as string | null) ?? null;
    // A dose in a volume unit is the volume (fluids without drug_strength).
    const volumeMl = num(get(r, col.volume)) ?? (dose !== null && unitKind(unit) === 'volume' ? dose * VOLUME[norm(unit)] : null);
    byId.set(id, {
      id,
      drug: String(get(r, col.drug) ?? ingredient ?? 'unknown drug'),
      ingredient,
      more: [],
      route: (get(r, col.route) as string | null) ?? null,
      start,
      end: Number.isFinite(endRaw) && endRaw >= start ? endRaw : start,
      dose,
      unit,
      volumeMl,
    });
  }
  return [...byId.values()];
}

// --- exposures → lanes -----------------------------------------------------

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "norepinephrine 0.1 MG/ML Injectable Solution" minus the ingredient → "0.1 mg/ml injectable solution". */
function drugDetail(drug: string, ingredient: string | null): string {
  let d = drug;
  if (ingredient && d.toLowerCase().startsWith(ingredient.toLowerCase())) d = d.slice(ingredient.length);
  return d
    .replace(/\b(MG|ML|MCG|UG|UNT|MEQ|MMOL|G|L)\b/g, (m) => (m === 'UNT' ? 'U' : m.toLowerCase()))
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[,;:-]\s*/, '')
    .replace(/^\w/, (ch) => ch.toLowerCase());
}

/** Dose form at the end of a drug name ("Ringer's lactate solution for infusion"). */
const FORM = /\s+(injectable\s+)?(solution|suspension|emulsion|infusion)(\s+for\s+(infusion|injection))?$/i;

export function buildLanes(exposures: Exposure[], opts: MedicationOptions = {}): Lane[] {
  const bolusMs = (opts.bolusMaxSeconds ?? 60) * 1000;
  const fluidRe = new RegExp(opts.fluids ?? DEFAULT_FLUIDS, 'i');
  const lanes = new Map<string, Lane>();
  for (const e of exposures) {
    const name = e.ingredient ? (e.more.length ? [e.ingredient, ...e.more].join(' / ') : e.ingredient) : e.drug;
    const key = name.toLowerCase();
    let lane = lanes.get(key);
    if (!lane) {
      const kind = unitKind(e.unit);
      const form = e.ingredient ? null : FORM.exec(name);
      lane = {
        key,
        label: capitalize(form ? name.slice(0, form.index) : name),
        detail: e.ingredient ? drugDetail(e.drug, e.ingredient) : form ? form[0].trim() : '',
        route: e.route,
        kind,
        unit: e.unit,
        fluid: kind === 'volume' || fluidRe.test(name) || fluidRe.test(e.drug),
        continuous: false,
        segments: [],
        rows: 1,
        maxRate: 0,
      };
      lanes.set(key, lane);
    }
    const hours = (e.end - e.start) / 3600e3;
    const bolus = e.end - e.start <= bolusMs;
    lane.continuous ||= !bolus;
    lane.segments.push({
      exposure: e,
      start: e.start,
      end: e.end,
      bolus,
      dosePerHour: e.dose === null ? null : bolus ? e.dose : e.dose / hours,
      mlPerHour: e.volumeMl === null || bolus ? null : e.volumeMl / hours,
      row: 0,
    });
  }
  for (const lane of lanes.values()) {
    // Parallel exposures of the same drug get their own sub-row; boli stay on row 0.
    const rowEnds: number[] = [];
    for (const s of [...lane.segments].sort((a, b) => a.start - b.start || a.end - b.end)) {
      if (s.bolus) continue;
      let row = rowEnds.findIndex((end) => end <= s.start + 1000);
      if (row < 0) row = rowEnds.push(0) - 1;
      rowEnds[row] = s.end;
      s.row = row;
    }
    lane.rows = Math.max(1, rowEnds.length);
    lane.maxRate = Math.max(0, ...lane.segments.filter((s) => !s.bolus).map((s) => laneRate(lane, s) ?? 0));
  }
  // Drugs with infusions first, then fluids, then boli only; each by first start.
  const order = (l: Lane) => (!l.continuous ? 2 : l.fluid ? 1 : 0);
  return [...lanes.values()].sort((a, b) => order(a) - order(b) || a.segments[0].start - b.segments[0].start);
}

/** The rate that drives the bar height: ml/h for fluids, dose/h otherwise. */
export function laneRate(lane: Lane, s: Segment): number | null {
  return lane.fluid ? s.mlPerHour ?? s.dosePerHour : s.dosePerHour ?? s.mlPerHour;
}

/** Rate texts of an infusion segment, most important first: dose/h, dose/kg/h (mass units), ml/h. */
export function rateParts(lane: Lane, s: Segment, weightKg: number | null): string[] {
  const parts: string[] = [];
  if (!lane.fluid && s.dosePerHour !== null && lane.kind !== 'volume') {
    parts.push(fmtRate(s.dosePerHour, lane.unit));
    if (lane.kind === 'mass' && weightKg) parts.push(fmtRate(s.dosePerHour, lane.unit, weightKg));
  }
  if (s.mlPerHour !== null) parts.push(`${fmtNumber(s.mlPerHour)} ml/h`);
  return parts;
}

/** Bolus text: "20 mg", "+500 ml". */
export function bolusText(lane: Lane, s: Segment): string {
  if (lane.fluid && s.exposure.volumeMl !== null) return `${fmtNumber(s.exposure.volumeMl)} ml`;
  if (s.exposure.dose !== null) return fmtAmount(s.exposure.dose, lane.unit);
  return s.exposure.volumeMl !== null ? `${fmtNumber(s.exposure.volumeMl)} ml` : '';
}

// --- combined fluid input ----------------------------------------------------

/**
 * Sum of all infusion rates with a known volume (drugs and fluids) as a step
 * function: consecutive intervals of constant total ml/h, zero intervals left out.
 */
export function fluidInput(lanes: Lane[]): FluidSegment[] {
  const items = lanes.flatMap((l) =>
    l.segments
      .filter((s) => !s.bolus && s.mlPerHour !== null && s.mlPerHour > 0)
      .map((s) => ({ start: s.start, end: s.end, rate: s.mlPerHour as number, label: l.label })),
  );
  const points = [...new Set(items.flatMap((i) => [i.start, i.end]))].sort((a, b) => a - b);
  const out: FluidSegment[] = [];
  for (let k = 0; k < points.length - 1; k++) {
    const [a, z] = [points[k], points[k + 1]];
    const active = items.filter((i) => i.start <= a && i.end >= z);
    const total = active.reduce((sum, i) => sum + i.rate, 0);
    if (total <= 0) continue;
    const byLabel = new Map<string, number>();
    for (const i of active) byLabel.set(i.label, (byLabel.get(i.label) ?? 0) + i.rate);
    const parts = [...byLabel].map(([label, mlPerHour]) => ({ label, mlPerHour })).sort((x, y) => y.mlPerHour - x.mlPerHour);
    const prev = out.at(-1);
    // Merge with the previous interval if it continues at the same (displayed) total.
    if (prev && prev.end === a && fmtNumber(prev.mlPerHour) === fmtNumber(total) && JSON.stringify(prev.parts) === JSON.stringify(parts)) prev.end = z;
    else out.push({ start: a, end: z, mlPerHour: total, parts });
  }
  return out;
}

/** Fluid boli (fluid lanes with a volume), for markers in the fluid lane. */
export function fluidBoli(lanes: Lane[]): { time: number; ml: number; label: string }[] {
  return lanes.filter((l) => l.fluid).flatMap((l) =>
    l.segments.filter((s) => s.bolus && (s.exposure.volumeMl ?? 0) > 0).map((s) => ({ time: s.start, ml: s.exposure.volumeMl as number, label: l.label })),
  );
}

/** Volume (ml) given within [from, to): infusions pro rata, boli in full. */
export function volumeIn(lanes: Lane[], from: number, to: number): number {
  let ml = 0;
  for (const l of lanes) {
    for (const s of l.segments) {
      if (s.bolus) {
        if (s.start >= from && s.start < to) ml += s.exposure.volumeMl ?? 0;
      } else if (s.mlPerHour !== null) {
        const overlap = Math.min(s.end, to) - Math.max(s.start, from);
        if (overlap > 0) ml += (s.mlPerHour * overlap) / 3600e3;
      }
    }
  }
  return ml;
}
