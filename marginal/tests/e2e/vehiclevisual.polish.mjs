/**
 * The polished car: the police (two patrol cars, van, motorcycle, unmarked car) with beacons and alarm by day and night; a lamp, a
 * wheel, a door's shut line and the cabin through glass from close by; damage in four steps with a bumper that falls; every
 * program compiled before the first vehicle is seen; how often a pixel is covered by what is blended.
 * Pictures: tests/out/vehiclevisual/police-*.png, detail-*.png, damage.png, overdraw.png. POLISH=police|detail|damage|warm|overdraw runs one part,
 * POLISH_CODE serves src/vehicles/visual from another folder, POLISH_PREFIX goes before the names.
 */
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const { POLISH, POLISH_CODE, POLISH_PREFIX = '' } = process.env;
const STAGE = { 'src/fx/index.js': "import stage from '../vehicles/visual/turntable.js'; export default (ctx) => stage(ctx, 'fx');" };
if (POLISH_CODE) for (const name of await readdir(POLISH_CODE)) STAGE['src/vehicles/visual/' + name] = await readFile(`${POLISH_CODE}/${name}`, 'utf8');
const wanted = (part) => !POLISH || POLISH.split(',').includes(part);
const POLICE = [['moto_a', 'police'], ['police_a'], ['police_b'], ['van_a', 'police'], ['sedan_a', 'unmarked']];

await run({ task: 'vehiclevisual.polish', sys: 'environment,post,fx', at: '445,-296', quality: 'high', viewport: { width: 1600, height: 740 }, files: STAGE }, async ({ game, shot: save }) => {
  const shot = (name) => save(POLISH_PREFIX + name);
  const programs = () => game.eval(() => window.__game.ctx.renderer.info.programs.filter((p) => p.cacheKey.includes('vehicles')).length);
  const draw = async () => { await game.step(4); for (let i = 0; i < 4; i++) await game.render(); await game.step(30); for (let i = 0; i < 2; i++) await game.render(); };

  if (wanted('warm') && !POLISH_CODE) {
    await game.eval(async () => {
      const { warmVehicleVisuals } = await import(new URL('src/vehicles/visual/index.js', new URL('../../', location.href)).href);
      warmVehicleVisuals(window.__game.ctx, ['hatch_a']);
    });
    await game.eval(() => { const g = window.__game; for (let i = 0; i < 6; i++) { g.step(1); g.ctx.scheduler.flush(); } return new Promise((done) => { setTimeout(done, 1500); }); });
    const before = await programs();
    const road = () => game.eval(() => window.__game.ctx.renderer.info.programs.filter((p) => p.name === 'vehicles.road').length);
    assert.equal(await road(), 1, 'that of the light on the road too');
    await game.setTime(13);
    await game.cmd('vehiclevisual.show', { vehicles: [{ type: 'hatch_a', x: 0, z: 0, heading: 0.4, seed: 3 }, { type: 'hatch_a', x: 4, z: -30, heading: 0.4, seed: 4 }], camera: { from: [0, 1.7, 6.6], to: [0, 0.6, 0], fov: 42 } });
    await draw();
    const list = await game.eval(() => window.__game.ctx.renderer.info.programs.filter((p) => p.cacheKey.includes('vehicles')).map((p) => (p.cacheKey.includes('depth|') ? 'depth ' : '') + p.cacheKey.match(/vehicles[\w.]*/)[0]));
    console.log(`programs compiled ahead: ${before}; in use after the first pictures: ${list.join(', ')}`);
    assert.equal(await road(), 1);
    if (list.length !== 3) console.log((await game.eval(() => window.__game.ctx.renderer.info.programs.filter((p) => p.cacheKey.includes('depth|vehicles')).map((p) => p.cacheKey.slice(-400)))).join('\n--\n'));
    assert.equal(before, 3, 'the two programs of the picture and that of the shadows are made before a vehicle is seen');
    assert.equal(list.length, 3, 'and none is made at first sight: ' + list.join(', '));
  }

  if (wanted('police') && !POLISH_CODE) {
    for (const [name, time, lights] of [['day', 13, { siren: 1 }], ['night', 23, { head: 1, siren: 1 }], ['patrol', 21.1, { head: 1, beacon: 1 }]]) {
      await game.setTime(time);
      for (const [view, turn] of [['front', Math.PI], ['rear', 0]]) {
        await game.cmd('vehiclevisual.show', {
          vehicles: POLICE.map(([type, livery], i) => ({ type, livery, x: [-6.1, -3.7, -0.6, 2.7, 6.0][i], z: i === 3 ? -0.8 : 0, heading: turn + 0.55, seed: i + 3, color: livery === 'unmarked' ? 0x2b2f34 : undefined, distance: 14, occupants: 1, lights: livery === 'unmarked' && name === 'patrol' ? { head: 1 } : lights })),
          camera: { from: [0, 2.5, 11.5], to: [0, 0.75, 0], fov: 32 },
        });
        await game.step(name === 'night' ? 13 : 9);
        for (let i = 0; i < 2; i++) await game.render();
        await shot(`police-${name}-${view}`);
      }
    }
  }

  if (wanted('detail')) {
    const views = {
      lamp: ['sedan_a', [-1.75, 0.95, -3.35], [-0.72, 0.68, -2.05], 24], wheel: ['coupe_a', [-2.7, 0.6, -1.75], [-0.85, 0.36, -1.25], 24],
      shut: ['hatch_a', [-2.2, 1.15, -0.5], [-0.85, 0.72, 0.1], 34], cabin: ['sedan_a', [-1.55, 1.42, -1.75], [-0.2, 0.92, 0.25], 40],
      tail: ['suv_a', [-1.5, 1.35, 3.9], [-0.5, 0.88, 2.2], 30], chase: ['hatch_a', [0.6, 2.05, 6.6], [0, 0.85, 0], 45],
    };
    for (const [when, time] of [['day', 16.5], ['night', 23]]) {
      await game.setTime(time);
      for (const [name, [type, from, to, fov]] of Object.entries(views)) {
        await game.cmd('vehiclevisual.show', { vehicles: [{ type, x: 0, z: 0, heading: 0, seed: 9, color: type === 'coupe_a' ? 0x1f4f8c : type === 'suv_a' ? 0x7a5233 : 0x8e2f2a, occupants: 1, steer: name === 'wheel' ? 0.22 : 0, lights: when === 'night' ? { head: 1, brake: 1 } : {} }], camera: { from, to, fov } });
        await game.eval(() => { const g = window.__game; g.ctx.systems.fx.visuals[0].followed = true; for (let i = 0; i < 5; i++) { g.step(2); g.ctx.scheduler.flush(); } });
        await draw();
        assert.equal(await game.eval(() => window.__game.ctx.systems.fx.visuals[0]._drawn), 4, 'the finest model');
        await shot(`detail-${name}-${when}`);
      }
    }
  }

  if (wanted('damage')) {
    await game.setTime(15);
    const dents = [[[-0.5, 0.55, -2.1], [0.2, 0, 1], 0.22], [[-0.86, 0.6, -0.4], [1, 0, 0.1], 0.14], [[-0.86, 0.75, 0.6], [1, -0.2, 0], 0.1]];
    await game.cmd('vehiclevisual.show', {
      vehicles: [0, 0.4, 0.75, 0.8].map((damage, i) => ({ type: 'hatch_a', x: (i - 1.5) * 2.9, z: 0, heading: Math.PI - 0.6, seed: 5 + i, color: 0x8e2f2a, distance: 14, damage, dents: i ? dents.slice(0, i) : [], lights: { head: 1 } })),
      camera: { from: [0, 2.4, 11.5], to: [0, 0.6, 0], fov: 34 },
    });
    await game.step(5);
    if (!POLISH_CODE) {
      const fell = await game.eval(() => {
        const g = window.__game; const v = g.ctx.systems.fx.visuals[3];
        v.setDamage(0.95);
        const { y } = v._shed.at; let top = y;
        for (let i = 0; i < 90; i++) { g.step(1); top = Math.max(top, v._shed.at.y); }
        return { from: y, top, to: v._shed.at.y, floor: v._shed.floor, lies: v._shed.lies, children: v.object3D.parent.children.length };
      });
      console.log('bumper: ' + JSON.stringify(fell));
      assert.ok(fell.to < fell.from && Math.abs(fell.to - fell.floor - fell.lies) < 0.01 && fell.lies < 0.35, 'it lies on the ground');
    }
    if (!POLISH_CODE) {                                       // plates and lamps are back on the bent skin
      const seated = await game.eval(() => { const g = window.__game; for (let i = 0; i < 4; i++) { g.ctx.scheduler.flush(); g.step(2); } return g.ctx.systems.fx.visuals.map((v) => v._dents.length === 0 || v._own[v._drawn].settled); });
      assert.deepEqual(seated, [true, true, true, true]);
    }
    for (let i = 0; i < 2; i++) await game.render();
    await shot('damage');
    if (!POLISH_CODE) {
      const left = await game.eval(() => { const v = window.__game.ctx.systems.fx.visuals[3]; v.setDamage(0); const mended = !v._lost; const p = v.object3D.parent; v._shed.dispose(); window.__game.step(1); return { mended, shed: p.children.filter((o) => o.name === 'vehicle.shed').length }; });
      assert.deepEqual(left, { mended: true, shed: 0 });
    }
  }

  if (wanted('overdraw') && !POLISH_CODE) {
    await game.setTime(23);
    // White added per layer of what is blended, behind the depth of what is solid: 40 of 255 for each.
    const share = await game.eval(async () => {
      const g = window.__game; const { ctx } = g;
      const T = await import('three');
      const lights = { head: 1, fog: 1 };
      await g.cmd['vehiclevisual.show']({ vehicles: [{ type: 'sedan_a', x: 0, z: 0, heading: 0.5, seed: 3, lights }, { type: 'suv_a', x: 3.4, z: -5, heading: 0.5, seed: 4, lights }, { type: 'hatch_a', x: -3.4, z: -5, heading: 0.5, seed: 5, lights }], camera: { from: [0.6, 2.05, 6.6], to: [0, 0.85, 0], fov: 45 } });
      g.step(3);
      const { renderer, camera } = ctx;
      const scene = new T.Scene();
      const solid = new T.MeshBasicMaterial({ colorWrite: false, side: T.DoubleSide });
      const blended = new T.MeshBasicMaterial({ color: new T.Color(40 / 255, 40 / 255, 40 / 255), blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, fog: false });
      for (const v of ctx.systems.fx.visuals) for (const [m, mat, order] of [[v._mesh, solid, 0], [v._glass, blended, 1]]) {
        const c = new T.InstancedMesh(m.geometry, mat, 1); c.matrixAutoUpdate = false; m.updateWorldMatrix(true, false); c.matrix.copy(m.matrixWorld); c.renderOrder = order; c.frustumCulled = false; c.onBeforeRender = m.onBeforeRender; scene.add(c);
      }
      const { road } = ctx.systems.fx.visuals[0]._lib;
      const light = road.material.clone(); light.uniforms = road.material.uniforms; light.blending = T.AdditiveBlending; light.fragmentShader = 'void main() { gl_FragColor = vec4(vec3(40.0 / 255.0), 1.0); }';
      const strips = new T.Mesh(road.mesh.geometry, light); strips.frustumCulled = false; strips.renderOrder = 2; scene.add(strips);
      const lit = road.count;
      const rt = new T.WebGLRenderTarget(1600, 740);
      const keep = renderer.getRenderTarget(); const tone = renderer.toneMapping;
      renderer.setRenderTarget(rt); renderer.toneMapping = T.NoToneMapping; renderer.setClearColor(0, 1); renderer.clear();
      renderer.render(scene, camera);
      const px = new Uint8Array(1600 * 740 * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, 1600, 740, px);
      renderer.setRenderTarget(keep); renderer.toneMapping = tone;
      let covered = 0; let layers = 0; let most = 0;
      for (let i = 0; i < px.length; i += 4) { const n = Math.round(px[i] / 40); if (n) { covered++; layers += n; most = Math.max(most, n); } }
      const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 740;
      const g2 = canvas.getContext('2d'); const im = g2.createImageData(1600, 740);
      for (let y = 0; y < 740; y++) for (let x = 0; x < 1600; x++) { const a = 4 * ((739 - y) * 1600 + x); const b = 4 * (y * 1600 + x); for (let c = 0; c < 3; c++) im.data[b + c] = px[a + c]; im.data[b + 3] = 255; }
      g2.putImageData(im, 0, 0);
      Object.assign(canvas.style, { position: 'fixed', inset: '0', zIndex: 99999 }); canvas.id = 'over'; document.body.append(canvas);
      rt.dispose();
      return { lit, mean: layers / covered, most, screen: covered / (1600 * 740) };
    });
    await shot('overdraw');
    await game.eval(() => document.getElementById('over').remove());
    console.log(`blended layers where there are any: ${share.mean.toFixed(2)} on average, ${share.most} at most, on ${(share.screen * 100).toFixed(1)} % of the picture`);
    assert.equal(share.lit, 3, 'with the light of all three on the road');
    assert.ok(share.mean <= 2, 'overdraw');
  }
});
