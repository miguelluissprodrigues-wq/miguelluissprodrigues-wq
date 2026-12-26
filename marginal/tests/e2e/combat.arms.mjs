/**
 * The firearms themselves, in the game: each in the hand from the player's camera and from about a metre, its parts while they move, fired by day, at dusk and at night, and what a round
 * does to each kind of thing. Checks parts, cases, marks, draw calls and that the mechanism goes with the hands; the pictures are for a person to judge against GAME_DESIGN C14.
 * ARMS=hold,fire,load,hits,car,cost; ARMS_TIER=high|low; ARMS_ONLY=pistol,rifle; ARMS_HOURS=day,dusk,night. Pictures at the size of a phone on its side: tests/out/combat/arms-*.png.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { run } from './lib/browser.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const list = (name, all) => process.env[name]?.split(',') ?? all; const parts = list('ARMS', ['hold', 'fire', 'load', 'hits', 'car', 'cost']); const part = (n) => parts.includes(n);
const quality = process.env.ARMS_TIER ?? 'high'; const tag = `arms-${quality === 'high' ? '' : quality + '-'}`; const GUNS = list('ARMS_ONLY', ['pistol', 'revolver', 'smg', 'shotgun', 'rifle']); const HOURS = list('ARMS_HOURS', ['day', 'dusk', 'night']); const CLOCK = { day: 15, dusk: 20.9, night: 23.5 };

await run({ task: 'combat.arms', page: 'index', world: 'data', params: { roam: '1' }, quality, manifest: MANIFEST, viewport: { width: 932, height: 430 }, touch: true }, async ({ page, game, shot }) => {
  await page.click('#card-menu li:first-child button'); await page.waitForSelector('#card', { state: 'hidden' }); await game.step(10); await game.settle(); await game.setTime(CLOCK.day);
  await game.eval(async () => {
    const g = window.__game; const { ctx } = g; const S = ctx.systems; const h = 1.55; const X = 1660; const Z = -394; S.police.suspend('look'); ctx.config.set('combat.taught', ['roam.foot', 'roam.ride']); await g.teleport(X, Z, h); await g.settle(); g.cmd['traffic.force'](0); g.cmd['peds.clear']?.(); S.heat?.clear?.(); S.traffic.clearArea(X, Z, 300); g.cmd['player.place'](X, Z, h); g.cmd['player.look'](h, -0.06); g.step(20); const T = window.T = { h, X, Z, S };
    T.at = (f, r) => { const p = S.player.position; return { x: p.x + Math.sin(T.h) * f + Math.cos(T.h) * r, z: p.z - Math.cos(T.h) * f + Math.sin(T.h) * r }; };
    T.gun = (who = S.player.character) => { let gun = null; who.object3D.updateWorldMatrix(true, true); who.object3D.traverse((o) => { if (o.userData?.id) gun = o; }); return gun; };
    /** A camera about the weapon, in its own frame: `f` m before it, `r` to the right, `y` above, looking at the point `m` along the barrel. */
    T.near = (r, y, f, m = 0.12) => { const gun = T.gun(); const V = gun.position.constructor; const c = new V(r, y + 0.05, -f).applyMatrix4(gun.matrixWorld); const q = new V(0, 0.05, -m).applyMatrix4(gun.matrixWorld); const d = q.clone().sub(c); g.view({ x: c.x, y: c.y, z: c.z, yaw: Math.atan2(d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) }); };
    T.arm = (id, n = 60) => { S.combat.disarm(S.player, { all: true }); S.combat.give(S.player, id, n); S.combat.select(S.player, id); g.step(30); };
    T.parts = () => T.gun().parent.children.filter((o) => o.isMesh && o.visible).length;
    T.root = () => ctx.scene.getObjectByName('combat'); T.named = (n) => { let o = null; ctx.scene.traverse((x) => { if (x.name === n && x.visible) o = x; }); return o; };
  });
  await page.addStyleTag({ content: '.quiet #ui, .quiet #touch, .quiet #deck { visibility: hidden !important }' }); await page.evaluate(() => document.documentElement.classList.add('quiet'));
  const take = async (name) => { await game.render(); await shot(tag + name); };
  const input = (code, down = true) => game.eval(([c, d]) => { const i = window.__game.ctx.input; if (d) i.press(c); else i.release(c); }, [code, down]);

  if (part('hold')) for (const id of GUNS) {
    await game.eval((w) => T.arm(w), id); assert.equal(await game.eval(() => T.parts()), 1, id + ': one piece at rest'); await take(`${id}-1-carried`);
    await input('Touch:aim'); await game.step(40); await take(`${id}-2-aimed`);
    await game.eval((long) => T.near(long ? 0.95 : 0.55, 0.12, long ? 0.45 : 0.3, long ? 0.15 : 0.04), !['pistol', 'revolver'].includes(id)); await game.step(1); await take(`${id}-3-metre`); await game.eval((long) => T.near(long ? -0.85 : -0.5, 0.2, long ? 0.55 : 0.35, long ? 0.15 : 0.04), !['pistol', 'revolver'].includes(id)); await game.step(1); await take(`${id}-3-left`);
    await game.eval(() => window.__game.view(null)); await input('Touch:aim', false); await game.step(30);
  }
  if (part('fire')) for (const hour of HOURS) {
    await game.setTime(CLOCK[hour]); await game.step(2);
    for (const id of GUNS) {
      await game.eval((w) => T.arm(w), id); await input('Touch:aim'); await game.step(40);
      const got = await game.eval(() => { const g = window.__game; const { combat, player } = T.S; const before = T.gun().getWorldQuaternion(new (T.gun().quaternion.constructor)()); combat.fire(player, player.aim().dir); g.step(1); const bits = combat.stats().bits; const after = T.gun().getWorldQuaternion(before.clone()); return { bits, parts: T.parts(), turned: before.angleTo(after) }; }); await take(`${hour}-${id}-1-shot`);
      const next = await game.eval(() => { const g = window.__game; g.step(2); return { parts: T.parts(), cases: Boolean(T.named('combat.casings')) }; }); await take(`${hour}-${id}-2-kick`);
      assert.ok(got.bits >= 5, JSON.stringify(got)); const swung = await game.eval(() => { const d = new (T.gun().position.constructor)(0, 0, -1).transformDirection(T.gun().matrixWorld); const w = T.S.player.aim().dir; return [Math.atan2(d.x, -d.z) - Math.atan2(w.x, -w.z), d.y - w.y]; }); assert.ok(Math.abs(swung[0]) < 0.12 && swung[1] > -0.03 && swung[1] < 0.35, `${id} climbs and does not swing aside ${swung}`); assert.ok(id === 'shotgun' || got.parts > 1, id + ' moves ' + JSON.stringify(got)); if (['pistol', 'smg', 'rifle'].includes(id)) assert.ok(next.cases, id + ' throws a case');
      if (hour === HOURS[0]) { await game.step(id === 'shotgun' ? 13 : 3); if (id === 'shotgun') assert.ok(await game.eval(() => T.parts() > 1 && Boolean(T.named('combat.casings'))), 'the pump is worked, the shell flies'); await game.eval((long) => T.near(long ? 0.95 : 0.7, 0.15, long ? 0.5 : 0.4, 0.05), id !== 'pistol' && id !== 'revolver'); await game.step(1); await game.eval(() => { const { combat, player } = T.S; if (combat.armed(player).id !== 'shotgun') { window.__game.step(40); combat.fire(player, player.aim().dir); window.__game.step(1); } }); await take(`${hour}-${id}-3-near`); await game.eval(() => window.__game.view(null)); }
      if (id === 'rifle' || id === 'smg') { await game.eval(() => { const g = window.__game; const { combat, player } = T.S; for (let i = 0; i < 24; i++) { combat.fire(player, player.aim().dir); g.step(7); } g.step(22); }); await take(`${hour}-${id}-4-after`); }
      await game.step(80); assert.ok(id === 'rifle' || await game.eval(() => T.parts() === 1), id + ' is whole again'); await input('Touch:aim', false); await game.step(20);
    }
  }
  if (part('load')) {
    await game.setTime(CLOCK.day);
    for (const id of GUNS) {
      await game.eval((w) => { T.arm(w); const { combat, player } = T.S; const a = combat.armed(player); a.clip = w === 'shotgun' ? 0 : w === 'revolver' ? 1 : 0; window.__game.step(5); }, id); if (id === 'pistol' || id === 'rifle') { assert.ok(await game.eval(() => T.parts() > 1), id + ' stays open when it is empty'); }
      await game.eval(() => { T.S.combat.reload(T.S.player); }); const time = await game.eval((w) => T.S.combat.weapons[w].reload, id); let done = 0;
      for (const [k, share] of (id === 'shotgun' ? [0.5, 0.88] : [0.27, 0.6, 0.72, 0.9]).entries()) { const n = Math.round((share - done) * time * 60); done = share; await game.step(n); await game.eval((w) => T.near(w === 'revolver' ? -0.7 : -0.8, 0.25, 0.5, 0.05), id); await game.step(1); await take(`load-${id}-${k + 1}`); await game.eval(() => window.__game.view(null)); }
      if (id === 'shotgun') { const seen = await game.eval(() => { const g = window.__game; let back = 0; for (let i = 0; i < 240; i++) { g.step(1); back = Math.max(back, T.parts()); } return back; }); assert.ok(seen > 1, 'pumped when it is full'); } await game.step(80); assert.equal(await game.eval(() => T.parts()), 1, id + ' is whole when it is loaded');
    }
  }
  if (part('hits')) for (const hour of HOURS.filter((x) => x !== 'dusk')) {
    await game.setTime(CLOCK.day);
    for (const what of list('ARMS_WHAT', ['plaster', 'stone', 'wood', 'metal', 'earth', 'sand', 'water'])) {
      const found = await game.eval(async (w) => {
        const g = window.__game; const { S } = T; const { physics } = S; const { world } = g.ctx; const { STATIC, TERRAIN } = physics.GROUPS; if (w === 'stone') { const y = physics.groundAt(T.X, T.Z, S.player.position.y + 2); const x = T.X + 4 * Math.sin(T.h); const z = T.Z - 4 * Math.cos(T.h); return { x: T.X, y, z: T.Z, h: T.h, aim: [x, physics.groundAt(x, z, y + 1), z], source: 'road' }; } const want = { plaster: ['building'], stone: ['kerb', 'column', 'deck'], wood: ['tree'], metal: ['prop'] }[w]; 
        if (['earth', 'sand', 'water'].includes(w)) await g.teleport(...(w === 'earth' ? [world.anchor('meet.estoril_gardens').x, world.anchor('meet.estoril_gardens').z] : [world.anchor(w === 'water' ? 'meet.fish_quay' : 'meet.beach_tamariz').x, world.anchor(w === 'water' ? 'meet.fish_quay' : 'meet.beach_tamariz').z]), T.h); else await g.teleport(T.X, T.Z, T.h); await g.settle(); const p0 = { ...S.player.position };
        const ids = world.ids.surface; const good = { earth: [ids.lawn, ids.garden, ids.meadow, ids.dirt, ids.golf, ids.ground], sand: [ids.sand, ids.dune] }[w];
        for (let ring = 0; ring < 14; ring++) for (let k = 0; k < 12; k++) {
          const a = k * 0.5236; const x = p0.x + ring * 6 * Math.sin(a); const z = p0.z - ring * 6 * Math.cos(a); const y = physics.groundAt(x, z, p0.y + 3); if (Math.abs(y - p0.y) > 5) continue;
          if (good) { if (good.includes(world.surfaceAt(x, z)) && good.includes(world.surfaceAt(x + 4, z)) && !physics.raycast({ x, y: y + 1.4, z }, { x: 1, y: 0, z: 0 }, 6, STATIC)) return { x, y, z, h: Math.PI / 2, aim: [x + 4, physics.groundAt(x + 4, z, y + 1), z], n: null }; continue; }
          if (w === 'water') { for (const d of [7, 12, 18, 26]) for (let j = 0; j < 8; j++) { const b = j * 0.785; const qx = x + d * Math.sin(b); const qz = z - d * Math.cos(b); if (y > 0.3 && y < 9 && world.heightAt(qx, qz) < -0.8 && !physics.raycast({ x, y: y + 1.4, z }, { x: Math.sin(b), y: -(y + 1.4) / d, z: -Math.cos(b) }, Math.hypot(d, y + 1.4) - 0.3, 0xffff)) return { x, y, z, h: b, aim: [qx, 0, qz] }; } continue; }
          for (let j = 0; j < 24; j++) { const b = j * 0.2618; const f = { x: Math.sin(b), y: w === 'stone' ? -0.06 : -0.02, z: -Math.cos(b) }; const hit = physics.raycast({ x, y: y + 1.42, z }, f, 14, STATIC | TERRAIN); if (!hit || hit.distance < 4.5 || !want.includes(hit.tag.source)) continue; if (w === 'plaster' && Math.abs(hit.normal.x * f.x + hit.normal.z * f.z) < 0.9) continue;
            const k2 = Math.max(0, hit.distance - 4.2); return { x: x + f.x * k2, y, z: z + f.z * k2, h: b, aim: [hit.point.x, hit.point.y, hit.point.z], source: hit.tag.source, type: hit.tag.type }; }
        }
        return null;
      }, what);
      if (!found) { console.log('  no ' + what + ' near by'); continue; }
      const r = await game.eval(async ([o, clock]) => { const g = window.__game; const { S } = T; g.cmd['player.place'](o.x, o.z, o.h); g.cmd['player.look'](o.h, -0.12); T.h = o.h; g.step(10); T.arm('pistol'); g.ctx.input.press('Touch:aim'); g.step(30); g.setTime?.(clock); const { combat, player } = S; const e = { x: player.position.x, y: player.position.y + 1.42, z: player.position.z }; const res = []; for (const [dx, dy] of [[0, 0], [0.22, 0.1], [-0.18, 0.16], [0.05, -0.2]]) { const s = combat.fire(player, { x: o.aim[0] - e.x + dx * Math.cos(o.h), y: o.aim[1] - e.y + dy, z: o.aim[2] - e.z + dx * Math.sin(o.h) }, { spread: 0 }); res.push(s?.what); g.step(res.length < 4 ? 16 : 3); } return res; }, [found, CLOCK[hour]]); await game.setTime(CLOCK[hour]);
      console.log(`  ${hour} ${what}`, found.source ?? '', r.join()); await game.step(1); await game.eval((o) => { const g = window.__game; const e = T.S.player.position; const dx = o.aim[0] - e.x; const dz = o.aim[2] - e.z; const l = Math.hypot(dx, dz); const c = { x: o.aim[0] - (dx / l) * 1.6 + (dz / l) * 0.7, z: o.aim[2] - (dz / l) * 1.6 - (dx / l) * 0.7 }; const y = Math.max(o.aim[1] + 0.5, T.S.physics.groundAt(c.x, c.z, o.aim[1] + 2) + 0.6); g.view({ x: c.x, y, z: c.z, yaw: Math.atan2(o.aim[0] - c.x, -(o.aim[2] - c.z)), pitch: Math.atan2(o.aim[1] - y, 1.7) }); }, found); await game.step(1); await take(`hit-${hour}-${what}-1`); await game.step(60); await take(`hit-${hour}-${what}-2`); await game.eval(() => { window.__game.view(null); window.__game.ctx.input.release('Touch:aim'); }); await game.step(20);
    }
    await game.eval(async () => { T.h = 1.55; await window.__game.teleport(T.X, T.Z, T.h); await window.__game.settle(); });
  }
  if (part('car')) {
    await game.setTime(CLOCK.day); await game.eval(() => { const g = window.__game; const { S } = T; S.traffic.clearArea(T.X, T.Z, 300); g.cmd['player.place'](T.X, T.Z, T.h); g.cmd['player.look'](T.h, -0.1); T.arm('pistol'); window.c = S.vehicles.spawn('hatch_a', { ...T.at(5, 0.8), heading: T.h + Math.PI / 2 }); g.step(60); g.ctx.input.press('Touch:aim'); g.step(30); });
    /** One round at a point of the car: across it as he sees it, and up, in shares. */
    const at = (u, y) => game.eval(([k, up]) => { const g = window.__game; const { combat, player } = T.S; const { dims } = window.c.spec; const p = window.c.object3D.position; const f = window.c.forward; const e = { x: player.position.x, y: player.position.y + 1.42, z: player.position.z }; const r = combat.fire(player, { x: p.x + f.x * k * dims.length - e.x, y: p.y + up * dims.height - e.y, z: p.z + f.z * k * dims.length - e.z }, { spread: 0 }); g.step(14); return r && [r.zone, r.what]; }, [u, y]);
    for (const u of [-0.12, -0.2, 0.2]) await at(u, 0.42); await at(0.06, 0.78); await take('car-1-star'); await at(0.07, 0.77); const falls = game.eval(() => 0); await falls; await game.eval(() => { const { combat, player } = T.S; combat.armed(player).cool = 0; }); await at(0.06, 0.79); await take('car-2-falls'); await game.step(50);
    const skin = await game.eval(() => { const s = T.named('combat.skin'); return s && { n: s.geometry.instanceCount, kinds: [...s.geometry.attributes.aSort.array].filter((v, i) => i % 4 === 0).slice(0, s.geometry.instanceCount), on: s.parent === window.c.object3D }; }); console.log('  car', JSON.stringify(skin)); assert.ok(skin.on && skin.kinds.includes(3), 'holes in its side'); assert.ok(skin.kinds.includes(5), 'the pane has fallen');
    await game.eval(() => { const p = window.c.object3D.position; const q = T.at(2.9, 0.6); window.__game.view({ x: q.x, y: p.y + 1.35, z: q.z, yaw: Math.atan2(p.x - q.x, -(p.z - q.z)), pitch: -0.2 }); }); await game.step(1); await take('car-3-close'); await game.eval(() => { window.__game.view(null); window.c.repair(); window.__game.step(2); }); assert.ok(await game.eval(() => !T.named('combat.skin')), 'mended'); await game.eval(() => { window.c.despawn(); window.__game.ctx.input.release('Touch:aim'); window.__game.step(20); });
  }
  if (part('cost')) {
    await game.setTime(CLOCK.day); const cost = await game.eval(async () => {
      const g = window.__game; const { S } = T; const time = (n, before = () => {}) => { const { combat } = S; const all = []; const names = ['fixedUpdate', 'update', 'lateUpdate']; const old = names.map((k) => combat[k]); let sum = 0; names.forEach((k, i) => { combat[k] = (d) => { const t = performance.now(); old[i](d); sum += performance.now() - t; }; }); for (let i = 0; i < n; i++) { before(i); sum = 0; g.step(1); all.push(sum); } names.forEach((k, i) => { combat[k] = old[i]; }); all.sort((a, b) => a - b); return +all[n >> 1].toFixed(4); };
      const calls = () => { g.render(); const s = g.stats?.() ?? {}; return { calls: s.calls ?? g.ctx.gfx.renderer.info.render.calls, triangles: s.triangles ?? g.ctx.gfx.renderer.info.render.triangles }; }; T.arm('rifle', 120); g.ctx.input.press('Touch:aim'); g.step(120); S.traffic.clearArea(T.X, T.Z, 300); const idle = { ms: time(240), ...calls() }; const p = S.player;
      const fire = { ms: time(120, (i) => { if (i % 9 === 0) { const t = performance.now(); if (S.combat.armed(p).clip < 2) S.combat.armed(p).clip = 20; S.combat.fire(p, p.aim().dir); T.shot = (T.shot ?? 0) + (performance.now() - t) / 14; } }), shot: +T.shot.toFixed(3), ...calls() }; g.step(60 * 26); const after = { ms: time(240), ...calls() }; g.ctx.input.release('Touch:aim'); return { idle, fire, after };
    }); console.log('  cost', quality, JSON.stringify(cost)); assert.ok(cost.after.calls <= cost.idle.calls + 3, 'nothing stays drawn ' + JSON.stringify(cost));
  }
});
console.log('combat.arms: done');
