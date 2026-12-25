/**
 * Before and after: the world alone (no people, no traffic, no wind) at the places of `phoneperf.budget`, at noon and at night.
 *   PERF_ROOT=<old copy> node tests/perf/world.look.mjs --out <dir>
 *   node tests/perf/world.look.mjs --out <dir2> --against <dir>       says how many pixels differ, by more than 12 and by more than 40 of 255
 * [--tier high,low] [--places station,oldtown] [--hours 13,22.5]
 * With `--against` also saves `<name>-diff.png`, the difference four times as strong, where more than 0.1 % differ.
 */
import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const here = new URL('../../', import.meta.url).pathname;
const root = 'file://' + (process.env.PERF_ROOT || here).replace(/\/?$/, '/');
const { launch } = await import(new URL('tests/e2e/lib/browser.mjs', root).href);
const { PLACES } = await import(new URL('tests/lib/phoneperf.mjs', root).href);
const out = arg('out');
const against = arg('against');
if (!out) throw new Error('--out <dir>');
await mkdir(out, { recursive: true });
const names = arg('places', PLACES.map((p) => p.name).join()).split(',');
const made = [];
for (const quality of arg('tier', 'high,low').split(',')) {
  const s = await launch({ task: 'perf.look', sys: 'environment,post,terrain,ocean,buildings,flora,streets', world: 'data', at: '-49,215', quality, viewport: { width: 860, height: 396 } });
  try {
    const { game, page } = s;
    await game.cmd('flora.wind', false);
    await game.cmd('ocean.waves', 0);
    for (const { name, x, z, heading } of PLACES.filter((p) => names.includes(p.name))) {
      await game.teleport(x, z);
      const y = 2.2 + await game.eval(([a, b]) => window.__game.ctx.world.heightAt(a, b), [x, z]);
      for (const hour of arg('hours', '13,22.5').split(',').map(Number)) {
        await game.setTime(hour);
        await game.view({ x, y, z, yaw: heading, pitch: -0.02 });
        await game.step(3);
        await game.settle();
        await game.cmd('buildings.far');
        await game.step(40);
        await game.settle();
        await game.step(4);
        await game.render();
        const file = `${quality}-${name}-${hour}.png`;
        await page.screenshot({ path: join(out, file) });
        made.push(file);
      }
    }
    await s.close();
  } finally {
    await s.abort();
  }
}
if (against) {
  const py = `
import sys, numpy as np
from PIL import Image
a, b, out = sys.argv[1:4]
for f in sys.argv[4:]:
    p, q = [np.asarray(Image.open(d + '/' + f).convert('RGB')).astype(int) for d in (a, b)]
    d = np.abs(p - q).max(axis=2)
    share = 100 * (d > 12).mean()
    print(f"{f:28s} {share:6.3f} % by more than 12, {100 * (d > 40).mean():6.3f} % by more than 40")
    if share > 0.1: Image.fromarray(np.clip(4 * np.abs(p - q), 0, 255).astype('uint8')).save(out + '/' + f.replace('.png', '-diff.png'))
`;
  console.log(execFileSync(join(here, '.venv/bin/python'), ['-c', py, against, out, out, ...made]).toString());
}
