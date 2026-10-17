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
  [CONCEPTS.icuVisit, 'Intensive Care', 'Visit', 'CMS Place of Service', 'ICU'],
  [CONCEPTS.male, 'MALE', 'Gender', 'Gender', 'M'],
  [CONCEPTS.female, 'FEMALE', 'Gender', 'Gender', 'F'],
];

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
  let mid = 1;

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
  return { person, visit, measurement, concept: CONCEPT_ROWS };
}

const DDL = (s) => [
  `CREATE TABLE ${s}concept (concept_id INTEGER PRIMARY KEY, concept_name VARCHAR(255), domain_id VARCHAR(20), vocabulary_id VARCHAR(20), concept_code VARCHAR(50))`,
  `CREATE TABLE ${s}person (person_id INTEGER PRIMARY KEY, gender_concept_id INTEGER, year_of_birth INTEGER, person_source_value VARCHAR(50))`,
  `CREATE TABLE ${s}visit_occurrence (visit_occurrence_id INTEGER PRIMARY KEY, person_id INTEGER, visit_concept_id INTEGER, visit_start_datetime TIMESTAMP, visit_end_datetime TIMESTAMP)`,
  `CREATE TABLE ${s}measurement (measurement_id INTEGER PRIMARY KEY, person_id INTEGER, measurement_concept_id INTEGER, measurement_datetime TIMESTAMP, value_as_number REAL, unit_concept_id INTEGER, visit_occurrence_id INTEGER)`,
  `CREATE INDEX measurement_lookup ON ${s}measurement (person_id, measurement_concept_id, measurement_datetime)`,
];

const TABLES = {
  concept: 'concept_id, concept_name, domain_id, vocabulary_id, concept_code',
  person: 'person_id, gender_concept_id, year_of_birth, person_source_value',
  visit: 'visit_occurrence_id, person_id, visit_concept_id, visit_start_datetime, visit_end_datetime',
  measurement: 'measurement_id, person_id, measurement_concept_id, measurement_datetime, value_as_number, unit_concept_id, visit_occurrence_id',
};
const TABLE_NAME = { concept: 'concept', person: 'person', visit: 'visit_occurrence', measurement: 'measurement' };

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
      `demo dataset: ${data.person.length} patients, ${data.measurement.length} measurements, times as local ${opts.timezone} → ${args.pg ? `${args.pg} (schema ${args.schema})` : resolve(args.out)}`,
    );
  }
}
