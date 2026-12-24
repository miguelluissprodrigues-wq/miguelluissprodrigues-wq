/**
 * What a pixel of the towns pays, counted: every texture read of the fragment shaders is instrumented as the page hands them to WebGL, and
 * the eight evidence views are drawn at the size of the reference phone's picture with the buildings alone. Prints the mean, the 99th
 * percentile and the most reads for each mesh and view, holds them against the budget of docs/systems/buildings.md (all reads of a pixel,
 * and Medium at most 60 % of High where both are drawn), counts what a vertex reads, and draws how often rails, aerials and washing (the only sheets with holes) cover a pixel.
 *   node tests/e2e/run.mjs buildings.cost     (TIERS=high VIEWS=camoes for some; UPRIGHT=1 the phone held upright; COST_LIMITS=0 only prints;
 *   COST_TIME=1 also times software rendering, a rough measure of arithmetic; COST_TAG=x names the pictures)
 */
import assert from 'node:assert/strict';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const VIEWS = {                                     // as in buildings.views.mjs
  camoes: [-41, 217, 1.5, 0.94, 0], trad3m: [-155.5, 316.9, 1.7, 2.884, 0.08], shop3m: [-50.4, 216.7, 1.7, -0.263, 0.02], oldstreet: [-110.4, 278.1, 2.4, -2.171, 0.02],
  apartments: [5867.8, 1039.7, 2.4, 2.699, 0.15], villa: [-1277.2, -1535.9, 2.4, -2.369, 0], suburb: [-2374, -1658, 25, 0.8, -0.35], roofs: [0, -1000, 42, 0, -0.45],
  glass3m: [-321.5, 92.2, 1.7, -2.132, 0.05],
};
/** Most reads of a pixel that belong to the buildings: what is left of 22, 13 and 8 beside the light of core (shadow filter and captured sky). */
const OWN = { low: 3, medium: 2, high: 3, ultra: 3 };
/** Most reads of a pixel, the light of core and all lookups of the shadow map included. */
const ALL = { low: 8, medium: 13, high: 22, ultra: 30 };
/** Medium pays at most this share of what High pays for a pixel of the same view. */
const SHARE = 0.6;
const LONG = { low: [1375, 634], medium: [1803, 832], high: [2233, 1030], ultra: [2464, 1137] };         // pictures of a phone held level: the pixels of the tier
const names = (process.env.VIEWS || Object.keys(VIEWS).join()).split(',');
const tag = process.env.COST_TAG ? process.env.COST_TAG + '-' : '';
const upright = !!process.env.UPRIGHT;
const strict = process.env.COST_LIMITS !== '0';
const means = {};                                   // tier → view → mean of all reads

/** Runs in the page before any script: counts the reads of every fragment shader and writes them out in place of the colour. */
function count() {
  const { shaderSource } = WebGL2RenderingContext.prototype;
  const READ = /\b(textureGradOffset|textureLodOffset|textureOffset|textureProj|textureGrad|textureLod|texelFetch|texture2D|textureCube|texture)\s*\(/g;
  const instrument = (text) => {
    let out = '';
    let i = 0;
    const lines = [];                              // ranges of preprocessor lines, left alone
    for (const m of text.matchAll(/^[ \t]*#[^\n]*$/gm)) lines.push([m.index, m.index + m[0].length]);
    READ.lastIndex = 0;
    for (let m = READ.exec(text); m; m = READ.exec(text)) {
      if (lines.some(([a, b]) => m.index >= a && m.index < b)) continue;
      let depth = 1;
      let k = m.index + m[0].length;
      while (depth) { if (text[k] === '(') depth++; else if (text[k] === ')') depth--; k++; }
      const inside = text.slice(m.index + m[0].length, k - 1);
      const which = /^\s*shadowMap\b/.test(inside) ? 'gReadShadow' : /^\s*(envMap|dfgLUT)\b/.test(inside) ? 'gReadSky' : 'gReadOwn';
      out += `${text.slice(i, m.index)}(${which}++, ${m[0]}${instrument(inside)}))`;
      i = k;
      READ.lastIndex = k;
    }
    return out + text.slice(i);
  };
  /** Texture reads of a vertex shader: those in `main` and in the functions it calls; functions of one name count as one. */
  const vertexReads = (text) => {
    const code = text.replace(/\/\/[^\n]*/g, '').replace(/^[ \t]*#[^\n]*$/gm, '');
    const bodies = {};
    for (const m of code.matchAll(/^[ \t]*\w+ (\w+)\s*\([^(){};]*\)\s*\{/gm)) {
      let depth = 1;
      let k = m.index + m[0].length;
      while (depth && k < code.length) { if (code[k] === '{') depth++; else if (code[k] === '}') depth--; k++; }
      bodies[m[1]] = code.slice(m.index + m[0].length, k);
    }
    const known = {};
    const cost = (name) => {
      if (name in known) return known[name];
      known[name] = 0;                             // while it is being worked out
      let n = (bodies[name].match(READ) || []).length;
      for (const [call] of bodies[name].matchAll(/\b\w+(?=\s*\()/g)) if (call in bodies) n += cost(call);
      return known[name] = n;
    };
    return cost('main');
  };
  window.__vertexReads = (gl, program) => {
    const vs = gl.getAttachedShaders(program).find((s) => gl.getShaderParameter(s, gl.SHADER_TYPE) === gl.VERTEX_SHADER);
    return vertexReads(active(gl.getShaderSource(vs)));                            // as the driver sees it: what the preprocessor leaves out is not counted
  };
  /** Which lines a GLSL preprocessor keeps, for the conditions three writes. */
  const active = (text) => {
    const defined = {};
    const stack = [];
    const on = () => stack.every((s) => s.on);
    const value = (expr) => {
      const e = expr.replace(/\/\/.*/, '').replace(/defined\s*\(?\s*(\w+)\s*\)?/g, (_, n) => (n in defined ? '1' : '0'))
        .replace(/[A-Za-z_]\w*/g, (n) => (Number.isFinite(Number(defined[n])) && defined[n] !== '' ? defined[n] : '0'));
      return !!Function(`return (${e})`)();
    };
    return text.split('\n').filter((line) => {
      const m = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
      if (!m) return on();
      const [, word, rest] = m;
      if (word === 'ifdef' || word === 'ifndef') { const yes = (rest.trim().split(/\s/)[0] in defined) === (word === 'ifdef'); stack.push({ on: yes, done: yes }); }
      else if (word === 'if') { const yes = on() && value(rest); stack.push({ on: yes, done: yes }); }
      else if (word === 'elif') { const s = stack.at(-1); s.on = !s.done; if (s.on) s.on = value(rest); s.done ||= s.on; }
      else if (word === 'else') { const s = stack.at(-1); s.on = !s.done; s.done = true; }
      else if (word === 'endif') stack.pop();
      else if (on() && word === 'define') { const d = /^(\w+)\s*(.*)$/.exec(rest); if (d) defined[d[1]] = d[2].trim(); }
      else if (on() && word === 'undef') delete defined[rest.trim()];
      return false;
    }).join('\n');
  };
  WebGL2RenderingContext.prototype.shaderSource = function patched(shader, source) {
    let text = source;
    if (window.__countReads !== false && text.includes('out highp vec4 pc_fragColor') && text.includes('vGfxWorldPos')) {
      text = instrument(text);
      const head = /^#version[^\n]*\n(?:[ \t]*#extension[^\n]*\n|\s*\n)*/.exec(text)[0];
      const end = text.lastIndexOf('}');
      text = `${head}int gReadOwn = 0; int gReadShadow = 0; int gReadSky = 0;\n${text.slice(head.length, end)}\n  pc_fragColor = vec4(float(gReadOwn), float(gReadShadow), float(gReadSky), 255.0) / 255.0;\n}`;
    }
    shaderSource.call(this, shader, text);
  };
}

/** In the page: draw the buildings alone into a target of w × h. `what`: 'reads' statistics by mesh, 'time' ms, 'holes' sheets per pixel. */
async function measure([w, h, what]) {
  const { ctx } = window.__game;
  const { renderer, scene, camera } = ctx;
  const T = ctx.THREE || await import('three');
  const root = scene.getObjectByName('buildings');
  const rt = new T.WebGLRenderTarget(w, h, { depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  const seen = scene.children.map((o) => [o, o.visible]);
  const lit = (o) => { let l = false; o.traverse((c) => { l ||= c.isLight; }); return l; };
  for (const o of scene.children) if (o !== root && !lit(o)) o.visible = false;
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && o.visible && o.name !== 'buildings.near.shadow') meshes.push(o); });
  const auto = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = false;
  const old = new T.Color();
  renderer.getClearColor(old);
  const oldAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  const pixels = new Uint8Array(w * h * 4);
  const draw = () => {
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, camera);
  };
  const stats = () => {
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, pixels);
    const own = new Array(64).fill(0);
    const all = new Array(128).fill(0);
    let n = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3]) continue;
      n++;
      own[pixels[i]]++;
      all[pixels[i] + pixels[i + 1] + pixels[i + 2]]++;
    }
    const of = (list) => {
      let sum = 0;
      list.forEach((c, k) => { sum += c * k; });
      let left = n / 100;
      let p99 = list.length - 1;
      for (; p99 > 0; p99--) { left -= list[p99]; if (left < 0) break; }
      return { mean: Math.round((100 * sum) / Math.max(n, 1)) / 100, p99, max: list.findLastIndex((c) => c > 0) };
    };
    return { cover: Math.round((1000 * n) / (w * h)) / 10, own: of(own), all: of(all) };
  };
  const picture = (scale) => {
    const canvas = document.createElement('canvas');
    canvas.width = w >> 1;
    canvas.height = h >> 1;
    const g = canvas.getContext('2d');
    const image = g.createImageData(w >> 1, h >> 1);
    for (let y = 0; y < h >> 1; y++) for (let x = 0; x < w >> 1; x++) {
      const v = Math.min(255, pixels[((h - 1 - 2 * y) * w + 2 * x) * 4] * scale);
      image.data.set([v, v, v, 255], (y * (w >> 1) + x) * 4);
    }
    g.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  };
  let out;
  if (what === 'reads') {
    draw();
    out = { view: stats(), png: picture(28), meshes: {} };
    for (const m of meshes) m.visible = false;
    for (const m of meshes) {
      m.visible = true;
      draw();
      const s = stats();
      if (s.cover > 0) {
        const name = m.name.replace(/\d+_\d+$/, '').replace(/^buildings\./, '');
        if (!out.meshes[name] || out.meshes[name].cover < s.cover) out.meshes[name] = s;
      }
      m.visible = false;
    }
    for (const m of meshes) m.visible = true;
  } else if (what === 'time') {
    const one = new Uint8Array(4);
    out = Infinity;
    for (let k = 0; k < 6; k++) {
      const t = performance.now();
      draw();
      renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, one);
      if (k) out = Math.min(out, performance.now() - t);
    }
    out = Math.round(out);
  } else {
    // The sheets, whole, each adding one, as if no wall hid any: more than a pixel really pays.
    const bars = scene.getObjectByName('buildings.near.bars');
    const { material } = bars;
    const flat = new T.MeshBasicMaterial({ color: new T.Color(8 / 255, 8 / 255, 8 / 255), blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, depthWrite: false, depthTest: false, side: material.side, transparent: true });
    for (const m of meshes) m.visible = m === bars;
    bars.material = flat;
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.autoClear = autoClear;
    bars.material = material;
    for (const m of meshes) m.visible = true;
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, pixels);
    let n = 0;
    let sum = 0;
    let max = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const k = Math.round(pixels[i] / 8);
      if (!k) continue;
      n++;
      sum += k;
      max = Math.max(max, k);
    }
    out = { cover: Math.round((1000 * n) / (w * h)) / 10, mean: Math.round((100 * sum) / Math.max(n, 1)) / 100, max, png: picture(4) };
    flat.dispose();
  }
  for (const [o, v] of seen) o.visible = v;
  renderer.setRenderTarget(null);
  renderer.setClearColor(old, oldAlpha);
  renderer.shadowMap.autoUpdate = auto;
  rt.dispose();
  return out;
}

const there = await access('data/manifest.json').then(() => true, () => false);
if (!there) console.log('SKIPPED: no data/manifest.json');
else {
  const dir = 'tests/out/buildings';
  await mkdir(dir, { recursive: true });
  for (const quality of (process.env.TIERS || 'high,medium,low').split(',')) {
    const [long, short] = LONG[quality];
    const [w, h] = upright ? [short, long] : [long, short];
    const visit = async (game, name) => {
      const [x, z, up, yaw, pitch] = VIEWS[name];
      await game.teleport(x, z);
      const y = up + await game.eval(([a, b]) => window.__game.ctx.world.heightAt(a, b), [x, z]);
      await game.view({ x, y, z, yaw, pitch });
      await game.step(3);
      await game.settle();
      await game.step(4);
      await game.render();
    };
    const viewport = upright ? { width: 344, height: 746 } : { width: 746, height: 344 };
    const options = { task: 'buildings.cost', sys: 'environment,buildings', world: 'data', at: '-41,217', time: 17, quality, viewport };
    const passes = [];
    if (process.env.COST_TIME !== 'only') passes.push(count);
    if (process.env.COST_TIME) passes.push(null);
    for (const init of passes) {
      await run({ ...options, init }, async ({ game }) => {
        const total = {};
        assert.deepEqual(await game.errors(), []);
        for (const name of names) {
          await visit(game, name);
          if (!init) {
            console.log(quality, name, 'software rendering', await game.eval(measure, [w, h, 'time']), 'ms');
            continue;
          }
          const { view, meshes, png } = await game.eval(measure, [w, h, 'reads']);
          await writeFile(`${dir}/${tag}cost-reads-${name}-${quality}${upright ? '-upright' : ''}.png`, Buffer.from(png, 'base64'));
          const short1 = (s) => `${s.cover} % own ${s.own.mean}/${s.own.p99}/${s.own.max} all ${s.all.mean}/${s.all.p99}/${s.all.max}`;
          console.log(quality, name, short1(view), '|', Object.entries(meshes).map(([k, s]) => `${k}: ${short1(s)}`).join(' | '));
          (means[quality] ||= {})[name] = view.all.mean;
          if (strict) assert.ok(view.all.max <= ALL[quality], `${quality} ${name}: ${view.all.max} reads in all`);
          for (const [k, s] of Object.entries(meshes)) {
            total[k] = Math.max(total[k] || 0, s.own.max);
            if (strict) assert.ok(s.own.max <= OWN[quality], `${quality} ${name} ${k}: ${s.own.max} reads of its own`);
          }
          const holes = await game.eval(measure, [w, h, 'holes']);
          await writeFile(`${dir}/${tag}cost-sheets-${name}-${quality}${upright ? '-upright' : ''}.png`, Buffer.from(holes.png, 'base64'));
          delete holes.png;
          console.log(quality, name, 'sheets with holes', JSON.stringify(holes));
          if (strict) assert.ok(holes.mean <= 2, `${quality} ${name}: sheets cover a pixel ${holes.mean} times`);
        }
        if (!init) return;
        console.log(quality, 'most reads of its own', JSON.stringify(total));
        console.log(quality, 'reads of a vertex', JSON.stringify(await game.eval(() => {
          const { renderer, scene } = window.__game.ctx;
          const out = {};
          scene.getObjectByName('buildings').traverse((o) => {
            const p = o.material && renderer.properties.get(o.material).currentProgram;
            if (p) out[o.name.replace(/\d+_\d+$/, '').replace(/^buildings\./, '')] = window.__vertexReads(renderer.getContext(), p.program);
          });
          return out;
        })));
      });
    }
  }
}
if (means.high && means.medium) {
  for (const name of names) {
    const share = means.medium[name] / means.high[name];
    console.log(`${name}: a pixel of medium reads ${means.medium[name]}, of high ${means.high[name]}: ${Math.round(100 * share)} %`);
    if (strict) assert.ok(share <= SHARE, `${name}: medium reads ${Math.round(100 * share)} % of high`);
  }
}
console.log('buildings.cost ok');
