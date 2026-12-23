/**
 * Pictures for the eye, and what can be checked without one: 24 seeded people and the cast, every clip at its
 * middle, the walk, run and sprint cycles in 12 steps, people on seats. Output: tests/out/characters/.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const TWELVE = Array.from({ length: 12 }, (_, i) => i / 12);
const base = { sys: 'physics,debugworld,characters', at: '-160,-250', time: 11, viewport: { width: 1280, height: 720 } };

await run({ ...base, task: 'characters.look', quality: 'high' }, async ({ game, shot }) => {
  await game.settle();
  const spot = await game.eval(() => { const { ctx } = window.__game; const x = -160; const z = -250; return { x, z, y: ctx.systems.physics.groundAt(x, z) }; });
  const picture = async (name, dy, back, pitch = 0) => {
    await game.view({ x: spot.x, y: spot.y + dy, z: spot.z + back, yaw: 0, pitch });
    await game.settle(); await game.step(14); await game.render(); await shot(name);
  };
  const here = { x: spot.x, z: spot.z, heading: Math.PI };

  assert.equal(await game.cmd('characters.lineup', { ...here, who: 'street', n: 24, perRow: 12, gap: 0.82, depth: -1.5, seed: 100 }), 24);
  await picture('people', 1.9, 5.6, -0.16);
  const c = await game.cmd('characters.count');
  assert.equal(c.total, 24); assert.ok(c.near > 12, 'near people are skinned meshes: ' + JSON.stringify(c));
  await game.cmd('characters.clear');
  assert.equal((await game.cmd('characters.count')).total, 0);

  assert.equal(await game.cmd('characters.cast', { ...here, gap: 0.86 }), 10);
  await picture('cast', 1.15, 4.4, -0.03);
  await game.cmd('characters.clear');

  const clips = await game.eval(() => [...window.__game.ctx.systems.characters.clips]);
  assert.equal(clips.length, 27);
  for (let i = 0; i < 3; i++) {
    await game.cmd('characters.sheet', { ...here, clips: clips.slice(i * 9, i * 9 + 9), gap: 1.05, turn: -0.6 });
    await picture('clips-' + (i + 1), 1.0, 5.4);
    await game.cmd('characters.clear');
  }
  // Three rows of strips in one picture
  for (const [i, name] of ['walk', 'run', 'sprint'].entries()) {
    await game.cmd('characters.sheet', { ...here, z: spot.z - i * 2.6, clips: TWELVE.map(() => name), at: TWELVE, perRow: 12, gap: 1.02, turn: Math.PI / 2, preset: ['casual', 'jogger', 'tico'][i], seed: 4 });
  }
  await picture('cycles', 3.6, 5.6, -0.42);
  await game.cmd('characters.clear');
});

// Seat stand-ins with the wheel of a car, a low and a high one, seen from the side.
await run({ ...base, task: 'characters.seat', quality: 'medium' }, async ({ game, shot }) => {
  await game.settle();
  const out = await game.eval(async () => {
    const { BoxGeometry, Mesh, MeshStandardMaterial, TorusGeometry, Vector3 } = await import('three');
    const { ctx } = window.__game; const C = ctx.systems.characters; const x0 = -160; const z0 = -250; const res = [];
    const mat = new MeshStandardMaterial({ color: 0x3a3b3e }); window.__made = [mat];
    const add = (parent, g, x, y, z, rx = 0) => { const m = new Mesh(g, mat); m.position.set(x, y, z); m.rotation.x = rx; parent.add(m); window.__made.push(g); return m; };
    for (const [i, preset] of ['donaAmelia', 'tico', 'caixao'].entries()) {
      const x = x0; const z = z0 + (i - 1) * 2.1; const y = ctx.systems.physics.groundAt(x, z);
      const c = C.create({ preset }); c.object3D.position.set(x, y + 0.53, z); c.object3D.rotation.y = 0;
      c.play('drive', { fade: 0 });
      add(c.object3D, new BoxGeometry(0.48, 0.14, 0.5), 0, -0.17, -0.14); add(c.object3D, new BoxGeometry(0.48, 0.62, 0.1), 0, 0.2, 0.25, 0.24);
      add(c.object3D, new BoxGeometry(0.7, 0.02, 1.3), 0, -0.35, -0.45); add(c.object3D, new TorusGeometry(0.18, 0.014, 6, 24), 0, 0.4, -0.42, -0.42);
      res.push(c);
    }
    window.__game.step(30);
    return res.map((c) => { const a = c.attach(new Mesh(), 'handR'); const v = a.position; return { hand: Math.hypot(v.x, v.y - 0.4, v.z + 0.42), up: new Vector3(0, 1, 0).applyQuaternion(a.quaternion).toArray() }; });
  });
  for (const o of out) assert.ok(Math.abs(o.hand - 0.18) < 0.1, 'hand near the rim: ' + JSON.stringify(o));
  const y = await game.eval(() => window.__game.ctx.systems.physics.groundAt(-160, -250));
  await game.view({ x: -156.9, y: y + 1.15, z: -250.2, yaw: -Math.PI / 2, pitch: -0.15 });
  await game.settle(); await game.step(2); await game.render(); await shot('seat');
  await game.eval(() => { for (const c of [...window.__game.ctx.systems.characters.list]) c.dispose(); for (const m of window.__made) m.dispose(); });
});
