/**
 * How soon sound and radio are there on a slow processor, and what they and the vehicle models cost: a walk, then a drive through the town.
 *
 *   node tests/perf/sound.mjs [--throttle 4] [--walk 40] [--drive 150] [--tier high]
 *
 * One line every ten seconds: sounds and notes made and still wanted, whether the radio plays, jobs in the queue by kind. At the end what the
 * jobs and hooks of `audio`, `radio` and `vehicles` took, and the memory of the vehicle models. `PERF_ROOT=<dir>` measures a copy. It asserts nothing.
 */
import { byHook, column, open, round, spread } from './lib.mjs';

const args = process.argv.slice(2);
const value = (name, d) => (args.includes('--' + name) ? args[args.indexOf('--' + name) + 1] : d);
const s = await open({ throttle: Number(value('throttle', 4)), quality: value('tier') });
const say = (what, o) => console.log(what, JSON.stringify(o));
/** Runs in the page. */
const look = () => {
  const { ctx } = window.__game; const a = ctx.systems.audio?.stats(); const r = ctx.systems.radio?.stats(); const kinds = {};
  for (const j of ctx.scheduler._queue) { const k = j.label.startsWith('audio') || j.label.startsWith('radio') ? 'sound' : j.label.startsWith('vehicles') ? j.label : j.tile ? 'tile' : 'other'; kinds[k] = (kinds[k] || 0) + 1; }
  return { sounds: a?.sounds, wanted: a?.pending, notes: r?.samples, notesWanted: r?.pending, station: r?.station, played: r?.played, skipped: r?.skipped, missing: r?.missing, MB: a?.megabytes + r?.megabytes, audioMs: round(a?.ms), radioMs: round(r?.ms), nodes: a?.nodes, state: a?.state, jobs: ctx.scheduler.pending, kinds };
  function round(v) { return Math.round(v * 1000) / 1000; }
};
let first = null; let told = 0;
const watch = (t0) => async () => {
  const o = await s.eval(look); const at = Math.round((Date.now() - t0) / 1000);
  if (!first && o.played > 0) { first = at; console.log('first note of the radio after', at, 's'); }
  if (at - told >= 10) { told = at; say(at + ' s', o); }
};
try {
  say('title', await s.eval(look)); say('K6', await s.play());
  const t0 = Date.now(); const w = watch(t0); const at = await s.status();
  const timer = setInterval(() => w().catch(() => {}), 1000);
  await s.segment('walk', { walk: await s.onFoot([at.x, at.z], [-13, 188]), seconds: Number(value('walk', 40)) });
  await s.eval(() => { const { player, radio } = window.__game.ctx.systems; if (!player.vehicle) window.__game.cmd['freedrive.vehicle']('hatch_a'); radio?.next(); });
  const on = Math.round((Date.now() - t0) / 1000); console.log('in the car, radio on, at', on, 's');
  await s.page.waitForFunction(() => window.__game.ctx.systems.player.vehicle);
  await s.segment('drive', { drive: [2560, -185], speed: 50, seconds: Number(value('drive', 150)) });
  clearInterval(timer); say('end', await s.eval(look));
  say('models', await s.eval(() => {
    const lib = window.__game.ctx.systems.vehicles?.models?.() ?? null; return lib;
  }).catch(() => null));
  const data = await s.collect();
  for (const [i, seg] of data.segments.entries()) {
    const to = data.segments[i + 1]?.frame ?? data.n; const c = (n) => column(data, n, seg.frame, to);
    say(seg.name, { frames: to - seg.frame, script: spread(c('script')), gap: spread(c('gap')), jobs: spread(c('jobs')), queue: spread(c('queue')), oldest: spread(c('oldest')).max, heapUpKB: round(spread(c('heapUp')).mean / 1024, 0), uploadsKB: round(spread(c('uploads')).mean / 1024, 0) });
    console.log('  ', byHook(data, seg.frame, to, 0).filter(([n]) => /^(audio|radio|ui|hud|traffic\.pre|vehicles\.pre|vehicles\.late|map|heat)/.test(n)).map((h) => h.join('/')).join('  '));
  }
  console.log('jobs: slices, ms, longest, jobs, over 2 ms, over 8 ms');
  for (const [l, v] of Object.entries(data.slices).filter(([l]) => /^(audio|radio|vehicles)/.test(l)).sort((a, b) => b[1][1] - a[1][1]).slice(0, 30)) console.log('  ', l, v.map((x) => round(x, 1)).join(' '));
  if (data.errors.length || data.problems.length) console.log('PROBLEMS', data.errors.slice(0, 5), data.problems.slice(0, 5));
} finally { await s.close(); }
