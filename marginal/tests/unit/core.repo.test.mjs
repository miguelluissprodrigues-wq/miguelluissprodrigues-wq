/** Repository checks of DESIGN 1, 4.11 and 9. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGISTRY } from '../../src/systems.registry.js';
import { MANIFEST } from '../../src/systems.manifest.js';
import { MAX_FILES } from '../../tools/publish/audit.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

async function walk(dir) {
  const out = [];
  for (const e of await readdir(join(ROOT, dir), { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(path));
    else out.push(path);
  }
  return out;
}
const src = await walk('src');
const code = await Promise.all(src.filter((f) => f.endsWith('.js')).map(async (path) => ({ path, text: await readFile(join(ROOT, path), 'utf8') })));
/** Source without comments; good enough for these greps. */
const bare = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');

test('src has only files of allowed types; the published package has the limit on their number', () => {
  // DESIGN A.9: `src/` has no limit of its own. The package holds the bundle and data/; its build counts.
  assert.ok(MAX_FILES <= 440, 'the limit of the build is the one of DESIGN A.9');
  const allowed = new Set(['.js', '.json', '.css', '.png', '.jpg', '.webp', '.svg', '.mp3', '.wav', '.html']);
  assert.deepEqual(src.filter((f) => !allowed.has(extname(f))), []);
});

test('imports are relative, three, three/addons or rapier; addons do not pull in WebGPU', async () => {
  // `import … from 'x'`, `export … from 'x'`, `import 'x'` at the start of a statement, `import('x')` anywhere. A word
  // `from` elsewhere is not an import: `'from' in x && y === 'z'`.
  const pattern = /(?:^\s*(?:import|export)\s[^'"`;]*?\bfrom\s*|^\s*import\s*|\bimport\s*\(\s*)(['"`])([^'"`]+)\1/gm;
  const bad = [];
  for (const { path, text } of code) {
    for (const [, , name] of bare(text).matchAll(pattern)) {
      const ok = /^\.{1,2}\//.test(name) || name === 'three' || name === '@dimforge/rapier3d-compat' || /^three\/addons\/.+\.js$/.test(name);
      if (!ok) bad.push(`${path}: ${name}`);
      if (name.startsWith('three/addons/')) {
        const addon = await readFile(join(ROOT, 'node_modules/three/examples/jsm', name.slice(13)), 'utf8');
        if (/from ['"]three\/(webgpu|tsl)['"]/.test(addon)) bad.push(`${path}: ${name} imports WebGPU`);
      }
    }
    if (/three\/(webgpu|tsl)/.test(bare(text))) bad.push(path + ': mentions three/webgpu or three/tsl');
  }
  assert.deepEqual(bad, []);
});

test('dynamic imports name their file: a bundler follows nothing else, and the package would lack it', () => {
  const computed = [];
  for (const { path, text } of code) {
    for (const m of bare(text).matchAll(/\bimport\s*\(\s*(?!'[^'\n]*'\s*\)|"[^"\n]*"\s*\))[^\n]*/g)) computed.push(`${path}: ${m[0]}`);
  }
  // The registry, which has a table in the package (`core/systems.js`), and the entry, which the build rewrites.
  assert.equal(computed.length, 2, computed.join('\n'));
  assert.match(computed[0] + '\n' + computed[1], /main\.js: import\(new URL\(path, import\.meta\.url\)\.href/);
  assert.match(computed[0] + '\n' + computed[1], /boot\/start\.js: import\(window\.__MARGINAL_ROOT__ \+ 'src\/main\.js'\)/);
});

test('only core/storage.js touches localStorage', () => {
  const users = code.filter((f) => /\blocalStorage\b/.test(bare(f.text))).map((f) => f.path);
  assert.deepEqual(users, [join('src', 'core', 'storage.js')]);
});

test('forbidden platform features are absent', () => {
  const rules = [
    [/\bnew\s+Worker\b|\bAudioWorklet/, 'workers'], [/\beval\s*\(|new\s+Function\s*\(/, 'eval'],
    [/\bsessionStorage\b|\bindexedDB\b/, 'other storage'], [/\bgetImageData\b|\breadPixels\b/, 'pixel readback'],
    [/(^|[^.\w])(alert|confirm|prompt)\s*\(/m, 'blocking dialogs'],
  ];
  const bad = [];
  for (const { path, text } of code) {
    for (const [pattern, what] of rules) if (pattern.test(bare(text))) bad.push(`${path}: ${what}`);
  }
  assert.deepEqual(bad, []);
});

test('index.html: import map first, no data-cdn, title and search description, credit', async () => {
  const html = await readFile(join(ROOT, 'index.html'), 'utf8');
  assert.ok(!html.includes('data-cdn'));
  assert.match(html, /<title>Marginal Costa do Sol<\/title>\s*<meta name="claude:search" content="Marginal Costa do Sol is an original/);
  assert.match(html, /Map data © OpenStreetMap contributors \(ODbL\), via Overture Maps Foundation\. Elevation:\s+Mapzen Terrain Tiles on AWS \(EU-DEM, SRTM, GMTED, ETOPO1\)\./);
  assert.ok(html.includes('viewport-fit=cover'));
  for (const page of [html, await readFile(join(ROOT, 'tests/harness/index.html'), 'utf8')]) {
    const [first] = page.match(/<script[^>]*>/);
    assert.match(first, /src="[./]*src\/boot\/importmap\.js"/);
    assert.ok(!/type="module"|modulepreload/.test(page.slice(0, page.indexOf(first))));
  }
});

test('registry order and paths are DESIGN section 6; the manifest follows it', async () => {
  const design = await readFile(join(ROOT, 'docs/DESIGN.md'), 'utf8');
  const table = design.slice(design.indexOf('| id | path |'), design.indexOf('Ownership rules that cross systems'));
  const want = [];
  for (const line of table.split('\n').slice(2)) {
    const cells = line.split('|');
    if (cells.length < 4) continue;
    const names = [...cells[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const paths = [...cells[2].matchAll(/`src\/([^`]+)`/g)].map((m) => m[1]);
    names.forEach((id, i) => want.push({ id, path: paths[i] }));
  }
  assert.deepEqual(REGISTRY, want);
  const order = MANIFEST.map((id) => REGISTRY.findIndex((r) => r.id === id));
  assert.ok(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1])), 'manifest: unknown id or wrong order');
});
