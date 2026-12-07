// Adds a "Medication" tab (view MedicationChart) to the patient view of each data source
// of a clyndata project. Run from the program folder:
//   node scripts/add-medication-tab.mjs /data/projectdata/clyndata
// Idempotent: views that already contain MedicationChart are left alone.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const project = process.argv[2];
if (!project || !existsSync(join(project, 'clyndata.json'))) throw new Error('usage: node scripts/add-medication-tab.mjs <project folder>');
const cli = (...args) => execFileSync(process.execPath, ['--no-warnings', 'backend/packages/cli/src/bin.js', ...args, '--config', project], { encoding: 'utf8' });

const config = JSON.parse(readFileSync(join(project, 'clyndata.json'), 'utf8'));
const views = new Set(Object.values(config.dataSources ?? {}).map((ds) => ds.defaultView ?? 'PatientOverview'));
for (const ds of Object.values(config.dataSources ?? {})) {
  const pinned = ds.pinnedPatients;
  const entries = Array.isArray(pinned) ? pinned : Array.isArray(pinned?.entries) ? pinned.entries : [];
  for (const p of entries) if (p?.view) views.add(p.view);
}

const exported = mkdtempSync(join(tmpdir(), 'clyndata-export-'));
cli('export', '--out', exported);
const out = mkdtempSync(join(tmpdir(), 'clyndata-medtab-'));
mkdirSync(join(out, 'views'));

const TAB = { type: 'tab', label: 'Medication', icon: 'pills', children: [{ type: 'view', ref: 'MedicationChart' }] };
const walk = (el, fn) => { if (el && typeof el === 'object') { fn(el); for (const c of el.children ?? []) walk(c, fn); } };
let changed = 0;
for (const id of views) {
  const file = join(exported, 'views', `${id}.json`);
  if (!existsSync(file)) { console.log(`- ${id}: not found in the config store, skipped`); continue; }
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  let has = false;
  /** @type {any} */
  let tabs = null;
  walk(doc.body, (el) => { if (el.type === 'view' && el.ref === 'MedicationChart') has = true; if (!tabs && el.type === 'tabs') tabs = el; });
  if (has) { console.log(`- ${id}: has the Medication tab already`); continue; }
  if (tabs) {
    tabs.children = tabs.children ?? [];
    tabs.children.splice(Math.min(1, tabs.children.length), 0, TAB);
    console.log(`- ${id}: Medication tab added`);
  } else if (doc.body && Array.isArray(doc.body.children)) {
    doc.body.children.push({ type: 'view', ref: 'MedicationChart' });
    console.log(`- ${id}: no tabs, MedicationChart appended at the end`);
  } else { console.log(`- ${id}: unexpected layout, skipped (add the tab in config mode)`); continue; }
  writeFileSync(join(out, 'views', `${id}.json`), JSON.stringify(doc, null, 2));
  changed++;
}
if (changed) process.stdout.write(cli('import', '--dir', out, '--overwrite').split('\n').filter((l) => l.startsWith('imported')).join('\n') + '\n');
