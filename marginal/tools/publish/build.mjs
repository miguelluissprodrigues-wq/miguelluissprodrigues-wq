/**
 * Builds the package of the published page: `npm run dist`, or
 *   node tools/publish/build.mjs [--out <directory>]        default: dist/
 *
 * `index.html` with the hash of the code on its root element, the two boot scripts, the code as `src/app.js`, a copy of `data/`, and
 * `publish.json`, the list of all of them. Fails, and leaves no package, when the audit
 * (audit.mjs) finds a problem. See docs/systems/publish.md.
 */
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { auditPackage, listFiles } from './audit.mjs';
import { bundle } from './bundle.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const ENTRY = "'src/main.js'";

/** The boot script names the entry module, once; that name is all that changes in it. */
function bootScript(text) {
  if (text.split(ENTRY).length !== 2) throw new Error(`src/boot/start.js must contain ${ENTRY} exactly once`);
  return text.replace(ENTRY, "'src/app.js'");
}

/**
 * The page says which build it is: `data-build` on its root element, a hash of the bundle. In a sandboxed frame the game cannot tell
 * by itself that its code has changed; `buildOf` in src/core/gfx/pace.js reads this.
 */
function stamped(html, hash) {
  const root = /<html\b([^>]*)>/;
  const found = html.match(root);
  if (!found || /\bdata-build\b/.test(found[1])) throw new Error('index.html must have a root element without data-build');
  return html.replace(root, `<html$1 data-build="${hash}">`);
}

/** Empty the way for the package, but never a directory that is not one. */
async function clear(out) {
  const names = await readdir(out).catch((e) => {
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  if (names.length && !names.includes('publish.json')) throw new Error(`${out} is not an earlier package; it is left alone`);
  await rm(out, { recursive: true, force: true });
}

/**
 * @param {object} [o]
 * @param {string} [o.root] repository to build from
 * @param {string} [o.out] directory of the package; an earlier package there is replaced
 * @returns {Promise<{ out: string, files: { as: string, size: number, sha256: string }[], bytes: number, modules: string[] }>}
 */
export async function build({ root = REPO, out = join(root, 'dist') } = {}) {
  out = resolve(out);
  await clear(out);
  const tmp = `${out}.tmp-${process.pid}`;
  try {
    await mkdir(join(tmp, 'src/boot'), { recursive: true });
    await cp(join(root, 'src/boot/importmap.js'), join(tmp, 'src/boot/importmap.js'));
    await writeFile(join(tmp, 'src/boot/start.js'), bootScript(await readFile(join(root, 'src/boot/start.js'), 'utf8')));
    const code = await bundle({ root });
    for (const { as, bytes } of code.files) await writeFile(join(tmp, as), bytes);
    const hash = createHash('sha256');
    for (const { bytes } of code.files) hash.update(bytes);
    await writeFile(join(tmp, 'index.html'), stamped(await readFile(join(root, 'index.html'), 'utf8'), hash.digest('hex').slice(0, 16)));
    // Links stay links, so that the audit sees them.
    await cp(join(root, 'data'), join(tmp, 'data'), { recursive: true, verbatimSymlinks: true });

    const problems = await auditPackage(tmp);
    if (problems.length) throw new Error(`the package breaks ${problems.length} rule(s):\n  ${problems.join('\n  ')}`);

    const files = [];
    for (const { as, size } of (await listFiles(tmp)).files) {
      files.push({ as, size, sha256: createHash('sha256').update(await readFile(join(tmp, as))).digest('hex') });
    }
    await writeFile(join(tmp, 'publish.json'), JSON.stringify({ files }, null, 1) + '\n');
    await mkdir(dirname(out), { recursive: true });
    await rename(tmp, out);
    return { out, files, bytes: files.reduce((sum, f) => sum + f.size, 0), modules: code.modules };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length && (args[0] !== '--out' || args.length !== 2)) {
    console.error('usage: node tools/publish/build.mjs [--out <directory>]');
    process.exit(2);
  }
  try {
    const { out, files, bytes, modules } = await build({ out: args[1] });
    const app = await readFile(join(out, 'src/app.js'));
    console.log(`${out}: ${files.length} files to publish, ${(bytes / 1048576).toFixed(1)} MiB`);
    console.log(`src/app.js: ${modules.length} modules, ${app.length} bytes, ${gzipSync(app).length} gzipped`);
  } catch (error) {
    console.error('dist failed: ' + error.message);
    process.exit(1);
  }
}
