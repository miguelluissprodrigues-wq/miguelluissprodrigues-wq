/**
 * Edges of the ground as they are drawn: a line across the border of a road and natural ground changes class exactly
 * once; no ground above the water has the blue the overview picture has for the sea; map sizes follow A.6 when
 * layers run short.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

const settled = async (game) => {
  for (let k = 0; k < 3; k++) {
    await game.settle();
    await game.step(1);
  }
  await game.render();
};

/** Straight borders of roads with natural ground near a point: middle and direction, the road on the left. */
const borders = (game, x, z, reach, most) => game.eval(([cx, cz, r, n]) => {
  const { world, stream } = window.__game.ctx;
  // From the polygons themselves, the last one painted on top: the 1 m class grid misses narrow strips.
  const family = (x, z) => {
    const tile = stream.tileAt(x, z);
    if (!tile) return null;
    const s = tile.data.surf;
    for (let p = s.count - 1; p >= 0; p--) {
      if (x < s.bbox[4 * p] || z < s.bbox[4 * p + 1] || x > s.bbox[4 * p + 2] || z > s.bbox[4 * p + 3]) continue;
      let inside = false;
      for (let r = s.ringStart[p]; r < s.ringStart[p + 1]; r++) {
        for (let v = s.vertStart[r], w = s.vertStart[r + 1] - 1; v < s.vertStart[r + 1]; w = v++) {
          const [ax, az, bx, bz] = [s.xz[2 * v], s.xz[2 * v + 1], s.xz[2 * w], s.xz[2 * w + 1]];
          if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
        }
      }
      if (inside) return world.classes.surface[s.cls[p]].family;
    }
    return world.classes.surface[world.coverAt(x, z)].family;
  };
  const found = [];
  for (const tile of stream.active.values()) {
    const s = tile.data.surf;
    for (let p = 0; p < s.count; p++) {
      if (world.classes.surface[s.cls[p]].name !== 'asphalt') continue;
      for (let ring = s.ringStart[p]; ring < s.ringStart[p + 1]; ring++) {
        for (let v = s.vertStart[ring]; v + 1 < s.vertStart[ring + 1]; v++) {
          const [ax, az, bx, bz] = s.xz.subarray(2 * v, 2 * v + 4);
          const length = Math.hypot(bx - ax, bz - az);
          const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
          const away = Math.hypot(x - cx, z - cz);
          const { xMin, xMax, zMin, zMax } = world.bounds;
          if (length < 2.6 || away > r || Math.min(x - xMin, xMax - x, z - zMin, zMax - z) < 8) continue;
          let [nx, nz] = [(bz - az) / length, -(bx - ax) / length];
          if (family(x + 1.5 * nx, z + 1.5 * nz) !== 'natural') [nx, nz] = [-nx, -nz];
          const clear = [-1.2, -0.6, 0, 0.6, 1.2].every((t) => {
            const [ex, ez] = [x + t * nz, z - t * nx];
            // From 2 cm on: the map has strips of a third class a few centimetres wide.
            return [0.02, 0.05, 0.12, 0.35, 0.7, 1.4, 2.4].every((d) => family(ex + d * nx, ez + d * nz) === 'natural' && family(ex - d * nx, ez - d * nz) === 'road');
          });
          if (clear) found.push({ x, z, nx, nz, away });
        }
      }
    }
  }
  found.sort((a, b) => a.away - b.away);
  const out = [];
  for (const f of found) if (out.length < n && out.every((o) => Math.hypot(o.x - f.x, o.z - f.z) > 8)) out.push(f);
  return out;
}, [x, z, reach, most]);

/** Number of class changes along lines across a border, seen from 4 m above; one entry per line. */
const crossings = (game, b) => game.eval(async (b) => {
  const { Vector3, NoToneMapping } = await import('three');
  const { ctx } = window.__game;
  const { renderer, camera, world, env } = ctx;
  const { toneMapping } = renderer;
  const { fogDensity } = env;
  renderer.toneMapping = NoToneMapping;
  env.fogDensity = 0;
  window.__game.render();
  const gl = renderer.getContext();
  const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
  const px = new Uint8Array(4 * w * h);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  renderer.toneMapping = toneMapping;
  env.fogDensity = fogDensity;
  const { surface } = world.classes;
  const rgb = surface.map((c) => [1, 3, 5].map((k) => parseInt(c.color.slice(k, k + 2), 16)));
  const v = new Vector3();
  const lines = [];
  for (let t = -1; t <= 1.001; t += 0.05) {
    const runs = [];                                // classes along the line, with their lengths in pixels
    let mixed = 0;
    let at = -1;
    for (let d = -0.7; d <= 0.7; d += 0.004) {
      const [x, z] = [b.x + d * b.nx + t * b.nz, b.z + d * b.nz - t * b.nx];
      v.set(x, world.heightAt(x, z), z).project(camera);
      const [i, j] = [Math.floor((v.x * 0.5 + 0.5) * w), Math.floor((v.y * 0.5 + 0.5) * h)];
      if (i < 0 || j < 0 || i >= w || j >= h) throw new Error('outside the picture');
      const p = 4 * (i + j * w);
      if (p === at) continue;
      at = p;
      const id = rgb.findIndex((c) => Math.max(Math.abs(c[0] - px[p]), Math.abs(c[1] - px[p + 1]), Math.abs(c[2] - px[p + 2])) <= 3);
      if (id < 0) {                                 // multisampling mixes two triangles where they meet
        mixed++;
        continue;
      }
      const run = runs[runs.length - 1];
      if (run && run.family === surface[id].family) run.n++;
      else runs.push({ family: surface[id].family, name: surface[id].name, n: 1 });
    }
    // Where a line steps from one column of pixels to the next, a single pixel of the other side is no tear.
    const seen = [];
    for (const run of runs) if (run.n > 1 && (!seen.length || seen[seen.length - 1].family !== run.family)) seen.push(run);
    lines.push({
      changes: seen.length - 1, mixed, seen: seen.map((r) => `${r.name} ${r.n} px`).join(' > '),
      right: seen[0].family === 'road' && seen[seen.length - 1].family === 'natural',
    });
  }
  return lines;
}, b);

async function checkBorders(game, name, x, z, reach, atLeast, shot) {
  const list = await borders(game, x, z, reach, 6);
  assert.ok(list.length >= atLeast, `${name}: ${list.length} borders`);
  await game.cmd('terrain.showClasses', true);
  const wrong = [];
  let n = 0;
  for (const [k, b] of list.entries()) {
    await game.eval(({ x, z }) => {
      const { ctx } = window.__game;
      ctx.debug.cam.set({ x, y: ctx.world.heightAt(x, z) + 4, z, yaw: 0, pitch: -Math.PI / 2 });
    }, b);
    await settled(game);
    if (!k) await shot(`edges-${name}`);
    for (const line of await crossings(game, b)) {
      n++;
      if (line.changes !== 1 || !line.right || line.mixed > 3) wrong.push(`${b.x.toFixed(1)}, ${b.z.toFixed(1)}${line.mixed > 3 ? ` (${line.mixed} pixels of no class)` : ''}: ${line.seen}`);
    }
  }
  await game.cmd('terrain.showClasses', false);
  console.log(`${name}: ${n} lines across ${list.length} borders, ${wrong.length} torn`);
  assert.deepEqual(wrong.slice(0, 12), [], `${name}: lines that do not change class exactly once`);
}

/**
 * Hectares of the coarse meshes that stand more than 1 m above the sea and take a sea-coloured texel of the overview in use:
 * the triangles of the LOD1 grid (25 m) and of the far grid of every tier (50, 125 m), over nodes that are sea.
 */
const blueShore = (game) => game.eval(() => {
  const { ctx, cmd } = window.__game;
  const { world } = ctx;
  const { w, h, data } = cmd['terrain.overview']();
  const { xMin, xMax, zMin, zMax } = world.bounds;
  const { sea } = world.ids.surface;
  const out = {};
  for (const step of [25, 50, 125]) {
    let area = 0;
    let asked = 0;
    for (let z0 = zMin; z0 < zMax; z0 += step) {
      for (let x0 = xMin; x0 < xMax; x0 += step) {
        const a = world.heightAt(x0, z0);
        const b = world.heightAt(x0 + step, z0);
        const c = world.heightAt(x0, z0 + step);
        const d = world.heightAt(x0 + step, z0 + step);
        if (Math.max(a, b, c, d) <= 1) continue;
        for (let t = 2.5; t < step; t += 5) {
          for (let s = 2.5; s < step; s += 5) {
            const [u, v] = [s / step, t / step];
            const y = u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
            const [x, z] = [x0 + s, z0 + t];
            if (y <= 1 || world.coverAt(x, z) !== sea) continue;
            asked += 25;
            const p = 4 * (Math.floor(((x - xMin) / (xMax - xMin)) * w) + w * Math.floor(((z - zMin) / (zMax - zMin)) * h));
            if (data[p + 2] > data[p] + 25) area += 25;
          }
        }
      }
    }
    out[step] = { blue: area / 1e4, asked: asked / 1e4 };
  }
  return out;
});

/** Blue pixels on ground more than 1 m above the water at the shore; `sky` pixels are magenta. */
const bluePixels = (game) => game.eval(async () => {
  const { Color, NoToneMapping, Raycaster, Vector2 } = await import('three');
  const { ctx } = window.__game;
  const { renderer, scene, camera, env, gfx, world } = ctx;
  const { background } = scene;
  const { toneMapping } = renderer;
  const { fogDensity } = env;
  scene.background = new Color(1, 0, 1);
  renderer.toneMapping = NoToneMapping;
  env.fogDensity = 0;
  window.__game.render();
  const gl = renderer.getContext();
  const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
  const px = new Uint8Array(4 * w * h);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  scene.background = background;
  renderer.toneMapping = toneMapping;
  env.fogDensity = fogDensity;
  const blue = [];
  let ground = 0;
  for (let p = 0; p < w * h; p++) {
    const [r, g, b] = [px[4 * p], px[4 * p + 1], px[4 * p + 2]];
    if (r > 150 && g < 60 && b > 150) continue;
    ground++;
    if (b > r + 12 && b > g + 4) blue.push(p);
  }
  // Which of them are ground above the sea? Ask the meshes.
  const meshes = [];
  scene.traverse((o) => { if (['terrain.lod0', 'terrain.lod1', 'terrain.far'].includes(o.name)) meshes.push(o); });
  const ray = new Raycaster();
  const step = Math.max(1, Math.floor(blue.length / 400));
  const bad = [];
  let asked = 0;
  for (let k = 0; k < blue.length; k += step) {
    const p = blue[k];
    ray.setFromCamera(new Vector2((((p % w) + 0.5) / w) * 2 - 1, ((Math.floor(p / w) + 0.5) / h) * 2 - 1), camera);
    const hit = ray.intersectObjects(meshes, false).find(({ object, point }) => {
      if (object.name !== 'terrain.far') return true;
      const t = world.tileAt(point.x, point.z);
      return !gfx.tileMask.get('terrain', t.ix, t.iz);
    });
    asked++;
    // Inland, blue is a pool.
    const shore = hit && [-10, 0, 10].some((a) => [-10, 0, 10].some((b) => world.coverAt(hit.point.x + a, hit.point.z + b) === world.ids.surface.sea));
    if (shore && hit.point.y > 1) bad.push([hit.object.name, Math.round(hit.point.x), +hit.point.y.toFixed(1), Math.round(hit.point.z), ...px.slice(4 * p, 4 * p + 3)]);
  }
  return { ground, blue: blue.length, asked, bad: bad.length, first: bad.slice(0, 4) };
});

async function checkShore(game, name) {
  const area = await blueShore(game);
  console.log(`${name}: ${Object.entries(area).map(([s, a]) => `${s} m grid ${a.blue} of ${a.asked.toFixed(1)} ha blue`).join(', ')}`);
  for (const [step, a] of Object.entries(area)) assert.equal(a.blue, 0, `${name}: ${a.blue} ha of ground on the ${step} m grid are sea-blue`);
  return area;
}

const real = existsSync(join(ROOT, 'data/manifest.json'));
for (const quality of ['low', 'high']) {
  await run({ task: 'terrain.edges', sys: 'terrain', quality, at: '-160,-250' }, async ({ game, shot }) => {
    await settled(game);
    await checkBorders(game, `fixture-${quality}`, -160, -250, 350, 3, shot);
    await checkShore(game, `fixture-${quality}`);
  });
  if (!real) {
    console.log('SKIPPED on the real world: data/manifest.json does not exist');
    continue;
  }
  await run({ task: 'terrain.edges', sys: 'terrain', quality, world: 'data', at: '1286,-495', viewport: { width: 960, height: 540 } }, async ({ game, shot }) => {
    await settled(game);
    await checkBorders(game, `estoril-${quality}`, 1286, -495, 140, 3, shot);

    const area = await checkShore(game, `real-${quality}`);
    assert.ok(area[125].asked > 10, 'the grid stands over the sea in many places');
    for (const [name, v] of Object.entries({ shore: { x: 1700, y: 25, z: -150, yaw: 0.6, pitch: -0.1 }, coast: { x: 0, y: 400, z: 600, yaw: 0.2, pitch: -0.6 } })) {
      await game.view(v);
      await settled(game);
      await shot(`edges-${name}-${quality}`);
      const r = await bluePixels(game);
      console.log(`${name} ${quality}:`, JSON.stringify(r));
      assert.ok(r.ground > 50000, `${name}: ground in view`);
      assert.equal(r.bad, 0, `${name}, ${quality}: sea-blue ground: ${JSON.stringify(r)}`);
    }

    // Hops that swap which quadrants want the large maps; the camera then stands still.
    for (const [x, z] of [[-1029, -905], [-850, -905], [-1029, -905], [-600, -905], [-850, -905], [-740, -760], [-850, -905]]) {
      await game.teleport(x, z, 0);
      await settled(game);
      await settled(game);
      assert.deepEqual(await game.eval(() => {
        const { ctx, cmd } = window.__game;
        const near = ctx.config.quality === 'low' || ctx.config.quality === 'medium' ? 100 : 150;          // A.6
        const bad = [];
        for (const { key, distance, size } of cmd['terrain.sizes']()) {
          if (size === 512 && distance <= near) bad.push(              // a large map stays while its quadrant stands: nothing is painted twice for less
            `${key}: ${size} at ${distance.toFixed(0)} m`);
        }
        return bad;
      }), [], `${quality}: map sizes at ${x},${z}`);
    }
  });
}
