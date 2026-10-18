// @ts-check
import { existsSync, mkdirSync, writeFileSync, cpSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertValid, SCHEMAS } from '@clyndata/core';

/** Root of the clyndata installation (program files, not a project). */
export const INSTALL_DIR = fileURLToPath(new URL('../../../../', import.meta.url));

/**
 * @typedef {object} InitOptions
 * @property {boolean} [force]     overwrite an existing clyndata.json and seed files
 * @property {string} [pg]         PostgreSQL URL of the target dataset (password is moved to an env var)
 * @property {string} [schema]     schema of the OMOP tables (default "cdm")
 * @property {string} [vocabSchema] schema of the vocabulary tables (default: same as schema)
 * @property {string} [timezone]   time zone of timestamps stored without zone (default "UTC")
 * @property {string} [name]       data source id (default "omop", or "demo" with --demo)
 * @property {boolean} [demo]      add the synthetic demo dataset of this installation as data source
 */

/**
 * Create a project folder: core config file, seed (items, views), profiles
 * folder for project profiles / overrides, README and .gitignore.
 * @param {string} target
 * @param {InitOptions} [opts]
 * @returns {{ dir: string, written: string[], skipped: string[], env: Record<string, string> }}
 */
export function initProject(target, opts = {}) {
  const dir = resolve(target);
  const configFile = join(dir, 'clyndata.json');
  if (existsSync(configFile) && !opts.force) {
    throw new Error(`${configFile} already exists (use --force to overwrite)`);
  }
  mkdirSync(dir, { recursive: true });
  /** @type {string[]} */
  const written = [];
  /** @type {string[]} */
  const skipped = [];
  /** @type {Record<string, string>} */
  const env = {};
  const write = (/** @type {string} */ rel, /** @type {string} */ content, overwrite = Boolean(opts.force)) => {
    const file = join(dir, rel);
    if (existsSync(file) && !overwrite) return void skipped.push(rel);
    writeFileSync(file, content);
    written.push(rel);
  };

  /** @type {Record<string, any>} */
  const connections = {};
  /** @type {Record<string, any>} */
  const dataSources = {};
  if (opts.pg) {
    const id = opts.name ?? 'omop';
    const url = new URL(opts.pg);
    if (!/^postgres(ql)?:$/.test(url.protocol)) throw new Error('--pg must be a postgres:// URL');
    const envName = `CLYNDATA_${id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_DB_PASSWORD`;
    /** @type {Record<string, any>} */
    const conn = {
      kind: 'sql',
      dialect: 'postgres',
      host: url.hostname,
      ...(url.port ? { port: Number(url.port) } : {}),
      database: decodeURIComponent(url.pathname.replace(/^\//, '')),
      ...(url.username ? { user: decodeURIComponent(url.username) } : {}),
    };
    if (url.password) {
      // Never write the password into the config file.
      conn.password = { env: envName };
      env[envName] = '<the database password>';
    }
    const sslmode = url.searchParams.get('sslmode');
    if (sslmode && sslmode !== 'disable') conn.tls = { required: true, rejectUnauthorized: sslmode === 'verify-full' };
    connections[`${id}-db`] = conn;
    const schema = opts.schema ?? 'cdm';
    dataSources[id] = {
      label: `${id} (OMOP, PostgreSQL)`,
      connection: `${id}-db`,
      profile: 'omop-cdm-5.4',
      schemas: { cdm: schema, vocabulary: opts.vocabSchema ?? schema },
      timezone: opts.timezone ?? 'UTC',
    };
  }
  if (opts.demo) {
    const id = opts.pg ? 'demo' : (opts.name ?? 'demo');
    connections[`${id}-sqlite`] = { kind: 'sql', dialect: 'sqlite', file: join(INSTALL_DIR, 'data', 'demo-omop.sqlite') };
    dataSources[id] = {
      label: 'Demo ICU (synthetic OMOP)',
      connection: `${id}-sqlite`,
      profile: 'omop-cdm-5.4',
      schemas: { cdm: 'cdm' },
      timezone: 'Europe/Berlin',
    };
  }

  const config = {
    $schema: pathToFileURL(join(INSTALL_DIR, 'backend/packages/core/src/schemas/core-config.schema.json')).href,
    instance: { name: basename(dir).replace(/[^\w.-]/g, '-').slice(0, 64) || 'clyndata' },
    server: { host: '127.0.0.1', port: 8080 },
    mode: 'minimal',
    auth: { superuser: { name: 'admin' }, autoLogin: true },
    admin: { enabled: true, host: '127.0.0.1', port: 8090 },
    connections,
    dataSources,
    seed: { dir: 'seed', mode: 'missing' },
    logging: { level: 'info', format: 'pretty' },
  };
  assertValid(SCHEMAS.coreConfig, config, 'generated core config');
  write('clyndata.json', JSON.stringify(config, null, 2) + '\n', true);

  // Seed: the shipped items and views as a starting point for the project.
  for (const kind of ['items', 'views', 'datatypes']) {
    const from = join(INSTALL_DIR, 'config', 'seed', kind);
    if (!existsSync(from)) continue;
    mkdirSync(join(dir, 'seed', kind), { recursive: true });
    for (const f of readdirSync(from).filter((f) => f.endsWith('.json'))) {
      const rel = join('seed', kind, f);
      if (existsSync(join(dir, rel)) && !opts.force) {
        skipped.push(rel);
        continue;
      }
      cpSync(join(from, f), join(dir, rel));
      written.push(rel);
    }
  }

  mkdirSync(join(dir, 'profiles'), { recursive: true });
  write(
    'profiles/README.md',
    `# Project profiles

Built-in profiles (e.g. \`omop-cdm-5.4\`) come with clyndata. Put JSON files here to
add profiles, or to override a built-in one with the same \`id\`, e.g. for a local
OMOP variant. Data sources select a profile with \`"profile": "<id>"\`.
`,
  );
  write(
    '.gitignore',
    `# runtime state of this project (config store, audit log, machine-specific overrides)
clyndata.config.sqlite
clyndata.config.sqlite-*
audit*.jsonl
local.json
`,
  );
  write(
    'README.md',
    `# clyndata project: ${config.instance.name}

Start clyndata with this folder:

\`\`\`bash
node ${join(INSTALL_DIR, 'backend/packages/cli/src/bin.js')} start --config ${dir}
# or: CLYNDATA_CONFIG_DIR=${dir} npm start   (in the clyndata folder)
\`\`\`

| Path | Content |
| --- | --- |
| \`clyndata.json\` | core config: server, connections, data sources, auth, limits |
| \`local.json\` | optional machine-specific overrides (not in git) |
| \`seed/\` | items and views imported on first start (\`seed.mode\`) |
| \`profiles/\` | project data-model profiles / overrides |
| \`clyndata.config.sqlite\` | config store (created on start; drafts, versions, sessions) |

Secrets belong in environment variables or files, e.g. \`"password": { "env": "NAME" }\`.
Export what was edited in the frontend back into files with
\`bin.js export --out ${join(dir, 'seed')} --config ${dir}\`.
`,
  );
  return { dir, written, skipped, env };
}
