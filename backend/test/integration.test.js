// End-to-end tests of the backend, in-process, on the synthetic OMOP dataset.
// SQLite always; PostgreSQL (config store + data source) when CLYNDATA_TEST_PG_URL is set,
// e.g. postgres://postgres@127.0.0.1:55432/clyndata_config_test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, Runtime } from '@clyndata/core';
import { generate, writeSqlite, writePostgres } from '../../scripts/demo-dataset.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const NOW = Date.parse('2026-10-17T07:27:00Z'); // fixed: CEST (+02:00) in Europe/Berlin
const PG = process.env.CLYNDATA_TEST_PG_URL;

/** Start a runtime on port 0 with a temp config dir; returns helpers. */
async function startRuntime(configDir) {
  const { config } = loadConfig({ configDir, env: {} });
  const runtime = new Runtime({ config, configDir });
  await runtime.load();
  await runtime.start();
  const { port } = runtime.services.get('gateway').address();
  const base = `http://127.0.0.1:${port}/api`;
  let token = null;
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const ndjson = res.headers.get('content-type')?.includes('ndjson');
    return { status: res.status, headers: res.headers, body: ndjson ? text.trim().split('\n').map((l) => JSON.parse(l)) : JSON.parse(text) };
  };
  return {
    runtime,
    call,
    setToken: (t) => (token = t),
    query: async (grant, context, requests, extra = {}) =>
      Object.fromEntries((await call('POST', '/items/query', { grant, context, requests, ...extra })).body.map((r) => [r.key, r])),
  };
}

/** @param {string} sql */
async function pgExec(sql) {
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: PG });
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
}

const window6h = { from: new Date(NOW - 6 * 3600e3).toISOString(), to: new Date(NOW).toISOString() };

for (const backend of PG ? ['sqlite', 'postgres'] : ['sqlite']) {
  test(`${backend}: items, grants, versions, views, limits, time zones`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), `clyndata-it-${backend}-`));
    cpSync(join(REPO, 'config/seed'), join(dir, 'seed'), { recursive: true });
    const data = generate({ patients: 3, days: 2, now: NOW, timezone: 'Europe/Berlin' });
    const schema = `cdm_it_${process.pid}`;
    /** @type {any} */
    const cfg = {
      server: { host: '127.0.0.1', port: 0 },
      mode: 'minimal',
      auth: { autoLogin: true },
      admin: { enabled: false },
      audit: { file: 'audit.jsonl' },
      logging: { level: 'silent' },
      seed: { dir: 'seed', mode: 'missing' },
      modules: { 'script-runner': { poolSize: 1 } },
    };
    if (backend === 'sqlite') {
      await writeSqlite(join(dir, 'demo.sqlite'), data);
      cfg.connections = { demo: { kind: 'sql', dialect: 'sqlite', file: 'demo.sqlite' } };
      cfg.dataSources = { demo: { connection: 'demo', profile: 'omop-cdm-5.4', schemas: { cdm: 'cdm' }, timezone: 'Europe/Berlin' } };
    } else {
      await writePostgres(PG, schema, data);
      // Own config schema per run, so repeated local runs start from a fresh config store.
      await pgExec(`CREATE SCHEMA IF NOT EXISTS "cfg_${schema}"`);
      const cfgUrl = new URL(PG);
      cfgUrl.searchParams.set('options', `-c search_path=cfg_${schema}`);
      cfg.configStore = { driver: 'postgres', url: cfgUrl.toString() };
      cfg.connections = { demo: { kind: 'sql', dialect: 'postgres', url: PG } };
      cfg.dataSources = { demo: { connection: 'demo', profile: 'omop-cdm-5.4', schemas: { cdm: schema }, timezone: 'Europe/Berlin' } };
    }
    writeFileSync(join(dir, 'clyndata.json'), JSON.stringify(cfg));

    let app = await startRuntime(dir);
    t.after(async () => {
      await app.runtime.stop();
      if (backend === 'postgres') {
        await pgExec(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await pgExec(`DROP SCHEMA IF EXISTS "cfg_${schema}" CASCADE`);
      }
    });

    // --- session, request ids, error format ---
    const login = await app.call('POST', '/session', {});
    assert.equal(login.status, 200);
    assert.match(login.headers.get('x-request-id'), /^[\w-]{36}$/);
    app.setToken(login.body.token);
    const nope = await app.call('GET', '/nope');
    assert.equal(nope.status, 404);
    assert.equal(nope.body.error.code, 'not_found');
    assert.ok(nope.body.requestId);

    // --- typed grants ---
    const grant = (await app.call('POST', '/grants', { type: 'patient', keys: { dataSource: 'demo', patientid: '1' } })).body;
    assert.deepEqual(grant.keys, { dataSource: 'demo', patientid: 1 });
    const bad = await app.call('POST', '/grants', { type: 'patient', keys: { dataSource: 'demo', patientid: '1 OR 1=1' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'invalid_context_key');
    assert.equal((await app.call('POST', '/grants', { type: 'patient', keys: { dataSource: 'nope', patientid: 1 } })).status, 404);

    // --- items: data, time zones, transforms, downsampling ---
    const ctx = { patientid: 1, timerange: window6h };
    let r = await app.query(grant.id, ctx, [
      { key: 'sys', item: 'RR_Art_Syst' },
      { key: 'hr', item: 'HeartRate', maxPoints: 20 },
      { key: 'temp', item: 'BodyTemperature' },
      { key: 'demo', item: 'PatientDemographics' },
      { key: 'stays', item: 'IcuStays' },
      { key: 'abstract', item: 'GenericVitalSignal' },
    ]);
    assert.ok(r.sys.ok, JSON.stringify(r.sys.error));
    const times = r.sys.data.map(([tt]) => Date.parse(tt));
    assert.ok(r.sys.data.every(([tt]) => tt.endsWith('Z')), 'UTC ISO times');
    assert.ok(Math.min(...times) >= Date.parse(window6h.from) && Math.max(...times) < Date.parse(window6h.to));
    // The source stores local Berlin time; the newest value must be ~now in UTC (not shifted by +2h).
    const lastLocal = data.measurement.filter((m) => m[1] === 1 && m[2] === 3004249 && m[4] !== 999).map((m) => m[3]).sort().at(-1);
    assert.equal(Math.max(...times), Date.parse(lastLocal.replace(' ', 'T') + '+02:00'));
    assert.ok(r.sys.data.every(([, v]) => v < 300), 'artifacts filtered');
    assert.equal(r.hr.data.length, 20);
    assert.ok(r.hr.downsampled.from > 20);
    assert.ok(r.temp.data.every(([, v]) => v > 34 && v < 43), '°F converted to °C');
    assert.deepEqual(r.demo.data.columns, ['mrn', 'year_of_birth', 'sex']);
    assert.ok(r.stays.data.rows[0][1].endsWith('Z'), 'table time columns normalized');
    assert.equal(r.abstract.error.code, 'abstract_item');

    // --- medication: readable drug exposures and the latest body weight ---
    r = await app.query(grant.id, ctx, [
      { key: 'drugs', item: 'DrugExposures' },
      { key: 'weight', item: 'BodyWeight' },
    ]);
    assert.ok(r.drugs.ok, JSON.stringify(r.drugs.error));
    const col = (name) => r.drugs.data.columns.indexOf(name);
    const rows = r.drugs.data.rows;
    const norepi = rows.find((row) => row[col('ingredient')] === 'norepinephrine');
    const ringer = rows.find((row) => row[col('drug')].startsWith('Ringer'));
    assert.ok(norepi && ringer, 'drug and fluid rows in the window');
    assert.ok(norepi[col('start_time')].endsWith('Z') && norepi[col('end_time')].endsWith('Z'));
    assert.equal(norepi[col('dose_unit')], 'mg');
    // 0.1 mg/ml: dose = 0.1 × infused ml
    assert.ok(Math.abs(Number(norepi[col('dose')]) - 0.1 * Number(norepi[col('volume_ml')])) < 1e-6);
    assert.equal(ringer[col('dose_unit')], 'mL', 'drugs without drug_strength use dose_unit_source_value');
    assert.equal(Number(ringer[col('volume_ml')]), Number(ringer[col('dose')]));
    assert.ok(rows.every((row) => Date.parse(row[col('start_time')]) < Date.parse(window6h.to)));
    assert.equal(r.weight.data.length, 1);
    assert.ok(r.weight.data[0][1] > 40 && r.weight.data[0][1] < 120);

    // cache: identical request is served from the cache
    r = await app.query(grant.id, ctx, [{ key: 'sys', item: 'RR_Art_Syst' }]);
    assert.equal(r.sys.cached, true);

    // narrowing only
    r = await app.query(grant.id, { patientid: 2 }, [{ key: 'sys', item: 'RR_Art_Syst' }]);
    assert.equal(r.sys.error.code, 'context_expansion');

    // --- versioning and save rules ---
    await app.call('POST', '/session/mode', { level: 'admin' });
    const draft = await app.call('PUT', '/items/RR_Art_Syst/draft', {
      extends: 'GenericVitalSignal', label: 'Systolic (draft)', params: { conceptId: { value: 3004249 } }, display: { color: '#000000' },
    });
    assert.equal(draft.status, 200, JSON.stringify(draft.body));
    assert.equal((await app.call('GET', '/items/RR_Art_Syst')).body.label, 'Arterial blood pressure, systolic', 'drafts are invisible');
    assert.equal((await app.call('GET', '/items/RR_Art_Syst?draft=1')).body.label, 'Systolic (draft)');
    const pub = await app.call('POST', '/items/RR_Art_Syst/publish');
    assert.ok(pub.body.version >= 2);
    assert.equal((await app.call('GET', '/items/RR_Art_Syst')).body.label, 'Systolic (draft)');
    const temp = (await app.call('GET', '/items/BodyTemperature?draft=0')).body;
    assert.equal(temp.transforms, undefined, 'admins do not see server code');
    const codeChange = await app.call('PUT', '/items/BodyTemperature/draft', { extends: 'GenericVitalSignal', transforms: [] });
    assert.equal(codeChange.status, 403);
    assert.equal(codeChange.body.error.code, 'code_requires_superadmin');
    const typo = await app.call('PUT', '/items/X/draft', { extends: 'GenericVitalSignal', colour: 'red' });
    assert.equal(typo.status, 400);
    assert.equal(typo.body.error.code, 'invalid_config');

    // Item Studio flow as admin: edit the raw document of an item with hidden server code
    const raw = (await app.call('GET', '/items/BodyTemperature/doc?draft=1')).body;
    assert.equal(raw.doc.transforms, undefined, 'server code hidden from admins');
    assert.equal(raw.doc.serverCode.transforms, 1);
    assert.ok(raw.doc.tests.length, 'admins see tests');
    const edited = await app.call('PUT', '/items/BodyTemperature/draft', { ...raw.doc, display: { ...raw.doc.display, color: '#ff8800' } });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    const tested = (await app.call('POST', '/items/BodyTemperature/test?draft=1')).body;
    assert.equal(tested.passed, tested.total, 'hidden transform kept in the draft');
    await app.call('POST', '/session/mode', { level: 'superadmin' });
    assert.equal((await app.call('GET', '/items/BodyTemperature/doc?draft=1')).body.doc.transforms.length, 1);
    await app.call('POST', '/session/mode', { level: 'admin' });
    assert.equal((await app.call('DELETE', '/items/BodyTemperature/draft')).body.deleted, false);
    await app.call('PUT', '/items/Scratch/draft', { extends: 'HeartRate', label: 'scratch' });
    assert.equal((await app.call('DELETE', '/items/Scratch/draft')).body.deleted, true, 'never published: discard deletes');
    assert.equal((await app.call('GET', '/items/Scratch/doc')).status, 404);

    // limits: a child item with a tiny maxRows (superadmin, since limits are allowed for admins too)
    await app.call('PUT', '/items/HR_Limited/draft', { extends: 'HeartRate', limits: { maxRows: 5 } });
    await app.call('POST', '/items/HR_Limited/publish');
    r = await app.query(grant.id, ctx, [{ key: 'hr', item: 'HR_Limited' }]);
    assert.equal(r.hr.status, 413);
    assert.equal(r.hr.error.code, 'too_many_rows');

    // --- views: inheritance and validation ---
    const vitals = (await app.call('GET', '/views/VitalsPlot')).body;
    assert.equal(vitals.body.renderer, 'uplot');
    assert.equal(vitals.body.traces.length, 4);
    assert.equal(vitals.body.options.height, 320, 'inherited option');
    assert.equal(vitals.body.options.axes.left.label, 'mmHg · /min', 'overridden option');
    assert.deepEqual(vitals.lineage.map((l) => l.id), ['GenericPlotView[uPlot]', 'VitalsPlot']);
    assert.equal((await app.call('GET', `/views/${encodeURIComponent('VitalsPlot[plotly]')}`)).body.body.renderer, 'plotly');
    await app.call('POST', '/session/mode', { level: 'editor' });
    assert.equal((await app.call('PUT', '/views/Broken/draft', { body: { type: 'vbox' }, colour: 1 })).status, 400);
    assert.equal((await app.call('PUT', '/items/Y/draft', { extends: 'HeartRate' })).status, 403, 'editors cannot edit items');

    // --- sessions and grants survive a restart ---
    await app.runtime.stop();
    app = await startRuntime(dir);
    app.setToken(login.body.token);
    r = await app.query(grant.id, ctx, [{ key: 'sys', item: 'RR_Art_Syst' }]);
    assert.ok(r.sys.ok, 'session and grant still valid after restart');
  });
}
