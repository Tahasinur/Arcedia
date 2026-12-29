#!/usr/bin/env node
/**
 * Checksum-verified MongoDB archive restore utility for Arcedia.
 * Verifies manifest SHA-256 and archive path containment, isolates URI credentials in a 0600
 * temp config file (never passed on process argv), and requires --confirm before modifying data.
 *
 * Usage:
 *   MONGODB_URI=mongodb://127.0.0.1:27017 node scripts/backup/restore-mongo.mjs \
 *     --from ./backups/mongo/<timestamp> [--drop] --confirm
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

function arg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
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

const uri = process.env.BACKUP_MONGODB_URI ?? process.env.MONGODB_URI;
const fromDir = resolve(arg('--from', ''));
const drop = process.argv.includes('--drop');
const confirmed = process.argv.includes('--confirm');

if (!uri || !fromDir) {
  console.error(
    'Usage: MONGODB_URI=... node scripts/backup/restore-mongo.mjs --from <backup-dir> [--drop] --confirm',
  );
  process.exit(1);
}
if (!confirmed) {
  console.error('Refusing to restore without --confirm.');
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(join(fromDir, 'manifest.json'), 'utf8'));
if (typeof manifest.archive !== 'string' || typeof manifest.sha256 !== 'string') {
  console.error('Invalid manifest.json: missing archive or sha256.');
  process.exit(1);
}

const archivePath = resolve(fromDir, manifest.archive);
const rel = relative(fromDir, archivePath);
if (rel.startsWith('..') || rel.includes('..')) {
  console.error('Archive path escapes backup directory.');
  process.exit(1);
}

const actualSha = await hashFile(archivePath);
if (actualSha !== manifest.sha256) {
  console.error(`Checksum mismatch! expected=${manifest.sha256} actual=${actualSha}`);
  process.exit(1);
}

const cfgPath = join(tmpdir(), `arcedia-mongorestore-${randomBytes(8).toString('hex')}.yaml`);
writeFileSync(cfgPath, `uri: ${JSON.stringify(uri)}\n`, { mode: 0o600 });

const args = [`--config=${cfgPath}`, `--archive=${archivePath}`, '--gzip'];
if (drop) args.push('--drop');

let result;
try {
  result = spawnSync('mongorestore', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'ignore', 'pipe'],
  });
} finally {
  rmSync(cfgPath, { force: true });
}

if (result.status !== 0) {
  console.error(`mongorestore failed: ${result.error?.message ?? result.stderr}`);
  process.exit(1);
}

console.log(`Restored MongoDB archive ${manifest.archive} (sha256 verified)`);
