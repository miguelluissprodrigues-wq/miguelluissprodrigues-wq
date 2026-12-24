/**
 * The browser list of docs/PHONE.md §6, as far as Chromium can stand in for other browsers: extensions are hidden, the
 * decompressor is broken, targets are refused. PHONEPERF_PART=uniforms|draws|targets|decode|refused|corner|report|card|live|ceiling runs one part.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';
import { PHONES, PLACES, pageInit, phonePixels, play, sum, visit } from '../lib/phoneperf.mjs';
import { UNIFORM_LIMIT, programUniforms } from '../lib/uniforms.mjs';

const only = process.env.PHONEPERF_PART;
const part = async (name, fn) => { if (!only || only === name) await fn(); };
const task = 'phoneperf.compat';
const hasData = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false);
const world = hasData ? 'data' : 'fixture';
const FLOATS = [0x881A, 0x822F, 0x822D, 0x8814, 0x8230, 0x822E, 0x8C3A, 0x881B, 0x8815, 0x8C3D];

/** Limits every WebGL 2 device keeps (OpenGL ES 3.0, table 6.x), per program. */
const programs = async (game) => {
  const counted = await programUniforms(game);
  const more = await game.eval(() => {
    const { renderer } = window.__game.ctx;
    const gl = renderer.getContext();
    const SAMPLERS = new Set([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_ARRAY_SHADOW,
      gl.SAMPLER_CUBE_SHADOW, gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D_ARRAY]);
    return renderer.info.programs.map(({ program, fragmentShader, vertexShader }) => {
      const out = { samplers: 0, attributes: gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) };
      for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
        const u = gl.getActiveUniform(program, i);
        if (SAMPLERS.has(u.type)) out.samplers += u.size;
      }
      out.length = gl.getShaderSource(fragmentShader).length + gl.getShaderSource(vertexShader).length;
      return out;
    });
  });
  return counted.map((p, i) => ({ ...p, ...more[i], vectors: p.fragment.declared, 'vertex vectors': p.vertex.declared }));
};

/** What stands above the limit, with the uniforms that take the most. */
const tooMany = (list) => list.flatMap(({ name, ...stages }) => ['fragment', 'vertex'].filter((k) => stages[k].declared > UNIFORM_LIMIT)
  .map((k) => `${name}, ${k}: ${stages[k].declared} (${stages[k].list.slice(0, 6).map((u) => `${u.name} ${u.rows}`).join(', ')})`));

const checkPrograms = async (game, label) => {
  const list = await programs(game);
  const most = (k) => list.reduce((a, b) => (b[k] > a[k] ? b : a));
  for (const k of ['samplers', 'vectors', 'vertex vectors', 'attributes', 'length']) console.log(`${label}: most ${k}: ${most(k)[k]} (${most(k).name})`); // `vectors`: of the fragment shader
  assert.ok(most('samplers').samplers <= 16, 'at most 16 texture units');
  assert.ok(most('attributes').attributes <= 16, 'at most 16 attributes');
  assert.deepEqual(tooMany(list), [], `${label}: more than ${UNIFORM_LIMIT} uniform vectors`);
  return list;
};

/**
 * Uniform vectors of every program on every tier: by day, by night and in rain, and what the scene holds but did not show.
 * PHONEPERF_TIER=low,high runs some tiers. The table of docs/systems/core.md is this part's output.
 */
await part('uniforms', async () => {
  const table = new Map();                          // program → tier → [fragment, vertex]
  const tiers = (process.env.PHONEPERF_TIER || 'low,medium,high,ultra').split(',');
  const failures = [];
  for (const quality of tiers) {
    await run({ task, page: 'index', world, quality, viewport: { width: 390, height: 300 }, touch: true, init: pageInit() }, async (s) => {
      await play(s);
      const seen = new Map();
      const look = async () => { for (const p of await checkPrograms(s.game, quality).catch((e) => { failures.push(e.message); return programs(s.game); })) seen.set(p.name + p.key, p); };
      if (hasData) {
        await visit(s.game, PLACES[1], [13]);
        await look();
        await s.game.setWeather('rain');
        await visit(s.game, PLACES[2], [23.5]);
      } else await s.game.render();
      await s.game.eval(() => { const { renderer, scene, camera } = window.__game.ctx; renderer.compile(scene, camera); });
      await look();
      assert.ok([...seen.values()].some((p) => p.name === 'terrain.lod0') && seen.size > 15, `${quality}: ${seen.size} programs seen`);
      for (const p of seen.values()) {
        if (!table.has(p.name)) table.set(p.name, {});
        const [f, v] = table.get(p.name)[quality] || [0, 0];
        table.get(p.name)[quality] = [Math.max(f, p.vectors), Math.max(v, p['vertex vectors'])];
      }
    });
  }
  const most = (row) => Math.max(...Object.values(row).map(([f]) => f));
  console.log(`| program | ${tiers.join(' | ')} |\n|---|${tiers.map(() => '---|').join('')}`);
  for (const [name, row] of [...table].sort((a, b) => most(b[1]) - most(a[1]))) console.log(`| \`${name}\` | ${tiers.map((t) => (row[t] ? row[t].join(' + ') : '')).join(' | ')} |`);
  assert.deepEqual([...new Set(failures)], []);
});

/** Without WEBGL_multi_draw a batched mesh costs one call per piece. */
await part('draws', async () => {
  if (!hasData) {
    console.log('SKIPPED part draws: data/manifest.json does not exist');
    return;
  }
  for (const quality of ['low', 'high']) {
    await run({ task, page: 'index', world: 'data', quality, viewport: PHONES.tall, touch: true, init: pageInit(['WEBGL_multi_draw']) }, async (s) => {
      await phonePixels(s.game);
      await play(s);
      let worst = 0;
      for (const place of PLACES) {
        const [stats] = await visit(s.game, place, [13]);
        assert.equal(stats.extensions.multiDraw, false);
        worst = Math.max(worst, sum(stats.calls));
        console.log(`no multi-draw, ${quality}, ${place.name}: ${JSON.stringify(stats.calls)}`);
      }
      if (quality === 'low') assert.ok(worst <= 400, `${worst} draw calls on Low without multi-draw`);
      await checkPrograms(s.game, quality);
      await s.shot('no-multidraw-' + quality);
    });
  }
});

/** Low draws into 8-bit targets only. */
await part('targets', () => run({
  task, page: 'index', world, quality: 'low', viewport: PHONES.tall, touch: true,
  init: pageInit(['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear', 'EXT_float_blend', 'EXT_texture_filter_anisotropic']),
}, async (s) => {
  await play(s);
  await s.game.render();
  const drawn = await s.game.eval(() => window.__phoneperf.drawn());
  console.log('formats drawn into on Low', drawn.map((f) => (f || 0).toString(16)).join(' '));
  assert.deepEqual(drawn.filter((f) => FLOATS.includes(f)), []);
  assert.equal((await s.game.stats()).extensions.colorBufferFloat, false);
}));

/** `height.png` when the browser cannot inflate, or does it wrong. */
await part('decode', async () => {
  const heights = (game) => game.eval(() => {
    const { world: w } = window.__game.ctx;
    let hash = 0;
    for (const v of w.heightGrid) hash = (Math.imul(hash, 31) + v) | 0;
    for (const v of w.coverGrid) hash = (Math.imul(hash, 31) + v) | 0;
    return { decoder: w.heightDecoder, hash };
  });
  const boot = async (init) => {
    let r;
    await run({ task, sys: '', viewport: { width: 320, height: 200 }, init }, async ({ game }) => { r = await heights(game); });
    return r;
  };
  const good = await boot();
  assert.equal(good.decoder, 'browser');
  const missing = await boot(() => { delete window.DecompressionStream; });
  assert.deepEqual(missing, { decoder: 'own', hash: good.hash });
  const wrong = await boot(() => {
    const Real = window.DecompressionStream;
    window.DecompressionStream = class {
      constructor(kind) {
        const real = new Real(kind);
        let first = true;
        const bend = new TransformStream({
          transform(chunk, out) {
            if (first && chunk.length > 40) { chunk[40] ^= 1; first = false; }
            out.enqueue(chunk);
          },
        });
        this.writable = real.writable;
        this.readable = real.readable.pipeThrough(bend);
      }
    };
  });
  assert.deepEqual(wrong, { decoder: 'own', hash: good.hash });
});

/** A device that cannot draw into float targets gets Low, with a picture, instead of a black screen. */
await part('refused', () => run({
  task, sys: 'environment,post,terrain,buildings', quality: 'high', time: 12, viewport: { width: 390, height: 300 },
  init: pageInit(['EXT_color_buffer_float', 'EXT_color_buffer_half_float']),
}, async ({ game, shot }) => {
  const r = await game.eval(() => {
    const { config, gfx } = window.__game.ctx;
    window.__game.render();
    const gl = window.__game.ctx.renderer.getContext();
    const p = new Uint8Array(4);
    gl.readPixels(100, 250, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
    return { quality: config.quality, probe: gfx.probe, targets: window.__game.host.targets, pixel: [...p] };
  });
  console.log('without float targets', JSON.stringify(r));
  await shot('refused');
  assert.equal(r.quality, 'low');
  assert.equal(r.targets, false);
  assert.ok(r.pixel[0] + r.pixel[1] + r.pixel[2] > 60, 'the sky is drawn');
}));

/**
 * Flat varyings: the first and the last corner of every triangle carry the same values, because Metal takes the first and
 * WebGL's rule is the last. Turning the corners of every indexed triangle, (a, b, c) to (b, c, a), makes the first one
 * count without the extension, which this Chromium does not have; the picture must stay.
 */
await part('corner', async () => {
  for (const quality of ['low', 'high']) {
    await run({ task, page: 'index', world, quality, viewport: { width: 390, height: 500 }, touch: true, init: pageInit() }, async (s) => {
      await play(s);
      if (hasData) await visit(s.game, PLACES[1], [13]);
      const r = await s.game.eval(() => {
        const g = window.__game;
        const gl = g.ctx.renderer.getContext();
        const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
        const shoot = () => {
          g.render();
          const p = new Uint8Array(4 * w * h);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p);
          return p;
        };
        const compare = (a, b) => {
          let n = 0;
          for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 8) n++;
          return n;
        };
        shoot();
        const a = shoot();
        const again = shoot();
        const turned = new Map();                    // index array → starts of the triangles already turned
        let plain = 0;
        g.ctx.scene.traverse((o) => {
          if (!o.isMesh || !o.geometry) return;
          const { index } = o.geometry;
          if (!index) { plain++; return; }
          const t = index.array;
          if (!turned.has(t)) turned.set(t, new Set());
          const done = turned.get(t);
          // The parts of a batch need not begin at a multiple of three.
          const parts = o.isBatchedMesh ? o._geometryInfo.filter((p) => p.active).map((p) => [p.indexStart, p.indexCount]) : [[0, t.length]];
          for (const [start, count] of parts) {
            if (done.has(start)) continue;
            done.add(start);
            for (let i = start; i + 2 < start + count; i += 3) [t[i], t[i + 1], t[i + 2]] = [t[i + 1], t[i + 2], t[i]];
          }
          index.needsUpdate = true;
        });
        return { noise: compare(a, again), different: compare(a, shoot()), pixels: w * h, turned: turned.size, withoutIndex: plain };
      });
      console.log(`corners, ${quality}: ${JSON.stringify(r)}`);
      assert.ok(r.turned > 10);
      assert.ok(r.different <= r.noise + r.pixels * 0.0005, `${r.different} pixels depend on the corner`);
    });
  }
});

/** The device report: opened over the pause menu it lists what the phone has, and closes. */
await part('report', () => run({ task, page: 'index', world, quality: 'high', viewport: PHONES.owner, touch: true, init: pageInit() }, async (s) => {
  const { page, game, shot } = s;
  await phonePixels(game);
  await play(s);
  await game.render();
  await game.eval(() => { window.__game.ctx.game.shell.openPause(); window.__game.ctx.game.showDeviceReport(); });
  await page.waitForFunction(() => { const { report } = window.__game.ctx.gfx; return report._rate > 0 && typeof report._webgpu === 'boolean'; });
  const lines = await game.eval(() => window.__game.ctx.game.deviceReport());
  console.log(lines.join('\n'));
  assert.ok(lines.length >= 18);
  assert.match(lines[2], /= 2\.\d\d Mpx/);
  assert.ok(!lines.some((l) => /report\.|gfx\.|undefined|NaN/.test(l)), 'every line is filled and translated');
  await shot('report-tall');
  const size = () => page.evaluate(() => { const p = document.querySelector('.device-report'); return [p.scrollHeight, p.clientHeight, p.scrollWidth, p.clientWidth]; });
  const tall = await size();
  assert.ok(tall[0] <= tall[1] && tall[2] <= tall[3], `fits one screenshot upright: ${tall}`);
  await page.setViewportSize({ width: 932, height: 430 });
  // The page follows: what it says is what the canvas is now.
  await page.waitForFunction(() => { const { gfx, canvas } = window.__game.ctx; return gfx.width === 932 && gfx.width === canvas.clientWidth && gfx.height === canvas.clientHeight; });
  const shown = await game.eval(() => {
    const { gfx, i18n } = window.__game.ctx;
    const said = {};
    for (const dt of document.querySelectorAll('.device-report dt')) said[dt.textContent] = dt.nextSibling.textContent;
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gfx.renderer.getContext();
    return { screen: said[i18n.t('report.screen')], drawn: said[i18n.t('report.canvas')], css: `${gfx.width} × ${gfx.height} px`, pixels: `${w} × ${h} =` };
  });
  assert.ok(shown.screen.startsWith(shown.css) && shown.drawn.startsWith(shown.pixels), 'stale after turning: ' + JSON.stringify(shown));
  // In Portuguese no word of the English report is left.
  await game.eval(() => window.__game.ctx.i18n.setLanguage('pt'));
  const page2 = await page.textContent('.device-report');
  assert.deepEqual(page2.match(/\b(calls|triangles|tracked|textures|geometries|programs|scale|layers|samples|units|uniforms|varyings|targets|filtering|yes)\b/g), null);
  await shot('report-wide');
  const wide = await size();
  assert.ok(wide[0] <= wide[1] && wide[2] <= wide[3], `fits one screenshot on its side: ${wide}`);
  await page.click('.device-report button');
  assert.equal(await page.$('.device-report'), null);
}));

/** A phone without WebAssembly gets a card that says so. */
await part('card', () => run({ task, sys: '', viewport: PHONES.tall, touch: true, wait: false, init: () => {
  WebAssembly.instantiate = async () => { throw new Error('refused'); };
} }, async ({ page, problems, shot }) => {
  await page.waitForSelector('.core-error');
  assert.match(await page.textContent('.core-error p'), /WebAssembly/);
  await shot('card');
  // The refusal is the point of this part.
  await page.evaluate(() => { window.__game.errors.length = 0; });
  problems.length = 0;
}));

/**
 * A phone held on Low, by the crash guard or because it cannot draw the other tiers, and fast on it: the pacer wants more, but nothing
 * may be built again for a tier that is not allowed.
 */
await part('ceiling', async () => {
  for (const why of ['crash', 'device']) {
    await run({
      task, page: 'index', world: 'fixture', quality: '', test: false, viewport: { width: 390, height: 420 }, touch: true, wait: false,
      context: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1', screen: { width: 430, height: 932 } },
      init: `${pageInit(why === 'device' ? ['EXT_color_buffer_float', 'EXT_color_buffer_half_float'] : [])};
        const parameter = WebGL2RenderingContext.prototype.getParameter;
        WebGL2RenderingContext.prototype.getParameter = function (p) { return p === 0x9246 ? 'Apple GPU' : parameter.call(this, p); };
        ${why === 'crash' ? "localStorage.setItem('marginal.tierfailed', JSON.stringify({ tier: 'medium', t: Date.now() }));" : ''}`,
    }, async ({ page }) => {
      await page.waitForFunction(() => window.__game && window.__game.ctx.game.phase === 'title');
      await page.click('#card-menu li:first-child button');
      await page.waitForFunction(() => window.__game.ctx.game.phase === 'play' && !window.__game.ctx.time.paused);
      const r = await page.evaluate(async () => {
        const { game, gfx, config, events } = window.__game.ctx;
        const out = { reinits: 0, ready: 0, before: config.quality };
        const { reinit } = game;
        game.reinit = (...a) => { out.reinits++; return reinit.apply(game, a); };
        events.on('game:ready', () => { out.ready++; });
        game.adapt = () => {};
        // Frame times of a phone that holds 60 with ease, for 40 s.
        for (let k = 0; k < 20; k++) {
          for (let i = 0; i < 120; i++) gfx.pace.frame(1 / 60, false);
          await game._changing;
        }
        return { ...out, quality: config.quality, reason: config.reason, ceiling: gfx.pace.pacer.ceiling, auto: config.autoTier };
      });
      console.log(`held on low (${why}): ${JSON.stringify(r)}`);
      assert.deepEqual(r, { reinits: 0, ready: 0, before: 'low', quality: 'low', reason: why, ceiling: 0, auto: true });
    });
  }
});

/** A live boot as on the reference phone: it starts on `high` with the pixels of the budget; after a crash one tier lower. */
await part('live', () => run({
  task, page: 'index', world: 'fixture', quality: '', test: false, viewport: { width: 390, height: 420 }, touch: true, wait: false,
  context: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1', screen: { width: 430, height: 932 } },
  init: `${pageInit()};
    const parameter = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (p) { return p === 0x9246 ? 'Apple GPU' : parameter.call(this, p); };
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 });`,
}, async ({ page }) => {
  const title = () => page.waitForFunction(() => window.__game && window.__game.ctx.game.phase === 'title');
  const state = () => page.evaluate(() => {
    const { config, gfx } = window.__game.ctx;
    return { quality: config.quality, reason: config.reason, phone: config.phone, auto: config.autoTier, ratio: gfx.pixelRatio, samples: gfx.renderer.getContext().getContextAttributes().antialias, note: localStorage.getItem('marginal.tierguard') };
  });
  await title();
  const first = await state();
  console.log('reference phone', JSON.stringify(first));
  assert.deepEqual([first.quality, first.reason, first.phone, first.auto, first.samples], ['high', 'start', true, true, false]);
  assert.ok(first.ratio > 2.3, String(first.ratio));
  assert.match(first.note, /high/);
  await page.addInitScript(() => { localStorage.setItem('marginal.tierguard', '"high"'); });       // the last session died
  await page.reload({ waitUntil: 'load' });
  await title();
  const second = await state();
  console.log('after a crash', JSON.stringify(second));
  assert.deepEqual([second.quality, second.reason], ['medium', 'crash']);
  await page.evaluate(() => { window.__told = []; window.__game.ctx.events.on('ui:notify', ({ text }) => { window.__told.push(text); queueMicrotask(() => window.__told.push(document.querySelector('[data-line=gfx]')?.textContent)); }); });
  await page.click('#card-menu li:first-child button');
  await page.waitForFunction(() => window.__game.ctx.game.phase === 'play');
  const told = await page.evaluate(() => window.__told);
  console.log('told', JSON.stringify(told));
  assert.equal(told.filter((text) => /High.*Medium/.test(text || '')).length, 2, 'the player is told, by an event and by a line');
  await page.waitForFunction(() => window.__game.ctx.gfx.pace.log.seconds > 0);
}));
