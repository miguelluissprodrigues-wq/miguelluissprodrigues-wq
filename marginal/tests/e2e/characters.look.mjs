/**
 * Pictures for the eye, and what can be checked without one: 24 seeded people and the cast, every clip at its
 * middle, the walk, run and sprint cycles in 12 steps, people on seats; the cast and twelve passers-by from 2.5 and 8 m, front and back;
 * every kind of officer; the player close by; wounds and lost limbs. Output: tests/out/characters/.
 * Part names as arguments: `sheets people harm seat`.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const only = process.argv.slice(2); const part = (name) => !only.length || only.includes(name);
const TWELVE = Array.from({ length: 12 }, (_, i) => i / 12);
const base = { sys: 'physics,debugworld,characters', at: '-160,-250', time: 11, viewport: { width: 1280, height: 720 } };

if (part('sheets')) await run({ ...base, task: 'characters.look', quality: 'high' }, async ({ game, shot }) => {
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
  assert.equal(clips.length, 31);
  for (let i = 0; i < 4; i++) {
    await game.cmd('characters.sheet', { ...here, clips: clips.slice(i * 10, i * 10 + 10), perRow: 10, gap: 0.98, turn: -0.6 });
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

if (part('people')) await run({ ...base, task: 'characters.people', quality: 'high' }, async ({ game, shot }) => {
  await game.settle();
  const y = await game.eval(() => window.__game.ctx.systems.physics.groundAt(-160, -250)); const here = { x: -160, z: -250, heading: Math.PI };
  /** Rows of people seen from `back` metres, once from the front and once from behind. */
  const row = async (name, who, { back = 2.5, gap = 0.68, seed = 0, both = true, count = who.length } = {}) => {
    for (const turn of both ? [0, Math.PI] : [0]) {
      await game.cmd('characters.lineup', { ...here, who, n: count, perRow: count, gap, seed, turn });
      const wide = count * gap / 2 / Math.tan(0.47) / 1.78; const d = Math.max(back, wide + 0.3);
      await game.view({ x: here.x, y: y + 1.25, z: here.z + d, yaw: 0, pitch: -0.13 }); await game.settle(); await game.step(20); await game.render(); await shot(`${name}-${turn ? 'back' : 'front'}`);
      const c = await game.cmd('characters.count'); if (back < 20) assert.ok(c.near >= Math.min(count, 5), JSON.stringify(c)); else assert.ok(c.mid >= count - 1, JSON.stringify(c)); await game.cmd('characters.clear');
    }
  };
  const cast = ['tico', 'mestreZe', 'tiaGraca', 'bia', 'nigel', 'iris', 'quintela', 'caixao', 'rocha', 'donaAmelia'];
  await row('cast-a', cast.slice(0, 5)); await row('cast-b', cast.slice(5)); await row('cast-8m', cast, { back: 8, both: false });
  const passers = ['casual', 'tourist', 'business', 'worker', 'oldLady', 'casual', 'evening', 'waiter', 'jogger', 'casual', 'fisherman', 'oldMan'];
  await row('passers-a', passers.slice(0, 6), { seed: 40 }); await row('passers-b', passers.slice(6), { seed: 46 }); await row('passers-8m', passers, { back: 8, seed: 40, both: false });
  await row('officers', ['policePatrol', 'policeTraffic', 'policeFoot', 'policeDetective', 'policeIntervention', 'policeMaritime'], { seed: 4 });
  await row('officers-25m', ['policePatrol', 'policeTraffic', 'policeFoot', 'policeDetective', 'policeIntervention', 'policeMaritime', 'guard'], { back: 30, seed: 4, gap: 1.2, both: false });
  // The player as the camera on foot sees him, and his face
  await game.cmd('characters.lineup', { ...here, who: ['tico'], n: 1, turn: Math.PI });
  await game.view({ x: here.x + 0.5, y: y + 1.75, z: here.z + 3.1, yaw: -0.06, pitch: -0.14 }); await game.settle(); await game.step(20); await game.render(); await shot('hero-back');
  await game.cmd('characters.move', 1.4); await game.step(40); await game.render(); await shot('hero-walk'); await game.cmd('characters.clear');
  await game.cmd('characters.lineup', { ...here, who: ['tico'], n: 1, turn: 0.35 }); await game.view({ x: here.x, y: y + 1.62, z: here.z + 1.1, yaw: 0, pitch: -0.03 }); await game.step(20); await game.render(); await shot('hero-face'); await game.cmd('characters.clear');
});

if (part('harm')) await run({ ...base, sys: 'physics,debugworld,environment,post,characters', time: 12, task: 'characters.harm', quality: 'high' }, async ({ game, page, shot }) => {
  await game.settle();
  const y = await game.eval(() => window.__game.ctx.systems.physics.groundAt(-160, -250));
  await game.view({ x: -160, y: y + 1.35, z: -245.6, yaw: 0, pitch: -0.12 }); await game.step(2);
  await game.eval(async () => {
    window.__bones = (await import('/src/characters/skeleton.js')).B;
    const G = window.__game; const C = G.ctx.systems.characters; const all = window.__harm = []; const g = G.ctx.systems.physics.groundAt(-160, -250);
    const make = (i, preset, seed = 3) => { const c = C.create({ seed, preset }); c.object3D.position.set(-162.5 + i, g, -250); c.object3D.rotation.y = Math.PI; all.push(c); return c; };
    const people = [make(0, 'guard'), make(1, 'casual'), make(2, 'worker'), make(3, 'business'), make(4, 'casual', 9), make(5, 'policePatrol')]; G.step(20);
    const at = (c, x, h) => { const p = c.object3D.position; return { x: p.x - x, y: p.y + h, z: p.z + 0.25 }; };
    people[0].hurt({ ...at(people[0], 0.05, 1.28), amount: 40, zone: 'torso' }); people[0].hurt({ ...at(people[0], -0.1, 1.05), amount: 20, zone: 'torso' });
    people[1].hurt({ ...at(people[1], 0.25, 1.15), amount: 40, zone: 'arm' }); people[2].hurt({ ...at(people[2], 0.1, 0.6), amount: 40, zone: 'leg' });
    people[3].hurt({ ...at(people[3], 0.02, 1.66), amount: 60, zone: 'head' });
    for (const [c, limb, x] of [[people[4], 'foreR', 0.5], [people[5], 'shinL', -0.4]]) { const o = c.sever(limb); o.object3D.position.y = g + 0.09; o.object3D.position.z += 0.8; o.object3D.position.x += x * 0.3; o.object3D.rotateX(1.4); }
    people[5].play('buckle', { fade: 0, time: 0.6, speed: 0 });
    window.__harm.pieces = C.root.children.filter((o) => o.name === 'characters.piece').length;
  });
  await game.step(40); await game.render(); await shot('harm-front');
  // The cuts are closed and bloody under the whole chain of light and post: nothing near them is burnt out, and there is red.
  const cuts = await game.eval(() => {
    const { ctx } = window.__game; const C = ctx.systems.characters; const V = window.__harm[0].object3D.position.constructor; const list = [];
    const add = (v) => { v.project(ctx.camera); list.push([(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]); };
    for (const o of C.root.children) if (o.name === 'characters.piece') add(o.position.clone());
    for (const [i, bone] of [[4, 'foreR'], [5, 'shinL']]) { const c = window.__harm[i]; const a = c.anim; const b = window.__bones[bone]; add(c.object3D.localToWorld(new V(a.P[b * 3], a.P[b * 3 + 1], a.P[b * 3 + 2]))); }
    return list;
  });
  const png = (await page.screenshot()).toString('base64');
  const seen = await page.evaluate(async ([data, at]) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob()); const c = new OffscreenCanvas(image.width, image.height).getContext('2d'); c.drawImage(image, 0, 0);
    return at.map(([x, y]) => { const d = c.getImageData(Math.round(x) - 9, Math.round(y) - 9, 19, 19).data; let burnt = 0; let red = 0; for (let i = 0; i < d.length; i += 4) { if (Math.min(d[i], d[i + 1], d[i + 2]) > 235) burnt++; if (d[i] > 40 && d[i] > 1.7 * d[i + 1] && d[i] > 1.7 * d[i + 2]) red++; } return { burnt, red }; });
  }, [png, cuts]);
  assert.equal(seen.length, 4); for (const s of seen) assert.ok(s.burnt === 0 && s.red > 2, 'a cut is white, or not bloody: ' + JSON.stringify(seen));
  assert.equal(await game.eval(() => window.__harm.pieces), 2);
  await game.cmd('characters.clip', 'collapse', {}); await game.step(80); await game.render(); await shot('harm-down');
  await game.eval(() => { for (const c of window.__harm) c.heal(); }); await game.step(2); await game.render();
  await game.eval(() => { for (const c of window.__harm) c.dispose(); });
});

// Seat stand-ins with the wheel of a car, a low and a high one, seen from the side.
if (part('seat')) await run({ ...base, task: 'characters.seat', quality: 'medium' }, async ({ game, shot }) => {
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
