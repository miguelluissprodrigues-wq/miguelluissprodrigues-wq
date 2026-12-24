/**
 * What a pixel of the ground pays, on the real town: every texture read of its programs is counted while the picture is drawn, those of
 * the light (shadow map, captured sky) apart from those of the ground's own code, and the budgets of the tiers are asserted. Also: how
 * often the decals cover a pixel. TERRAIN_BASE=<folder with terrain/ and matlib/> counts another copy of the code (no assertions).
 * Pictures: tests/out/terrain/reads-*, overdraw-*.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

/** Reads a pixel may cost, all told, and the part of the ground's own code. Between two shadow cascades it reads both. */
const BUDGET = { low: { all: 8, own: 7 }, medium: { all: 13, own: 6 }, high: { all: 22, own: 10 } };
const VIEWS = {
  square: { x: -48, z: 345, up: 1.7, yaw: 0.2, pitch: -0.3, wet: 1 }, street: { x: 1640, z: -405, up: 2.4, yaw: 1.35, pitch: -0.12 },
  streetRain: { x: 1640, z: -405, up: 2.4, yaw: 1.35, pitch: -0.12, wet: 1 }, cliff: { x: -954, z: 1000, up: 5, yaw: 2.4, pitch: -0.35 },
  beach: { x: -4615, z: -3656, up: 1.7, yaw: 1.2, pitch: -0.2 }, dunes: { x: -4600, z: -3700, up: 12, yaw: 0.6, pitch: -0.2 },
  lawn: { x: 1911, z: -566, up: 1.7, yaw: 2.6, pitch: -0.25 }, suburb: { x: -1029, z: -905, up: 30, yaw: 0.5, pitch: -0.35 },
};

/** In the page, before the game: the ground's fragment shaders count their reads and draw the numbers (red: all, green: own code). */
function hook() {
  const call = /\b(texture|textureLod|textureGrad|texelFetch|texture2D|texture2DLodEXT|texture2DGradEXT|textureCubeLodEXT|textureCube)\s*\(/g;
  const { shaderSource } = WebGL2RenderingContext.prototype;
  const wrap = (text, name) => {
    let out = '';
    let at = 0;
    call.lastIndex = 0;
    for (let m = call.exec(text); m; m = call.exec(text)) {
      if (/#define[^\n]*$/.test(text.slice(0, m.index))) continue;
      let depth = 1;
      let k = call.lastIndex;
      for (; depth; k++) depth += text[k] === '(' ? 1 : text[k] === ')' ? -1 : 0;
      out += `${text.slice(at, m.index)}(${name}++, ${m[0]}${wrap(text.slice(call.lastIndex, k), name)}`.replace(/\)$/, '))');
      const next = k;
      at = next;
      call.lastIndex = next;
    }
    return out + text.slice(at);
  };
  window.__wrap = wrap;
  WebGL2RenderingContext.prototype.shaderSource = function count(shader, source) {
    if (source.includes('vec4 terMacro(') && source.includes('void main() {') && this.getShaderParameter(shader, this.SHADER_TYPE) === this.FRAGMENT_SHADER) {
      // What the ground's own code reads is written between its helpers and the first chunk of light.
      const main = source.lastIndexOf('void main() {');
      const from = source.indexOf('uniform highp sampler2DArray uMatlib;');
      const head = source.slice(0, from);
      let text = wrap(head, 'gfxOther') + wrap(source.slice(from, main), 'gfxOwn');
      const lights = source.indexOf('vec3 geometryPosition', main);
      text += wrap(source.slice(main, lights), 'gfxOwn') + wrap(source.slice(lights), 'gfxOther');
      text = text.replace(/precision highp int;/, 'precision highp int;\nint gfxOwn = 0; int gfxOther = 0;');
      const end = text.lastIndexOf('}');
      source = `${text.slice(0, end)}\n  pc_fragColor = vec4(float(gfxOwn + gfxOther), float(gfxOwn), 77.0, 1.0);\n}`;
      window.__counted = (window.__counted || 0) + 1;
    }
    return shaderSource.call(this, shader, source);
  };
}

const base = process.env.TERRAIN_BASE;
const files = {};
if (base) {
  for (const [from, to] of [['terrain', 'src/world/terrain'], ['matlib', 'src/gfx/matlib']]) {
    for (const f of readdirSync(join(base, from))) files[`${to}/${f}`] = readFileSync(join(base, from, f), 'utf8');
  }
}

if (!existsSync(join(ROOT, 'data/manifest.json'))) {
  console.log('SKIPPED: data/manifest.json does not exist');
} else {
  for (const quality of (process.env.TERRAIN_TIERS || 'low,medium,high').split(',')) {
    await run({
      task: 'terrain.reads', sys: 'environment,terrain,ocean,streets', quality, world: 'data', at: '-48,345', time: 13, viewport: { width: 640, height: 360 }, init: hook, files,
    }, async ({ game, page, shot }) => {
      const worst = { all: 0, own: 0 };
      for (const [name, v] of Object.entries(VIEWS)) {
        await game.teleport(v.x, v.z, 0);
        await game.eval((w) => {
          const { ctx } = window.__game;
          window.__game.view({ x: w.x, y: Math.max(ctx.world.heightAt(w.x, w.z), 0) + w.up, z: w.z, yaw: w.yaw, pitch: w.pitch });
        }, v);
        await game.settle();
        await game.step(2);
        const r = await game.eval(async (wet) => {
          const THREE = await import('three');
          const { ctx } = window.__game;
          const { renderer, gfx } = ctx;
          gfx.uniforms.uWetness.value = wet;
          gfx.uniforms.uRain.value = wet;
          const [w, h] = [640, 360];
          const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, colorSpace: THREE.NoColorSpace });
          gfx.lights.sun.shadow.prepare(gfx.uniforms.uKeyDir.value, ctx.camera, gfx.reversedDepth);
          renderer.shadowMap.needsUpdate = true;
          renderer.setRenderTarget(target);
          renderer.render(ctx.scene, ctx.camera);
          const p = new Float32Array(4 * w * h);
          renderer.readRenderTargetPixels(target, 0, 0, w, h, p);
          // The same picture with the decals alone, each of them adding one.
          const hidden = [];
          const decals = [];
          ctx.scene.traverse((o) => {
            if (!o.isMesh) return;
            if (o.name === 'terrain.decals' || o.name === 'terrain.grates') decals.push([o, o.material]);
            else if (o.visible) { o.visible = false; hidden.push(o); }
          });
          const one = new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false });
          for (const [o] of decals) o.material = one;
          const { background } = ctx.scene;
          ctx.scene.background = null;
          renderer.setClearColor(0, 1);
          renderer.render(ctx.scene, ctx.camera);
          const q = new Float32Array(4 * w * h);
          renderer.readRenderTargetPixels(target, 0, 0, w, h, q);
          ctx.scene.background = background;
          for (const [o, m] of decals) o.material = m;
          for (const o of hidden) o.visible = true;
          one.dispose();
          renderer.setRenderTarget(null);
          target.dispose();
          const sum = { pixels: 0, all: 0, own: 0, most: 0, mostOwn: 0, counts: {}, over: 0, covered: 0, deepest: 0 };
          const paint = (list, scale, into) => {
            const c = document.createElement('canvas');
            [c.width, c.height] = [w, h];
            const d = new ImageData(w, h);
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
              const [i, o] = [4 * (x + (h - 1 - y) * w), 4 * (x + y * w)];
              const n = into === 'reads' && list[i + 2] !== 77 ? 0 : list[i];
              d.data.set([Math.min(255, n * scale), Math.min(255, n * scale), Math.min(255, n * scale), 255], o);
            }
            c.getContext('2d').putImageData(d, 0, 0);
            return c.toDataURL();
          };
          for (let i = 0; i < 4 * w * h; i += 4) {
            if (q[i] > 0.5) { sum.covered++; sum.over += Math.round(q[i]); sum.deepest = Math.max(sum.deepest, Math.round(q[i])); }
            if (p[i + 2] !== 77) continue;
            sum.pixels++;
            sum.all += p[i];
            sum.own += p[i + 1];
            sum.most = Math.max(sum.most, p[i]);
            sum.mostOwn = Math.max(sum.mostOwn, p[i + 1]);
            sum.counts[p[i]] = (sum.counts[p[i]] || 0) + 1;
          }
          return { ...sum, all: sum.all / sum.pixels, own: sum.own / sum.pixels, programs: window.__counted, pictures: [paint(p, 5, 'reads'), paint(q, 64, 'over')] };
        }, v.wet || 0);
        const { writeFile, mkdir } = await import('node:fs/promises');
        const out = join(ROOT, 'tests/out/terrain');
        await mkdir(out, { recursive: true });
        for (const [k, kind] of [[0, 'reads'], [1, 'overdraw']]) await writeFile(join(out, `${kind}-${base ? 'before-' : ''}${quality}-${name}.png`), Buffer.from(r.pictures[k].split(',')[1], 'base64'));
        console.log(`${quality} ${name}: ${r.pixels} pixels of ground, reads ${r.all.toFixed(1)} on average (own ${r.own.toFixed(1)}), at most ${r.most} (own ${r.mostOwn}); decals ${(r.over / Math.max(1, r.covered)).toFixed(2)} deep over ${(r.covered / 2304).toFixed(1)} % of the picture, at most ${r.deepest}`);
        assert.ok(r.programs > 0 && r.pixels > 5000, `${name}: ${r.pixels} pixels counted`);
        worst.all = Math.max(worst.all, r.most);
        worst.own = Math.max(worst.own, r.mostOwn);
        if (!base) assert.ok(r.over / Math.max(1, r.covered) <= 2, `${name}: decals lie ${r.over / r.covered} deep`);
      }
      console.log(`${quality}: worst ${JSON.stringify(worst)}, budget ${JSON.stringify(BUDGET[quality])}`);
      if (base) return;
      assert.ok(worst.all <= BUDGET[quality].all, `${quality}: a pixel reads ${worst.all} times`);
      // The shadow map and the sky are read by core's code; this is what is left for the ground.
      assert.ok(worst.own <= BUDGET[quality].own, `${quality}: the ground's own code reads ${worst.own} times`);
    });
  }
}
