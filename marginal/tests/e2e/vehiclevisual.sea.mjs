/**
 * Vehicles and the sea (render order): the sea shows in the windows of a car that stands before it, for a
 * single visual and in the batch; a car in shallow water shows below the surface; road markings show under a
 * car. Every check compares two pictures that differ in one thing. Pictures: sea-*.png.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const STAGE = { 'src/fx/index.js': `
  import { BoxGeometry, Mesh, PlaneGeometry } from 'three';
  import * as V from '../vehicles/visual/index.js';
  export default (ctx) => {
    let lens = null;
    const S = {
      id: 'fx', visual: null, batch: null,
      init() { S.batch = V.createVehicleBatch(ctx); ctx.scene.add(S.batch.object3D); },
      look(l) { lens = l; ctx.game.setCameraOwner('fx'); },
      put(type, o) {
        S.clear();
        S.visual = V.createVehicleVisual(ctx, type, { color: 0xe9e9e4, seed: 1, dirt: 0, distance: 5 });
        S.visual.object3D.position.set(o.x, o.y, o.z);
        S.visual.object3D.rotation.y = -o.heading;
        ctx.scene.add(S.visual.object3D);
      },
      clear() { if (S.visual) { ctx.scene.remove(S.visual.object3D); S.visual.dispose(); S.visual = null; } },
      marking(o) {
        const m = ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ color: 0xffffff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        S.line = new Mesh(new PlaneGeometry(0.4, 9).rotateX(-Math.PI / 2), m);
        S.line.position.set(o.x, o.y + 0.003, o.z);
        S.line.renderOrder = ctx.gfx.layers.DECAL;
        const floor = new Mesh(new BoxGeometry(30, 1, 30), ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ color: 0x444444 })));
        floor.position.set(o.x, o.y - 0.5, o.z);
        floor.receiveShadow = true;
        ctx.scene.add(S.line, floor);
      },
      update() { if (lens) { ctx.camera.position.set(...lens.from); ctx.camera.fov = lens.fov; ctx.camera.lookAt(...lens.to); } S.visual?.lod(5); },
      preRender() { S.batch.update(); },
      dispose() { S.clear(); S.batch.dispose(); V.disposeVehicleVisuals(ctx); },
    };
    return S;
  };` };

for (const quality of ['medium', 'high']) {
  await run({ task: 'vehiclevisual.sea', sys: 'physics,terrain,environment,ocean,fx', world: 'fixture', quality, time: 13, viewport: { width: 960, height: 540 }, files: STAGE }, async ({ game, shot }) => {
    await game.view({ x: -120, y: 2.6, z: 228, yaw: 2.75, pitch: -0.1 });
    await game.settle();
    /** Draw twice, before and after `change`; share of the pixels in a box [x0, y0, x1, y1] that differ by more than `by`. */
    const differs = (change, box, by = 24) => game.eval(([code, [x0, y0, x1, y1], limit]) => {
      const { ctx } = window.__game;
      const c = ctx.renderer.domElement;
      const grab = () => {
        window.__game.render();
        const d = document.createElement('canvas');
        d.width = c.width; d.height = c.height;
        const g = d.getContext('2d', { willReadFrequently: true });
        g.drawImage(c, 0, 0);
        return g.getImageData(x0 * d.width, y0 * d.height, (x1 - x0) * d.width, (y1 - y0) * d.height).data;
      };
      const [on, off] = new Function('ctx', 'S', 'sea', 'return [' + code + ']')(ctx, ctx.systems.fx, ctx.scene.getObjectByName('ocean.sea'));
      off(); const a = grab();
      on(); const b = grab();
      let n = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > limit) n++;
      return n / (a.length / 4);
    }, [change, box, by]);
    const SEA = '() => { sea.visible = true; }, () => { sea.visible = false; }';

    // A minibus broadside before the sea; its windows are at the height of the water's edge.
    const at = await game.eval(() => {
      const { ctx } = window.__game; const S = ctx.systems.fx;
      const f = [Math.sin(2.75), -Math.cos(2.75)];
      const p = { x: -120 + f[0] * 32, z: 228 + f[1] * 32, heading: 2.75 + Math.PI / 2 };
      p.y = Math.max(ctx.world.heightAt(p.x, p.z), 0);
      S.look({ from: [p.x - f[0] * 8, p.y + 1.7, p.z - f[1] * 8], to: [p.x + f[0] * 3, p.y + 1.6, p.z + f[1] * 3], fov: 45 });
      S.put('minibus_a', p);
      return p;
    });
    await game.step(2);
    const windows = [0.3, 0.5, 0.65, 0.54];
    const single = await differs(SEA, windows);
    await shot('sea-window-' + quality);
    await game.eval((p) => { const S = window.__game.ctx.systems.fx; S.clear(); S.batch.add({ type: 'minibus_a', color: 0xe9e9e4, seed: 1, dirt: 0, ...p }); }, at);
    await game.step(1);
    const batched = await differs(SEA, windows);
    await shot('sea-batch-' + quality);

    // A hatchback standing in 0.35 m of water, seen from above the shore.
    await game.eval((p) => {
      const { ctx } = window.__game; const S = ctx.systems.fx;
      S.batch.remove([...S.batch._items.keys()][0]);
      const f = [Math.sin(2.75), -Math.cos(2.75)];
      let d = 0;
      while (ctx.world.heightAt(p.x + f[0] * d, p.z + f[1] * d) > -0.35) d += 0.5;
      const q = { x: p.x + f[0] * d, z: p.z + f[1] * d, y: -0.35, heading: p.heading };
      S.put('hatch_a', q);
      S.look({ from: [q.x - f[0] * 5, 3, q.z - f[1] * 5], to: [q.x, 0, q.z], fov: 45 });
    }, at);
    await game.step(2);
    await game.render();
    await shot('sea-wading-' + quality);
    // The body is drawn before the water: what of it is below the surface shines through, and vanishes when it is drawn after. Its paint
    // is replaced by a glowing white for both pictures, so that the answer does not hang on how clear the water of the day is.
    const below = await game.eval(async () => {
      const { MeshBasicMaterial, DoubleSide } = await import('three');
      const S = window.__game.ctx.systems.fx; const [body] = S.visual.object3D.children;
      S.body = body; S.own = [body.material, body.renderOrder, S.visual._glass.visible];
      body.material = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide, toneMapped: false, fog: false }); body.material.color.setScalar(40);
      S.visual._glass.visible = false;
    }).then(() => differs('() => { S.body.renderOrder = S.own[1]; S.body.material.transparent = false; }, () => { S.body.renderOrder = ctx.gfx.layers.TRANSPARENT; S.body.material.transparent = true; }', [0.2, 0.5, 0.8, 0.72], 12));
    await game.eval(() => { const S = window.__game.ctx.systems.fx; S.body.material.dispose(); [S.body.material, S.body.renderOrder, S.visual._glass.visible] = S.own; });

    // A road marking reaches under the car and its contact shadow.
    await game.eval((p) => {
      const S = window.__game.ctx.systems.fx;
      const q = { ...p, y: p.y + 20 };
      S.put('hatch_a', q);
      S.marking(q);
      S.look({ from: [q.x + 1, q.y + 1, q.z - 9], to: [q.x, q.y + 0.2, q.z], fov: 25 });
    }, at);
    await game.step(1);
    await game.render();
    await shot('sea-marking-' + quality);
    const marking = await differs('() => { S.line.visible = true; }, () => { S.line.visible = false; }', [0.42, 0.58, 0.58, 0.64], 12);
    console.log(`${quality}: sea in the windows ${single.toFixed(2)}, batched ${batched.toFixed(2)}; car below the surface ${below.toFixed(4)}; marking under the car ${marking.toFixed(2)}`);
    assert.ok(single > 0.5, `the sea shows in ${single} of the window area`);
    assert.ok(batched > 0.5, `the sea shows in ${batched} of the window area of a batched vehicle`);
    assert.ok(below > 0.004, `the car below the surface shows in ${below} of the picture`);
    assert.ok(marking > 0.25, `the marking shows in ${marking} of the ground under the car`);
  });
}
