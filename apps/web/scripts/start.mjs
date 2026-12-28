#!/usr/bin/env node
/**
 * Cross-platform Next.js production server launcher.
 * Uses Next's standalone output when built (copying `.next/static` and `public` so assets never
 * 404), and respects `PORT` / `HOSTNAME` on Windows, macOS, and Linux without POSIX shell syntax.
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const webDir = dirname(dirname(fileURLToPath(import.meta.url)));
const port = process.env.PORT || '3000';
const hostname = process.env.HOSTNAME || '0.0.0.0';
const standaloneDir = join(webDir, '.next', 'standalone', 'apps', 'web');
const standaloneServer = join(standaloneDir, 'server.js');

let args;
if (existsSync(standaloneServer)) {
  const staticSrc = join(webDir, '.next', 'static');
  if (existsSync(staticSrc)) {
    cpSync(staticSrc, join(standaloneDir, '.next', 'static'), { recursive: true, force: true });
  }
  const publicSrc = join(webDir, 'public');
  if (existsSync(publicSrc)) {
    cpSync(publicSrc, join(standaloneDir, 'public'), { recursive: true, force: true });
  }
  args = [standaloneServer];
} else {
  const require = createRequire(import.meta.url);
  const nextBin = require.resolve('next/dist/bin/next');
  args = [nextBin, 'start', '--port', port, '--hostname', hostname];
}

const child = spawn(process.execPath, args, {
  cwd: webDir,
  stdio: 'inherit',
  env: { ...process.env, PORT: port, HOSTNAME: hostname },
});

const forward = (signal) => child.kill(signal);
process.on('SIGINT', () => forward('SIGINT'));
process.on('SIGTERM', () => forward('SIGTERM'));

child.on('error', (err) => {
  console.error(`Failed to start web server: ${err.message}`);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
