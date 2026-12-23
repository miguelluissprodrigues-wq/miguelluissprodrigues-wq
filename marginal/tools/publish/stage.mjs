/**
 * For tests: a frozen copy of the game and the package built from it, each in a directory laid
 * out like the repository, with its own copy of `tools/serve.mjs` and `tests/e2e/lib`. Both
 * serve their own directory, so the package is tested by the same server, hosted simulation
 * and browser helpers as the repository, and nothing it lacks is found elsewhere. Frozen,
 * because other people may be editing the repository meanwhile.
 */
import { cp, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from './build.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));

/**
 * @returns {Promise<{ repo: string, dist: string, built: object, launcher: (dir: string) => Promise<object>, close: () => Promise<void> }>}
 *   `built`: the result of `build`; `launcher(dir)`: what `browser.mjs` and `phone.mjs` of `tests/e2e/lib` export, for the page in `dir`.
 *   Screenshots go to the repository's `tests/out/` in both.
 */
export async function stage() {
  const base = await mkdtemp(join(tmpdir(), 'marginal-dist-'));
  const repo = join(base, 'repo');
  const dist = join(base, 'dist');
  const close = () => rm(base, { recursive: true, force: true });
  try {
    await mkdir(repo);
    for (const part of ['index.html', 'src', 'data', 'package.json']) await cp(join(REPO, part), join(repo, part), { recursive: true });
    const built = await build({ root: repo, out: dist });
    await mkdir(join(REPO, 'tests/out'), { recursive: true });
    for (const dir of [repo, dist]) {
      await cp(join(REPO, 'tools/serve.mjs'), join(dir, 'tools/serve.mjs'));
      await cp(join(REPO, 'tests/e2e/lib'), join(dir, 'tests/e2e/lib'), { recursive: true });
      await symlink(join(REPO, 'node_modules'), join(dir, 'node_modules'));
      await symlink(join(REPO, 'tests/out'), join(dir, 'tests/out'));
    }
    const load = (dir, name) => import(pathToFileURL(join(dir, 'tests/e2e/lib', name)).href);
    const launcher = async (dir) => ({ ...await load(dir, 'browser.mjs'), ...await load(dir, 'phone.mjs') });
    return { repo, dist, built, launcher, close };
  } catch (error) {
    await close();
    throw error;
  }
}
