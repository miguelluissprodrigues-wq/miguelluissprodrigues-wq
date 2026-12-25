/**
 * The first seconds of play: every long frame, with the programs made, the first draws of programs and the pictures and buffers uploaded in it.
 *   node tests/perf/gfx.start.mjs [--tier high] [--throttle 1] [--seconds 20] [--walk]
 * Frames by the clock on a tiny canvas (`lib.mjs`). `PERF_ROOT`: measure a copy of the project. A frame counts with the processor time it took, not with the time
 * by the clock, so that other work on the machine hardly matters.
 */
import { open, column, round, quantile } from './lib.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const throttle = Number(arg('throttle', 1));
const seconds = Number(arg('seconds', 20));
const quality = arg('tier', undefined);

/** In the page, before Play: a book of what WebGL is given, by the clock. */
function watch() {
  const gl = window.__game.ctx.renderer.getContext();
  const P = WebGL2RenderingContext.prototype;
  const book = window.__first = [];
  const now = () => performance.now();
  const names = new WeakMap(); const of = new WeakMap(); const used = new WeakSet();
  const own = (name) => (Object.hasOwn(gl, name) ? gl[name] : P[name]);
  const wrap = (name, f) => { const old = own(name); gl[name] = function watched(...a) { return f(old, a); }; };
  wrap('shaderSource', (old, a) => { const [, type] = /#define SHADER_TYPE (\S+)/.exec(a[1]) || []; const [, name] = /#define SHADER_NAME (\S+)/.exec(a[1]) || []; names.set(a[0], `${type || ''}:${name || ''}`); return old.apply(gl, a); });
  wrap('attachShader', (old, a) => { of.set(a[0], names.get(a[1]) || of.get(a[0])); return old.apply(gl, a); });
  wrap('linkProgram', (old, a) => { const t = now(); old.apply(gl, a); book.push(['program', of.get(a[0]), t, now() - t]); });
  // The first question about a program waits until the driver has finished it.
  wrap('getProgramParameter', (old, a) => { const t = now(); const r = old.apply(gl, a); const d = now() - t; if (d > 0.5) book.push(['wait', of.get(a[0]), t, d]); return r; });
  wrap('useProgram', (old, a) => { if (a[0] && !used.has(a[0])) { used.add(a[0]); book.push(['first', of.get(a[0]) || '?', now(), 0]); } return old.apply(gl, a); });
  const bound = {}; const who = new WeakMap();
  const bindTexture = own('bindTexture');
  gl.bindTexture = (k, t) => { bound[k] = t; return bindTexture.call(gl, k, t); };
  window.__nameTextures = () => { window.__game.ctx.scene.traverse((o) => { for (const k of ['_matricesTexture', '_indirectTexture', '_colorsTexture', 'instanceMatrix', 'morphTexture']) if (o[k]?.isTexture) name(o[k], `${o.name || o.parent?.name}.${k}`); if (o.skeleton?.boneTexture) name(o.skeleton.boneTexture, `${o.name || o.parent?.name}.bones`); for (const m of o.material ? [o.material].flat() : []) { const u = window.__game.ctx.renderer.properties.get(m).uniforms || {}; for (const k in u) if (u[k]?.value?.isTexture) name(u[k].value, `${o.name || o.parent?.name}:${k}`); } }); };
  const name = (t, n) => { const g = window.__game.ctx.renderer.properties.get(t).__webglTexture; if (g && !who.has(g)) who.set(g, n); };
  window.__sent = {};
  const big = [];
  /** Whose the large new buffers are. */
  window.__owners = () => {
    const owners = new Map();
    window.__game.ctx.scene.traverse((o) => { for (const [k, v] of o.geometry ? [...Object.entries(o.geometry.attributes), ['index', o.geometry.index], ['instances', o.instanceMatrix]] : []) if (v) owners.set((v.data || v).array, `${o.name || o.parent?.name}.${k}`); });
    for (const [entry, ref] of big) entry[1] += ' ' + (owners.get(ref.deref()) || '(gone)');
  };
  const bytes = (a) => { for (const v of a) if (v && typeof v === 'object' && !(v instanceof WebGLBuffer)) return v.byteLength ?? 4 * (v.width || 0) * (v.height || 0); return 0; };
  for (const n of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'bufferData', 'bufferSubData', 'texStorage2D', 'texStorage3D', 'generateMipmap']) {
    wrap(n, (old, a) => { const t = now(); const r = old.apply(gl, a); const d = now() - t; const size = n === 'texSubImage2D' && a.length > 8 ? Math.min(bytes(a), a[4] * a[5] * 16) : bytes(a); if (/tex/i.test(n) && size) { const k = who.get(bound[a[0]] || bound[gl.TEXTURE_2D]) || '?'; const e = window.__sent[k] ||= [0, 0]; e[0]++; e[1] += size; } if (d > 0.3 || size > 60000) { const entry = [n, Math.round(size / 1024) + ' kB', t, d]; book.push(entry); if (n === 'bufferData' && size > 60000) big.push([entry, new WeakRef(a[1])]); } return r; });
  }
}

const s = await open({ throttle, quality });
let bad = 0;
try {
  await s.eval(watch);
  const wait = await s.contention();
  await s.eval(() => window.__nameTextures());
  const stopTrace = await s.trace();
  const start = await s.play();
  if (process.argv.includes('--walk')) await s.segment('walk', { walk: await s.onFoot([2560, -185], [2300, -60]), seconds });
  else await new Promise((r) => { setTimeout(r, seconds * 1000); });
  const traced = await stopTrace();
  const { ran, waited } = await wait();
  const data = await s.collect();
  const book = await s.eval(() => { window.__owners(); return window.__first; });
  const at = column(data, 'at'); const gap = column(data, 'gap'); const wall = column(data, 'script');
  // The browser's own book of the animation frames has their processor time.
  // A frame that the book has lost counts by the clock and is marked: it is no verdict on a busy machine.
  const lost = new Set();
  const script = at.map((t, i) => traced.frames.filter((f) => f[0] >= t - 1 && f[0] < (at[i + 1] ?? Infinity) - 1).reduce((n, f) => n + f[2], 0) || (lost.add(i), wall[i]));
  const jobs = column(data, 'jobs'); const render = column(data, 'render'); const label = column(data, 'longestLabel'); const longest = column(data, 'longest');
  const t0 = await s.eval(() => window.__start.play);
  const limit = (t) => (throttle > 1 ? (t < 1000 ? Infinity : 120) : 50);
  console.log(`${data.quality}, throttled ${throttle}: tap to move ${round(start.tapToMove)} ms, main thread ran ${round(ran, 1)} s, waited ${round(waited, 1)} s (${round(100 * waited / (ran + waited), 0)} %), ${data.n} frames`);
  for (let i = 1; i < data.n; i++) {
    const t = at[i] - t0;
    if (t < 0 || t > seconds * 1000) continue;
    const next = at[i + 1] ?? Infinity;
    const list = book.filter((b) => b[2] >= at[i] && b[2] < next);
    const long = script[i] > (throttle > 1 ? 80 : 33);
    const over = script[i] > limit(t) && !lost.has(i);
    if (over) bad++;
    const made = list.filter((b) => b[0] === 'program').map((b) => b[1]);
    const first = list.filter((b) => b[0] === 'first').map((b) => b[1]);
    if (!long && !made.length) continue;
    const waits = list.filter((b) => b[0] === 'wait').reduce((n, b) => n + b[3], 0);
    const up = list.filter((b) => /tex|buffer|Mip/.test(b[0]));
    console.log(`${over ? 'OVER ' : ''}${(t / 1000).toFixed(2)} s: ${lost.has(i) ? '? ' : ''}${script[i].toFixed(0)} ms (by the clock ${wall[i].toFixed(0)}: render ${render[i].toFixed(0)}, jobs ${jobs[i].toFixed(0)}: ${data.labels[label[i]]} ${longest[i].toFixed(0)}), next frame after ${(gap[i + 1] ?? 0).toFixed(0)} ms`
      + (made.length ? `; made ${made.join(' ')}` : '') + (first.length ? `; first drawn ${first.join(' ')} (waited ${waits.toFixed(0)})` : '')
      + (up.length ? `; uploads ${up.length}, ${up.reduce((n, b) => n + b[3], 0).toFixed(0)} ms: ${up.sort((a, b) => b[3] - a[3]).slice(0, 4).map((b) => `${b[0]} ${b[1]} ${b[3].toFixed(0)}`).join(', ')}` : ''));
  }
  const inPlay = script.filter((_, i) => at[i] > t0 + 1000 && !lost.has(i));
  console.log(`after the first second: processor time p50 ${round(quantile(inPlay, 0.5))}, p95 ${round(quantile(inPlay, 0.95))}, max ${round(Math.max(...inPlay))}; ${bad} frames over the limit, ${lost.size} of ${data.n} known by the clock only`);
  const sent = await s.eval(() => Object.entries(window.__sent).sort((a, b) => b[1][1] - a[1][1]).slice(0, 12));
  console.log(`pictures sent a frame: ${sent.map(([k, [n, b]]) => `${k} ${(n / data.n).toFixed(1)} x ${Math.round(b / n / 1024)} kB`).join(', ')}`);
  if (data.errors.length || data.problems.length) { bad++; console.error(data.errors.slice(0, 5), data.problems.slice(0, 5)); }
} finally {
  await s.close();
}
process.exitCode = bad ? 1 : 0;
