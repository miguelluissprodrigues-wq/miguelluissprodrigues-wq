/**
 * What the renderer does in one frame that stands still, counted: uniform calls by name, programs looked up, texture and buffer uploads, draws by stage.
 *   node tests/perf/gfx.frame.mjs [--tier high] [--places town,avenue] [--time 18.5] [--list] [--check] [--heap]
 * Counts are exact and do not depend on the machine. Milliseconds are processor time of the main thread, the mean of 200 frames, with the draw calls themselves left out.
 * `--heap`: what drawing the parked frame allocates, by function, bytes a frame (sampled).
 * `--check`: fails when a program is looked up in a parked frame, or when uniform calls exceed `LIMIT`. `PERF_ROOT`: measure a copy of the project.
 */
import { probe } from './stream.probe.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const root = 'file://' + (process.env.PERF_ROOT || new URL('../../', import.meta.url).pathname).replace(/\/?$/, '/');
const { launch } = await import(new URL('tests/e2e/lib/browser.mjs', root).href);
const tier = arg('tier', 'high');
const PLACES = { town: [-13, 188, -0.63], avenue: [1866, -330, 1.2], a5: [-1700, -2465, 1.26], station: [2560, -185, 1.4] };
/** Uniform calls that a parked frame may make. */
const LIMIT = { low: 200, medium: 200, high: 200, ultra: 200 };

/** Before any script: names of uniform locations, and a count of every call that gives WebGL a value. */
function count() {
  const P = WebGL2RenderingContext.prototype;
  const names = new WeakMap();
  const book = window.__gl = { on: false, uniforms: {}, calls: {} };
  const { getUniformLocation } = P;
  P.getUniformLocation = function named(program, name) {
    const at = getUniformLocation.call(this, program, name);
    if (at) names.set(at, name.replace(/\[\d+\]/g, '[]'));
    return at;
  };
  const add = (list, key, n = 1) => { list[key] = (list[key] || 0) + n; };
  for (const name of Object.getOwnPropertyNames(P)) {
    if (name === 'constructor' || typeof Object.getOwnPropertyDescriptor(P, name).value !== 'function') continue;
    const f = P[name];
    if (/^uniform(Matrix)?\d/.test(name)) {
      P[name] = function counted(at, ...a) { if (book.on) add(book.uniforms, names.get(at) || '?'); return f.call(this, at, ...a); };
    } else if (/^(buffer(Sub)?Data|tex(Sub)?Image[23]D|useProgram|bindTexture|bindVertexArray|bindFramebuffer|getError|getProgramParameter)$/.test(name)) {
      P[name] = function counted(...a) { if (book.on) add(book.calls, name); return f.apply(this, a); };
    }
  }
}

/** Processor time of a parked frame, ms. */
let clock = null;
async function processor(page, game) {
  const N = 200;
  if (!clock) {
    clock = await page.context().newCDPSession(page);
    await clock.send('Performance.setTimeDomain', { timeDomain: 'threadTicks' });
    await clock.send('Performance.enable', { timeDomain: 'threadTicks' });
  }
  const now = async () => (await clock.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration').value * 1000;
  const draw = (n) => game.eval((k) => { window.__sp.draw = false; for (let i = 0; i < k; i++) window.__game.render(); window.__sp.draw = true; }, n);
  await draw(100);
  const a = await now();
  await draw(N);
  return ((await now()) - a) / N;
}

/** Sampled allocations of 400 drawn frames in which nothing moves. */
async function heap(page, game) {
  const N = 400;
  const cdp = await page.context().newCDPSession(page);
  const draw = (n) => game.eval((k) => { window.__sp.draw = false; for (let i = 0; i < k; i++) window.__game.render(); window.__sp.draw = true; }, n);
  await draw(200);
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await draw(N);
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  const by = {};
  const walk = (n) => {
    const { functionName, url, lineNumber } = n.callFrame;
    if (n.selfSize) by[`${functionName || '(no name)'} ${url.split('/').pop()}:${lineNumber + 1}`] = (by[`${functionName || '(no name)'} ${url.split('/').pop()}:${lineNumber + 1}`] || 0) + n.selfSize;
    n.children.forEach(walk);
  };
  walk(profile.head);
  const list = Object.entries(by).sort((a, b) => b[1] - a[1]);
  console.log(`  allocated: ${(list.reduce((t, [, v]) => t + v, 0) / N / 1024).toFixed(1)} kB a frame: ` + list.slice(0, 14).map(([k, v]) => `${k} ${(v / N).toFixed(0)} B`).join(', '));
}

const session = await launch({ task: 'perf.gfxframe', page: 'index', world: 'data', quality: tier, test: true, viewport: { width: 430, height: 240 }, init: `(${probe})(); (${count})()` });
let failed = 0;
try {
  const { page, game } = session;
  await page.focus('#card-menu li:first-child button');
  await page.keyboard.press('Enter');
  await game.step(5);
  if (arg('time')) await game.setTime(Number(arg('time')));
  for (const name of arg('places', 'town').split(',')) {
    await game.teleport(...PLACES[name]);
    await game.step(5);
    await game.settle();
    const r = await game.eval(async () => {
      const g = window.__game; const { ctx } = g; const sp = window.__sp; const book = window.__gl;
      sp.draw = false;
      ctx.time.scale = 0;
      const freeze = ctx.systems.environment?.rate;
      if (ctx.systems.environment) ctx.systems.environment.rate = 0;
      for (let i = 0; i < 40; i++) { g.step(1); g.render(); }
      // Programs looked up: three asks every material for its key when it does.
      const looked = {};
      const seen = new Set();
      const undo = [];
      const watch = (m, who) => {
        if (!m || seen.has(m)) return;
        seen.add(m);
        const own = Object.hasOwn(m, 'customProgramCacheKey');
        const f = m.customProgramCacheKey;
        m.customProgramCacheKey = function key() { if (book.on) { const k = `${m.name || m.type} on ${who}`; looked[k] = (looked[k] || 0) + 1; } return f.call(this); };
        undo.push(() => { if (own) m.customProgramCacheKey = f; else delete m.customProgramCacheKey; });
      };
      ctx.scene.traverse((o) => { for (const m of o.material ? [o.material, o.customDepthMaterial].flat() : []) watch(m, o.name || o.parent?.name); });
      // Those of no object: three's own for the shadow maps, the full-screen passes.
      const { Material } = await import('three');
      const plain = Material.prototype.customProgramCacheKey;
      Material.prototype.customProgramCacheKey = function key() { if (book.on && !seen.has(this)) { const k = this.name || this.type; looked[k] = (looked[k] || 0) + 1; } return plain.call(this); };
      undo.push(() => { Material.prototype.customProgramCacheKey = plain; });
      const N = 20;
      for (const k of ['uniforms', 'calls']) book[k] = {};
      book.on = true;
      for (let i = 0; i < N; i++) g.render();
      book.on = false;
      for (const f of undo) f();
      const st = g.stats();
      // The shared block: WebGL's own offsets against ours, and that no material has a value of its own under a shared name.
      const wrong = [];
      let blocks = 0;
      const { block } = ctx.gfx;
      if (block) {
        const gl = ctx.renderer.getContext();
        const paths = Object.entries(block.at).flatMap(([n, a]) => (a.inner ? Object.entries(a.inner).map(([f, o]) => [`gfxF_${n}[0].${f}`, a.offset + o]) : [[`gfxF_${n}`, a.offset]]));
        const names = paths.map(([n]) => n);
        for (const { program, name, type } of ctx.renderer.info.programs) {
          if (gl.getUniformBlockIndex(program, 'GfxFrame') === gl.INVALID_INDEX) continue;
          blocks++;
          const at = gl.getActiveUniforms(program, [...gl.getUniformIndices(program, names)], gl.UNIFORM_OFFSET);
          at.forEach((o, i) => { if (o !== paths[i][1] * 4) wrong.push(`${type} ${name}: ${names[i]} at ${o}, not ${paths[i][1] * 4}`); });
        }
        ctx.scene.traverse((o) => {
          for (const m of o.material ? [o.material, o.customDepthMaterial].flat() : []) {
            const own = m && (m.isShaderMaterial ? m.uniforms : ctx.renderer.properties.get(m).uniforms);
            for (const n in own || {}) if (n in block.at && n in ctx.gfx.uniforms && own[n] !== ctx.gfx.uniforms[n]) wrong.push(`${o.name || m.name}: ${n} is not the shared one`);
          }
        });
      }
      ctx.time.scale = 1;
      if (ctx.systems.environment) ctx.systems.environment.rate = freeze;
      sp.draw = true;
      const mean = (o) => Object.entries(o).map(([k, v]) => [k, v / N]).sort((a, b) => b[1] - a[1]);
      return { uniforms: mean(book.uniforms), calls: mean(book.calls), looked: mean(looked), draws: st.calls, programs: st.programs, wrong: [...new Set(wrong)], blocks };
    });
    const ms = await processor(page, game);
    const total = r.uniforms.reduce((s, [, n]) => s + n, 0);
    const lookups = r.looked.reduce((s, [, n]) => s + n, 0);
    console.log(`\n${name}, ${tier}: ${total.toFixed(1)} uniform calls, ${lookups.toFixed(2)} programs looked up, ${ms.toFixed(2)} ms, draws ${JSON.stringify(r.draws)}, ${r.programs} programs`);
    console.log('  ' + r.calls.map(([k, n]) => `${k} ${n.toFixed(1)}`).join(', '));
    if (r.looked.length) console.log('  looked up: ' + r.looked.map(([k, n]) => `${k} ${n.toFixed(2)}`).join(', '));
    console.log('  ' + r.uniforms.slice(0, process.argv.includes('--list') ? 500 : 30).map(([k, n]) => `${k} ${n.toFixed(1)}`).join(', '));
    console.log(`  ${r.blocks} programs with the shared block` + (r.wrong.length ? `; WRONG: ${r.wrong.slice(0, 12).join('; ')}` : ''));
    if (r.wrong.length) failed++;
    if (process.argv.includes('--heap')) await heap(page, game);
    if (process.argv.includes('--check') && (lookups > 0 || total > LIMIT[tier])) { failed++; console.error(`FAILED ${name}: ${lookups} lookups, ${total} uniform calls (at most ${LIMIT[tier]})`); }
  }
} finally {
  await session.abort();
}
process.exitCode = failed ? 1 : 0;
