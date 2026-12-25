/**
 * What he holds, in the game itself: a rifle carried, run with, raised and loaded; a pistol out of the window of a car, on Low too; the crouch; a fighter who bends down
 * behind his cover; a weapon whose hand comes off. Checks where hands and barrel are, and takes pictures from the player's camera and from two metres.
 * COMBAT_HANDS=foot,car,cars,first,fall; COMBAT_TIER=high|low. Pictures: tests/out/combat/hands-*.png.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { run } from './lib/browser.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.COMBAT_HANDS?.split(','); const part = (n) => !only || only.includes(n); const quality = process.env.COMBAT_TIER ?? 'high'; const tag = quality === 'high' ? '' : quality + '-';

await run({ task: 'combat.hands', page: 'index', world: 'data', quality, manifest: MANIFEST, params: { roam: '1' }, viewport: { width: 640, height: 480 } }, async ({ page, game, shot }) => {
  await page.click('#card-menu li:first-child button'); await page.waitForSelector('#card', { state: 'hidden' }); await game.step(10); await game.settle(); await game.setTime(16);
  await game.eval(async () => {
    const g = window.__game; const { ctx } = g; const S = ctx.systems; const h = 1.55; const X = 1660; const Z = -394; const { Vector3 } = await import('three'); const M = await import(new URL('src/gameplay/combat/models.js', document.baseURI).href);
    S.police.suspend('look'); await g.teleport(X, Z, h); await g.settle(); g.cmd['traffic.force'](0); S.traffic.clearArea(X, Z, 300); g.cmd['player.place'](X, Z, h); g.cmd['player.look'](h, -0.06); g.step(20);
    const T = window.T = { h, X, Z };
    T.at = (f, r) => { const p = S.player.position; return { x: p.x + Math.sin(h) * f + Math.cos(h) * r, z: p.z - Math.cos(h) * f + Math.sin(h) * r }; };
    /** A camera `f` m ahead of him, `r` to the right, that looks at a point `up` m high. */
    T.cam = (f, r, y, up = 1.25, af = 0.3, ar = 0) => { const c = T.at(f, r); const q = T.at(af, ar); const p = S.player.position; const dx = q.x - c.x; const dz = q.z - c.z; g.view({ x: c.x, y: p.y + y, z: c.z, yaw: Math.atan2(dx, -dz), pitch: Math.atan2(up - y, Math.hypot(dx, dz)) }); };
    /** The model in the hand: which way it points, how far the left palm is from the fore-end. */
    T.hold = (who, id) => {
      let gun = null; let round = null; who.object3D.traverse((o) => { if (o.userData?.id === id) gun = o; }); who.object3D.updateWorldMatrix(true, true); if (!gun) return null;
      const left = who.anchors.handL ?? who.attach(new gun.parent.constructor(), 'handL'); left.updateWorldMatrix(true, false); const v = new Vector3(...M.gripOf(id).fore).applyMatrix4(gun.matrixWorld); const l = new Vector3().setFromMatrixPosition(left.matrixWorld);
      const d = new Vector3(0, 0, -1).transformDirection(gun.matrixWorld); for (const o of left.children) if (o.isMesh && o.visible) round = true; let up = gun; let seen = true; while (up) { if (!up.visible) seen = false; up = up.parent; }
      return { left: v.distanceTo(l), d: d.toArray(), y: v.y - S.player.position.y, round: Boolean(round), seen, hand: gun.parent.parent.name, triangles: gun.geometry.index.count / 3, place: new Vector3().setFromMatrixPosition(gun.matrixWorld).toArray() };
    };
    T.arm = (id, n = 60) => { S.combat.disarm(S.player, { all: true }); S.combat.give(S.player, id, n); S.combat.select(S.player, id); g.step(30); };
  });
  const picture = async (name, cam) => { if (cam) await game.eval((c) => T.cam(...c), cam); else await game.eval(() => window.__game.view(null)); await game.step(1); await game.render(); await shot(`${tag}hands-${name}`); if (cam) await game.eval(() => window.__game.view(null)); };
  const hold = (id) => game.eval((w) => T.hold(window.__game.ctx.systems.player.character, w), id);

  if (part('foot')) {
    await game.eval(() => T.arm('rifle')); console.log(JSON.stringify(await game.eval(() => { const g = window.__game; const p = g.ctx.systems.player; const c = p.character; return { owner: g.ctx.game.cameraOwner, vis: c.object3D.visible, alpha: c.alpha, lod: c.lod, st: g.cmd['player.state'](), cam: g.ctx.camera.position.toArray(), paused: g.ctx.time.paused, mission: g.ctx.systems.missions?.active?.id ?? g.ctx.systems.missions?.current ?? null, locked: p.locked }; }))); let h = await hold('rifle'); assert.ok(h.seen && h.left < 0.04, 'stands ' + JSON.stringify(h)); await picture('1-carried'); await picture('1-carried-2m', [1.2, 1.7, 1.45, 1.1]);
    await game.eval(() => { window.__game.ctx.input.press('KeyW'); window.__game.step(50); }); h = await hold('rifle'); assert.ok(h.left < 0.05, 'runs ' + JSON.stringify(h)); await picture('2-running'); await picture('2-running-2m', [0.4, 2.1, 1.35, 1.0]); await game.eval(() => { window.__game.ctx.input.release('KeyW'); window.__game.step(30); });
    await game.eval(() => { window.__game.ctx.input.press('Touch:aim'); window.__game.step(40); }); h = await hold('rifle'); const way = await game.eval(() => Object.values(window.__game.ctx.systems.player.aim().dir));
    const off = Math.acos(Math.min(1, h.d.reduce((s, v, i) => s + v * way[i], 0))); assert.ok(h.left < 0.04 && off < 0.09, `aims ${off.toFixed(3)} rad beside the view, ${JSON.stringify(h)}`); await picture('3-aimed'); await picture('3-aimed-2m', [0.9, 1.9, 1.5, 1.3]); await picture('3-aimed-left', [0.9, -1.9, 1.5, 1.3]);
    await game.eval(() => { window.__game.ctx.input.release('Touch:aim'); window.__game.step(20); });
    for (const id of ['rifle', 'pistol', 'revolver', 'shotgun']) {
      await game.eval((w) => { T.arm(w); const S = window.__game.ctx.systems; const a = S.combat.armed(S.player); a.clip = 0; S.combat.reload(S.player); }, id);
      const seen = []; const time = await game.eval((w) => { const S = window.__game.ctx.systems; return S.combat.weapons[w].reload; }, id);
      for (let i = 1; i <= 5; i++) { await game.eval((s) => window.__game.step(Math.round(s * 60)), time * 0.18); const o = await hold(id); seen.push(o); if (i === 2 || i === 4) await picture(`4-load-${id}-${i}`, [1.3, -1.0, 1.45, 1.1, 0.1]); }
      assert.ok(seen.some((o) => o.round) && seen.some((o) => !o.round) && seen.some((o) => o.left > 0.15), `${id}: the left hand brings the rounds ${JSON.stringify(seen.map((o) => [o.left.toFixed(2), o.round]))}`);
      if (id === 'rifle') assert.ok(seen.some((o) => o.triangles < seen.at(-1).triangles), 'the old magazine is out');
      await game.step(id === 'shotgun' ? 200 : 60); assert.ok(await game.eval(() => { const S = window.__game.ctx.systems; return S.combat.armed(S.player).clip > 0; }));
    }
    await game.eval(() => { T.arm('rifle'); window.__game.ctx.input.press('KeyC'); window.__game.step(40); }); const low = await game.eval(() => { const S = window.__game.ctx.systems; const { P } = S.player.character.anim; return [S.player.crouching, P[4 * 3 + 1]]; }); assert.ok(low[0] && low[1] < 1.3, 'crouches ' + low); await picture('5-crouched'); await picture('5-crouched-2m', [0.4, 2.1, 1.1, 0.8]);
    await game.eval(() => { window.__game.ctx.input.press('Touch:aim'); window.__game.step(40); }); await picture('5-crouched-aims', [0.6, 2.1, 1.2, 0.9]); await game.eval(() => { const { input } = window.__game.ctx; input.release('Touch:aim'); input.release('KeyC'); window.__game.step(30); });
  }
  if (part('car')) {
    for (const [id, side, want] of [['pistol', -9, 'handL'], ['smg', 9, 'handR']]) {
      await game.eval(async ([w, r]) => {
        const g = window.__game; const S = g.ctx.systems; if (S.player.vehicle) { const v = S.player.vehicle; S.player.leave(); g.step(90); v.despawn(); } window.t?.despawn?.(); g.cmd['player.place'](T.X, T.Z, T.h); g.step(5); S.combat.disarm(S.player, { all: true }); S.combat.give(S.player, w, 90);
        const v = S.vehicles.spawn('sedan_a', { ...T.at(0, 0), heading: T.h }); S.player.enter(v, { now: true }); g.step(20); window.tAt = { ...T.at(3, r), y: S.player.position.y }; window.t = S.combat.targets.add({ position: window.tAt, threat: true, height: 1.7, hurt() { return false; } });
        g.ctx.config.set('combat.assist', true); g.cmd['player.look'](T.h + Math.sign(r) * 1.2, -0.05); g.step(5);
      }, [id, side]);
      await page.mouse.move(320, 240); await page.mouse.down(); await game.step(26); const got = await game.eval((w) => ({ hold: T.hold(window.__game.ctx.systems.player.character, w), context: window.__game.ctx.input.context }), id);
      assert.ok(got.hold?.seen, id + ' is seen at the wheel ' + JSON.stringify(got)); assert.equal(got.hold.hand, 'anchor.' + want);
      const aim = await game.eval(() => { const p = window.tAt; return [p.x, p.y + 1.7 * 0.66, p.z]; }); const to = aim.map((v, i) => v - got.hold.place[i]); const wide = Math.acos(Math.min(1, to.reduce((n, v, i) => n + v * got.hold.d[i], 0) / Math.hypot(...to)));
      assert.ok(wide < 0.12, `${id} points ${wide.toFixed(2)} rad beside the target: ${JSON.stringify([got.hold, aim])}`);
      await picture(`6-car-${id}`); await picture(`6-car-${id}-2m`, side < 0 ? [2.2, -2.3, 1.5, 1.0, 0.2, -0.3] : [2.4, 1.6, 1.6, 1.0, 0, 0]);
      await picture(`6-car-${id}-beside`, side < 0 ? [-0.6, -2.4, 1.6, 1.0, 0, -0.5] : [-0.4, 2.3, 1.45, 1.05, 0.1, 0]);
      await game.eval(() => { window.t.remove(); }); await page.mouse.up(); await game.step(110); assert.equal(await hold(id), null, 'and is put away');
    }
  }
  // Every kind of body: the sleeve comes out of the window beside him, not out of a pillar, the rear window or the panel. The pictures say so, the numbers are in characters.hold.test.mjs.
  if (part('cars')) for (const type of ['van_a', 'suv_a', 'hatch_a', 'city_a', 'minibus_a', 'pickup_a']) for (const [way, ahead, right] of [['left', 1, -9], ['ahead', 16, -3]]) {
    await game.eval(async ([kind, f, r]) => {
      const g = window.__game; const S = g.ctx.systems; if (S.player.vehicle) { const v = S.player.vehicle; S.player.leave(); g.step(90); v.despawn(); } g.cmd['player.place'](T.X, T.Z, T.h); g.step(5); S.combat.disarm(S.player, { all: true }); S.combat.give(S.player, 'pistol', 90);
      const v = S.vehicles.spawn(kind, { ...T.at(0, 0), heading: T.h }); S.player.enter(v, { now: true }); g.step(20); window.t = S.combat.targets.add({ position: { ...T.at(f, r), y: S.player.position.y }, threat: true, height: 1.7, hurt() { return false; } }); g.ctx.config.set('combat.assist', true); g.cmd['player.look'](T.h - 0.8, -0.05); g.step(5); g.ctx.input.press('Touch:attack'); g.step(28);
    }, [type, ahead, right]);
    const got = await hold('pistol'); assert.ok(got?.seen && got.hand === 'anchor.handL', `${type} ${way}: ${JSON.stringify(got)}`); await picture(`8-${type}-${way}-beside`, [0.3, -2.9, 1.5, 1.15, 0.1, -0.5]);
    await game.eval(() => { window.__game.ctx.input.release('Touch:attack'); window.t.remove(); window.__game.step(110); }); assert.equal(await hold('pistol'), null);
  }
  if (part('first')) {
    await game.eval(() => { const g = window.__game; const S = g.ctx.systems; if (S.player.vehicle) { const v = S.player.vehicle; S.player.leave(); g.step(90); v.despawn(); } g.cmd['player.place'](T.X, T.Z, T.h); g.cmd['player.look'](T.h, -0.06); T.arm('rifle'); S.player.view({ foot: 'first' }); g.step(60); }); assert.equal((await hold('rifle')).seen, false); await picture('9-first-carried');
    await game.eval(() => { window.__game.ctx.input.press('Touch:aim'); window.__game.step(45); }); assert.equal((await hold('rifle')).seen, true, 'over the shoulder while it is up'); await picture('9-first-aimed');
    await game.eval(() => { const g = window.__game; g.ctx.input.release('Touch:aim'); g.step(60); g.ctx.systems.player.view({ foot: 'near' }); });
  }
  if (part('fall')) {
    const got = await game.eval(async () => {
      const g = window.__game; const S = g.ctx.systems; if (S.player.vehicle) { const v = S.player.vehicle; S.player.leave(); g.step(90); v.despawn(); } g.cmd['player.place'](T.X, T.Z, T.h); g.step(10);
      const f = S.combat.enemies.spawn({ ...T.at(4, 0.5), heading: T.h + Math.PI / 2, weapon: 'rifle', hostile: false, preset: 'guard' }); g.step(40); const held = T.hold(f.who, 'rifle'); f.who.sever('foreR'); g.step(2);
      const p = S.combat.pickups.list.at(-1); const falling = p?.object.children.at(-1).position.y; window.f = f; return { held, armed: S.combat.armed(f), item: p?.item, falling, off: p && Math.hypot(p.x - held.place[0], p.z - held.place[2]) };
    });
    assert.ok(got.held.left < 0.04, JSON.stringify(got)); assert.deepEqual([got.armed, got.item], [null, 'rifle']); assert.ok(got.falling > 0.3 && got.off < 0.4, 'from the hand to the ground: ' + JSON.stringify(got)); await picture('7-falls', [1.8, 1.4, 1.4, 0.9, 4, 0.5]); await game.step(40);
    assert.ok(await game.eval(() => window.__game.ctx.systems.combat.pickups.list.at(-1).object.children.at(-1).position.y < 0.05), 'lies'); await picture('7-lies', [1.8, 1.4, 1.4, 0.6, 4, 0.5]);
  }
});
console.log('combat.hands: done');
