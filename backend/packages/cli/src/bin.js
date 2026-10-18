#!/usr/bin/env node
// @ts-check
import { parseArgs } from 'node:util';
import { loadConfig, Runtime } from '@clyndata/core';

const USAGE = `Usage:
  clyndata init   <folder> [--pg postgres://user@host/db] [--schema cdm] [--timezone Europe/Berlin] [--name omop] [--demo] [--force]
  clyndata start  [--modules a,b,c] [--port 8080] [--config ./config]
  clyndata export --out <dir> [--drafts] [--config ./config]
  clyndata import --dir <dir> [--overwrite] [--config ./config]

  --modules    comma-separated modules to run in this process (default: config modules.enabled)
  --port       HTTP port of the gateway (default: config server.port)
  --config     configuration directory (default: $CLYNDATA_CONFIG_DIR or ./config)
  --out/--dir  folder in seed layout: items/, views/, datatypes/ (one JSON file per document)
  --drafts     export drafts instead of the latest published version where present
  --overwrite  import also documents that exist (publishes a new version if content differs)

init creates a project folder (core config, seed items/views, profiles/) outside the
program folder; start it with --config <folder> or CLYNDATA_CONFIG_DIR=<folder>.`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    modules: { type: 'string' },
    port: { type: 'string' },
    config: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
    out: { type: 'string' },
    dir: { type: 'string' },
    drafts: { type: 'boolean' },
    overwrite: { type: 'boolean' },
    pg: { type: 'string' },
    schema: { type: 'string' },
    'vocab-schema': { type: 'string' },
    timezone: { type: 'string' },
    name: { type: 'string' },
    demo: { type: 'boolean' },
    force: { type: 'boolean' },
  },
});

const command = positionals[0] ?? 'start';
if (values.help || !['start', 'export', 'import', 'init'].includes(command)) {
  console.log(USAGE);
  process.exit(values.help ? 0 : 1);
}

if (command === 'init') {
  const target = positionals[1] ?? values.config;
  if (!target) {
    console.error('clyndata init: folder required, e.g. clyndata init /data/clyndata_omop');
    process.exit(1);
  }
  const { initProject } = await import('./init.js');
  try {
    const r = initProject(target, {
      force: values.force,
      pg: values.pg,
      schema: values.schema,
      vocabSchema: values['vocab-schema'],
      timezone: values.timezone,
      name: values.name,
      demo: values.demo,
    });
    console.log(`clyndata project created in ${r.dir}`);
    console.log(`  written: ${r.written.length} files${r.skipped.length ? `, kept ${r.skipped.length} existing` : ''}`);
    for (const [k, v] of Object.entries(r.env)) console.log(`  set environment variable ${k}=${v}`);
    console.log(`\nStart it with:\n  node ${process.argv[1]} start --config ${r.dir}`);
    process.exit(0);
  } catch (err) {
    console.error(`clyndata init: ${/** @type {Error} */ (err).message}`);
    process.exit(1);
  }
}

/** @type {Record<string, any>} */
const overrides = {};
if (values.modules) overrides.modules = { enabled: values.modules.split(',').map((s) => s.trim()).filter(Boolean) };
if (values.port) overrides.server = { port: Number(values.port) };

let resolved;
try {
  resolved = loadConfig({ configDir: values.config, overrides });
} catch (err) {
  console.error(`clyndata: ${/** @type {Error} */ (err).message}`);
  process.exit(2);
}
const runtime = new Runtime(resolved);

if (command === 'export' || command === 'import') {
  const target = command === 'export' ? values.out : values.dir;
  if (!target) {
    console.error(`clyndata ${command}: --${command === 'export' ? 'out' : 'dir'} is required`);
    process.exit(1);
  }
  // Seed import on start is skipped, so `import` reports exactly what it did.
  runtime.config.seed = { ...runtime.config.seed, mode: 'off' };
  await runtime.load(['config-store']);
  await runtime.start();
  const config = runtime.services.get('config');
  const { resolve } = await import('node:path');
  if (command === 'export') {
    const files = await config.exportSeed(resolve(target), { drafts: values.drafts });
    console.log(`exported ${files.length} documents to ${resolve(target)}`);
  } else {
    const r = await config.importSeed(resolve(target), values.overwrite ? 'overwrite' : 'missing');
    console.log(`imported ${r.imported.length}, unchanged/existing ${r.skipped}, invalid ${r.invalid.length}`);
    for (const f of r.invalid) console.log(`  invalid: ${f}`);
  }
  await runtime.stop();
  process.exit(0);
}

try {
  await runtime.load();
  await runtime.start();
} catch (err) {
  runtime.logger.error('startup failed', { error: /** @type {Error} */ (err).stack ?? String(err) });
  await runtime.stop();
  process.exit(1);
}

for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
  process.once(signal, async () => {
    await runtime.stop();
    process.exit(0);
  });
}
