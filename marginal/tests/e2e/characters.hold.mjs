/**
 * Pictures of people with firearms: standing, walking, running, aiming, crouched, loading, out of a window; from the side at two metres and from behind as the player's
 * camera sees them. Checks that the hands are where the weapon is. Parts as arguments: `carry aim load crouch seat close`. Output: tests/out/characters/hold-*.png.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const only = process.argv.slice(2); const part = (n) => !only.length || only.includes(n);

await run({ sys: 'physics,debugworld,characters', at: '-160,-250', time: 11, viewport: { width: 1280, height: 560 }, task: 'characters.hold', quality: 'high' }, async ({ game, shot }) => {
  await game.settle();
  await game.eval(async () => {
    const { Mesh, MeshStandardMaterial, Group, Vector3 } = await import('three');
    const M = await import('/src/gameplay/combat/models.js'); const { CARRIED } = await import('/src/characters/hold.js');
    const G = window.__game; const C = G.ctx.systems.characters; const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }); const y = G.ctx.systems.physics.groundAt(-160, -250); let list = [];
    window.H = {
      y,
      clear() { for (const o of list) o.who.dispose(); list = []; },
      /** People in a row, 1.15 m apart, all turned by `turn` from facing the camera. */
      row(items, turn, gap = 1.15) {
        H.clear();
        list = items.map((it, i) => {
          const who = C.create({ preset: it.preset ?? 'tico', seed: 4 }); const x = -160 + (i - (items.length - 1) / 2) * gap; who.object3D.position.set(x, G.ctx.systems.physics.groundAt(x, -250) + (it.seat ? 0.55 : 0), -250); who.object3D.rotation.y = Math.PI + turn;
          const grip = M.gripOf(it.id, Boolean(it.seat)); const gun = new Group(); gun.add(new Mesh(M.weaponGeometry(it.id, { mag: it.load === undefined || !(it.load > 0.2 && it.load < 0.74), stock: !it.seat }), mat)); gun.quaternion.fromArray(C.grip[grip.long ? 'long' : 'short']);
          who.attach(gun, it.side === 'L' ? 'handL' : 'handR'); who.setHold(grip);
          if (it.load !== undefined) { const c = CARRIED[grip.load]; if ((it.load > c[0] && it.load < c[1]) || (it.load > c[2] && it.load < c[3])) { const r = new Mesh(M.roundGeometry(it.id), mat); r.quaternion.fromArray(C.grip.rounds); who.attach(r, 'handL'); } }
          if (it.seat) who.play('drive', { fade: 0 }); if (it.aim) who.play('aim', { layer: 'upper', fade: 0 }); if (it.crouch) who.setCrouch(1); who.setLocomotion(it.speed ?? 0);
          return { who, gun, grip, it };
        });
        for (let i = 0; i < 90; i++) {
          for (const { who, it } of list) { const e = who.object3D.matrixWorld.elements; const [dx, dy, dz] = it.dir ?? [0, 0, -1]; who.aimAt(it.aim || it.seat ? 1 : 0, e[0] * dx + e[8] * dz, dy, e[2] * dx + e[10] * dz, 0, it.side ?? 'R', it.pane ?? 0); who.loadAt(it.load ?? -1); }
          C.update(1 / 60);
        }
        const v = new Vector3(); const o = new Vector3();
        return list.map(({ who, gun, grip, it }) => {
          who.object3D.updateWorldMatrix(true, true); const a = who.attach(new Group(), 'handL'); a.updateWorldMatrix(true, false); a.getWorldPosition(o); v.set(...grip.fore).applyMatrix4(gun.matrixWorld);
          const b = new Vector3(0, 0, -1).transformDirection(gun.matrixWorld); const e = who.object3D.matrixWorld.elements; const [dx, dy, dz] = it.dir ?? [0, 0, -1]; const l = Math.hypot(dx, dy, dz);
          return { id: it.id, left: o.distanceTo(v), off: Math.acos(Math.min(1, (b.x * (e[0] * dx + e[8] * dz) + b.y * dy + b.z * (e[2] * dx + e[10] * dz)) / l)) };
        });
      },
    };
  });
  const look = async (name, d = 4.4, up = 1.15, pitch = -0.04, x = -160) => { const y = await game.eval(() => H.y); await game.view({ x, y: y + up, z: -250 + d, yaw: 0, pitch }); await game.step(2); await game.render(); await shot(name); };
  const row = (items, turn, gap) => game.eval(([a, b, c]) => H.row(a, b, c), [items, turn, gap]);
  const LONG = ['smg', 'shotgun', 'rifle'];
  if (part('carry')) {
    for (const [name, turn] of [['side', 1.3], ['front', 0.5], ['back', Math.PI - 0.25]]) {
      const got = await row([...LONG.map((id) => ({ id })), { id: 'rifle', speed: 1.4 }, { id: 'shotgun', speed: 1.4 }, { id: 'rifle', speed: 3.6 }, { id: 'shotgun', speed: 6 }], turn);
      for (const g of got) assert.ok(g.left < 0.035, JSON.stringify(got)); await look('hold-carry-' + name);
    }
  }
  if (part('aim')) {
    for (const [name, turn] of [['side', 1.35], ['front', 0.45], ['back', Math.PI - 0.25]]) {
      const got = await row([...['pistol', 'revolver', ...LONG].map((id) => ({ id, aim: true })), { id: 'rifle', aim: true, speed: 1.4 }, { id: 'shotgun', aim: true, dir: [0, 0.4, -1] }], turn);
      await look('hold-aim-' + name); for (const g of got) assert.ok(g.left < 0.035 && g.off < 0.03, JSON.stringify(got));
    }
  }
  if (part('load')) for (const id of ['pistol', 'revolver', 'smg', 'shotgun', 'rifle']) { await row([0.06, 0.18, 0.36, 0.5, 0.68, 0.78, 0.9].map((load) => ({ id, load })), 0.75); await look('hold-load-' + id); }
  if (part('crouch')) for (const [name, turn] of [['side', 1.35], ['back', Math.PI - 0.25]]) { await row([{ id: 'pistol' }, { id: 'pistol', speed: 1.1 }, { id: 'pistol', aim: true }, { id: 'rifle' }, { id: 'rifle', speed: 1.1 }, { id: 'rifle', aim: true }, { id: 'shotgun', load: 0.6 }].map((o) => ({ ...o, crouch: true })), turn); await look('hold-crouch-' + name); }
  if (part('seat')) for (const [name, turn] of [['front', 0.4], ['left', -1.2]]) { const got = await row([{ side: 'L', dir: [-1, 0, -0.1], pane: 0.46 }, { side: 'L', dir: [-0.5, 0, -1], pane: 0.46 }, { side: 'L', dir: [0, 0, -1], pane: 0.46 }, { side: 'R', dir: [1, 0, -0.3] }, { side: 'R', dir: [1, 0, -1], id: 'smg' }, { side: 'R', load: 0.5 }].map((o) => ({ id: 'pistol', seat: true, ...o })), turn, 1.4); await look('hold-seat-' + name); void got; }
  if (part('close')) {                                         // two metres
    const three = async (name, items, turn) => { await row(items, turn, 0.95); await look('hold-close-' + name, 2.3, 1.3, -0.08); };
    for (const [name, turn] of [['left', -0.9], ['right', 0.9]]) {
      await three('carry-' + name, LONG.map((id) => ({ id })), turn); await three('aim-' + name, [{ id: 'pistol', aim: true }, { id: 'shotgun', aim: true }, { id: 'rifle', aim: true }], turn);
    }
    await three('load', [{ id: 'rifle', load: 0.36 }, { id: 'rifle', load: 0.7 }, { id: 'shotgun', load: 0.78 }], -0.5); await three('load-short', [{ id: 'pistol', load: 0.7 }, { id: 'revolver', load: 0.24 }, { id: 'revolver', load: 0.64 }], -0.5);
  }
  await game.eval(() => H.clear());
});
console.log('characters.hold: done');
