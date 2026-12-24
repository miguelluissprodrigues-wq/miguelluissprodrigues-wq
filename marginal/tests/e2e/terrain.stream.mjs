/**
 * Streaming of the ground: S5 on every scheduler slice, no gap between LOD0, LOD1 and far, no leaks after
 * teleports and tier changes, mesh = physics = world.heightAt, painted class = world.surfaceAt.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const settled = async (game) => {
  await game.settle();
  await game.step(1);
  await game.settle();
  await game.step(1);
  await game.render();
};

/**
 * Render on a magenta background and march the ray of every magenta pixel through the height field:
 * where it passes well below the ground, the ground has a hole. The sea plane is not terrain.
 */
const holes = (game) => game.eval(async () => {
  const { Vector3, Color } = await import('three');
  const { ctx } = window.__game;
  const { scene, camera, renderer, world } = ctx;
  const background = scene.background;
  scene.background = new Color(1, 0, 1);
  const { fogDensity } = ctx.env;
  ctx.env.fogDensity = 0;
  window.__game.render();
  const gl = renderer.getContext();
  const w = gl.drawingBufferWidth;
  const h = gl.drawingBufferHeight;
  const px = new Uint8Array(4 * w * h);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  scene.background = background;
  ctx.env.fogDensity = fogDensity;
  const { xMin, xMax, zMin, zMax } = world.bounds;
  let magenta = 0;
  let ground = 0;
  const bad = [];
  const v = new Vector3();
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const p = 4 * (i + j * w);
      if (!(px[p] > 150 && px[p + 1] < 60 && px[p + 2] > 150)) { ground++; continue; }
      magenta++;
      v.set(((i + 0.5) / w) * 2 - 1, ((j + 0.5) / h) * 2 - 1, 0.5).unproject(camera).sub(camera.position).normalize();
      for (let d = 1; d < 4000; d += Math.max(1, d * 0.01)) {
        const x = camera.position.x + v.x * d;
        const y = camera.position.y + v.y * d;
        const z = camera.position.z + v.z * d;
        if (x < xMin || x > xMax || z < zMin || z > zMax || y < 0) break;
        if (y < world.heightAt(x, z) - 1.5 - 0.004 * d) { bad.push([i, j, Math.round(d), Math.round(x), Math.round(z)]); break; }
      }
    }
  }
  return { magenta, ground, bad: bad.length, first: bad.slice(0, 5) };
});

await run({ task: 'terrain.stream', sys: 'physics,terrain', at: '-160,-250' }, async ({ game, shot }) => {
  await game.step(1);                               // the start position lets go of the focus
  // S5 after every slice of the scheduler, with quadrants flipping in between.
  const breaches = await game.eval(async () => {
    const { ctx, cmd } = window.__game;
    const { scheduler, stream } = ctx;
    const bad = new Set();
    const look = (when) => { for (const b of cmd['terrain.check']()) bad.add(`${when}: ${b}`); };
    const spots = [[-160, -250], [-390, -590], [-150, 150], [90, -110], [-540, -600], [-160, -250]];
    let slices = 0;
    for (const [x, z] of spots) {
      stream.setFocus(x, z);
      stream.update();
      look('update');
      for (let k = 0; k < 40; k++) await new Promise((r) => { setTimeout(r, 0); });      // tile files
      stream.update();
      let flips = 0;
      while (scheduler._queue.length) {
        scheduler._slice(scheduler._queue[0]);
        slices++;
        look(`slice at ${x},${z}`);
        // Not for ever: a quadrant that flips more often than its jobs have slices is never done.
        if (slices % 37 === 0 && flips++ < 10) { stream.setFocus(x + 120, z + 60); stream.update(); look('flip'); stream.setFocus(x, z); stream.update(); }
      }
    }
    return { bad: [...bad], slices };
  });
  assert.ok(breaches.slices > 100, `only ${breaches.slices} slices`);
  assert.deepEqual(breaches.bad, []);

  // LOD0, LOD1 and far side by side: focus pinned beyond the north-west corner, camera free.
  await game.eval(() => window.__game.ctx.stream.setFocus(-3000, -600));           // away, past the hysteresis
  await settled(game);
  await game.eval(() => window.__game.ctx.stream.setFocus(-540, -600));
  await settled(game);
  const lods = await game.eval(() => [...window.__game.ctx.stream.active.values()].map((t) => t.key + ':' + t.qlod.join('')));
  assert.deepEqual(lods, ['0_0:0111'], 'one tile with one LOD0 quadrant, the others far');
  for (const [name, view] of Object.entries({             // height above the ground → place
    2: { x: -170, z: -340, yaw: -0.8, pitch: -0.25 }, 30: { x: 60, z: -150, yaw: 0.7, pitch: -0.5 },
    120: { x: 0, z: 60, yaw: 0.4, pitch: -0.7 }, 400: { x: 100, z: -200, yaw: 0, pitch: -1.5 },
  })) {
    await game.eval(([v, up]) => {
      const { ctx } = window.__game;
      ctx.debug.cam.set({ ...v, y: ctx.world.heightAt(v.x, v.z) + up });
    }, [view, +name]);
    await game.step(1);
    const r = await holes(game);
    assert.equal(r.bad, 0, `gap from ${name} m: ${JSON.stringify(r)}`);
    assert.ok(r.ground > 20000, `ground in view from ${name} m: ${r.ground}`);
  }
  await shot('stream-lods');
  // The check itself works: without the LOD1 meshes there are holes.
  const broken = await game.eval(() => { const m = window.__game.ctx.scene.getObjectByName('terrain.lod1'); m.visible = false; return m.name; })
    .then(() => holes(game));
  assert.ok(broken.bad > 1000, `the hole test sees holes: ${broken.bad}`);
  await game.eval(() => { window.__game.ctx.scene.getObjectByName('terrain.lod1').visible = true; });

  // The mesh is the collider: rays at 200 vertices of the LOD0 mesh.
  await game.eval(() => window.__game.ctx.stream.setFocus(null));
  await game.teleport(-160, -250, 0);
  await settled(game);
  const rays = await game.eval(() => {
    const { ctx, cmd } = window.__game;
    const { physics } = ctx.systems;
    const all = [];
    for (const t of ctx.stream.active.values()) {
      for (let q = 0; q < 4; q++) { const v = cmd['terrain.vertices'](t.key, q); if (v) all.push(v); }
    }
    let worst = 0;
    let world = 0;
    let n = 0;
    const mask = physics.GROUPS.mask.ground;
    for (let k = 0; n < 200 && k < 2000; k++) {
      const v = all[k % all.length];
      const i = 3 * ((k * 7919 + 13) % (v.length / 3));
      const [x, y, z] = [v[i], v[i + 1], v[i + 2]];
      const { xMin, xMax, zMin, zMax } = ctx.world.bounds;
      if (x <= xMin || x >= xMax || z <= zMin || z >= zMax) continue;
      const hit = physics.raycast({ x, y: y + 0.3, z }, { x: 0, y: -1, z: 0 }, 2, mask, { filter: (c) => c.shape.type === physics.RAPIER.ShapeType.HeightField });
      if (!hit) throw new Error(`no ground at ${x}, ${z}`);
      worst = Math.max(worst, Math.abs(hit.point.y - y));
      world = Math.max(world, Math.abs(ctx.world.heightAt(x, z) - y));
      n++;
    }
    return { worst, world, n, quads: all.length };
  });
  assert.equal(rays.n, 200);
  assert.ok(rays.worst < 0.001 && rays.world < 0.001, JSON.stringify(rays));

  // Painted classes against world.surfaceAt, from above, away from borders.
  await game.cmd('terrain.showClasses', true);
  for (const [x, z] of [[-160, 160], [-95, 215], [-160, -250], [-215, -315], [-10, 105], [60, -20], [-160, 215]]) {
    await game.eval(([x, z]) => {
      const { ctx } = window.__game;
      ctx.debug.cam.set({ x, y: ctx.world.heightAt(x, z) + 40, z, yaw: 0, pitch: -Math.PI / 2 });
    }, [x, z]);
    await settled(game);
    const r = await game.eval(async () => {
      const { Vector3, NoToneMapping } = await import('three');
      const { ctx } = window.__game;
      const { renderer, camera, world, env } = ctx;
      const { toneMapping } = renderer;
      const { fogDensity } = env;
      renderer.toneMapping = NoToneMapping;
      env.fogDensity = 0;
      window.__game.render();
      const gl = renderer.getContext();
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      const px = new Uint8Array(4 * w * h);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      renderer.toneMapping = toneMapping;
      env.fogDensity = fogDensity;
      const rgb = world.classes.surface.map((c) => [1, 3, 5].map((k) => parseInt(c.color.slice(k, k + 2), 16)));
      const v = new Vector3();
      const natural = (c) => world.classes.surface[c].family === 'natural' || world.classes.surface[c].family === 'sand';
      let n = 0;
      const wrong = [];
      for (let k = 0; k < 6000; k++) {
        const i = (k * 7919) % w;
        const j = (k * 104729) % h;
        v.set(((i + 0.5) / w) * 2 - 1, ((j + 0.5) / h) * 2 - 1, 0.5).unproject(camera).sub(camera.position);
        // Two steps towards the ground are enough: it is nearly level here.
        let y = world.heightAt(camera.position.x, camera.position.z);
        let x = 0;
        let z = 0;
        for (let s = 0; s < 3; s++) {
          const t = (y - camera.position.y) / v.y;
          x = camera.position.x + v.x * t;
          z = camera.position.z + v.z * t;
          y = world.heightAt(x, z);
        }
        const want = world.surfaceAt(x, z);
        // Hard classes 1 m from a border, natural ones (ragged borders) 4 m.
        let clear = true;
        for (const d of natural(want) ? [1, 2.5, 4] : [1]) {
          for (let a = 0; a < 8; a++) if (world.surfaceAt(x + d * Math.cos(a * 0.785), z + d * Math.sin(a * 0.785)) !== want) clear = false;
        }
        if (!clear) continue;
        n++;
        const p = 4 * (i + j * w);
        if (Math.max(...rgb[want].map((c, m) => Math.abs(c - px[p + m]))) > 3) wrong.push([world.classes.surface[want].name, x, z, ...px.slice(p, p + 3)]);
      }
      return { n, wrong: wrong.length, first: wrong.slice(0, 4) };
    });
    assert.ok(r.n > 1500, `${x},${z}: ${r.n} samples`);
    assert.equal(r.wrong, 0, `${x},${z}: ${JSON.stringify(r)}`);
  }
  await game.cmd('terrain.showClasses', false);

  // With an ocean system the pool is a hole for its basin; without one it is painted.
  await game.eval(() => { const { ctx } = window.__game; ctx.debug.cam.set({ x: -211, y: ctx.world.heightAt(-211, -314) + 12, z: -314, yaw: 0, pitch: -Math.PI / 2 }); });
  await settled(game);
  assert.equal((await holes(game)).magenta, 0);
  await game.eval(() => { window.__game.ctx.systems.ocean = {}; });
  await game.step(1);
  const pool = await holes(game);
  await game.eval(() => { delete window.__game.ctx.systems.ocean; });
  // 8 × 4 m seen from 12 m, 60° high: 360 px are 13.9 m.
  const expected = 32 * (360 / (24 * Math.tan(Math.PI / 6))) ** 2;
  assert.ok(Math.abs(pool.magenta / expected - 1) < 0.05, `${pool.magenta} px of ${expected}`);

  // There and back: nothing is left behind. The first round sets the state the rings' hysteresis leads to.
  const round = async () => {
    for (const [x, z] of [[550, 350], [-390, 390], [500, -500], [-160, -250]]) {
      await game.teleport(x, z, 0);
      await settled(game);
      assert.deepEqual(await game.cmd('terrain.check'), []);
    }
    const { paint, ...used } = await game.cmd('terrain.count');
    const { geometries, textures, gpuMB } = await game.stats();
    return { used, geometries, textures, gpuMB };
  };
  const before = await round();
  assert.deepEqual(await round(), before);
});

// Tier changes in play and across Low; disposal.
await run({ task: 'terrain.stream', sys: 'terrain', at: '-160,-250', quality: 'medium' }, async ({ game }) => {
  await settled(game);
  const names = async () => game.eval(() => window.__game.ctx.scene.children.filter((o) => o.name === 'terrain').length);
  const base = await game.stats();
  for (const tier of ['ultra', 'low', 'high', 'medium']) {
    await game.setQuality(tier);
    await settled(game);
    assert.deepEqual(await game.cmd('terrain.check'), [], tier);
    assert.equal(await names(), 1, tier);
    const c = await game.cmd('terrain.count');
    assert.ok(c.tiles === 4 && c.quads >= 4, `${tier}: ${JSON.stringify(c)}`);
  }
  await game.eval(() => { for (let k = 0; k < 250; k++) window.__game.step(1); });       // staging memory is freed
  await game.render();
  const end = await game.stats();
  assert.ok(end.geometries <= base.geometries, `${base.geometries} → ${end.geometries} geometries`);       // fewer: a batch that is never in view is never sent
  assert.ok(end.textures <= base.textures + 1, `${base.textures} → ${end.textures} textures`);
  const left = await game.eval(() => {
    const { ctx } = window.__game;
    ctx.systems.terrain.dispose();
    return { groups: ctx.scene.children.filter((o) => o.name === 'terrain').length, labels: [...ctx.gfx._tracked.keys()].filter((k) => k.startsWith('terrain')), jobs: ctx.scheduler.pending };
  });
  assert.deepEqual(left, { groups: 0, labels: [], jobs: 0 });
});
