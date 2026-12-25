/**
 * Pictures for a person to judge: every weapon drawn, aimed and fired on foot, from the side and as the player sees it; the two that fire from a car; what a hit
 * leaves by day and by night. `index.html`, the real map. Pictures: tests/out/combat/look-*.png, strips of three. COMBAT_LOOK=weapons,car,gore; COMBAT_TIER=high|low.
 */
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { run } from './lib/browser.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.COMBAT_LOOK?.split(','); const part = (n) => !only || only.includes(n); const quality = process.env.COMBAT_TIER ?? 'high'; const tag = quality === 'high' ? '' : quality + '-';
const manifest = [...new Set([...MANIFEST, 'heat', 'police', 'combat'])];

await run({ task: 'combat.look', page: 'index', world: 'data', params: { roam: '1' }, quality, manifest, viewport: { width: 640, height: 480 } }, async ({ page, game, shot }) => {
  await page.click('#card-menu li:first-child button'); await page.waitForSelector('#card', { state: 'hidden' }); await game.step(20); await game.settle(); await game.setTime(16);
  await game.eval(async () => {
    const g = window.__game; const { ctx } = g; const S = ctx.systems; const h = 1.55; const X = 1660; const Z0 = -394; S.police.suspend('look'); await g.teleport(X, Z0, h); await g.settle(); g.cmd['traffic.force'](0); S.traffic.clearArea(X, Z0, 300); g.cmd['player.place'](X, Z0, h); g.cmd['player.look'](h, -0.06); g.step(40); window.h = h;
    window.at = (f, r) => { const p = S.player.position; return { x: p.x + Math.sin(h) * f + Math.cos(h) * r, z: p.z - Math.cos(h) * f + Math.sin(h) * r }; };
    /** A camera beside him, `f` ahead, `r` to the right, that looks at a point `up` m high `af` ahead of him. */
    window.cam = (f, r, y, up = 1.25, af = 0.3, ar = 0) => { const c = window.at(f, r); const q = window.at(af, ar); const p = S.player.position; const dx = q.x - c.x; const dz = q.z - c.z; g.view({ x: c.x, y: p.y + y, z: c.z, yaw: Math.atan2(dx, -dz), pitch: Math.atan2(up - y, Math.hypot(dx, dz)) }); };
    const strip = document.createElement('canvas'); strip.id = 'strip'; Object.assign(strip.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', zIndex: 99, display: 'none', pointerEvents: 'none' }); document.body.append(strip);
  });
  if (part('weapons')) for (const id of ['fists', 'baton', 'pistol', 'revolver', 'smg', 'shotgun', 'rifle']) {
    await game.eval((w) => { const S = window.__game.ctx.systems; S.combat.disarm(S.player, { all: true }); if (w !== 'fists') { S.combat.give(S.player, w, 60); S.combat.select(S.player, w); } window.__game.step(40); window.cam(0.4, 2.1, 1.35, 1.05, 0.1); }, id); await game.step(2); await game.render(); await shot(`${tag}look-${id}-1-drawn`);
    const gun = !['fists', 'baton'].includes(id);
    if (gun) { await game.eval(() => { window.__game.view(null); window.__game.ctx.input.press('Touch:aim'); window.__game.step(40); window.cam(0.4, 2.1, 1.45, 1.25, 0.2); window.__game.step(1); }); await game.render(); await shot(`${tag}look-${id}-2-aimed`); }
    await game.eval((g2) => { const g = window.__game; const { input, systems: S } = g.ctx; g.view(null); if (g2) { S.combat.fire(S.player, S.player.aim().dir); g.step(1); } else { input.press('Mouse0'); g.step(2); input.release('Mouse0'); g.step(11); } }, gun); await game.render(); await shot(`${tag}look-${id}-3-fired`);
    if (gun) { await game.eval(() => { const g = window.__game; const S = g.ctx.systems; g.step(70); window.cam(1.9, 1.5, 1.5, 1.3, 0.2); g.step(1); S.combat.fire(S.player, S.player.aim().dir); g.step(1); }); await game.render(); await shot(`${tag}look-${id}-4-side`); await game.eval(() => { const g = window.__game; g.view(null); g.ctx.input.release('Touch:aim'); g.step(30); }); } else await game.step(40);
  }
  if (part('car')) for (const id of ['pistol', 'smg']) {
    await game.eval((w) => { const g = window.__game; const S = g.ctx.systems; S.combat.disarm(S.player, { all: true }); S.combat.give(S.player, w, 90); if (!S.player.vehicle) S.freedrive.drive('sedan_a', { ...window.at(0, 0), heading: window.h }); g.step(30); const q = window.at(6, 9); window.t?.despawn?.(); window.t = S.vehicles.spawn('hatch_a', { ...q, heading: window.h }); g.step(20); g.cmd['player.look'](window.h + 0.9, -0.1); g.step(10); }, id); await game.render(); await shot(`${tag}look-car-${id}-1`);
    await game.eval(() => { const g = window.__game; const S = g.ctx.systems; const p = window.t.object3D.position; const o = S.player.vehicle.object3D.position; for (let i = 0; i < 5; i++) { S.combat.fire(S.player, { x: p.x - o.x, y: -0.25, z: p.z - o.z }); g.step(i < 4 ? 14 : 1); } }); await game.render(); await shot(`${tag}look-car-${id}-2`); await game.step(8); await game.render(); await shot(`${tag}look-car-${id}-3`);
  }
  if (part('gore')) for (const [hour, name] of [[16, 'day'], [22.5, 'night']]) {
    await game.setTime(hour);
    await game.eval(async () => { const g = window.__game; const S = g.ctx.systems; if (S.player.vehicle) { const v = S.player.vehicle; S.player.leave(); g.step(120); v.despawn(); } window.t?.despawn?.(); g.cmd['combat.clear'](); await g.teleport(1660, -394, window.h); await g.settle(); g.cmd['player.place'](1660, -394, window.h); g.cmd['player.look'](window.h, -0.1); g.step(20); S.player.heal(100); S.combat.disarm(S.player, { all: true }); S.combat.give(S.player, 'shotgun', 40); S.combat.give(S.player, 'pistol', 90); S.combat.select(S.player, 'shotgun'); g.step(30); const van = S.vehicles.spawn('van_a', { ...window.at(6.5, 2.2), heading: window.h + 1.57 }); window.t = van; g.step(20); window.f = [S.combat.enemies.spawn({ ...window.at(3.4, 1.6), heading: window.h + Math.PI, hostile: false, health: 40, preset: 'casual', seed: 4 }), S.combat.enemies.spawn({ ...window.at(3.6, -1), heading: window.h + Math.PI, hostile: false, health: 80, preset: 'business', seed: 9 })]; g.step(20); g.render(); });
    const hit = (i, weapon, bone, spread) => game.eval(async ([n, w, b, s]) => { const g = window.__game; const S = g.ctx.systems; S.combat.select(S.player, w); g.step(30); const { boneAt } = await import(new URL('src/gameplay/combat/anatomy.js', document.baseURI).href); const p = boneAt(window.f[n].who, b); const o = S.player.position; S.combat.fire(S.player, { x: p.x - o.x, y: p.y - o.y - 1.42, z: p.z - o.z }, { spread: s }); }, [i, weapon, bone, spread]);
    await hit(1, 'pistol', 'foreL', 0); await game.step(3); await game.render(); await shot(`${tag}look-gore-${name}-1-arm`); await game.step(50); await game.eval(() => { window.cam(1.6, -1.6, 1.5, 1.2, 3.6, -1); window.__game.step(2); }); await game.render(); await shot(`${tag}look-gore-${name}-2-arm-hangs`); await game.eval(() => { window.__game.view(null); window.__game.step(2); });
    await game.eval(() => { window.f[1].leave(0); window.f[0].leave(0); const S = window.__game.ctx.systems; S.player.heal(100); window.f[0] = S.combat.enemies.spawn({ ...window.at(3, 0.8), heading: window.h + Math.PI, hostile: false, health: 40, preset: 'casual', seed: 4 }); window.__game.step(20); }); await hit(0, 'shotgun', 'shinL', 1); await game.step(3); await game.render(); await shot(`${tag}look-gore-${name}-3-burst`); await game.step(700); await game.render(); await shot(`${tag}look-gore-${name}-4-after`);
    await game.eval(() => { const g = window.__game; const p = window.f[0]; const q = g.ctx.systems.player.position; const d = Math.hypot(p.x - q.x, p.z - q.z); window.cam(d - 1.6, 0.3, 2.3, 0.1, d + 0.4, 1.5); g.step(2); }); await game.render(); await shot(`${tag}look-gore-${name}-5-close`); await game.eval(() => window.__game.view(null));
  }
  if (part('gore')) {                                                             // a car runs somebody down
    await game.setTime(16); await game.eval(async () => { const g = window.__game; const S = g.ctx.systems; g.cmd['combat.clear'](); window.t?.despawn?.(); const c = S.vehicles.spawn('hatch_a', { ...window.at(20, 0), heading: window.h + 1.57 }); g.step(20); const p = c.object3D.position; const f = c.forward; g.ctx.events.emit('ped:knockdown', { ped: { x: p.x + f.x * 2, y: p.y, z: p.z + f.z * 2, health: 0 }, by: c, speed: 13 }); g.step(300); g.view({ x: p.x + f.x * 5 + 1.5, y: p.y + 1.6, z: p.z + f.z * 5, yaw: Math.atan2(-f.x * 5 - 1.5, f.z * 5), pitch: -0.25 }); g.step(2); }); await game.render(); await shot(`${tag}look-gore-car`);
  }
});
console.log('combat.look: done');
