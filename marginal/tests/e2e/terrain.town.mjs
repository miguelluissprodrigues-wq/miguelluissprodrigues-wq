/**
 * The ground together with the systems that stand on it, on the real town: one material library for all of them, decals that show on
 * the raised pavements and in the gutters of `streets`, batches that hold what the town needs. Pictures: tests/out/terrain/town-*.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

/** Remembers every texture array that is made, before the game starts. */
function countArrays() {
  window.__arrays = [];
  const { texStorage3D, texImage3D } = WebGL2RenderingContext.prototype;
  WebGL2RenderingContext.prototype.texImage3D = function count(target, level, format, w, h, layers, ...rest) {
    if (level === 0) window.__arrays.push([w, h, layers].join('x'));
    return texImage3D.call(this, target, level, format, w, h, layers, ...rest);
  };
  WebGL2RenderingContext.prototype.texStorage3D = function count(target, levels, format, w, h, layers) {
    window.__arrays.push([w, h, layers].join('x'));
    return texStorage3D.call(this, target, levels, format, w, h, layers);
  };
}

/** The library as the programs of all materials see it. */
const library = (game) => game.eval(() => {
  const { ctx } = window.__game;
  const seen = {};
  ctx.scene.traverse((o) => {
    for (const m of [o.material || []].flat()) {
      const own = ctx.renderer.properties.get(m);
      const u = own && own.uniforms && own.uniforms.uMatlib;
      if (u) (seen[u.value.uuid] ??= []).push(o.name);
    }
  });
  return { users: Object.values(seen), arrays: window.__arrays, tracked: ctx.gfx._tracked.get('matlib') / 1048576 };
});

if (!existsSync(join(ROOT, 'data/manifest.json'))) {
  console.log('SKIPPED: data/manifest.json does not exist');
} else {
  for (const [quality, size, megabytes] of [['low', '256x256x15', 5], ['high', '512x512x25', 33.3]]) {
    const sys = quality === 'low' ? 'terrain,buildings,streets' : 'environment,terrain,buildings,streets';
    await run({
      task: 'terrain.town', sys, quality, world: 'data', at: '1640,-400', time: 13, viewport: { width: 960, height: 540 }, init: countArrays,
    }, async ({ game, shot }) => {
      await game.render();
      const lib = await library(game);
      const systems = new Set(lib.users.flat().map((n) => n.split('.')[0]));
      assert.equal(lib.users.length, 1, `${quality}: one texture for ${JSON.stringify(lib.users)}`);
      assert.ok(systems.has('terrain') && systems.has('buildings'), [...systems].join());
      assert.equal(lib.arrays.filter((a) => a === size).length, 1, `${quality}: allocated once, ${lib.arrays}`);
      assert.ok(Math.abs(lib.tracked - megabytes) < 0.1, `${lib.tracked} MB`);

      // A grate, a cover and a patch of leaves near the road: each has to change the picture.
      const things = await game.eval(async (names) => {
        const { ctx } = window.__game;
        const { world, stream } = ctx;
        const { KIND, Pavements, placeDecals, topAt } = await import('/src/world/terrain/decals.js');
        const at = world.tileAt(1640, -400);
        const tile = [...stream.active.values()].find((t) => t.ix === at.ix && t.iz === at.iz);
        const out = {};
        for (let q = 0; q < 4; q++) {
          const r = stream.quadRect(tile, q);
          const pavements = new Pavements(world, tile, r.x0, r.z0, world.tileSize / 2);
          const job = placeDecals(world, tile, q, r.x0, r.z0, world.tileSize / 2, names.share, pavements);
          let step;
          do step = job.next(); while (!step.done);
          for (const name of names.kinds) {
            for (const d of step.value) {
              if (d.kind !== KIND[name]) continue;
              const near = pavements.near(d.x - 0.1, d.z - 0.1, d.x + 0.1, d.z + 0.1);
              let tris;
              do tris = near.next(); while (!tris.done);
              const up = !!topAt(tris.value, d.x, d.z);
              if (up !== (name !== 'gully')) continue;
              const away = Math.hypot(d.x - 1640, d.z + 400);
              if (!out[name] || away < out[name].away) out[name] = { away, x: d.x, z: d.z, ux: d.ux, uz: d.uz };
            }
          }
        }
        return out;
      }, quality === 'low' ? { kinds: ['gully'], share: 0.6 } : { kinds: ['gully', 'chamber', 'leaves'], share: 1 });
      for (const [name, d] of Object.entries(things)) {
        // From the road, 3 m away: the kerb is on the left of a grate's direction.
        await game.eval((v) => {
          const { ctx } = window.__game;
          const [x, z] = [v.x - v.uz * 2.6 - v.ux * 1.6, v.z + v.ux * 2.6 - v.uz * 1.6];
          window.__game.view({ x, y: ctx.world.heightAt(x, z) + 1.7, z, yaw: Math.atan2(v.x - x, -(v.z - z)), pitch: -0.5 });
        }, d);
        await game.settle();
        await game.step(2);
        await game.render();
        await shot(`town-${quality}-${name}`);
        const changed = await game.eval(() => {
          const { ctx } = window.__game;
          const gl = ctx.renderer.getContext();
          const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
          const meshes = [];
          ctx.scene.traverse((o) => { if (o.name === 'terrain.decals' || o.name === 'terrain.grates') meshes.push(o); });
          const read = (on) => {
            for (const m of meshes) m.visible = on;
            window.__game.render();
            const p = new Uint8Array(4 * w * h);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p);
            return p;
          };
          const [a, b, c] = [read(true), read(false), read(true)];
          let n = 0;
          // Only the middle of the picture, where the thing is; what flickers by itself does not count.
          for (let y = Math.floor(h * 0.35); y < h * 0.65; y++) for (let x = Math.floor(w * 0.35); x < w * 0.65; x++) {
            const p = 4 * (x + y * w);
            const d = (q, r) => Math.abs(q[p] - r[p]) + Math.abs(q[p + 1] - r[p + 1]) + Math.abs(q[p + 2] - r[p + 2]);
            if (d(a, b) > 24 && d(a, c) < 6) n++;
          }
          return n / (w * h * 0.09);
        });
        console.log(`${quality} ${name} at ${d.x.toFixed(1)}, ${d.z.toFixed(1)}: ${(100 * changed).toFixed(2)} % of the middle of the picture`);
        assert.ok(changed > 0.004, `${name} at ${d.x.toFixed(1)}, ${d.z.toFixed(1)} does not show`);
      }
      assert.equal(Object.keys(things).length, quality === 'low' ? 1 : 3, Object.keys(things).join());

      if (quality === 'high') {
        // Every texel of a stone of the calçada leads to one and the same centre: 44 × 44 stones, 44 × 44 places.
        const places = await game.eval(async () => {
          const { ctx } = window.__game;
          const { renderer } = ctx;
          const { acquireMatlib } = await import('/src/gfx/matlib/index.js');
          const lib = acquireMatlib(ctx);
          const gl = renderer.getContext();
          const n = lib.size;
          const p = new Uint8Array(4 * n * n);
          const frame = gl.createFramebuffer();
          const before = gl.getParameter(gl.FRAMEBUFFER_BINDING);
          gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
          gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, renderer.properties.get(lib.texture).__webglTexture, 0, lib.layer('setts'));
          gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, p);
          gl.bindFramebuffer(gl.FRAMEBUFFER, before);
          gl.deleteFramebuffer(frame);
          lib.release();
          const seen = new Set();
          const round = 8 * n;
          for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k += 4) {
            seen.add(`${(8 * x + 4 + p[k] - 128 + round) % round},${(8 * y + 4 + p[k + 1] - 128 + round) % round}`);
          }
          return seen.size;
        });
        assert.ok(places > 1900 && places <= 44 * 44, `${places} centres`);
      }

      // The batches hold the old town, the square of the station and the densest quarter.
      for (const [x, z] of [[-48, 345], [5500, -250]]) {
        await game.teleport(x, z, 0);
        await game.settle();
        const { decals } = await game.eval(() => window.__game.cmd['terrain.count']());
        console.log(`${quality} ${x}, ${z}: ${(await game.stats()).gpuMB} MB tracked, decals ${JSON.stringify(decals)}`);
        assert.equal(decals.growths, 0);
        assert.deepEqual(await game.cmd('terrain.check'), []);
      }
    });
  }
}
