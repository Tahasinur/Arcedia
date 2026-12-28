#!/usr/bin/env node
/**
 * Runs Arcedia locally without Docker (Windows friendly).
 *   node scripts/local.mjs          databases + API + AI service + website
 *   node scripts/local.mjs --db     only the databases (for running the tests)
 *   node scripts/local.mjs --demo-timers   everything, with SafeTrade deadlines in minutes
 *
 * Databases live in `.local/` and listen on localhost only: PostgreSQL on 5433 and MongoDB on
 * 27018 (a one-node replica set, because stock reservations use transactions). Redis is off.
 * Tool locations can be overridden with PG_BIN and MONGO_BIN.
 */
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const local = join(root, '.local');
const windows = process.platform === 'win32';
const exe = (name) => (windows ? `${name}.exe` : name);
const dbOnly = process.argv.includes('--db');
if (process.argv.includes('--demo-timers')) process.env.TRADES_DEMO_TIMERS = 'true';

/** Newest `C:\Program Files\<vendor>\...\<version>\bin`, or '' to use PATH. */
function findBin(override, base, tool) {
  if (override) return override;
  if (!windows || !existsSync(base)) return '';
  const versions = readdirSync(base).sort((a, b) => parseFloat(b) - parseFloat(a));
  return (
    versions.map((v) => join(base, v, 'bin')).find((d) => existsSync(join(d, exe(tool)))) ?? ''
  );
}
const pgBin = findBin(process.env.PG_BIN, 'C:\\Program Files\\PostgreSQL', 'postgres');
// A portable MongoDB in .local/mongodb wins over an installed one (8.3 does not start on Windows 10).
const portable = join(local, 'mongodb', 'bin');
const mongoBin = findBin(
  process.env.MONGO_BIN ?? (existsSync(join(portable, exe('mongod'))) ? portable : ''),
  'C:\\Program Files\\MongoDB\\Server',
  'mongod',
);
const pg = (tool) => join(pgBin, exe(tool));

const PG_URL = 'postgres://arcedia:arcedia@127.0.0.1:5433';
const MONGO_URL = 'mongodb://127.0.0.1:27018/?directConnection=true';

const children = [];
let stopping = false;
function start(name, cmd, args, options = {}) {
  const child = spawn(cmd, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], ...options });
  const print = (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) if (line) console.log(`[${name}] ${line}`);
  };
  if (!options.quiet) {
    child.stdout.on('data', print);
    child.stderr.on('data', print);
  } else {
    child.stdout.resume();
    child.stderr.resume();
  }
  child.on('error', (error) => console.error(`[${name}] could not start: ${error.message}`));
  child.on('exit', (code) => {
    if (!stopping) console.error(`[${name}] stopped (exit code ${code})`);
  });
  children.push(child);
  return child;
}

const isOpen = (port) =>
  new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });
async function waitFor(port, name, seconds) {
  for (let i = 0; i < seconds * 4; i++) {
    if (await isOpen(port)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${name} did not open port ${port} within ${seconds} s`);
}
function run(cmd, args, stdio = 'pipe') {
  const result = spawnSync(cmd, args, { encoding: 'utf8', stdio });
  if (result.status !== 0)
    throw new Error(`${cmd} failed: ${result.error?.message ?? result.stderr}`);
}

/** An open port is not enough: a server left by a closed terminal accepts and then crashes. */
async function postgresAnswers() {
  const { default: driver } = await import('pg');
  const client = new driver.Client({
    connectionString: `${PG_URL}/postgres`,
    connectionTimeoutMillis: 5000,
  });
  client.on('error', () => undefined);
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function startPostgres() {
  const data = join(local, 'postgres');
  if (await isOpen(5433)) {
    if (await postgresAnswers()) return console.log('PostgreSQL already running on 5433');
    console.log('PostgreSQL was left in a broken state: restarting it');
    stopPostgres();
  }
  if (!existsSync(join(data, 'PG_VERSION'))) {
    const password = join(local, 'pgpass.tmp');
    writeFileSync(password, 'arcedia');
    try {
      run(pg('initdb'), [
        '-D',
        data,
        '-U',
        'arcedia',
        '-A',
        'scram-sha-256',
        '-E',
        'UTF8',
        '--locale=C',
        `--pwfile=${password}`,
      ]);
    } finally {
      rmSync(password, { force: true });
    }
  }
  // No pipes here: on Windows the server would inherit them and spawnSync would never return.
  // pg_ctl drops administrator rights, which PostgreSQL refuses to run with.
  run(
    pg('pg_ctl'),
    [
      '-D',
      data,
      '-l',
      join(local, 'postgres.log'),
      '-o',
      '-p 5433 -c listen_addresses=127.0.0.1',
      '-w',
      'start',
    ],
    'ignore',
  );
}
const stopPostgres = () =>
  spawnSync(pg('pg_ctl'), ['-D', join(local, 'postgres'), '-m', 'fast', '-w', 'stop'], {
    stdio: 'ignore',
  });

async function startMongo() {
  const data = join(local, 'mongo');
  mkdirSync(data, { recursive: true });
  if (await isOpen(27018)) console.log('MongoDB already running on 27018');
  else
    start('mongo', join(mongoBin, exe('mongod')), [
      '--dbpath',
      data,
      '--port',
      '27018',
      '--bind_ip',
      '127.0.0.1',
      '--replSet',
      'rs0',
      '--logpath',
      join(local, 'mongo.log'),
      '--logappend',
    ]);
  await waitFor(27018, 'MongoDB', 60);
  const { MongoClient } = await import('mongodb');
  const client = await MongoClient.connect(MONGO_URL);
  const admin = client.db('admin');
  try {
    await admin.command({
      replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27018' }] },
    });
  } catch (error) {
    if (error.codeName !== 'AlreadyInitialized') throw error;
  }
  let primary = false;
  for (let i = 0; i < 120; i++) {
    if ((await admin.command({ hello: 1 })).isWritablePrimary) {
      primary = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  await client.close();
  if (!primary) throw new Error('MongoDB replica set did not elect a writable primary in time');
}

async function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children.reverse()) child.kill();
  stopPostgres();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

mkdirSync(local, { recursive: true });
try {
  await Promise.all([startPostgres(), startMongo()]);
  console.log('Databases ready');
  if (!dbOnly) {
    const env = {
      ...process.env,
      NODE_ENV: 'development',
      DATABASE_URL: `${PG_URL}/postgres`,
      MONGODB_URI: MONGO_URL,
      REDIS_URL: 'disabled',
      ATLAS_SEARCH: 'false',
      INTERNAL_API_KEY: 'dev-internal-key',
      AI_URL: 'http://127.0.0.1:8000',
      SITE_URL: 'http://localhost:3000',
    };
    start('api', process.execPath, ['deploy/api/server.mjs'], { env: { ...env, PORT: '4000' } });
    await waitFor(4000, 'The API', 240);
    const ai = join(root, 'services', 'ai');
    const python = join(ai, '.venv', windows ? 'Scripts' : 'bin', exe('python'));
    if (existsSync(python)) {
      start(
        'ai',
        python,
        ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000'],
        {
          cwd: ai,
          env: {
            ...env,
            JWKS_URL: 'http://127.0.0.1:4101/.well-known/jwks.json',
            CATALOG_URL: 'http://127.0.0.1:4102',
            ORDERS_URL: 'http://127.0.0.1:4103',
            TRADES_URL: 'http://127.0.0.1:4105',
            ENGAGEMENT_URL: 'http://127.0.0.1:4106',
          },
        },
      );
    } else console.log('AI service skipped: services/ai/.venv not found');
    const web = join(root, 'apps', 'web');
    const standalone = join(web, '.next', 'standalone', 'apps', 'web', 'server.js');
    const useStandalone = existsSync(standalone);
    if (useStandalone) {
      const standaloneWeb = join(web, '.next', 'standalone', 'apps', 'web');
      const staticSrc = join(web, '.next', 'static');
      if (existsSync(staticSrc)) {
        cpSync(staticSrc, join(standaloneWeb, '.next', 'static'), { recursive: true, force: true });
      }
      const publicSrc = join(web, 'public');
      if (existsSync(publicSrc)) {
        cpSync(publicSrc, join(standaloneWeb, 'public'), { recursive: true, force: true });
      }
    }
    start(
      'web',
      process.execPath,
      useStandalone
        ? [standalone]
        : [join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '--port', '3000'],
      {
        cwd: web,
        env: {
          ...process.env,
          PORT: '3000',
          HOSTNAME: '127.0.0.1',
          GATEWAY_URL: 'http://127.0.0.1:4000',
          WEB_PROXY_KEY: 'dev-web-key',
          SITE_URL: 'http://localhost:3000',
          PUBLIC_GATEWAY_URL: 'http://localhost:4000',
        },
      },
    );
    await waitFor(3000, 'The website', 90);
    console.log('\nArcedia is ready: http://localhost:3000   (Ctrl+C stops everything)\n');
  } else {
    console.log('Ctrl+C stops the databases');
    setInterval(() => undefined, 60_000);
  }
} catch (error) {
  console.error(error.message);
  await stop();
}
