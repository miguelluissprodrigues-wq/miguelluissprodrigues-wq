/**
 * Vehicles in the streets of the real map: the station forecourt at noon, the Marginal at dusk with lamps on, an
 * old-town street at night; on High (1280 × 720 and a phone's 844 × 390) and on Low (844 × 390).
 * Pictures: tests/out/vehiclevisual/scene-<place>-<profile>.png, and on High close-ups scene-<place>-front.png and -side.png. SCENE_PROFILE=high|phone|low runs one profile,
 * SCENE_PLACE one place, SCENE_PREFIX is put before the names, SCENE_CODE serves src/vehicles/visual from another folder (to
 * compare with an older state). Prints SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const hasData = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false);
if (!hasData) {
  console.log('SKIPPED: data/manifest.json does not exist');
  process.exit(0);
}
const { SCENE_PROFILE, SCENE_PLACE, SCENE_PREFIX = '', SCENE_CODE } = process.env;
const files = {};
if (SCENE_CODE) for (const name of await readdir(SCENE_CODE)) files['src/vehicles/visual/' + name] = await readFile(`${SCENE_CODE}/${name}`, 'utf8');
const SYSTEMS = 'physics,environment,post,terrain,ocean,buildings,flora,vehicles';
const PROFILES = {
  high: { quality: 'high', viewport: { width: 1280, height: 720 } },
  phone: { quality: 'high', viewport: { width: 844, height: 390 }, touch: true },
  low: { quality: 'low', viewport: { width: 844, height: 390 }, touch: true },
};
/** Close-ups: places relative to the first car, right, up and back. */
const CLOSE = { front: { eye: [-2.7, 1.15, -4.3], to: [-0.15, 0.55, -0.9] }, side: { eye: [-3.4, 1.0, 1.9], to: [0, 0.65, 0.1] } };

/** `cars`: [type, metres along the road from the first car, side (1 the same lane, −1 the other one), seed, colour] */
const PLACES = {
  station: {
    at: [140, -55], time: 13, eye: [-3.1, 1.5, 6.2], to: [0.6, 0.55, -3],
    cars: [['hatch_a', 0, 1, 3, 0x27456e], ['taxi_a', 9, 1, 4], ['suv_a', 7, -1, 5], ['van_a', 17, 1, 6], ['city_a', -16, -1, 7, 0xc23a2b]],
  },
  marginal: {
    at: [1050, -369], time: 20.9, eye: [-2.9, 1.45, 6.4], to: [0.3, 0.6, -5],
    cars: [['coupe_a', 0, 1, 2, 0xa32622], ['sedan_a', 13, 1, 8], ['estate_a', 10, -1, 9], ['police_a', 26, 1, 10], ['super_a', 22, -1, 11, 0x0f6f73]],
  },
  oldtown: {
    at: [-49, 215], time: 23, eye: [-2.6, 1.4, 5.6], to: [0.3, 0.6, -4],
    cars: [['city_a', 0, 1, 12, 0x7fb4c4], ['scooter_a', 7, 1, 13], ['classic_a', 9, -1, 14, 0x9c2a22], ['tuk_a', 14, 1, 15], ['pickup_a', 20, -1, 16]],
  },
};

/**
 * Ten frames of the first car driving past the lamps at 14 m/s, the camera beside it: pictures clip-0…9. A reflection that lags or
 * an edge that sparkles shows as a jump of brightness from one frame to the next.
 */
async function clip(game, page) {
  await game.eval(() => {
    const g = window.__game; const v = g.ctx.systems.vehicles.list[0]; const p = v.object3D.position; const f = v.forward;
    v.followed = true;
    for (const other of [...g.ctx.systems.vehicles.list]) if (other !== v) other.despawn();   // nothing but the street in the paint
    g.step(2);
    window.__clip = { v, x: p.x, y: p.y, z: p.z, f: { x: f.x, z: f.z }, n: 0 };
  });
  const next = () => game.eval(() => {
    const g = window.__game; const c = window.__clip; const d = (14 / 60) * c.n++; const { f } = c; const r = { x: -f.z, z: f.x };
    const [x, z] = [c.x + f.x * d, c.z + f.z * d];
    c.v.setPose(x, undefined, z, Math.atan2(f.x, -f.z));
    const [ex, ez] = [x - r.x * 4.4 - f.x * 1.2, z - r.z * 4.4 - f.z * 1.2];
    g.view({ x: ex, y: c.y + 1.15, z: ez, yaw: Math.atan2(x - ex, -(z - ez)), pitch: -0.09 });
    g.step(1);
  });
  for (let i = 0; i < 30; i++) { await next(); if (i < 14) await game.render(); }
  for (let i = 0; i < 10; i++) {
    await next();
    await game.render();
    await page.screenshot({ path: new URL(`../out/vehiclevisual/${SCENE_PREFIX}clip-${i}.png`, import.meta.url).pathname, clip: { x: 240, y: 200, width: 800, height: 360 } });
  }
}

for (const [profile, o] of Object.entries(PROFILES)) {
  if (SCENE_PROFILE && SCENE_PROFILE !== profile) continue;
  const places = Object.entries(PLACES).filter(([name]) => !SCENE_PLACE || SCENE_PLACE === name);
  await run({ task: 'vehiclevisual.scenes', sys: SYSTEMS, world: 'data', at: places[0][1].at.join(','), time: places[0][1].time, files, ...o }, async ({ game, shot, page }) => {
    for (const [name, place] of places) {
      await game.setTime(place.time);
      await game.teleport(place.at[0], place.at[1]);
      const views = await game.eval(async ({ at, cars, eye, to, dusk, close }) => {
        const g = window.__game; const { world, systems } = g.ctx; const { roads } = world;
        for (const v of [...systems.vehicles.list]) v.despawn();
        g.step(2);
        // The nearest road that is long enough to hold the scene.
        const hit = {};
        if (!roads.nearestEdge(at[0], at[1], 80, hit)) throw new Error('no road here');
        const { edge } = hit;
        const dir = roads.isPermitted(2 * edge) ? 0 : 1;
        const [x, z, h] = roads.lanePoint(2 * edge + dir, 0, hit.s);
        const f = [Math.sin(h), -Math.cos(h)]; const r = [Math.cos(h), Math.sin(h)];
        const list = cars.map(([type, ahead, side, seed, color]) => {
          const px = x + f[0] * ahead - (side < 0 ? r[0] * 3.3 : 0); const pz = z + f[1] * ahead - (side < 0 ? r[1] * 3.3 : 0);
          const v = systems.vehicles.spawn(type, { x: px, z: pz, heading: side < 0 ? h + Math.PI : h, seed, color });
          v.driver = 'dummy';
          if (dusk) v.setInput({ lights: true });
          return v;
        });
        const y = list[0].object3D.position.y;
        const point = (p) => [x + r[0] * p[0] - f[0] * p[2], y + p[1], z + r[1] * p[0] - f[1] * p[2]];
        return [{ eye, to }, ...close].map((l) => ({ eye: point(l.eye), to: point(l.to) }));
      }, { ...place, dusk: place.time > 20, close: Object.values(CLOSE) });
      const look = (l) => game.eval(({ eye, to }) => {
        const [dx, dy, dz] = [0, 1, 2].map((i) => to[i] - eye[i]);
        window.__game.view({ x: eye[0], y: eye[1], z: eye[2], yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) });
      }, l);
      await look(views[0]);
      await game.settle();
      await game.step(40);                                    // resting on their wheels, lamps on
      if (o.quality === 'high') {                             // the finer model of the nearest car is built in slices
        await game.eval(() => { const g = window.__game; for (let i = 0; i < 4; i++) { g.step(2); g.ctx.scheduler.flush(); } g.step(1); });
      }
      for (let i = 0; i < 3; i++) await game.render();        // two faces a frame fill the cube that the followed car mirrors
      await game.step(26);                                    // it fades in
      for (let i = 0; i < 2; i++) await game.render();
      await shot(`${SCENE_PREFIX}scene-${name}-${profile}`);
      const s = await game.stats();
      console.log(`${name} ${profile}: ${s.calls.main} + ${s.calls.shadow} + ${s.calls.aux} calls, ${s.triangles.main} + ${s.triangles.shadow} + ${s.triangles.aux} triangles (picture, shadows, reflections), ${s.gpuMB} MB`);
      if (profile === 'high') {
        for (const [i, view] of Object.keys(CLOSE).entries()) {
          await look(views[i + 1]);
          await game.step(12);
          for (let i = 0; i < 2; i++) await game.render();
          await shot(`${SCENE_PREFIX}scene-${name}-${view}`);
        }
      }
      if (o.quality === 'high') assert.ok(await game.eval(() => window.__game.ctx.systems.vehicles.list[0].visual._drawn === 4), 'the nearest car is drawn at its finest');
      assert.equal(await game.eval(() => window.__game.ctx.systems.vehicles.list.length), place.cars.length);
      if (profile === 'high' && name === 'oldtown' && !SCENE_CODE) await clip(game, page);
    }
  });
}
