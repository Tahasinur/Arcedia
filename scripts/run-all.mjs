#!/usr/bin/env node
/**
 * Runs every built service as its own process (like separate containers), prefixing logs.
 *   npm run start:all       all services on their usual ports
 *   npm run start:traced    same, with OpenTelemetry traces to Jaeger (http://localhost:16686)
 * Build first (npm run build) and start the infrastructure (npm run infra:up).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const traced = process.argv.includes('--traced');
const root = fileURLToPath(new URL('..', import.meta.url));
const windows = process.platform === 'win32';
const exe = (name) => (windows ? `${name}.exe` : name);
const colours = [31, 32, 33, 34, 35, 36, 91, 92];

const node = ['identity', 'catalog', 'orders', 'payments', 'trades', 'engagement', 'gateway'];
const services = node.map((name) => {
  const entry = join(root, 'services', name, 'dist', 'main.js');
  return {
    name,
    cmd: process.execPath,
    args: [
      ...(traced ? ['--import', '@opentelemetry/auto-instrumentations-node/register'] : []),
      entry,
    ],
    ready: existsSync(entry),
  };
});
const aiDir = join(root, 'services', 'ai');
const venvBin = join(aiDir, '.venv', windows ? 'Scripts' : 'bin');
const uvicornBin = join(venvBin, exe('uvicorn'));
const otelBin = join(venvBin, exe('opentelemetry-instrument'));
services.push({
  name: 'ai',
  cmd: traced ? otelBin : uvicornBin,
  args: traced
    ? [uvicornBin, 'app.main:app', '--port', '8000']
    : ['app.main:app', '--port', '8000'],
  cwd: aiDir,
  ready: existsSync(traced ? otelBin : uvicornBin),
});

const children = [];
services.forEach((svc, i) => {
  if (!svc.ready) {
    console.warn(`skipping ${svc.name}: not built`);
    return;
  }
  const env = {
    ...process.env,
    ...(traced && {
      OTEL_SERVICE_NAME: svc.name,
      OTEL_EXPORTER_OTLP_ENDPOINT:
        process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? 'http://localhost:4318',
      OTEL_TRACES_EXPORTER: 'otlp',
      OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
      OTEL_METRICS_EXPORTER: 'none',
      OTEL_LOGS_EXPORTER: 'none',
      OTEL_NODE_DISABLED_INSTRUMENTATIONS: 'fs,dns,net',
    }),
  };
  const child = spawn(svc.cmd, svc.args, { cwd: svc.cwd ?? root, env });
  const prefix = `\x1b[${colours[i % colours.length]}m${svc.name.padEnd(11)}\x1b[0m│ `;
  const pipe = (stream, out) =>
    stream.on('data', (chunk) => {
      for (const line of String(chunk).split('\n')) if (line) out.write(prefix + line + '\n');
    });
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('error', (err) => console.error(`${prefix}spawn error: ${err.message}`));
  child.on('exit', (code) => console.log(`${prefix}exited (${code})`));
  children.push(child);
});

const stop = () => {
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
