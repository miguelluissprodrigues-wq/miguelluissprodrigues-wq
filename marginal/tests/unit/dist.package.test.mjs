/** The build of the published package (tools/publish): table, audit, determinism, publish lists. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditHosts, auditNetwork, auditPackage, MAX_FILES } from '../../tools/publish/audit.mjs';
import { build } from '../../tools/publish/build.mjs';
import { bundle, entrySource, systemPaths } from '../../tools/publish/bundle.mjs';
import { BATCH_BYTES, BATCH_FILES, HOST_FILES, plan } from '../../tools/publish/diff.mjs';
import { SystemHost, bundled } from '../../src/core/systems.js';
import { MANIFEST } from '../../src/systems.manifest.js';
import { REGISTRY } from '../../src/systems.registry.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** A copy of the game's code with one small data file, to plant things in. */
async function copyOfGame(t) {
  const base = await mkdtemp(join(tmpdir(), 'marginal-dist-unit-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'game');
  await mkdir(join(root, 'data'), { recursive: true });
  for (const part of ['index.html', 'src', 'package.json']) await cp(join(ROOT, part), join(root, part), { recursive: true });
  await writeFile(join(root, 'data/manifest.json'), '{"name":"Praia"}');
  return { root, out: join(base, 'dist') };
}

test('the static table covers exactly the manifest', async () => {
  const want = MANIFEST.map((id) => REGISTRY.find((r) => r.id === id).path);
  assert.deepEqual(systemPaths(MANIFEST, REGISTRY), want);
  const rows = [...entrySource(want).matchAll(/^ {2}"(.+)": \(\) => import\("\.\/(.+)"\),$/gm)];
  assert.deepEqual(rows.map((m) => [m[1], m[2]]), want.map((p) => [p, p]));
  assert.throws(() => systemPaths(['physics', 'nothing'], REGISTRY), /nothing/);

  const { files, modules } = await bundle({ root: ROOT });
  assert.deepEqual(files.map((f) => f.as), ['src/app.js']);
  for (const { id, path } of REGISTRY) assert.equal(modules.includes('src/' + path), MANIFEST.includes(id), id);
  const text = Buffer.from(files[0].bytes).toString();
  assert.ok(!/^import[^\n]*rapier/m.test(text), 'the bundle does not wait for Rapier before it starts');
  assert.match(text, /\bclass SystemHost\b|\bSystemHost = class\b/, 'names are kept');
});

test('the registry uses the table when there is one and imports otherwise', async (t) => {
  t.after(() => { bundled.systems = null; });
  assert.equal(bundled.systems, null, 'none in the repository form');
  const errors = [];
  const ctx = { debug: { error: (id, error) => errors.push(`${id}: ${error.message}`) } };
  const asked = [];
  const load = async () => {
    const host = new SystemHost(ctx, [{ id: 'a', path: 'a.js' }, { id: 'b', path: 'b.js' }], async (path) => {
      asked.push(path);
      return { default: () => 'imported' };
    });
    await host.load(['a', 'b']);
    return host.modules.map((m) => m.create());
  };
  assert.deepEqual(await load(), ['imported', 'imported']);
  bundled.systems = { 'a.js': async () => ({ default: () => 'packed' }) };
  assert.deepEqual(await load(), ['packed', 'imported']);
  assert.deepEqual(asked, ['a.js', 'b.js', 'b.js']);
  bundled.systems = { 'a.js': async () => { throw new Error('broken'); } };
  assert.deepEqual(await load(), ['imported']);
  assert.deepEqual(errors, ['a: broken']);
});

test('the package: contents, the one changed name, a true list, the same bytes twice', async (t) => {
  const { root, out } = await copyOfGame(t);
  const { files } = await build({ root, out });
  assert.deepEqual(files.map((f) => f.as), ['data/manifest.json', 'index.html', 'src/app.js', 'src/boot/importmap.js', 'src/boot/start.js']);
  const both = (as) => Promise.all([root, out].map((d) => readFile(join(d, as), 'utf8')));
  for (const as of ['src/boot/importmap.js', 'data/manifest.json']) {
    const [a, b] = await both(as);
    assert.equal(a, b, as);
  }
  const code = files.find((f) => f.as === 'src/app.js').sha256.slice(0, 16);
  const [page, stamped] = await both('index.html');
  assert.equal(stamped, page.replace('<html lang="en">', `<html lang="en" data-build="${code}">`), 'the page names its build and is otherwise the same');
  assert.notEqual(stamped, page);
  const [start, packed] = await both('src/boot/start.js');
  assert.equal(packed, start.replace("'src/main.js'", "'src/app.js'"));
  assert.notEqual(packed, start);
  const list = await readFile(join(out, 'publish.json'), 'utf8');
  assert.deepEqual(JSON.parse(list), { files });
  await build({ root, out });
  assert.equal(await readFile(join(out, 'publish.json'), 'utf8'), list, 'an earlier package is replaced by the same');
  // From another directory, too.
  const other = await copyOfGame(t);
  await build(other);
  assert.equal(await readFile(join(other.out, 'publish.json'), 'utf8'), list);
});

test('a directory that is not a package is never replaced', async (t) => {
  const { root } = await copyOfGame(t);
  await assert.rejects(build({ root, out: join(root, 'src') }), /not an earlier package/);
  assert.ok((await readdir(join(root, 'src'))).includes('main.js'));
});

test('a planted host, fetch or link fails the build and leaves no package', async (t) => {
  const { root, out } = await copyOfGame(t);
  const main = join(root, 'src/main.js');
  const clean = await readFile(main, 'utf8');
  const failsWith = async (pattern) => {
    await assert.rejects(build({ root, out }), pattern);
    await assert.rejects(readdir(out), { code: 'ENOENT' });
  };
  await build({ root, out });
  await writeFile(main, clean + "\nwindow.__a = 'https://example.org/a.js';\n");
  await failsWith(/src\/app\.js: foreign host in "https:\/\/example\.org/);
  await writeFile(main, clean + "\nwindow.__a = () => fetch('data/roads.json');\n");
  await failsWith(/src\/app\.js: fetch outside ctx\.assets/);
  await writeFile(main, clean + "\nwindow.__a = 'tracker.example.com';\n");
  await failsWith(/src\/app\.js: "tracker\.example\.com" looks like a foreign host/);
  await writeFile(main, clean + "\nexport const a = (n) => import('./' + n + '.js');\n");
  await failsWith(/src\/app\.js: import\(\) of a computed path/);
  await writeFile(main, clean);
  await writeFile(join(root, 'data/places.json'), '{"url":"http:\\/\\/example.org"}');
  await failsWith(/data\/places\.json: foreign host/);
  await rm(join(root, 'data/places.json'));
  await symlink(join(root, 'index.html'), join(root, 'data/link.json'));
  await failsWith(/data\/link\.json: a symbolic link/);
  await rm(join(root, 'data/link.json'));
  await build({ root, out });
});

test('audit: hosts', () => {
  const hosts = (text) => auditHosts('x', text).length;
  for (const good of [
    "'https://cdn.jsdelivr.net/npm/'", '"https://fonts.googleapis.com/css2?x"', 'href="https://fonts.gstatic.com"',
    "xmlns='http://www.w3.org/2000/svg'", 'a / b // note', 'f( // note', 'a, // note', '`${a}//${b}`', "'cdn.jsdelivr.net'",
    "'height.png'", "'core.touch.map'", "'0.187.0'", "a['b'].io / 2", "{ https: 'x' }", "'ocean.at'", "'Rua 5.1, 2'",
  ]) assert.equal(hosts(good), 0, good);
  for (const bad of [
    "'https://example.org'", "'wss://example.org/x'", '"//example.org/x.js"', 'url(//example.org/a.png)', "'https:\\/\\/example.org'",
    "'https%3A%2F%2Fexample.org'", "'https://cdn.jsdelivr.net.example.org/'", "'https://cdn.jsdelivr.net@example.org/'",
    "'http://cdn.jsdelivr.net/'", "'http://www.w3.org.example.org/2000/svg'", "'https://' + host", '`https://${host}/`', '// see https://example.org',
    "'tracker.example.com'", "['x', '', 'tracker.example.pt'].join('/')", "'example.org/a.js'", "'example.io:8080'", "'10.1.2.3'", "'https:example.org'",
    "'https:/example.org'", "'https:\\\\example.org'", 'srcset="a.png 1x, //example.org/b.png 2x"', "'https://cdn.jsdelivr.net/npm/other@1/x.js'",
  ]) assert.equal(hosts(bad), 1, bad);
});

test('audit: network', async () => {
  const uses = async (text, path = 'x.js') => (await auditNetwork(path, text)).length;
  assert.equal(await uses('// fetch it\nconst fetchJson = 1; o.fetching(); /* new Worker */'), 0);
  assert.equal(await uses('async function a() { const r = await fetch(url(path)); }'), 0);
  assert.equal(await uses('async function a() { await fetch(url(path)); await fetch(url(path)); }'), 1, 'only once');
  for (const bad of [
    "fetch('a')", "window['fetch']('a')", 'const f = globalThis.fetch;', 'new XMLHttpRequest()', "new WebSocket('a')",
    "navigator.sendBeacon('a')", "new EventSource('a')", "new Worker('a')", "new SharedWorker('a')",
    "fetchLater('a')", "globalThis[k]('a')", "window[['fe', 'tch'].join('')]('a')", "window['fe' + 'tch']('a')", 'navigator?.[k]', 'self[`${a}`]',
    "new Function('return 1')", "Function('return 1')", "eval('1')", 'ctx.audioWorklet.addModule(u)', 'const i = new Image();', "document.createElement('img')",
    "import('./' + n + '.js')", 'import(n)',
  ]) assert.equal(await uses(bad), 1, bad);
  for (const good of ["window['a']", 'window.a[k]', "import('three')", 'import(new URL(path, import.meta.url).href)', 'myself[k]', 'new ImageData(1, 1)', '/* eval */ 1']) {
    assert.equal(await uses(good), 0, good);
  }
  assert.equal(await uses("<!-- fetch --><script>fetch('a')</script>", 'x.html'), 1);
});

test('audit: number and types of files', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'marginal-dist-unit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (let i = 0; i < MAX_FILES - 1; i++) await writeFile(join(dir, i + '.json'), '1');
  assert.deepEqual(await auditPackage(dir), []);
  await writeFile(join(dir, 'a.wasm'), '');
  const problems = await auditPackage(dir);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /441 files/);
  assert.match(problems[1], /a\.wasm/);
});

test('a republish: only what changed, the code last and together, removals with it', () => {
  const file = (as, sha256 = 'a', size = 10) => ({ as, size, sha256 });
  const { batches } = plan(
    [file('index.html'), file('data/1.json'), file('data/2.json'), file('src/main.js'), file('src/boot/start.js')],
    [file('data/1.json'), file('data/2.json', 'b'), file('data/3.json'), file('index.html', 'b'), file('src/app.js'), file('src/boot/start.js', 'b')],
  );
  assert.deepEqual(batches, [{ files: ['data/2.json', 'data/3.json', 'src/app.js', 'src/boot/start.js', 'index.html'], remove: ['src/main.js'] }]);
  assert.deepEqual(plan([file('a')], [file('a')]).batches, []);
  assert.deepEqual(plan([file('a'), file('b')], [file('a')]).batches, [{ files: [], remove: ['b'] }]);
});

test('a republish: batches of at most 250 files and 60 MiB', () => {
  const MB = 1024 * 1024;
  const many = Array.from({ length: 300 }, (_, i) => ({ as: `data/${String(i).padStart(3, '0')}.json`, size: i < 5 ? 25 * MB : 10, sha256: 'x' }));
  const next = [...many, { as: 'index.html', size: 1, sha256: 'x' }, { as: 'src/app.js', size: 1, sha256: 'x' }];
  const { batches } = plan([], next);
  assert.deepEqual(batches.flatMap((b) => b.files).sort(), next.map((f) => f.as).sort());
  const size = new Map(next.map((f) => [f.as, f.size]));
  for (const { files } of batches) {
    assert.ok(files.length <= BATCH_FILES && files.reduce((s, as) => s + size.get(as), 0) <= BATCH_BYTES);
  }
  assert.deepEqual(batches.at(-1).files.slice(-2), ['src/app.js', 'index.html']);
  // Exactly 249 data files: the two code files do not fit behind them and stay together.
  const tight = plan([], [...many.slice(5, 254), ...next.slice(-2)]).batches;
  assert.deepEqual(tight.map((b) => b.files.length), [249, 2]);
  // 600 files to remove.
  const old = Array.from({ length: 300 }, (_, i) => ({ as: `src/${i}.js`, size: 1, sha256: 'o' }));
  const removal = plan(old, next.slice(-2));
  assert.equal(removal.removeFirst, false);
  assert.deepEqual(removal.batches.map((b) => [b.files.length, b.remove.length]), [[2, 250], [0, 50]]);
  // Together more than the host holds: removals first.
  const full = plan([...old, ...many.slice(0, 200)], next);
  assert.ok(full.peak > HOST_FILES && full.removeFirst);
  assert.deepEqual(full.batches.flatMap((b) => b.remove).length, 300);
  let live = 500;
  const names = new Set([...old, ...many.slice(0, 200)].map((f) => f.as));
  for (const { files, remove } of full.batches) {
    remove.forEach((as) => names.delete(as));
    files.forEach((as) => names.add(as));
    live = Math.max(live, names.size);
  }
  assert.ok(live <= HOST_FILES);
});
