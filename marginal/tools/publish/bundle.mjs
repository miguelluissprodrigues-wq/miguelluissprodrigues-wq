/**
 * The game's modules as one file. The entry is generated: it fills the table that
 * `src/core/systems.js` consults (a bundler cannot follow the registry's computed paths) and
 * passes on what `src/main.js` exports.
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const RAPIER = '@dimforge/rapier3d-compat';
/** Libraries that the page's import map resolves. Anything else that is not a file fails the build. */
const EXTERNAL = ['three', 'three/addons/*', RAPIER];

/**
 * Paths of the systems of the manifest, in registry order.
 * @param {string[]} manifest @param {{ id: string, path: string }[]} registry
 */
export function systemPaths(manifest, registry) {
  const unknown = manifest.filter((id) => !registry.some((r) => r.id === id));
  if (unknown.length) throw new Error('the manifest names systems that are not in the registry: ' + unknown.join(', '));
  return registry.filter((r) => manifest.includes(r.id)).map((r) => r.path);
}

/** Source of the bundle's entry; its imports are relative to `src/`. */
export function entrySource(paths) {
  const rows = paths.map((path) => `  ${JSON.stringify(path)}: () => import(${JSON.stringify('./' + path)}),\n`);
  return `import { bundled } from './core/systems.js';\nbundled.systems = {\n${rows.join('')}};\nexport * from './main.js';\n`;
}

/**
 * A static import of a library is lifted to the top of the bundle, where the page could not
 * even show progress before Rapier's 4 MB have arrived, and could not start without it. This
 * keeps what the modules do by themselves: whoever imports Rapier waits for it, nobody else.
 */
const lazyRapier = {
  name: 'lazy-rapier',
  setup(build) {
    build.onResolve({ filter: /^@dimforge\/rapier3d-compat$/ }, ({ kind }) => (
      kind === 'import-statement' ? { path: RAPIER, namespace: 'lazy' } : { path: RAPIER, external: true }));
    build.onLoad({ filter: /.*/, namespace: 'lazy' }, () => ({
      contents: `const { default: RAPIER } = await import('${RAPIER}');\nexport default RAPIER;\n`,
    }));
  },
};

/**
 * @param {object} o
 * @param {string} o.root repository root
 * @param {boolean} [o.split] one chunk per dynamic import instead of one file (tools/publish/measure.mjs)
 * @returns {Promise<{ files: { as: string, bytes: Uint8Array }[], modules: string[] }>} served files; the modules in them
 */
export async function bundle({ root, split = false }) {
  const load = (file) => import(pathToFileURL(join(root, 'src', file)).href);
  const { MANIFEST } = await load('systems.manifest.js');
  const { REGISTRY } = await load('systems.registry.js');
  const result = await esbuild.build({
    stdin: { contents: entrySource(systemPaths(MANIFEST, REGISTRY)), resolveDir: join(root, 'src'), sourcefile: 'publish-entry.js' },
    absWorkingDir: root,
    outdir: join(root, 'src'),
    entryNames: 'app',
    chunkNames: 'app-[hash]',
    bundle: true,
    splitting: split,
    format: 'esm',
    target: 'esnext',
    charset: 'utf8',
    // Not minified, and without `keepNames`: names stay as written (two of the same name get a
    // number), while `keepNames` would add a call to every closure made in a frame.
    external: EXTERNAL,
    plugins: split ? [] : [lazyRapier],
    write: false,
    metafile: true,
    logLevel: 'silent',
  });
  if (result.warnings.length) {
    throw new Error((await esbuild.formatMessages(result.warnings, { kind: 'warning' })).join('\n'));
  }
  return {
    files: result.outputFiles.map((f) => ({ as: 'src/' + f.path.slice(join(root, 'src').length + 1), bytes: f.contents })),
    modules: Object.keys(result.metafile.inputs).filter((p) => p.startsWith('src/')).sort(),
  };
}
