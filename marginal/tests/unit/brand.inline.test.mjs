/** The first picture and the lockup in index.html are what the code draws. BRAND_WRITE=1 writes them. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { inlineBrand } from '../../src/ui/brand/inline.js';

const PAGE = new URL('../../index.html', import.meta.url);

test('index.html holds the first picture, the stamp and the lockup as drawn, within 90 kB', async () => {
  const html = await readFile(PAGE, 'utf8');
  const fresh = inlineBrand(html);
  if (process.env.BRAND_WRITE === '1') await writeFile(PAGE, fresh);
  else assert.ok(html === fresh, 'stale: run BRAND_WRITE=1 node --test tests/unit/brand.inline.test.mjs');
  assert.ok(Buffer.byteLength(fresh) <= 90_000, Buffer.byteLength(fresh) + ' bytes');
});
