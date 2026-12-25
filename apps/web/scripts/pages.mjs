// Packs the OpenNext build for Cloudflare Pages: static files plus one bundled `_worker.js`.
import { execFileSync } from 'node:child_process';
import { cpSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const out = '.open-next/pages';
const assets = '.open-next/assets';
rmSync(out, { recursive: true, force: true });
cpSync(assets, out, { recursive: true });

const wrangler = join(
  dirname(createRequire(import.meta.url).resolve('wrangler/package.json')),
  'bin/wrangler.js',
);
execFileSync(
  process.execPath,
  [
    wrangler,
    'deploy',
    '.open-next/worker.js',
    '--config',
    'wrangler.bundle.jsonc',
    '--dry-run',
    '--minify',
    '--outdir',
    `${out}/_worker.js`,
  ],
  { stdio: 'inherit' },
);
rmSync(`${out}/_worker.js/worker.js.map`, { force: true });
rmSync(`${out}/_worker.js/README.md`, { force: true });
cpSync(`${out}/_worker.js/worker.js`, `${out}/_worker.js/index.js`);
rmSync(`${out}/_worker.js/worker.js`);

// Static files skip the worker, so they do not count towards its daily limit.
const exclude = readdirSync(assets, { withFileTypes: true })
  .filter((entry) => !entry.name.startsWith('_') || entry.isDirectory())
  .map((entry) =>
    entry.isDirectory()
      ? entry.name === '_next'
        ? '/_next/static/*'
        : `/${entry.name}/*`
      : `/${entry.name}`,
  );
writeFileSync(`${out}/_routes.json`, JSON.stringify({ version: 1, include: ['/*'], exclude }));
console.log(`Pages output ready in ${out}`);
