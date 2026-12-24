/**
 * The light of the head lamps on real roads at night, from the game's chase camera, on every tier: a street that is nearly level and one
 * that climbs. Two pictures that differ in the lamps alone; counted is the ground above the roof line and beside the car that gets
 * brighter. Then: a bridge, one dead lamp, both dead, fog lamps. Pictures: night-<tier>-<place>-on.png and -off.png. NIGHT_TIER runs one tier, NIGHT_CODE
 * serves src/vehicles/visual from another folder. Prints SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const hasData = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false);
if (!hasData) { console.log('SKIPPED: data/manifest.json does not exist'); process.exit(0); }
const { NIGHT_TIER, NIGHT_CODE } = process.env;
const files = {};
if (NIGHT_CODE) for (const name of await readdir(NIGHT_CODE)) files['src/vehicles/visual/' + name] = await readFile(`${NIGHT_CODE}/${name}`, 'utf8');
const SYSTEMS = 'physics,environment,post,terrain,streets,ocean,buildings,flora,vehicles,landmarks';
const PLACES = { marginal: [1050, -369], inland: [-1500, -2500], slope: null };

for (const quality of ['low', 'medium', 'high']) {
  if (NIGHT_TIER && NIGHT_TIER !== quality) continue;
  await run({ task: 'vehiclevisual.night', sys: SYSTEMS, world: 'data', at: '1050,-369', time: 23, quality, viewport: { width: 844, height: 390 }, touch: true, files }, async ({ game, shot }) => {
    /** A row of the finished picture, light by pixel. */
    const grab = () => game.eval(() => {
      const c = window.__game.ctx.renderer.domElement; window.__game.render();
      const d = document.createElement('canvas'); d.width = 422; d.height = 195; const q = d.getContext('2d', { willReadFrequently: true }); q.drawImage(c, 0, 0, 422, 195);
      const im = q.getImageData(0, 0, 422, 195).data; const out = [];
      for (let i = 0; i < im.length; i += 4) out.push(Math.round((im[i] + im[i + 1] + im[i + 2]) / 3));
      return out;
    });
    const lamps = async (o) => { await game.eval((l) => window.__v.setInput({ lights: l }), o); await game.step(4); await game.eval(() => window.__game.ctx.scheduler.flush()); await game.step(4); await game.render(); };
    for (const name of Object.keys(PLACES)) {
      const about = await game.eval(async (place) => {
        const g = window.__game; const { world, systems } = g.ctx; const { roads } = world;
        // The climb: the steepest road among many, bending as roads do.
        let best = place; let rise = 0;
        if (!place) for (let x = -5000; x < 5000; x += 230) for (let z = -3500; z < 200; z += 230) {
          const h = {}; if (!roads.nearestEdge(x, z, 60, h)) continue;
          const d = roads.isPermitted(2 * h.edge) ? 0 : 1; const [a, b, t] = roads.lanePoint(2 * h.edge + d, 0, h.s); const f = [Math.sin(t), -Math.cos(t)];
          const y = [0, 12, 30].map((s) => world.heightAt(a + f[0] * s, b + f[1] * s));
          if (roads.edges?.width && roads.edges.width[h.edge] < 6.5) continue;
          const s = Math.min(y[1] - y[0], 1.4) / 12 + Math.min(y[2] - y[1], 2) / 18;
          if ((y[1] - y[0]) / 12 < 0.12 && Math.abs(y[2] - y[1]) / 18 < 0.14 && s > rise) { rise = s; best = [x, z]; }
        }
        await g.teleport(best[0], best[1]);
        return best;
      }, PLACES[name]);
      await game.settle();
      const grade = await game.eval(async (at) => {
        const g = window.__game; const { world, systems, camera, gfx } = g.ctx; const { roads } = world;
        for (const v of [...systems.vehicles.list]) v.despawn();
        const hit = {}; roads.nearestEdge(at[0], at[1], 300, hit);
        const [x, z, h] = roads.lanePoint(2 * hit.edge + (roads.isPermitted(2 * hit.edge) ? 0 : 1), 0, hit.s);
        const v = window.__v = systems.vehicles.spawn('hatch_a', { x, z, heading: h, seed: 4, color: 0x8e2f2a }); v.driver = 'dummy';
        g.step(30);
        const { chaseOf } = await import(new URL('src/player/cameras.js', new URL('../../', location.href)).href);
        const c = chaseOf(v.spec.dims); const p = v.object3D.position; const f = [Math.sin(h), -Math.cos(h)]; const e = v.object3D.matrixWorld.elements;
        const flat = Math.cos(c.pitch) * c.distance;
        // The chase camera follows the slope of the road.
        const tilt = Math.atan2(-e[9], Math.hypot(e[8], e[10])); const pitch = c.pitch + tilt * 0.6;
        g.view({ x: p.x - f[0] * flat, y: p.y + c.height - Math.sin(pitch) * c.distance, z: p.z - f[1] * flat, yaw: Math.atan2(f[0], -f[1]), pitch });
        camera.fov = gfx.fovFor(60);
        const y = [0, 20, 40].map((d) => world.heightAt(p.x + f[0] * d, p.z + f[1] * d));
        return { ahead: (y[1] - y[0]) / 20, further: (y[2] - y[1]) / 20, place: [x, z].map(Math.round) };
      }, about);
      await lamps(false); const off = await grab(); await shot(`night-${quality}-${name}-off`);
      await lamps(true); const on = await grab(); await shot(`night-${quality}-${name}-on`);
      let n = 0; let beside = 0; let sum = 0;
      for (let y = 40; y < 150; y++) for (let x = 60; x < 362; x++) {
        const by = on[y * 422 + x] - off[y * 422 + x];
        if (by <= 8) continue;
        n++; sum += by;
        if (Math.abs(x - 211) > 26) beside++;
      }
      const all = 422 * 195;
      const s = await game.stats();
      console.log(`${quality} ${name} ${JSON.stringify(grade)}: ${(100 * n / all).toFixed(1)} % of the picture brighter, by ${(sum / Math.max(n, 1)).toFixed(0)} on average, ${(100 * beside / all).toFixed(1)} % beside the car; ${s.calls.main} calls`);
      if (!NIGHT_CODE) {
        assert.ok(n / all > 0.02, 'the pool shows from the chase camera');
        assert.ok(beside / all > 0.006, 'on both sides of the car, not only above it');
      }
    }
    if (NIGHT_CODE) return;
    const state = () => game.eval(() => { const { visual } = window.__v; const { road } = visual._lib; const a = road.mesh.geometry.attributes; return { count: road.count, lamps: [...a.iLamps.array.slice(0, 2)].map((v) => +v.toFixed(2)), fog: a.iWay.array[3], spot: Boolean(visual._spot) }; });
    assert.deepEqual((await state()).lamps, [1, 1]);
    const dead = await game.eval(() => { const { visual } = window.__v; const seen = []; for (let d = 0.35; d <= 1; d += 0.01) { visual.setDamage(d); seen.push(visual._dead.slice(0, 2).filter(Boolean).length); } visual.setDamage(0.35); return seen; });
    assert.ok(dead.includes(1) && dead.at(-1) === 2, 'the lamps fail one after the other');
    await game.eval((d) => window.__v.visual.setDamage(d), 0.35 + 0.01 * dead.indexOf(1) + 0.001); await game.step(1); await game.render();
    let s = await state();
    assert.equal(s.lamps[0] + s.lamps[1], 1, 'one lamp still lights the road');
    await shot(`night-${quality}-one-lamp`);
    await game.eval(() => window.__v.visual.setDamage(1)); await game.step(1);
    s = await state();
    assert.ok(s.count === 0 && !s.spot, 'dead lamps light nothing');
    await lamps(false);                                       // the vehicle switches its head lamps itself
    await game.eval(() => { const { visual } = window.__v; visual.setDamage(0); visual.setLights({ fog: 1 }); }); await game.step(1); await game.render();
    s = await state();
    assert.ok(s.count === 1 && s.fog > 0.9 && s.lamps[0] === 0, 'fog lamps have light of their own: ' + JSON.stringify(s));
    await shot(`night-${quality}-fog`);
  });
}
