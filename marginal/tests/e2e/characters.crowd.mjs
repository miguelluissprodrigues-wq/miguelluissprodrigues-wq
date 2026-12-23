/** 80 walking people at three distances: levels, draw calls, triangles and time on High and Low; life cycle. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const base = { task: 'characters.crowd', sys: 'physics,debugworld,characters', at: '-160,-250', time: 17, viewport: { width: 1280, height: 720 } };
/** What the characters add to a frame: the difference between two pictures of the same view. */
async function cost(game, view) {
  await game.view(view); await game.settle(); await game.step(4); await game.render();
  const empty = await game.stats();
  await game.cmd('characters.crowd', { n: 80, x: view.x, z: view.z, radii: [9, 32, 95], from: -Math.PI / 2 - 0.45, arc: 0.9 });
  await game.step(60); await game.render();
  const full = await game.stats(); const count = await game.cmd('characters.count');
  const d = (a, k) => full[a][k] - empty[a][k];
  // Time of the hooks alone, over frames without drawing
  const ms = await game.eval(() => { const s = window.__game.ctx.systems.characters; const t = []; for (let i = 0; i < 180; i++) { const a = performance.now(); s.update(1 / 60); s.preRender(0); t.push(performance.now() - a); } t.sort((a, b) => a - b); return { mean: t.reduce((a, b) => a + b) / t.length, median: t[90] }; });
  return { calls: { main: d('calls', 'main'), shadow: d('calls', 'shadow') }, triangles: { main: d('triangles', 'main'), shadow: d('triangles', 'shadow') }, gpuMB: full.gpuMB - empty.gpuMB, statsMs: full.ms.characters, ms, count };
}
const view = async (game) => game.eval(() => ({ x: -160, y: window.__game.ctx.systems.physics.groundAt(-160, -250) + 1.9, z: -250, yaw: 0, pitch: -0.05 }));

await run({ ...base, quality: 'high' }, async ({ game, shot }) => {
  const v = await view(game); const c = await cost(game, v);
  console.log('high', JSON.stringify(c)); await shot('crowd-high');
  assert.ok(c.count.near + c.count.mid + c.count.far >= 70, 'nearly all in view');
  assert.ok(c.count.near >= 10 && c.count.mid >= 10 && c.count.far >= 10, 'all three levels are in use');
  assert.ok(c.calls.main <= 60, 'draw calls: ' + c.calls.main); assert.ok(c.calls.shadow <= 40 && c.triangles.shadow <= 160000, JSON.stringify(c));
  await game.cmd('characters.lod', true); await game.step(1); await game.render(); await shot('crowd-lod'); await game.cmd('characters.lod', false);
  await game.cmd('characters.skeleton', true); await game.step(1); await game.render(); await game.cmd('characters.skeleton', false);
  // Beyond the fade distance nobody is drawn
  await game.view({ ...v, z: v.z + 420, y: v.y + 60 }); await game.step(2);
  const far = await game.cmd('characters.count'); assert.equal(far.near + far.mid + far.far, 0);
  await game.view(v); await game.step(2);

  const life = await game.eval(async () => {
    const { ctx, step } = window.__game; const C = ctx.systems.characters; const out = {};
    ctx.systems.characters.list.slice().forEach((c) => c.dispose()); step(2);
    const { Object3D, Vector3 } = await import('three');
    const c = C.create({ seed: 1, preset: 'police' }); const p = ctx.camera.position; c.object3D.position.set(p.x, p.y - 1.8, p.z - 4); step(3);
    out.lod = c.lod;
    const cap = new Object3D(); c.attach(cap, 'head'); step(1); ctx.scene.updateMatrixWorld(true); out.head = cap.getWorldPosition(new Vector3()).y - c.object3D.position.y;
    try { c.attach(cap, 'tail'); } catch { out.threw = true; }
    c.lookAt(new Vector3(p.x + 5, p.y, p.z - 4)); step(60); out.yaw = c.anim.look.yaw; c.lookAt(null);
    const log = []; c.play('wave').then((r) => log.push(r)); step(130); await null; out.wave = log[0];
    c.play('talk').then((r) => log.push(r)); step(5); c.play('hit'); await null; await null; out.talk = log[1];
    c.play('knockdown', { dir: { x: 1, z: 0 }, ground: { x: 0.1, y: 0.99, z: 0 } }); let faded = false; step(90); c.fadeOut(0.5).then(() => { faded = true; }); step(40); await null; out.faded = faded; step(1); out.gone = c.lod;
    out.scale = c.object3D.scale.x; const before = C.list.length; c.dispose(); c.dispose(); out.left = before - C.list.length; out.after = await c.play('idle');
    for (let i = 0; i < 300; i++) C.create({ seed: i, preset: 'casual' }).object3D.position.set(p.x + (i % 20) - 10, p.y - 1.8, p.z - 8 - i * 0.2);
    step(3); out.many = C.count().total; C.list.slice().forEach((q) => q.dispose()); step(1); out.none = C.count().total;
    return out;
  });
  assert.deepEqual({ ...life, head: 0, yaw: 0 }, { lod: 1, head: 0, threw: true, yaw: 0, wave: true, talk: false, faded: true, gone: 0, scale: 1, left: 1, after: false, many: 300, none: 0 });
  assert.ok(life.head > 1.3 && life.head < 1.75, 'head at ' + life.head); assert.ok(life.yaw < -0.5, 'looks to the right: ' + life.yaw);
  await game.render();
  await game.setQuality('ultra'); await game.setQuality('medium'); await game.cmd('characters.cast', { x: v.x, z: v.z - 5, heading: Math.PI }); await game.step(12); await game.render(); await shot('cast-medium');
});

await run({ ...base, quality: 'low' }, async ({ game, shot }) => {
  const c = await cost(game, await view(game));
  console.log('low', JSON.stringify(c)); await shot('crowd-low');
  assert.ok(c.triangles.main <= 20000, 'triangles: ' + c.triangles.main); assert.equal(c.triangles.shadow, 0); assert.ok(c.calls.main <= 8);
  // Across the Low boundary core makes the system anew.
  await game.cmd('characters.clear'); await game.setQuality('high'); await game.cmd('characters.cast', { x: -160, z: -255, heading: Math.PI }); await game.step(12); await game.render();
  assert.equal((await game.cmd('characters.count')).total, 10);
});
