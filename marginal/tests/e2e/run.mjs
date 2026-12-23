/**
 * Runs the e2e scripts one after another, each in its own process.
 *   node tests/e2e/run.mjs [prefix…]      for example: core   or   core.boot terrain
 */
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const DIR = fileURLToPath(new URL('./', import.meta.url));
const wanted = process.argv.slice(2);
const matches = (name) => !wanted.length || wanted.some((w) => name === w || name.startsWith(w + '.') || name === w + '.mjs');
const files = (await readdir(DIR)).filter((f) => f.endsWith('.mjs') && f !== 'run.mjs' && matches(f)).sort();
if (!files.length) {
  console.error('no e2e test matches ' + (wanted.join(' ') || '(all)'));
  process.exit(1);
}
const failed = [];
for (const file of files) {
  const start = Date.now();
  const code = await new Promise((done) => {
    spawn(process.execPath, [join(DIR, file)], { stdio: 'inherit' }).on('exit', (c, signal) => done(signal || c));
  });
  console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${file}  ${((Date.now() - start) / 1000).toFixed(1)} s`);
  if (code !== 0) failed.push(file);
}
console.log(`${files.length - failed.length} of ${files.length} passed`);
process.exit(failed.length ? 1 : 0);
