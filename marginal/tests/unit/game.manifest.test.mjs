/** The manifest agrees with the registry and with the files; the system index with the docs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { REGISTRY } from '../../src/systems.registry.js';

const at = (path) => new URL('../../' + path, import.meta.url);

test('the manifest lists existing systems once, in registry order', async () => {
  const order = MANIFEST.map((id) => REGISTRY.findIndex((r) => r.id === id));
  assert.ok(!order.includes(-1));
  assert.deepEqual(order, [...new Set(order)].sort((a, b) => a - b));
  for (const i of order) await access(at('src/' + REGISTRY[i].path));
});

test('SYSTEMS.md links every system document', async () => {
  const index = await readFile(at('docs/SYSTEMS.md'), 'utf8');
  for (const file of await readdir(at('docs/systems'))) assert.ok(index.includes(`systems/${file}`), file);
});
