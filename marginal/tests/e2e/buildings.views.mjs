/**
 * The evidence of the façades on the real map: an old street, a shopping street, tiled fronts, flats, a villa, sheds, a suburb, flat roofs
 * from above and the town across the bay, by day and at night, from the chase camera and at 3 m from a wall; on High also a phone held
 * upright and sideways. Pictures `views-<name>-<hour>[-low].png`.
 * Checks what stands there: the kit around the openings, doors on the walls, shop lights, and the texture units in use.
 *   node tests/e2e/run.mjs buildings.views     (VIEWS=shop3m,roofs HOURS=17 TIERS=high for some of them; SIZE=2233x1030: the phone's picture, 1:1)
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const VIEWS = {                                     // x, z, metres above the ground, yaw, pitch
  camoes: [-41, 217, 1.5, 0.94, 0], trad3m: [-155.5, 316.9, 1.7, 2.884, 0.08], shop3m: [-50.4, 216.7, 1.7, -0.263, 0.02], oldstreet: [-110.4, 278.1, 2.4, -2.171, 0.02],
  apartments: [5867.8, 1039.7, 2.4, 2.699, 0.15], villa: [-1277.2, -1535.9, 2.4, -2.369, 0], suburb: [-2374, -1658, 25, 0.8, -0.35], roofs: [0, -1000, 42, 0, -0.45],
  apt3m: [5855.2, 1045, 1.7, -0.44, 0.1], villa3m: [-1276.7, -1536.3, 1.7, 1.293, 0.05], glass3m: [-321.5, 92.2, 1.7, -2.132, 0.05], steps3m: [-144.5, 284.3, 1.7, -0.067, 0.02],
  bay: [350, 520, 12, -1.2, 0],
};
const PHONES = { upright: { width: 430, height: 932 }, wide: { width: 932, height: 430 } };         // CSS pixels of a large phone
const names = (process.env.VIEWS || Object.keys(VIEWS).join()).split(',');
const size = process.env.SIZE ? { width: Number(process.env.SIZE.split('x')[0]), height: Number(process.env.SIZE.split('x')[1]) } : { width: 1280, height: 720 };
const tag = process.env.SIZE ? '-' + process.env.SIZE : '';
const hours = (process.env.HOURS || '17,23').split(',').map(Number);
const SYSTEMS = 'environment,post,terrain,ocean,buildings,flora,streets';

const there = await access('data/manifest.json').then(() => true, () => false);
if (!there) console.log('SKIPPED: no data/manifest.json');
else {
  for (const quality of (process.env.TIERS || 'high,low').split(',')) {
    await run({ task: 'buildings.views', sys: SYSTEMS, world: 'data', at: '-49,215', quality, viewport: size }, async ({ game, shot, page }) => {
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
          await game.eval(() => window.__game.ctx.gfx.lights.sun.shadow.refresh());              // the dearest frame: every cascade
          await game.render();
          await shot(`views-${name}-${hour}${quality === 'high' ? '' : '-' + quality}${tag}`);
          const s = await game.stats();
          const { kit } = await game.cmd('buildings.count');
          console.log(quality, name, hour, `calls ${s.calls.main} + ${s.calls.shadow}, triangles ${s.triangles.main} + ${s.triangles.shadow}, ${s.gpuMB} MB, kit ${JSON.stringify(kit)}`);
          assert.deepEqual(await game.cmd('buildings.check'), []);
          if (quality === 'low' || quality === 'medium') assert.equal(kit.triangles, 0);        // no kit on these tiers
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
        const [x, z] = VIEWS.shop3m;
        await game.teleport(x, z);
        await game.setTime(23);
        await game.settle();
        const lights = await game.cmd('buildings.lightsNear', x, z, 60);
        const doors = (await game.cmd('buildings.doorsNear', x, z, 60)).filter((d) => d.kind === 'shop');
        assert.ok(lights.length > 2 && lights.every((l) => l.on > 0.9), 'shops that give light');
        assert.ok(lights.length < doors.length, `${lights.length} lights for ${doors.length} shops: some are closed`);
        assert.ok(doors.every((d) => d.y - d.ground >= -0.3 && d.y - d.ground <= 1.02), 'doors of shops can be reached');
        for (const [name, args] of [['doorsOf', [doors[0].tile, 1.5]], ['doorsNear', [x, z]], ['doorsNear', [null, z, 5]], ['lightsNear', [x, z, -1]]]) {
          const said = await game.eval(([n, a]) => { try { window.__game.cmd['buildings.' + n](...a.map((v) => v ?? NaN)); return ''; } catch (e) { return `${e.name}: ${e.message}`; } }, [name, args]);
          assert.match(said, new RegExp(`^RangeError: buildings\\.${name}`));
        }
      }
      if (quality === 'high' && names.includes('camoes')) {
        const [x, z, up, yaw, pitch] = VIEWS.camoes;
        await game.teleport(x, z);
        const y = up + await game.eval(([a, b]) => window.__game.ctx.world.heightAt(a, b), [x, z]);
        for (const [name, size] of Object.entries(PHONES)) {
          await page.setViewportSize(size);
          for (const hour of hours) {
            await game.setTime(hour);
            await game.view({ x, y, z, yaw, pitch });
            await game.step(3);
            await game.settle();
            await game.step(hour > 20 ? 30 : 4);
            await game.render();
            await shot(`views-phone-${name}-${hour}`);
          }
        }
        await page.setViewportSize(size);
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
