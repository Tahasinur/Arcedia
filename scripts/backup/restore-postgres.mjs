#!/usr/bin/env node
/**
 * Verified PostgreSQL restore utility for Arcedia backups created by backup-postgres.mjs.
 * Validates path containment and streaming SHA-256 checksums against manifest.json before
 * running psql quietly (preventing stdout maxBuffer aborts and credential leaks in argv).
 *
 * Usage:
 *   DATABASE_URL=postgres://user:pass@host:5432 node scripts/backup/restore-postgres.mjs \
 *     --from ./backups/postgres/<timestamp> --db <sourceDb> [--target-db <destDb>] --confirm
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const windows = process.platform === 'win32';
const exe = (name) => (windows ? `${name}.exe` : name);
const DB_NAME = /^[a-zA-Z0-9_-]{1,63}$/;
const SHA256_HEX = /^[a-f0-9]{64}$/;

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
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => done(hash.digest('hex')));
    stream.on('error', fail);
  });
}

const baseUrl = process.env.BACKUP_DATABASE_URL ?? process.env.DATABASE_URL;
const fromRaw = arg('--from', '').trim();
const sourceDb = arg('--db', '').trim();
const targetDb = arg('--target-db', sourceDb).trim();
const confirmed = process.argv.includes('--confirm');

if (!baseUrl || !fromRaw || !sourceDb) {
  console.error(
    'Usage: DATABASE_URL=... node scripts/backup/restore-postgres.mjs --from <backupDir> --db <name> [--target-db <dest>] --confirm',
  );
  process.exit(1);
}
if (!DB_NAME.test(sourceDb) || !DB_NAME.test(targetDb)) {
  console.error('Invalid database name: must match /^[a-zA-Z0-9_-]{1,63}$/.');
  process.exit(1);
}
if (!confirmed) {
  console.error('Refusing to restore without --confirm (destructive operation).');
  process.exit(1);
}

const fromDir = resolve(fromRaw);
const manifestPath = join(fromDir, 'manifest.json');
if (!existsSync(manifestPath)) {
  console.error(`Missing manifest.json in ${fromDir}`);
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const entry = manifest.databases?.find((d) => d.db === sourceDb);
if (!entry || typeof entry.file !== 'string' || !SHA256_HEX.test(String(entry.sha256 ?? ''))) {
  console.error(`Valid backup entry for "${sourceDb}" not found in ${manifestPath}`);
  process.exit(1);
}

const sqlPath = resolve(fromDir, entry.file);
const rel = relative(fromDir, sqlPath);
if (!rel || rel.startsWith('..') || isAbsolute(rel) || !existsSync(sqlPath)) {
  console.error(`Backup file "${entry.file}" is missing or escapes ${fromDir}`);
  process.exit(1);
}

const actualHash = await hashFile(sqlPath);
if (actualHash !== entry.sha256) {
  console.error(`Checksum mismatch for ${sqlPath}: expected ${entry.sha256}, got ${actualHash}`);
  process.exit(1);
}

const conn = pgConnection(baseUrl, targetDb);
const psql = findPgBin('psql');
const result = spawnSync(psql, ['-q', '-v', 'ON_ERROR_STOP=1', '-f', sqlPath, conn.uri], {
  encoding: 'utf8',
  env: conn.env,
  stdio: ['ignore', 'ignore', 'pipe'],
});
if (result.status !== 0) {
  console.error(`psql restore failed: ${result.error?.message ?? result.stderr}`);
  process.exit(1);
}
console.log(`Verified checksum and restored ${sourceDb} -> ${targetDb}`);
