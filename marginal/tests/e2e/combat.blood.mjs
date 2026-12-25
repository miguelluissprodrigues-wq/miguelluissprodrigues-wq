/**
 * "Blood and gore" at its default on a phone that struggles: the low tier, with the knob `combat.blood` taken down by the pace keeper. By thumb, on both layouts: a burst, spatter on
 * the ground and on the wall behind, a wound, a pool that spreads, prints of his soles, and a limb that the shotgun takes from near.
 *   BLOOD=pro-tall,iphone-wide   which. Pictures: tests/out/combat/blood-*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { PHONES, runPhone } from './lib/phone.mjs';
import { beats, begin } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.BLOOD?.split(','); const { beat, end } = beats();

for (const [name, phone] of [['pro-tall', PHONES.pro.tall], ['iphone-wide', PHONES.iphone.wide]]) if (!only || only.includes(name)) await runPhone(phone, { task: 'combat.blood', page: 'index', world: 'data', quality: 'low' }, async (s) => {
  const { page, game, touch, shot } = s; await begin(s); await game.setTime(15); const look = async (id) => { await game.render(); await page.waitForTimeout(300); await shot(`blood-${name}-${id}`); };
  assert.equal(await game.eval(() => window.__game.ctx.config.get('combat.gore', 'full')), 'full', 'the default');
  /** Under the open sky, before a wall, somebody 1.4 m off it, he 5.5 m, or `near`, before him. */
  const stage = (weapon, near = 5.5) => game.eval(async ([w, d]) => {
    const T = window.__t; const g = window.__game; const { ctx } = g; const S = ctx.systems; const { physics } = S; const a = ctx.world.anchor('meet.oldtown_square'); await T.stage({ x: a.x, z: a.z, heading: a.heading, type: null }); T.hold();
    if (!window.wall) { let best = 0; for (let gx = -24; gx <= 24; gx += 4) for (let gz = -24; gz <= 24; gz += 4) for (let i = 0; i < 24; i++) {
      const x = a.x + gx; const z = a.z + gz; const y = physics.groundAt(x, z, a.y + 1.5); if (Math.abs(y - a.y) > 1.2 || physics.raycast({ x, y: y + 60, z }, { x: 0, y: -1, z: 0 }, 58, physics.GROUPS.STATIC)) continue; const h = (i * Math.PI) / 12; const f = { x: Math.sin(h), y: 0, z: -Math.cos(h) }; const hit = physics.raycast({ x, y: y + 1.2, z }, f, 16, physics.GROUPS.STATIC); if (!hit || hit.distance < 8 || hit.tag.source !== 'building' || Math.abs(hit.normal.x * f.x + hit.normal.z * f.z) < 0.98) continue;
      const ok = [-1.2, 1.2].every((k) => { const b = physics.raycast({ x: x - f.z * k, y: y + 1.2, z: z + f.x * k }, f, 16, physics.GROUPS.STATIC); return b && Math.abs(b.distance - hit.distance) < 0.4; }) && [2, 5, 8].every((k) => Math.abs(physics.groundAt(hit.point.x - f.x * k, hit.point.z - f.z * k, y + 1.5) - y) < 0.4); if (ok && hit.distance > best) { best = hit.distance; window.wall = { x: hit.point.x, z: hit.point.z, h, f }; } } }
    const { wall } = window; if (!wall) return false; const at = (k) => [wall.x - wall.f.x * k, wall.z - wall.f.z * k]; const [px, pz] = at(1.4 + d); g.cmd['player.place'](px, pz, wall.h); g.cmd['player.look'](wall.h, -0.12); T.h = wall.h; S.peds?.clear?.(); g.cmd['peds.clear']?.(); g.step(20);
    const [fx, fz] = at(1.4); window.foe = S.combat.enemies.spawn({ x: fx, z: fz, heading: wall.h + Math.PI, hostile: true, weapon: 'pistol', ammo: 0, health: w === 'shotgun' ? 60 : 80, preset: 'worker' }); S.combat.give(S.player, w, 60); S.combat.select(S.player, w); ctx.gfx.knobs.shed(new Map([['combat.blood', 1]])); g.step(30); return Boolean(window.foe);
  }, [weapon, near]);
  const state = () => game.eval(() => { const { blood } = window.__game.cmd['combat.state'](); return { ...blood, wounds: window.foe.who?.injury?.wounds.length ?? 0, down: window.foe.down, cuts: Object.keys(window.foe.who?.injury?.cuts ?? {}).length }; });

  await beat(name + ' pistol', async () => {
    assert.ok(await stage('pistol'), 'a wall and somebody before it'); await touch.tap('[data-arm=aim]'); await game.step(24); const n = () => game.eval(() => window.__t.heard('combat:hit').length);
    const thumb = await touch.down('[data-touch=attack]'); for (let i = 0; i < 90 && !(await n()); i++) await game.step(1); await game.step(2); await look('burst'); await game.step(4); await look('burst-2'); let r = await state(); assert.equal(r.level, 'full'); assert.ok(r.marks >= 2, 'ground and wall ' + JSON.stringify(r)); const onWall = await game.eval(() => window.__game.cmd['combat.state']().blood.walls); assert.ok(onWall >= 1, 'on the wall behind him'); assert.ok(r.wounds >= 1, JSON.stringify(r)); await look('wound');
    for (let i = 0; i < 60 && !(await state()).down; i++) await game.step(8); await thumb.up(); assert.ok((await state()).down); await touch.tap('[data-arm=aim]'); await game.step(150); const early = (await state()).pools[0]?.r ?? 0; await game.step(700); r = await state(); assert.ok(r.pools.length >= 1 && r.pools[0].r > early + 0.1, JSON.stringify([early, r]));
    await game.eval(() => { const o = window.foe; window.__t.sight(o.x, o.y, o.z); }); await look('pool');
    const before = r.marks; await game.eval(() => { const g = window.__game; const { pools } = g.cmd['combat.state']().blood; const { wall } = window; g.cmd['player.place'](pools[0].x, pools[0].z, wall.h + Math.PI / 2); g.step(6); g.ctx.input.press('KeyW'); g.cmd['player.look'](wall.h + Math.PI / 2, -0.35); g.step(150); g.ctx.input.release('KeyW'); g.cmd['player.look'](wall.h - Math.PI / 2, -0.45); g.step(20); }); r = await state(); assert.ok(r.marks > before + 1, `prints: ${before} ${r.marks}`); await look('prints'); console.log('  ', JSON.stringify(r).slice(0, 220));
  });
  await beat(name + ' shotgun', async () => {
    // Six in ten of those who die of it lose a limb: four men are more than enough (each stage begins with other random numbers).
    let r = null; for (let k = 0; k < 4 && !(r?.limbs >= 1); k++) { assert.ok(await stage('shotgun', 2.6)); await game.eval((n) => { window.__game.cmd['combat.seed'](n); }, 5 + k); await touch.tap('[data-arm=aim]'); await game.step(24); const thumb = await touch.down('[data-touch=attack]'); for (let i = 0; i < 40 && !(await state()).down; i++) await game.step(4); await game.step(8); await look('limb-flies'); await thumb.up(); await touch.tap('[data-arm=aim]'); await game.step(200); r = await state(); await game.eval(() => { const o = window.foe; window.__t.sight(o.x, o.y, o.z); }); await look('limb'); console.log('  ', JSON.stringify(r).slice(0, 260)); } assert.ok(r.limbs >= 1, 'a limb is off: ' + JSON.stringify(r)); assert.ok(r.pools.length >= 1);
  });
});
end();
