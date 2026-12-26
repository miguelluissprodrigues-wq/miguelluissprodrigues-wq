/**
 * The powers of the badge in the game itself, on the real map with its real people and traffic (GAME_DESIGN C12, C18), and the blue lamp of a patrol at a stop from behind him:
 *   driver   the lamp at a car of the town: it stops at the kerb; its driver is arrested, follows, sits in the back, is booked on the pavement of the station
 *   walker   somebody of the crowd is stopped, searched and let go
 *   help     a patrol comes when he calls
 *   lamp     the patrol behind him at a stop, seen in the mirror view
 *   BADGE=driver,walker  some. Pictures: tests/out/police/badge-*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';
import { STRAIGHT, beats, begin } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const some = process.env.BADGE?.split(','); const { beat, end } = beats(); const part = (id, fn) => (!some || some.includes(id) ? beat(id, fn) : undefined);

await run({ task: 'police.badge', page: 'index', world: 'data', params: { roam: '1' }, quality: process.env.HEAT_TIER ?? 'low', viewport: { width: 1024, height: 576 } }, async (s) => {
  const { page, game, shot } = s; await begin(s); await game.setTime(15);
  await game.eval(() => {
    const T = window.__t; const g = window.__game; T.badge = []; for (const type of ['badge:stop', 'badge:run', 'badge:caught', 'badge:arrest', 'badge:booked', 'badge:help', 'badge:search', 'badge:letGo']) g.ctx.events.on(type, (e) => T.badge.push([type, e.person?.id ?? null, e.deed ?? null]));
    /** Steps until a promise has answered. */
    T.wait = async (promise, seconds, each) => { let out = null; promise.then((o) => { out = o; }); for (let i = 0; i < seconds * 30 && !out; i++) { each?.(i); g.step(2); await Promise.resolve(); if (i % 20 === 0) { await g.settle(); await new Promise((q) => { setTimeout(q, 0); }); } } return out; };
  });
  const look = async (id) => { await game.render(); await page.waitForTimeout(250); await shot('badge-' + id); };

  await part('driver', async () => {
    const r = await game.eval(async (o) => {
      const T = window.__t; const g = window.__game; const { ctx } = g; const { police, heat, player, vehicles, traffic } = ctx.systems; const { roads } = ctx.world;
      for (let k = 0; k < 6; k++) {
        await T.stage({ ...o, speed: 9 }); T.hold(); heat.setBadge({ standing: 60 }); const p = T.at(22); const v = vehicles.spawn('sedan_a', { x: p.x, z: p.z, heading: T.h, seed: 71 + k }); const d = traffic.spawnScripted(v, { driver: 'dummy' }); void d.driveTo({ x: 2560, z: -185 }, { speed: 38 }); v.setSpeed(9); v.load = { items: [{ id: 'goods', worth: 0.4 }] };
        const stopped = await T.wait(police.stopByPlayer(v), 18, (i) => { if (i < 110) player.vehicle.setSpeed(8); }); if (!stopped?.ok) continue; const e = roads.nearestEdge(stopped.person.x, stopped.person.z); T.person = stopped.person; return { how: stopped.how, kerb: +(roads.edges.width[e.edge] / 2 - Math.abs(e.offset)).toFixed(1), temper: T.person.temper, tries: k + 1 };
      } return null;
    }, STRAIGHT);
    assert.ok(r, 'nobody stops'); console.log('  ', JSON.stringify(r)); await look('stopped');
    const a = await game.eval(async () => {
      const T = window.__t; const g = window.__game; const { police, player } = g.ctx.systems; const { person: p } = T; player.vehicle.setSpeed(0); player.leave(); g.step(90); const h = T.h; const v = p.vehicle.body.translation(); const beside = () => { g.cmd['player.place'](p.x - Math.cos(h) * 2, p.z - Math.sin(h) * 2, h); g.step(3); }; void v; beside();
      const found = await T.wait(police.search(p), 9); beside(); const held = await T.wait(police.arrestByPlayer(p), 8, (i) => { if (i === 2 && p.actor) { const q = p.actor.position; g.cmd['player.place'](q.x - 1.1, q.z, 1.57); } }); return { found: found?.found?.length, ok: held?.ok, how: held?.how, state: p.state };
    });
    console.log('  ', JSON.stringify(a)); assert.equal(a.found, 1); await look('held');
    if (a.ok) {
      const b = await game.eval(async () => {
        const T = window.__t; const g = window.__game; const { ctx } = g; const { player, vehicles } = ctx.systems; const { person: p } = T; const car = [...vehicles.list].filter((v) => v.owner === 'player' || v.type === 'hatch_a').sort((x, y) => Math.hypot(x.body.translation().x - p.x) - Math.hypot(y.body.translation().x - p.x))[0]; const c = car.body.translation();
        // They walk to his car, he gets in, the other one too; then the way to the station is left out.
        const w = T.h + 1.57; g.cmd['player.place'](p.x + Math.sin(w) * 5 - Math.sin(T.h) * 12, p.z - Math.cos(w) * 5 + Math.cos(T.h) * 12, T.h); const from = Math.hypot(p.x - player.position.x, p.z - player.position.z); let near = 99; for (let i = 0; i < 240; i++) { g.step(3); if (i % 10 === 0) await g.settle(); near = Math.hypot(p.x - player.position.x, p.z - player.position.z); if (near < 3) break; } g.cmd['player.place'](c.x - 2.2, c.z + 0.4, 1.57); g.step(6); player.enter(car, { now: true }); for (let i = 0; i < 400 && !p.actor.vehicle; i++) { g.step(3); await Promise.resolve(); if (i % 10 === 0) await new Promise((q) => { setTimeout(q, 0); }); } const inside = p.actor.vehicle === car; return { from: +from.toFixed(1), near: +near.toFixed(1), inside };
      }); console.log('  ', JSON.stringify(b)); assert.ok(b.near < 3, 'he follows'); assert.ok(b.inside, 'he sits in the back');
      const c = await game.eval(async () => { const T = window.__t; const g = window.__game; const { ctx } = g; const { player, heat } = ctx.systems; const a = ctx.world.anchor('respawn.police'); const e = ctx.world.roads.nearestEdge(a.x, a.z, { connected: true }); const q = ctx.world.roads.lanePoint(2 * e.edge + e.dir, 0, e.s); const was = heat.badge.standing; player.vehicle.setPose(q[0], undefined, q[1], q[2]); await g.teleport(q[0], q[1], q[2]); await g.settle(); for (let i = 0; i < 200 && !T.badge.some((b) => b[0] === 'badge:booked'); i++) { g.step(3); await Promise.resolve(); } return { d: Math.round(Math.hypot(q[0] - a.x, q[1] - a.z)), booked: T.badge.find((b) => b[0] === 'badge:booked') ?? null, was, now: heat.badge.standing }; }); console.log('  ', JSON.stringify(c)); assert.ok(c.booked, 'booked'); assert.equal(c.booked[2], 'arrest'); assert.ok(c.now > c.was); await look('booked');
    }
  });
  await part('walker', async () => {
    const r = await game.eval(async () => {
      const T = window.__t; const g = window.__game; const { ctx } = g; const { police, heat, peds } = ctx.systems; const a = ctx.world.anchor('meet.station'); await T.stage({ x: a.x, z: a.z, heading: a.heading, type: null }); T.hold(); heat.setBadge({ standing: 60 }); g.step(120); await g.settle(); const tried = [];
      for (let k = 0; k < 8; k++) { const q = peds.nearest(ctx.systems.player.position.x, ctx.systems.player.position.z, 70, (p) => !p.scripted && !p.stays && !p.vehicle && !tried.includes(p.seed)); if (!q) break; tried.push(q.seed); g.cmd['player.place'](q.x + 1.4, q.z, -1.57); g.step(2); const out = await T.wait(police.stopByPlayer(q), 10); if (!out?.ok) continue; const p = out.person; const at = p.actor.position; g.cmd['player.place'](at.x + 1.3, at.z, -1.57); g.step(2); const found = await T.wait(police.search(p), 9); T.person = p; return { tried: k + 1, how: out.how, searched: found?.ok, same: p.actor.ped.seed === q.seed, alive: p.actor.alive }; }
      return { tried: tried.length };
    }); console.log('  ', JSON.stringify(r)); assert.equal(r.how, 'stopped'); assert.ok(r.searched && r.same && r.alive); await look('walker'); assert.equal(await game.eval(() => window.__game.ctx.systems.police.letGo(window.__t.person).ok), true); await game.step(60);
  });
  await part('help', async () => {
    const r = await game.eval(async (o) => { const T = window.__t; const g = window.__game; const { police, heat } = g.ctx.systems; await T.stage({ ...o, type: null }); T.hold(); heat.setBadge({ standing: 60 }); T.badge.length = 0; const c = police.callColleagues(); if (!c.ok) return c.why; await T.go(75, () => T.badge.some((b) => b[0] === 'badge:help')); g.step(120); return { there: T.badge.length > 0, d: Math.round(c.unit.d), officer: police.officers.length, level: heat.level, jumps: T.jumps.length }; }, STRAIGHT); console.log('  ', JSON.stringify(r)); assert.ok(r.there); assert.ok(r.d < 28); assert.equal(r.level, 0); assert.equal(r.jumps, 0); await look('help'); await game.eval(() => { window.__game.ctx.systems.heat.setBadge(null); window.__game.cmd['police.clear'](); });
  });
  await part('lamp', async () => { await game.eval(async (o) => { const T = window.__t; const { heat } = window.__game.ctx.systems; heat.setBadge(null); await T.stage({ ...o, units: [['patrol', 15]] }); heat.add('redLight', { seen: true }); await T.go(12, () => window.__game.ctx.systems.police.stop?.unit?.parked); }, STRAIGHT); await page.keyboard.down('KeyC'); await game.step(25); await look('lamp'); await page.keyboard.up('KeyC'); assert.equal(await game.eval(() => window.__game.ctx.systems.police.stop?.unit?.beacon), true); });
});
end();
