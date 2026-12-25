/**
 * Who makes the garbage of a frame: the game, the libraries, or the measuring itself (K5 of `session.mjs` is the growth of the heap, and holds all three).
 *   node tests/perf/gfx.garbage.mjs [--tier high] [--throttle 4] [--seconds 25] [--top 12]
 * The engine's own allocation samples (one in 16 kB) while he drives through the town, what was collected again included; the test's functions are told by
 * where their code comes from. Judges nothing.
 */
import { open, round } from './lib.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const seconds = Number(arg('seconds', 25));
const top = Number(arg('top', 12));
const s = await open({ throttle: Number(arg('throttle', 4)), quality: arg('tier', 'high') });
try {
  await s.play();
  await s.eval(() => window.__game.cmd['freedrive.vehicle']('hatch_a'));
  await s.page.waitForFunction(() => window.__game.ctx.systems.player.vehicle);
  await s.segment('off', { drive: [2560, -185], speed: 58, seconds: 8 });
  const from = await s.status();
  await s.cdp.send('HeapProfiler.enable');
  await s.cdp.send('HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  const to = await s.segment('drive', { drive: [2560, -185], speed: 58, seconds });
  const { profile } = await s.cdp.send('HeapProfiler.stopSampling');
  const frames = to.frames - from.frames;
  const whose = new Map(); const by = new Map(); let all = 0;
  (function walk(node, owner) {
    const { url, functionName, lineNumber, scriptId } = node.callFrame;
    const file = /\/(src|node_modules)\/(.*)/.exec(url);
    // What a browser function allocates counts for whoever called it.
    const mine = file ? file[2].split('/').slice(0, 2).join('/') : !url && scriptId !== '0' ? 'the test' : owner;
    whose.set(mine, (whose.get(mine) || 0) + node.selfSize);
    const name = `${functionName || '(anonymous)'} ${file ? file[2] : mine}:${lineNumber + 1}`;
    by.set(name, (by.get(name) || 0) + node.selfSize);
    all += node.selfSize;
    for (const c of node.children) walk(c, mine);
  }(profile.head, 'browser'));
  const kB = (n) => round(n / frames / 1024, 1);
  const test = whose.get('the test') || 0;
  console.log(`${arg('tier', 'high')}: ${frames} frames in ${seconds} s; ${kB(all)} kB a frame, of it the test's ${kB(test)}, the game's and its libraries' ${kB(all - test)} (${round((all - test) / 1048576 / seconds, 2)} MB a second)`);
  const list = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, top).map(([n, b]) => `  ${kB(b)}  ${n}`).join('\n');
  console.log('by part, kB a frame:\n' + list(whose) + '\nby function:\n' + list(by));
} finally {
  await s.close();
}
