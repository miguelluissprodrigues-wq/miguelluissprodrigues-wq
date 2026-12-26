/**
 * Changes of tier and a lost context in the whole game: the real manifest on the real map.
 *   node tests/e2e/core.tiers.mjs [rebuild|play]
 * `rebuild`: High, Low, High, then the context is lost and comes back: there is a picture each time, no error, and every system still runs.
 * `play`: High, Medium, High, Medium in real time: programs are made beside the frames and never in one, and none of them is a depth program.
 */
import assert from 'node:assert/strict';
import { launch } from './lib/browser.mjs';

const [part] = process.argv.slice(2);
const base = { page: 'index', world: 'data', quality: 'high' };
const play = async ({ page }) => {
  await page.focus('#card-menu li:first-child button');
  await page.keyboard.press('Enter');
};

if (!part || part === 'rebuild') {
  const s = await launch({ ...base, task: 'core.tiers', viewport: { width: 640, height: 360 } });
  const { game } = s;
  let failed = true;
  try {
    await play(s);
    await game.step(5);
    await game.teleport(-13, 188, -0.63);
    await game.step(5);
    await game.settle();
    const running = () => game.eval(() => Object.keys(window.__game.ctx.systems).filter((id) => window.__game.ctx.systems[id]).sort());
    const before = await running();
    assert.ok(before.includes('traffic') && before.includes('police') && before.includes('vehicles'));
    /** Brightness at 48 places of a picture just drawn. */
    const look = async (name) => {
      await game.step(30);
      for (let i = 0; i < 3; i++) await game.render();
      await s.shot('tiers-' + name);
      const seen = await game.eval(() => {
        const { ctx } = window.__game;
        const gl = ctx.renderer.getContext();
        window.__game.render();
        const p = new Uint8Array(4);
        const all = [];
        for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) {
          gl.readPixels(Math.floor(gl.drawingBufferWidth * (x + 0.5) / 8), Math.floor(gl.drawingBufferHeight * (y + 0.5) / 6), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
          all.push(p[0] + p[1] + p[2]);
        }
        return { all, quality: ctx.config.quality, autoClear: ctx.renderer.autoClear, vehicles: ctx.systems.vehicles?.list?.length };
      });
      const errors = (await game.errors()).map((e) => `[${e.id} ${e.where}] ${e.message}`);
      console.log(name, JSON.stringify({ ...seen, all: `${Math.min(...seen.all)}…${Math.max(...seen.all)}` }), errors);
      assert.deepEqual(errors, [], name);
      assert.ok(seen.all.filter((v) => v > 0).length >= 40, `${name}: there is a picture`);
      assert.ok(new Set(seen.all).size > 12, `${name}: of more than one colour`);
      assert.equal(seen.autoClear, true, name);
      assert.ok(seen.vehicles > 1, `${name}: there are cars`);
      assert.deepEqual(await running(), before, `${name}: every system still runs`);
      return seen.quality;
    };
    assert.equal(await look('high'), 'high');
    await game.setQuality('low');
    await game.step(10);
    await game.settle();
    assert.equal(await look('low'), 'low');
    await game.setQuality('high');
    await game.step(10);
    await game.settle();
    assert.equal(await look('high-again'), 'high');
    await game.eval(async () => {
      const g = window.__game;
      const { canvas } = g.ctx;
      const of = (name) => new Promise((r) => { canvas.addEventListener(name, r, { once: true }); });
      const x = g.ctx.renderer.getContext().getExtension('WEBGL_lose_context');
      const lost = of('webglcontextlost');
      x.loseContext();
      await lost;
      await new Promise((r) => { setTimeout(r, 50); });
      const back = of('webglcontextrestored');
      x.restoreContext();
      await back;
      await new Promise((r) => { setTimeout(r, 0); });
      await g.restoring;
    });
    await game.step(1);                                  // the card learns in the next frame that it may be tapped
    await s.page.locator('#menu button.resume:not([disabled])').click();       // "Click to continue"
    await s.game.eval(() => { if (window.__game.ctx.time.paused) throw new Error('the game stays paused'); });
    await game.step(10);
    await game.settle();
    await look('context-back');
    failed = false;
  } finally {
    if (failed) { console.log(s.problems.slice(0, 8)); await s.abort(); }
  }
  // WebGL's own words about the loss are the only ones allowed.
  assert.deepEqual(s.problems.filter((p) => !/CONTEXT_LOST|context lost/i.test(p)), []);
  await s.abort();
}

if (!part || part === 'play') {
  const s = await launch({ ...base, task: 'core.tiers', test: false, viewport: { width: 200, height: 112 } });
  let failed = true;
  try {
    await play(s);
    await new Promise((r) => { setTimeout(r, 12000); });
    await s.game.eval(() => {
      const { ctx } = window.__game;
      const { renderer } = ctx;
      const gl = renderer.getContext();
      const names = new Map();
      const book = window.__linked = { all: [], inFrame: [], frames: [] };
      let depth = 0;
      let drawn = '';
      const { renderBufferDirect } = renderer;
      renderer.renderBufferDirect = (...a) => {
        const [, , geometry, m, o] = a;
        drawn = `${o.name || o.parent?.name} (${o.type}, ${o.material.name || o.material.type}, cut ${o.material.alphaTest}, side ${m.side}, morphs ${Object.keys(geometry.morphAttributes)}, own depth ${o.customDepthMaterial?.name ?? 'none'})`;
        renderBufferDirect(...a);
      };
      const { attachShader, linkProgram } = gl;
      gl.attachShader = (p, x) => {
        const text = gl.getShaderSource(x);
        names.set(p, `${/#define SHADER_TYPE (\S+)/.exec(text)?.[1]}:${/#define SHADER_NAME (\S+)/.exec(text)?.[1] || ''}`);
        attachShader.call(gl, p, x);
      };
      gl.linkProgram = (p) => { book.all.push(names.get(p)); if (depth) book.inFrame.push(`${names.get(p)} for ${drawn}`); linkProgram.call(gl, p); };
      const { render } = ctx.gfx;
      ctx.gfx.render = function counted(...a) {
        const t = performance.now();
        try { return render.apply(this, a); } finally { book.frames.push(Math.round(performance.now() - t)); }
      };
      // Asked for within a drawing, a program is waited for on the spot.
      const { render: draw } = renderer;
      renderer.render = (...a) => { depth++; try { draw(...a); } finally { depth--; } };
    });
    const change = (q) => s.game.eval(async (tier) => {
      const book = window.__linked;
      for (const k in book) book[k].length = 0;
      await window.__game.setQuality(tier);
      await new Promise((r) => { setTimeout(r, 7000); });
      return { quality: window.__game.ctx.config.quality, all: [...book.all], inFrame: [...book.inFrame], longest: Math.max(...book.frames), frames: book.frames.slice(0, 8) };
    }, q);
    for (const [i, q] of ['medium', 'high', 'medium'].entries()) {
      const r = await change(q);
      console.log(`${i + 1}: ${q}`, JSON.stringify(r));
      assert.equal(r.quality, q);
      assert.deepEqual(r.inFrame, [], `${q}: no program is made in the middle of a frame`);
      assert.deepEqual(r.all.filter((n) => /Depth/.test(n)), [], `${q}: the depth programs were all made behind the loading screen`);
    }
    failed = false;
  } finally {
    if (failed) await s.abort();
  }
  await s.close();
}
