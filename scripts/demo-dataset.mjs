#!/usr/bin/env node
// Synthetic OMOP CDM subset for development and tests (no real patient data).
// Deterministic: the same --seed and --now give the same data.
//
//   node scripts/demo-dataset.mjs                         → data/demo-omop.sqlite
//   node scripts/demo-dataset.mjs --out x.sqlite --patients 5 --days 2
//   node scripts/demo-dataset.mjs --pg postgres://user@host/db [--schema cdm]
//
// Timestamps are stored as naive local times in --timezone (default Europe/Berlin),
// like many hospital warehouses; configure the data source with the same `timezone`.
import { parseArgs } from 'node:util';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { utcToZonedNaive } from '@clyndata/core';

const { values: args } = parseArgs({
  options: {
    out: { type: 'string', default: 'data/demo-omop.sqlite' },
    pg: { type: 'string' },
    schema: { type: 'string', default: 'cdm' },
    patients: { type: 'string', default: '20' },
    days: { type: 'string', default: '5' },
    seed: { type: 'string', default: '42' },
    now: { type: 'string' },
    timezone: { type: 'string', default: 'Europe/Berlin' },
    quiet: { type: 'boolean', default: false },
  },
});

/** OMOP concept ids used by the demo (and by the seed items). */
export const CONCEPTS = {
  heartRate: 3027018,
  sysBp: 3004249,
  diaBp: 3012888,
  meanBp: 3027598,
  temperature: 3020891, // stored in °F (unit 9289) to exercise item transforms
  spo2: 40762499,
  respRate: 3024171,
  urine: 3014315,
  weight: 3025315, // body weight in kg (dose per kg)
  icuVisit: 32037,
  male: 8507,
  female: 8532,
};

const CONCEPT_ROWS = [
  [CONCEPTS.heartRate, 'Heart rate', 'Measurement', 'LOINC', '8867-4'],
  [CONCEPTS.sysBp, 'Systolic blood pressure', 'Measurement', 'LOINC', '8480-6'],
  [CONCEPTS.diaBp, 'Diastolic blood pressure', 'Measurement', 'LOINC', '8462-4'],
  [CONCEPTS.meanBp, 'Mean blood pressure', 'Measurement', 'LOINC', '8478-0'],
  [CONCEPTS.temperature, 'Body temperature', 'Measurement', 'LOINC', '8310-5'],
  [CONCEPTS.spo2, 'Oxygen saturation', 'Measurement', 'LOINC', '59408-5'],
  [CONCEPTS.respRate, 'Respiratory rate', 'Measurement', 'LOINC', '9279-1'],
  [CONCEPTS.urine, 'Urine output', 'Measurement', 'LOINC', '9187-6'],
  [CONCEPTS.weight, 'Body weight', 'Measurement', 'LOINC', '29463-7'],
  [CONCEPTS.icuVisit, 'Intensive Care', 'Visit', 'CMS Place of Service', 'ICU'],
  [CONCEPTS.male, 'MALE', 'Gender', 'Gender', 'M'],
  [CONCEPTS.female, 'FEMALE', 'Gender', 'Gender', 'F'],
];

/**
 * Drugs, the OMOP way: clinical drug concepts (RxNorm-like names), their
 * ingredients and strengths (drug_strength), units as UCUM concept codes.
 * Ringer's lactate has no drug_strength row (quantity + dose_unit_source_value),
 * as is common for local fluids. Ids >= 2 000 000 000 are local concepts.
 */
const UNITS = { mg: [8576, 'milligram', 'mg'], ug: [9655, 'microgram', 'ug'], ml: [8587, 'milliliter', 'mL'], iu: [8718, 'international unit', '[iU]'], kg: [9529, 'kilogram', 'kg'] };
const IV = 4171047;
export const DRUGS = {
  norepinephrine: { id: 2000000001, name: 'norepinephrine 0.1 MG/ML Injectable Solution', ingredient: [1321341, 'norepinephrine'], num: [0.1, 'mg'] },
  propofol: { id: 2000000002, name: 'propofol 20 MG/ML Injectable Suspension', ingredient: [753626, 'propofol'], num: [20, 'mg'] },
  fentanyl: { id: 2000000003, name: 'fentanyl 0.05 MG/ML Injectable Solution', ingredient: [1154029, 'fentanyl'], num: [0.05, 'mg'] },
  heparin: { id: 2000000004, name: 'heparin sodium, porcine 1000 UNT/ML Injectable Solution', ingredient: [1367571, 'heparin'], num: [1000, 'iu'] },
  furosemide: { id: 2000000005, name: 'furosemide 10 MG/ML Injectable Solution', ingredient: [956874, 'furosemide'], num: [10, 'mg'] },
  paracetamol: { id: 2000000006, name: 'acetaminophen 10 MG/ML Injectable Solution', ingredient: [1125315, 'acetaminophen'], num: [10, 'mg'] },
  nacl: { id: 2000000007, name: 'sodium chloride 9 MG/ML Injectable Solution', ingredient: [967823, 'sodium chloride'], num: [9, 'mg'] },
  ringer: { id: 2000000008, name: "Ringer's lactate solution for infusion" },
};

function drugConceptRows() {
  const rows = [[IV, 'Intravenous', 'Route', 'SNOMED', '47625008']];
  for (const [id, name, code] of Object.values(UNITS)) rows.push([id, name, 'Unit', 'UCUM', code]);
  for (const d of Object.values(DRUGS)) {
    rows.push([d.id, d.name, 'Drug', 'RxNorm Extension', `OMOP${d.id}`]);
    if (d.ingredient) rows.push([d.ingredient[0], d.ingredient[1], 'Drug', 'RxNorm', String(d.ingredient[0])]);
  }
  return rows;
}

function drugStrengthRows() {
  return Object.values(DRUGS)
    .filter((d) => d.ingredient)
    .map((d) => [d.id, d.ingredient[0], null, null, d.num[0], UNITS[d.num[1]][0], null, UNITS.ml[0]]);
}

/** mulberry32 PRNG */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generate({ patients = 20, days = 5, seed = 42, now = Date.now(), timezone = 'Europe/Berlin' } = {}) {
  const rnd = prng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const hour = 3600e3;
  const end = Math.floor(now / (5 * 60e3)) * 5 * 60e3;
  const local = (ms) => utcToZonedNaive(new Date(ms).toISOString(), timezone).slice(0, 19);
  const person = [];
  const visit = [];
  const measurement = [];
  const drugExposure = [];
  let mid = 1;
  let did = 1;

  for (let p = 1; p <= patients; p++) {
    const male = rnd() < 0.55;
    person.push([p, male ? CONCEPTS.male : CONCEPTS.female, 1930 + Math.floor(rnd() * 70), `DEMO-${String(p).padStart(4, '0')}`]);
    // Two thirds are currently in the ICU (stay ends now), the rest were discharged earlier.
    const current = p % 3 !== 0;
    const stayHours = Math.round(days * 24 * (0.4 + 0.6 * rnd()));
    const stayEnd = current ? end : end - Math.round((2 + rnd() * 10) * 24) * hour;
    const stayStart = stayEnd - stayHours * hour;
    visit.push([p, p, CONCEPTS.icuVisit, local(stayStart), current ? null : local(stayEnd)]);

    // Baselines with a slow drift and a short deterioration episode per stay.
    const base = { hr: 70 + 25 * rnd(), sys: 110 + 30 * rnd(), temp: 98.2 + rnd(), spo2: 96 + 3 * rnd(), rr: 13 + 6 * rnd() };
    const episode = stayStart + rnd() * (stayEnd - stayStart);
    const add = (concept, t, value, unit) => measurement.push([mid++, p, concept, local(t), Math.round(value * 10) / 10, unit, p]);

    const weight = Math.round(male ? 70 + 35 * rnd() : 52 + 30 * rnd());
    add(CONCEPTS.weight, stayStart - 30 * 60e3, weight, UNITS.kg[0]);
    addDrugs({ p, stayStart, stayEnd, episode, weight, rnd, local, push: (row) => drugExposure.push([did++, ...row]) });

    for (let t = stayStart; t <= stayEnd; t += 5 * 60e3) {
      const phase = (t - stayStart) / (24 * hour);
      const sick = Math.exp(-(((t - episode) / (6 * hour)) ** 2));
      const circadian = Math.sin(2 * Math.PI * phase);
      if (rnd() < 0.02) continue; // occasional gaps
      add(CONCEPTS.heartRate, t, base.hr + 6 * circadian + 30 * sick + 3 * gauss(), 8541);
      const sys = base.sys + 5 * circadian - 25 * sick + 5 * gauss();
      const dia = sys * (0.55 + 0.05 * rnd());
      add(CONCEPTS.sysBp, t, sys, 8876);
      add(CONCEPTS.diaBp, t, dia, 8876);
      add(CONCEPTS.meanBp, t, (sys + 2 * dia) / 3, 8876);
      add(CONCEPTS.spo2, t, Math.min(100, base.spo2 - 4 * sick + gauss()), 8554);
      if ((t / (5 * 60e3)) % 3 === 0) add(CONCEPTS.respRate, t, base.rr + 8 * sick + gauss(), 8541);
      if ((t / (5 * 60e3)) % 12 === 0) {
        add(CONCEPTS.temperature, t, base.temp + 2.5 * sick + 0.3 * circadian + 0.2 * gauss(), 9289);
        add(CONCEPTS.urine, t, Math.max(0, 60 - 40 * sick + 20 * gauss()), 8587);
      }
      if (rnd() < 0.0005) add(CONCEPTS.sysBp, t + 60e3, 999, 8876); // artifact: filtered by items
    }
  }
  return { person, visit, measurement, drugExposure, drugStrength: drugStrengthRows(), concept: [...CONCEPT_ROWS, ...drugConceptRows()] };
}

/**
 * Continuous infusions as consecutive exposures with rate changes (one row per
 * constant rate, quantity = infused ml), short infusions and boli (start = end).
 */
function addDrugs({ p, stayStart, stayEnd, episode, weight, rnd, local, push }) {
  const hour = 3600e3;
  const sickAt = (t) => Math.exp(-(((t - episode) / (6 * hour)) ** 2));
  /** @param {string | null} [unit] dose_unit_source_value */
  const exposure = (drug, from, to, ml, unit = null) =>
    push([p, drug.id, local(from), local(to), Math.round(ml * 100) / 100, IV, drug.name, p, unit]);
  // Rate segments: rateAt(t) in ml/h, rounded to `step`; a new row whenever the rate changes or every `maxHours`.
  /** @type {(drug: any, from: number, to: number, rateAt: (t: number) => number, o?: { minutes?: number, step?: number, maxHours?: number, unit?: string | null }) => void} */
  const infusion = (drug, from, to, rateAt, { minutes = 60, step = 1, maxHours = 12, unit = null } = {}) => {
    let segStart = from;
    let rate = Math.max(step, Math.round(rateAt(from) / step) * step);
    for (let t = from + minutes * 60e3; ; t += minutes * 60e3) {
      const done = t >= to;
      const end = Math.min(t, to);
      const next = Math.max(step, Math.round(rateAt(end) / step) * step);
      if (done || next !== rate || end - segStart >= maxHours * hour) {
        exposure(drug, segStart, end, (rate * (end - segStart)) / hour, unit);
        segStart = end;
        rate = next;
      }
      if (done) break;
    }
  };
  // Carrier and maintenance fluids for the whole stay.
  infusion(DRUGS.nacl, stayStart, stayEnd, () => 10, { maxHours: 24 });
  infusion(DRUGS.ringer, stayStart, stayEnd, (t) => (sickAt(t) > 0.4 ? 120 : 60 + 40 * rnd()), { minutes: 120, step: 20, unit: 'mL' });
  // Norepinephrine titrated around the deterioration episode (0.05–0.3 µg/kg/min).
  if (rnd() < 0.75) {
    const from = Math.max(stayStart, episode - 3 * hour);
    const to = Math.min(stayEnd, episode + 9 * hour);
    const mlPerH = (ugKgMin) => (ugKgMin * weight * 60) / 100; // 0.1 mg/ml = 100 µg/ml
    if (to > from) infusion(DRUGS.norepinephrine, from, to, (t) => mlPerH(0.04 + 0.25 * sickAt(t)), { minutes: 30, step: 0.5 });
  }
  // Sedation: propofol + fentanyl for part of the stay.
  if (rnd() < 0.6) {
    const from = stayStart + rnd() * 6 * hour;
    const to = Math.min(stayEnd, from + (24 + rnd() * 48) * hour);
    infusion(DRUGS.propofol, from, to, () => (weight * (1.5 + 1.5 * rnd())) / 20, { minutes: 180, step: 1 });
    infusion(DRUGS.fentanyl, from, to, () => 1 + Math.round(rnd() * 4) / 2, { minutes: 240, step: 0.5 });
  }
  if (rnd() < 0.6) infusion(DRUGS.heparin, stayStart + 2 * hour, stayEnd, () => 1 + rnd(), { minutes: 360, step: 0.2, maxHours: 24 });
  // Short infusions (15 min) and boli (start = end).
  for (let t = stayStart + 2 * hour; t < stayEnd; t += 6 * hour) exposure(DRUGS.paracetamol, t, t + 15 * 60e3, 100);
  for (let t = stayStart + (4 + rnd() * 8) * hour; t < stayEnd; t += (10 + rnd() * 14) * hour) exposure(DRUGS.furosemide, t, t, 2 + 2 * Math.round(rnd()));
  if (episode > stayStart && episode < stayEnd) exposure(DRUGS.ringer, episode - hour, episode - hour + 30 * 60e3, 500, 'mL');
}

const DDL = (s) => [
  `CREATE TABLE ${s}concept (concept_id INTEGER PRIMARY KEY, concept_name VARCHAR(255), domain_id VARCHAR(20), vocabulary_id VARCHAR(20), concept_code VARCHAR(50))`,
  `CREATE TABLE ${s}person (person_id INTEGER PRIMARY KEY, gender_concept_id INTEGER, year_of_birth INTEGER, person_source_value VARCHAR(50))`,
  `CREATE TABLE ${s}visit_occurrence (visit_occurrence_id INTEGER PRIMARY KEY, person_id INTEGER, visit_concept_id INTEGER, visit_start_datetime TIMESTAMP, visit_end_datetime TIMESTAMP)`,
  `CREATE TABLE ${s}measurement (measurement_id INTEGER PRIMARY KEY, person_id INTEGER, measurement_concept_id INTEGER, measurement_datetime TIMESTAMP, value_as_number REAL, unit_concept_id INTEGER, visit_occurrence_id INTEGER)`,
  `CREATE INDEX measurement_lookup ON ${s}measurement (person_id, measurement_concept_id, measurement_datetime)`,
  `CREATE TABLE ${s}drug_exposure (drug_exposure_id INTEGER PRIMARY KEY, person_id INTEGER, drug_concept_id INTEGER, drug_exposure_start_datetime TIMESTAMP, drug_exposure_end_datetime TIMESTAMP, quantity REAL, route_concept_id INTEGER, drug_source_value VARCHAR(255), visit_occurrence_id INTEGER, dose_unit_source_value VARCHAR(50))`,
  `CREATE INDEX drug_exposure_lookup ON ${s}drug_exposure (person_id, drug_exposure_start_datetime)`,
  `CREATE TABLE ${s}drug_strength (drug_concept_id INTEGER, ingredient_concept_id INTEGER, amount_value REAL, amount_unit_concept_id INTEGER, numerator_value REAL, numerator_unit_concept_id INTEGER, denominator_value REAL, denominator_unit_concept_id INTEGER)`,
];

const TABLES = {
  concept: 'concept_id, concept_name, domain_id, vocabulary_id, concept_code',
  person: 'person_id, gender_concept_id, year_of_birth, person_source_value',
  visit: 'visit_occurrence_id, person_id, visit_concept_id, visit_start_datetime, visit_end_datetime',
  measurement: 'measurement_id, person_id, measurement_concept_id, measurement_datetime, value_as_number, unit_concept_id, visit_occurrence_id',
  drugExposure:
    'drug_exposure_id, person_id, drug_concept_id, drug_exposure_start_datetime, drug_exposure_end_datetime, quantity, route_concept_id, drug_source_value, visit_occurrence_id, dose_unit_source_value',
  drugStrength:
    'drug_concept_id, ingredient_concept_id, amount_value, amount_unit_concept_id, numerator_value, numerator_unit_concept_id, denominator_value, denominator_unit_concept_id',
};
const TABLE_NAME = {
  concept: 'concept',
  person: 'person',
  visit: 'visit_occurrence',
  measurement: 'measurement',
  drugExposure: 'drug_exposure',
  drugStrength: 'drug_strength',
};

export async function writeSqlite(file, data) {
  const { DatabaseSync } = await import('node:sqlite');
  mkdirSync(dirname(resolve(file)), { recursive: true });
  if (existsSync(file)) rmSync(file);
  const db = new DatabaseSync(file);
  for (const stmt of DDL('')) db.exec(stmt);
  db.exec('BEGIN');
  for (const [key, cols] of Object.entries(TABLES)) {
    const n = cols.split(',').length;
    const ins = db.prepare(`INSERT INTO ${TABLE_NAME[key]} (${cols}) VALUES (${Array(n).fill('?').join(', ')})`);
    for (const row of data[key]) ins.run(...row);
  }
  db.exec('COMMIT');
  db.close();
}

export async function writePostgres(url, schema, data) {
  const pg = (await import('pg')).default;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.query(`CREATE SCHEMA "${schema}"`);
    for (const stmt of DDL(`"${schema}".`)) await client.query(stmt);
    for (const [key, cols] of Object.entries(TABLES)) {
      const n = cols.split(',').length;
      const rows = data[key];
      for (let i = 0; i < rows.length; i += 1000) {
        const chunk = rows.slice(i, i + 1000);
        const ph = chunk.map((_, r) => `(${Array.from({ length: n }, (_, c) => `$${r * n + c + 1}`).join(', ')})`).join(', ');
        await client.query(`INSERT INTO "${schema}".${TABLE_NAME[key]} (${cols}) VALUES ${ph}`, chunk.flat());
      }
    }
  } finally {
    await client.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('demo-dataset.mjs')) {
  const opts = {
    patients: Number(args.patients),
    days: Number(args.days),
    seed: Number(args.seed),
    now: args.now ? Date.parse(args.now) : Date.now(),
    timezone: args.timezone,
  };
  const data = generate(opts);
  if (args.pg) await writePostgres(args.pg, args.schema, data);
  else await writeSqlite(args.out, data);
  if (!args.quiet) {
    console.log(
      `demo dataset: ${data.person.length} patients, ${data.measurement.length} measurements, ${data.drugExposure.length} drug exposures, times as local ${opts.timezone} → ${args.pg ? `${args.pg} (schema ${args.schema})` : resolve(args.out)}`,
    );
  }
}
