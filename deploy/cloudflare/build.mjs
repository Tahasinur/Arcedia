// Puts the relay where the Pages project looks for its build (see wrangler.jsonc).
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../../apps/web/.open-next/pages', import.meta.url));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(new URL('relay.js', import.meta.url), `${out}/_worker.js`);
console.log(`Relay ready in ${out}`);
