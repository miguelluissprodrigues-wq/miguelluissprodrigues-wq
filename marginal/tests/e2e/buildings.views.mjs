/**
 * The evidence of the façades on the real map: an old street, a shopping street, tiled fronts, flats, a villa, sheds, a suburb and flat roofs
 * from above, by day and at night, from the chase camera and at 3 m from a wall. Pictures `views-<name>-<hour>[-low].png`.
 * Checks what stands there: the kit around the openings, doors on the walls, shop lights, and the texture units in use.
 *   node tests/e2e/run.mjs buildings.views     (VIEWS=shop3m,roofs HOURS=17 for some of them)
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const VIEWS = {                                     // x, z, metres above the ground, yaw, pitch
  camoes: [-41, 217, 1.5, 0.94, 0], trad3m: [-155.5, 316.9, 1.7, 2.884, 0.08], shop3m: [-50.4, 216.7, 1.7, -0.263, 0.02], oldstreet: [-110.4, 278.1, 2.4, -2.171, 0.02],
  apartments: [5867.8, 1039.7, 2.4, 2.699, 0.15], villa: [-1277.2, -1535.9, 2.4, -2.369, 0], suburb: [-2374, -1658, 25, 0.8, -0.35], roofs: [0, -1000, 42, 0, -0.45],
};
const names = (process.env.VIEWS || Object.keys(VIEWS).join()).split(',');
const hours = (process.env.HOURS || '17,23').split(',').map(Number);
const SYSTEMS = 'environment,post,terrain,ocean,buildings,flora,streets';

const there = await access('data/manifest.json').then(() => true, () => false);
if (!there) console.log('SKIPPED: no data/manifest.json');
else {
  for (const quality of (process.env.TIERS || 'high,low').split(',')) {
    await run({ task: 'buildings.views', sys: SYSTEMS, world: 'data', at: '-49,215', quality, viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
      for (const name of names) {
        const [x, z, up, yaw, pitch] = VIEWS[name];
        await game.teleport(x, z);
        const y = up + await game.eval(([a, b]) => window.__game.ctx.world.heightAt(a, b), [x, z]);
        for (const hour of hours) {
          await game.setTime(hour);
          await game.view({ x, y, z, yaw, pitch });
          await game.step(3);
          await game.settle();
          await game.cmd('buildings.far');
          await game.step(hour > 20 ? 30 : 4);
          await game.render();
          await shot(`views-${name}-${hour}${quality === 'high' ? '' : '-' + quality}`);
          const s = await game.stats();
          const { kit } = await game.cmd('buildings.count');
          console.log(quality, name, hour, `calls ${s.calls.main} + ${s.calls.shadow}, triangles ${s.triangles.main} + ${s.triangles.shadow}, ${s.gpuMB} MB, kit ${JSON.stringify(kit)}`);
          assert.deepEqual(await game.cmd('buildings.check'), []);
          if (quality === 'low') assert.equal(kit.triangles, 0);
          else if (up < 5) {
            assert.ok(kit.surrounds > 20 && kit.triangles < 110000, `${name}: ${JSON.stringify(kit)}`);
            assert.ok(kit.casting[0] <= kit.surrounds);
          }
          if (quality !== 'low') assert.ok(s.triangles.shadow <= 350000, `${name}: ${s.triangles.shadow} triangles in the shadow map`);
        }
        const doors = await game.cmd('buildings.doorsNear', x, z, 40);
        if (up < 5) assert.ok(doors.length > 0 && doors.every((d, k) => d.distance <= 40 && (!k || d.distance >= doors[k - 1].distance)), name);
        if (doors.length) assert.deepEqual((await game.cmd('buildings.doorsOf', doors[0].tile, doors[0].index)).map((d) => d.x).includes(doors[0].x), true);
      }
      if (names.includes('shop3m')) {
        await game.teleport(...VIEWS.shop3m);
        await game.settle();
        assert.ok((await game.cmd('buildings.lightsNear', VIEWS.shop3m[0], VIEWS.shop3m[1], 40)).length > 2, 'shops that give light');
      }
      // Texture units of the fragment shaders: at most 16 may be bound, with the shadow and environment maps.
      const units = await game.eval(() => {
        const { renderer, scene } = window.__game.ctx;
        const gl = renderer.getContext();
        const out = {};
        scene.getObjectByName('buildings').traverse((o) => {
          if (!o.material) return;
          const program = renderer.properties.get(o.material).currentProgram;
          if (!program) return;
          let n = 0;
          for (let k = 0; k < gl.getProgramParameter(program.program, gl.ACTIVE_UNIFORMS); k++) {
            const u = gl.getActiveUniform(program.program, k);
            if ([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_ARRAY_SHADOW, gl.SAMPLER_CUBE_SHADOW, gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D, gl.SAMPLER_3D].includes(u.type)) n += u.size;
          }
          out[o.name.replace(/\d+_\d+$/, '')] = n;
        });
        return out;
      });
      console.log(quality, 'texture units', JSON.stringify(units));
      for (const [name, n] of Object.entries(units)) assert.ok(n <= 16, `${name} binds ${n} textures`);
    });
  }
}
console.log('buildings.views ok');
