/** The browser list of docs/PHONE.md §6, as far as it can be read off the sources, and the second decoder. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { decodePng } from '../../src/world/data/index.js';
import { adler32, inflateSlow, zlibChecksum } from '../../src/world/data/inflate.js';

const ROOT = new URL('../../', import.meta.url).pathname;
const files = readdirSync(join(ROOT, 'src'), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => join('src', f));
const code = (f) => readFileSync(join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** Newer than Safari 16.4 or Chrome 110, or missing in one of the browsers of the list. */
const FORBIDDEN = [
  [/\b(Object|Map)\.groupBy\b/, 'groupBy'], [/\bArray\.fromAsync\b/, 'Array.fromAsync'], [/\bPromise\.(withResolvers|try)\b/, 'Promise.withResolvers, try'],
  [/\.(symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/, 'Set methods'], [/\bIterator\.(from|concat)\b/, 'iterator helpers'],
  [/\.(values|keys|entries)\(\)\.(map|filter|some|every|find|reduce|toArray|take|drop|flatMap|forEach)\(/, 'iterator helpers'],
  [/\bimport\b[^;\n]*\bwith\s*\{\s*type/, 'import attributes'], [/^\s*(await )?using \w+ =/m, 'using'], [/\bURL\.(canParse|parse)\(/, 'URL.canParse'],
  [/\bAbortSignal\.any\b/, 'AbortSignal.any'], [/\bscheduler\.(yield|postTask)\b/, 'scheduler.yield'], [/\brequestIdleCallback\b/, 'requestIdleCallback'],
  [/\/[a-z]*v[a-z]*\.(test|exec)\(/, 'RegExp flag v'], [/\bnavigator\.deviceMemory\b/, 'deviceMemory'],
  [/new OffscreenCanvas\b/, 'OffscreenCanvas without a fallback'], [/\bMath\.(sumPrecise|f16round)\b/, 'new Math'], [/\bFloat16Array\b/, 'Float16Array'],
  [/\bUint8Array\.from(Base64|Hex)\b/, 'fromBase64'], [/\bRegExp\.escape\b/, 'RegExp.escape'],
];

test('src/ uses nothing that a browser of the list lacks', () => {
  const found = [];
  for (const f of files) {
    const text = code(f);
    for (const [pattern, name] of FORBIDDEN) if (pattern.test(text)) found.push(`${f}: ${name}`);
  }
  assert.deepEqual(found, []);
});

test('backdrop-filter has its -webkit- twin', () => {
  for (const f of [...files, 'index.html']) {
    const text = readFileSync(join(ROOT, f), 'utf8');
    const plain = (text.match(/(?<!-webkit-)backdrop-filter\s*:/g) || []).length;
    const twin = (text.match(/-webkit-backdrop-filter\s*:/g) || []).length;
    assert.ok(twin >= plain, f);
  }
});

test('extensions are asked for in core only', () => {
  for (const f of files) if (!/^src\/(core\/gfx|main\.js)/.test(f)) assert.ok(!/\.getExtension\(/.test(code(f)), f);
});

test('the second inflate gives the same bytes for every kind of block', () => {
  const data = Buffer.from(Array.from({ length: 90000 }, (_, i) => ((i * i) >> 6) & 255));
  for (const level of [0, 1, 9]) {
    for (const strategy of [0, 1, 2, 3, 4]) {
      const z = deflateSync(data, { level, strategy });
      assert.equal(Buffer.compare(inflateSlow(z, data.length), data), 0, `level ${level}, strategy ${strategy}`);
      assert.equal(adler32(data), zlibChecksum(z));
    }
  }
  const z = deflateSync(data);
  assert.throws(() => inflateSlow(z, data.length - 1), /size/);
  assert.throws(() => inflateSlow(z.subarray(0, z.length >> 1), data.length), /inflate:/);
  assert.throws(() => inflateSlow(new Uint8Array([1, 2, 3, 4]), 4), /not a zlib/);
});

test('height.png: a wrong first decoder is noticed and replaced, a damaged file is refused', async () => {
  const png = readFileSync(join(ROOT, 'tests/fixtures/world/terrain/height.png'));
  const good = await decodePng(png);
  let why = '';
  const bent = await decodePng(png, {
    fallback: true, onFallback: (e) => { why = e.message; },
    inflate: async (packed) => { const r = inflateSlow(packed, good.height * (good.width * good.channels + 1)); r[1000] ^= 4; return r; },
  });
  assert.match(why, /checksum/);
  assert.equal(Buffer.compare(bent.data, good.data), 0);
  const damaged = Buffer.from(png);
  damaged[png.length >> 1] ^= 0x55;
  await assert.rejects(decodePng(damaged), /png:/);
});
