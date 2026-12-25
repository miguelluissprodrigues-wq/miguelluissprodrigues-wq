/**
 * The pace keeper at work on a slow phone: drives through the town with it switched on and tells what it did, how long every frame was, whether the
 * game ever stood still and whether anything was built anew or the console said anything.
 *   node tests/perf/pace.mjs [--throttle 4] [--seconds 180] [--quality high] [--part town|a5] [--out <file.json>]
 * Ends with code 1 when there was a pause: a frame of more than 250 ms after the first five seconds, a loading pause, or systems made anew.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { open, spread } from './lib.mjs';

const PARTS = { town: { to: [2560, -185], speed: 50 }, a5: { from: [-1700, -2465, 1.26], to: [3400, -3200], speed: 120 } };
/** s after Play in which a long frame is still that of the start. */
const START = 5;
export const PAUSE = 250;                          // ms

/** Ends the drive in the page: what comes after is the reading of the books. */
const stop = () => { window.__perf.record(false); };

/** Drive with the keeper on. @param {object} [o] `after`: what else to do in the session, given to it @returns {Promise<object>} what happened */
export async function drive({ throttle = 4, seconds = 180, quality, part = 'town', after = async () => {} } = {}) {
  const s = await open({ throttle, pace: true, quality });
  try {
    await s.eval(() => {
      const { ctx } = window.__game;
      const log = window.__pace = { states: [], events: [], from: 0, systems: Object.values(ctx.systems), pauses: [] };
      const at = () => (performance.now() - log.from) / 1000;
      ctx.events.on('quality:change', ({ quality: q, prev }) => log.events.push([at(), `${prev} -> ${q}, built for ${ctx.config.built}`]));
      ctx.events.on('quality:offer', ({ tier }) => log.events.push([at(), `offered: ${tier}`]));
      ctx.events.on('game:pause', ({ reason }) => log.pauses.push([at(), reason]));
      ctx.events.on('core:play', () => { log.from = performance.now(); });
      const { frame } = ctx.gfx.pace;
      let was = '';
      ctx.gfx.pace.frame = function told(...a) {
        const r = frame.apply(this, a);
        const now = `${ctx.config.quality} ${ctx.config.renderScale} ${this.pacer.taken.length}`;
        if (now !== was && log.from) { was = now; log.states.push([at(), now]); }
        return r;
      };
    });
    const start = await s.play();
    const { from, to, speed } = PARTS[part];
    if (from) await s.eval(([x, z, h]) => window.__game.teleport(x, z, h), from);
    const begun = await s.eval(async () => {
      const g = window.__game;
      if (!g.ctx.systems.player.vehicle) g.cmd['freedrive.vehicle']('hatch_a');
      while (!g.ctx.systems.player.vehicle) await new Promise((r) => { requestAnimationFrame(r); });
      window.__pace.pauses.length = 0;               // of the teleport, if there was one
      return (performance.now() - window.__pace.from) / 1000;
    });
    const waited = await s.contention();
    const end = await s.segment('drive', { drive: to, speed, seconds });
    await s.eval(stop);
    const thread = await waited();
    const log = await s.eval(() => {
      const { ctx } = window.__game;
      const { states, events, pauses, systems, from: t0 } = window.__pace;
      const now = Object.values(ctx.systems);
      const lost = [...ctx.stream.active.values()].filter((t) => !t.data.empty && ctx.world.getTile(t.ix, t.iz) !== t.data).map((t) => t.key);
      return { t0, states, events, pauses, rebuilt: now.length !== systems.length || now.some((x, i) => x !== systems[i]), lost, offer: ctx.game.offer, steps: ctx.gfx.pace.pacer.log, stored: ctx.storage.get('pace') };
    });
    const data = await s.collect();
    const more = await after(s);
    const col = (n) => { const i = data.fields.indexOf(n); return (r) => r[i]; };
    const [at, gap, script] = ['at', 'gap', 'script'].map(col);
    const rows = data.rows.filter((r) => (at(r) - log.t0) / 1000 > Math.max(START, begun + 1));
    // What fills the time before a late frame is the frame before it.
    const parts = ['sync', 'jobs', 'stream', 'refresh', 'render', 'shadow', 'adapt'];
    const inside = (r) => {
      const cost = data.cost[data.rows.indexOf(r)];
      const all = [...parts.map((n) => [n, col(n)(r)]), ...data.hooks.map((n, i) => [n, cost[i] || 0]), [data.labels[col('longestLabel')(r)], col('longest')(r)], ['uploads, MB', col('uploads')(r) / 1e6]];
      return all.sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, ms]) => `${n} ${Math.round(ms)}`).join(', ');
    };
    const long = rows.flatMap((r, i) => (i && gap(r) > PAUSE ? [[Math.round((at(r) - log.t0) / 100) / 10, Math.round(gap(r)), Math.round(script(rows[i - 1])), inside(rows[i - 1])]] : []));
    const worst = rows.reduce((m, r) => (script(r) > script(m) ? r : m), rows[0]);
    return {
      ...log, more, start, end, seconds: rows.length ? (at(rows.at(-1)) - at(rows[0])) / 1000 : 0, frames: rows.length, worst: [Math.round((at(worst) - log.t0) / 100) / 10, Math.round(script(worst)), inside(worst)], gaps: spread(rows.map(gap)), scripts: spread(rows.map(script)), long,
      contention: thread.waited / (thread.ran + thread.waited), errors: data.errors, problems: data.problems, slices: data.slices,
    };
  } finally { await s.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const value = (n, d) => (args.includes('--' + n) ? args[args.indexOf('--' + n) + 1] : d);
  const r = await drive({ throttle: Number(value('throttle', 4)), seconds: Number(value('seconds', 180)), quality: value('quality'), part: value('part', 'town') });
  if (value('out')) await writeFile(value('out'), JSON.stringify(r));
  const t = (x) => x.toFixed(1).padStart(6) + ' s ';
  console.log(`${r.seconds.toFixed(0)} s, ${(r.frames / r.seconds).toFixed(1)} frames a second; the main thread waited ${(100 * r.contention).toFixed(1)} % of its time for a processor`);
  console.log('between frames, ms', JSON.stringify(r.gaps), 'script, ms', JSON.stringify(r.scripts));
  for (const [x, what] of [...r.states, ...r.events].sort((a, b) => a[0] - b[0])) console.log(t(x) + what);
  console.log('offered', r.offer, 'stored', JSON.stringify(r.stored));
  console.log('frames over', PAUSE, 'ms [s, ms, of it script, what]:', JSON.stringify(r.long), 'most script:', JSON.stringify(r.worst), 'pauses:', JSON.stringify(r.pauses), 'systems made anew:', r.rebuilt, 'tiles without data:', r.lost.length);
  console.log('errors:', r.errors.length, 'console:', r.problems.length, [...r.errors, ...r.problems].slice(0, 3).map((e) => e.slice(0, 300)));
  const bad = r.long.length || r.pauses.length || r.rebuilt || r.errors.length || r.problems.length || r.lost.length;
  console.log(bad ? 'NOT CLEAN' : 'clean');
  process.exit(bad ? 1 : 0);
}
