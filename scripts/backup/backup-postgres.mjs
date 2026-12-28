#!/usr/bin/env node
/**
 * Automated PostgreSQL backup utility for Arcedia's 4 relational databases.
 * Dumps each database to timestamped plain SQL files with streaming SHA-256 checksums,
 * avoids leaking credentials in process argv, and prunes only timestamped backup directories.
 *
 * Usage:
 *   DATABASE_URL=postgres://user:pass@host:5432 node scripts/backup/backup-postgres.mjs \
 *     [--out ./backups/postgres] [--dbs identity,orders,payments,trades] [--retain 14]
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const windows = process.platform === 'win32';
const exe = (name) => (windows ? `${name}.exe` : name);
const DB_NAME = /^[a-zA-Z0-9_-]{1,63}$/;
const BACKUP_STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;

function findPgBin(tool) {
  if (process.env.PG_BIN) return join(process.env.PG_BIN, exe(tool));
  if (windows && existsSync('C:\\Program Files\\PostgreSQL')) {
    const versions = readdirSync('C:\\Program Files\\PostgreSQL').sort(
      (a, b) => parseFloat(b) - parseFloat(a),
    );
    const dir = versions
      .map((v) => join('C:\\Program Files\\PostgreSQL', v, 'bin'))
      .find((d) => existsSync(join(d, exe(tool))));
    if (dir) return join(dir, exe(tool));
  }
  return exe(tool);
}

function arg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

function pgConnection(rawUrl, dbName) {
  const url = new URL(rawUrl);
  const password = url.password ? decodeURIComponent(url.password) : undefined;
  url.password = '';
  url.pathname = `/${dbName}`;
  return {
    uri: url.toString(),
    env: password !== undefined ? { ...process.env, PGPASSWORD: password } : process.env,
  };
}

function hashFile(filePath) {
  return new Promise((done, fail) => {
    const hash = createHash('sha256');
    let bytes = 0;
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => {
      bytes += chunk.length;
      hash.update(chunk);
    });
    stream.on('end', () => done({ bytes, sha256: hash.digest('hex') }));
    stream.on('error', fail);
  });
}

const baseUrl = process.env.BACKUP_DATABASE_URL ?? process.env.DATABASE_URL;
if (!baseUrl) {
  console.error('Set DATABASE_URL (or BACKUP_DATABASE_URL) to the PostgreSQL server URL.');
  process.exit(1);
}

const dbs = arg('--dbs', 'identity,orders,payments,trades')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
if (dbs.length === 0 || dbs.some((db) => !DB_NAME.test(db))) {
  console.error('Invalid --dbs value: database names must match /^[a-zA-Z0-9_-]{1,63}$/.');
  process.exit(1);
}

const outRoot = resolve(arg('--out', 'backups/postgres'));
const retain = Math.max(1, Number.parseInt(arg('--retain', '14'), 10) || 14);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = join(outRoot, stamp);
mkdirSync(outDir, { recursive: true });

const pgDump = findPgBin('pg_dump');
const manifest = {
  createdAt: new Date().toISOString(),
  databases: [],
};

for (const db of dbs) {
  const conn = pgConnection(baseUrl, db);
  const file = join(outDir, `${db}.sql`);
  const result = spawnSync(
    pgDump,
    ['--no-owner', '--no-acl', '--clean', '--if-exists', '--file', file, conn.uri],
    { encoding: 'utf8', env: conn.env, stdio: ['ignore', 'ignore', 'pipe'] },
  );
  if (result.status !== 0) {
    console.error(`pg_dump failed for ${db}: ${result.error?.message ?? result.stderr}`);
    rmSync(outDir, { recursive: true, force: true });
    process.exit(1);
  }
  const { bytes, sha256 } = await hashFile(file);
  manifest.databases.push({ db, file: `${db}.sql`, bytes, sha256 });
  console.log(`Backed up ${db} (${bytes} bytes, sha256=${sha256.slice(0, 12)}…)`);
}

writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

// Retention pruning: touch ONLY timestamped backup directories created by this script.
const dirs = readdirSync(outRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory() && BACKUP_STAMP.test(d.name))
  .map((d) => d.name)
  .sort()
  .reverse();
for (const old of dirs.slice(retain)) {
  rmSync(join(outRoot, old), { recursive: true, force: true });
  console.log(`Pruned old backup ${old}`);
}
console.log(`PostgreSQL backup complete: ${outDir}`);
