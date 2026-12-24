/**
 * What the player sees from close by: the lettering has a clean border round every cell, whatever the font; the car that the
 * camera follows keeps its finest model and its reflections in a queue; near and mid models match at the hand-over; near
 * models from a few metres. Pictures: tests/out/vehiclevisual/close-*.png, handover-*.png, lettering.png. CLOSE=lettering|followed|handover|cars
 * runs one part.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const STAGE = { 'src/fx/index.js': "import stage from '../vehicles/visual/turntable.js'; export default (ctx) => stage(ctx, 'fx');" };
const { CLOSE } = process.env;
const wanted = (part) => !CLOSE || CLOSE === part;

if (wanted('lettering') || wanted('handover') || wanted('cars')) {
  await run({ task: 'vehiclevisual.close', sys: 'environment,post,fx', at: '445,-296', quality: 'high', viewport: { width: 1600, height: 740 }, files: STAGE }, async ({ game, shot }) => {
    if (wanted('lettering')) {
      const cells = await game.eval(async () => {
        const { ATLAS, GLYPHS, WORDS, createAtlas } = await import(new URL('src/vehicles/visual/atlas.js', new URL('../../', location.href)).href);
        const out = [];
        for (const family of [undefined, 'serif', 'monospace', 'cursive']) {
          const { image } = createAtlas(2, family);
          const { data, width } = image.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, image.width, image.height);
          const s = 2;
          /** Brightest pixel of the border, `m` units wide, and of the inside of a cell. */
          const look = (name, x, y, w, h, m) => {
            let border = 0; let inside = 0;
            for (let j = 0; j < h * s; j++) for (let i = 0; i < w * s; i++) {
              const v = data[4 * ((y * s + j) * width + x * s + i)];
              if (i < m * s || j < m * s || i >= (w - m) * s || j >= (h - m) * s) border = Math.max(border, v); else inside = Math.max(inside, v);
            }
            out.push({ family: family ?? 'default', name, border, inside });
          };
          [...GLYPHS].forEach((c, i) => look(c, (i % ATLAS.perRow) * ATLAS.cell[0], Math.floor(i / ATLAS.perRow) * ATLAS.cell[1], ...ATLAS.cell, 4));
          WORDS.forEach((c, i) => look(c, (i % 2) * ATLAS.word[0], ATLAS.wordTop + Math.floor(i / 2) * ATLAS.word[1], ...ATLAS.word, 4));
        }
        return out;
      });
      assert.equal(cells.length, 4 * 41);
      for (const c of cells) assert.ok(c.border === 0 && c.inside > 200, JSON.stringify(c));
      // A plate of sixes: the one digit that lies under the Q.
      await game.setTime(13);
      await game.cmd('vehiclevisual.show', { vehicles: [{ type: 'hatch_a', x: 0, z: 0, heading: 0, plate: 'QJ·6066', seed: 2, distance: 12, color: 0x27456e }], camera: { from: [0, 0.95, 4.1], to: [0, 0.7, 0], fov: 16 } });
      await game.step(2);
      for (let i = 0; i < 2; i++) await game.render();
      await shot('lettering');
    }
    if (wanted('handover')) {
      await game.setTime(14);
      const types = [['hatch_a', 0x8e2f2a], ['sedan_a', 0x54585d], ['suv_a', 0xe9e9e4], ['coupe_a', 0x1f4f8c], ['police_a', 0xe9e9e4], ['van_a', 0xb4b8bc]];
      for (const [name, distance] of [['near', 26.5], ['mid', 27.5]]) {
        await game.cmd('vehiclevisual.show', { vehicles: types.map(([type, color], i) => ({ type, color, x: (i - 2.5) * 2.7, z: 0, heading: 0.5, seed: 3, distance, occupants: 1 })), camera: { from: [0, 3, 27], to: [0, 0.6, 0], fov: 22 } });
        await game.step(3);
        for (let i = 0; i < 2; i++) await game.render();
        await shot('handover-' + name);
      }
    }
    if (wanted('cars')) {
      await game.setTime(16.5);
      const sets = [['hatch_a', 'sedan_a', 'city_a'], ['suv_a', 'estate_a', 'coupe_a'], ['super_a', 'classic_a', 'pickup_a'], ['van_a', 'police_a', 'taxi_a']];
      for (const [i, types] of sets.entries()) {
        for (const [view, turn] of [['front', Math.PI], ['rear', 0]]) {
          const vehicles = types.map((type, k) => ({ type, x: (k - 1) * 3.1, z: 0, heading: turn + 0.6, seed: k * 7 + i + 3, distance: 20, occupants: 1, steer: 0.25, color: type === 'police_a' || type === 'taxi_a' ? undefined : [0xb01818, 0x9aa0a6, 0x1c3f7a][k] }));
          await game.cmd('vehiclevisual.show', { vehicles, camera: { from: [0, 1.7, 6.6], to: [0, 0.6, 0], fov: 42 } });
          await game.step(3);
          for (let k = 0; k < 2; k++) await game.render();
          await shot(`close-${i}-${view}`);
        }
      }
    }
  });
}

if (wanted('followed')) {
  await run({ task: 'vehiclevisual.close', sys: 'physics,environment,post,terrain,vehicles', at: '445,-296', quality: 'high', viewport: { width: 960, height: 440 } }, async ({ game, shot }) => {
    const seen = await game.eval(() => {
      const g = window.__game; const { ctx } = g; const { vehicles } = ctx.systems; const o = ctx.game.start; const log = [];
      const drive = (type) => {
        for (const v of [...vehicles.list]) v.despawn();
        g.step(2);
        const me = vehicles.spawn(type, { x: o.x, z: o.z, heading: 0, seed: 3, color: 0x27456e });
        const others = [vehicles.spawn('sedan_a', { x: o.x, z: o.z + 40, heading: 0, seed: 4 }), vehicles.spawn('city_a', { x: o.x + 30, z: o.z, heading: 0, seed: 5 })];
        g.step(5);
        const { length, height } = me.spec.dims;
        const all = [me, ...others];
        // The game's chase camera: `framing` and `FEEL` at full speed, times the far view.
        const run = (what, seconds, places, far = 1) => {
          const p = me.object3D.position; const d = (2.6 + 1.2 * length) * far;
          for (const [i, [x, z]] of places.entries()) others[i].setPose(p.x + x, p.y, p.z + z, 0);
          g.view({ x: p.x, y: p.y + 0.35 + 0.72 * height + d * Math.sin(0.2), z: p.z + d * Math.cos(0.2), yaw: 0, pitch: -0.2 });
          for (let i = 0; i < 4; i++) { g.step(2); ctx.scheduler.flush(); }
          g.step(Math.round(seconds * 60));
          const cube = me.visual._lib.street.owner;
          log.push({ type, what, drawn: all.map((v) => v.visual._drawn), cube: all.findIndex((v) => v.visual === cube) });
        };
        run('alone', 1, [[0, 60], [40, 0]]);
        run('a car close behind', 4, [[0, length / 2 + 3], [40, 0]]);
        run('one behind, one beside', 4, [[0, length / 2 + 3], [3.2, 3]]);
        run('at speed', 3, [[0, -length - 3], [-3.2, 4]], 1.28);
        run('far view at speed', 3, [[0, -length - 3], [-3.2, 6]], 1.5 * 1.28);
      };
      for (const type of ['hatch_a', 'van_a', 'minibus_a', 'bus_a']) drive(type);
      return log;
    });
    for (const s of seen) {
      console.log(JSON.stringify(s));
      assert.deepEqual([s.drawn[0] === 4, s.drawn[1] !== 4, s.drawn[2] !== 4, s.cube], [true, true, true, 0], `${s.type}, ${s.what}`);
    }
    for (let i = 0; i < 3; i++) await game.render();          // two faces of the cube a frame, then it fades in
    await game.step(26);
    for (let i = 0; i < 2; i++) await game.render();
    await shot('close-followed');
  });
}
