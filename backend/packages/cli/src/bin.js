#!/usr/bin/env node
// @ts-check
import { parseArgs } from 'node:util';
import { loadConfig, Runtime } from '@clyndata/core';

const USAGE = `Usage: clyndata start [--modules a,b,c] [--port 8080] [--config ./config]

  --modules  comma-separated modules to run in this process (default: config modules.enabled)
  --port     HTTP port of the gateway (default: config server.port)
  --config   configuration directory (default: $CLYNDATA_CONFIG_DIR or ./config)`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    modules: { type: 'string' },
    port: { type: 'string' },
    config: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

const command = positionals[0] ?? 'start';
if (values.help || command !== 'start') {
  console.log(USAGE);
  process.exit(values.help ? 0 : 1);
}

/** @type {Record<string, any>} */
const overrides = {};
if (values.modules) overrides.modules = { enabled: values.modules.split(',').map((s) => s.trim()).filter(Boolean) };
if (values.port) overrides.server = { port: Number(values.port) };

const runtime = new Runtime(loadConfig({ configDir: values.config, overrides }));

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
