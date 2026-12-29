#!/usr/bin/env node
/**
 * Automated MongoDB archive backup utility for Arcedia's document stores (catalog, engagement, ai).
 * Isolates connection URI credentials in a 0600 temp config file (never passed in process argv),
 * streams SHA-256 verification, and prunes only timestamped backup directories.
 *
 * Usage:
 *   MONGODB_URI=mongodb://127.0.0.1:27017 node scripts/backup/backup-mongo.mjs \
 *     [--out ./backups/mongo] [--retain 14]
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  createReadStream,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const BACKUP_STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;

function arg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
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

const uri = process.env.BACKUP_MONGODB_URI ?? process.env.MONGODB_URI;
if (!uri) {
  console.error('Set MONGODB_URI (or BACKUP_MONGODB_URI) before running MongoDB backup.');
  process.exit(1);
}

const outRoot = resolve(arg('--out', 'backups/mongo'));
const retain = Math.max(1, Number.parseInt(arg('--retain', '14'), 10) || 14);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = join(outRoot, stamp);
mkdirSync(outDir, { recursive: true });

const archive = join(outDir, 'arcedia-mongo.archive.gz');
const cfgPath = join(tmpdir(), `arcedia-mongodump-${randomBytes(8).toString('hex')}.yaml`);
writeFileSync(cfgPath, `uri: ${JSON.stringify(uri)}\n`, { mode: 0o600 });

let result;
try {
  result = spawnSync('mongodump', [`--config=${cfgPath}`, `--archive=${archive}`, '--gzip'], {
    encoding: 'utf8',
    stdio: ['ignore', 'ignore', 'pipe'],
  });
} finally {
  rmSync(cfgPath, { force: true });
}

if (result.status !== 0) {
  console.error(`mongodump failed: ${result.error?.message ?? result.stderr}`);
  rmSync(outDir, { recursive: true, force: true });
  process.exit(1);
}

const { bytes, sha256 } = await hashFile(archive);
writeFileSync(
  join(outDir, 'manifest.json'),
  JSON.stringify(
    {
      createdAt: new Date().toISOString(),
      archive: 'arcedia-mongo.archive.gz',
      bytes,
      sha256,
    },
    null,
    2,
  ) + '\n',
);

const dirs = readdirSync(outRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory() && BACKUP_STAMP.test(d.name))
  .map((d) => d.name)
  .sort()
  .reverse();
for (const old of dirs.slice(retain)) {
  rmSync(join(outRoot, old), { recursive: true, force: true });
  console.log(`Pruned old backup ${old}`);
}
console.log(`MongoDB backup complete: ${archive} (${bytes} bytes, sha256=${sha256.slice(0, 12)}…)`);
