/**
 * Alert and police in the game itself (`index.html`, the real map), each beat with its outcome:
 *   stop     too fast before a patrol, then he stops: an officer comes to the door, a word and a small fine, over
 *   flee     the same, and he does not stop: level 2, others are sent, they keep up with him
 *   hide     put far away with the police kept off: the search by itself, bar, zone, over
 *   escape   level 2, the police at work all the time: he turns into side streets until they lose him, and the search runs out
 *   arrest   boxed in: the slip, the fine, the pavement before the station, hours later
 *   killed   harm while the slip is open, and even a knock-out: one slip, then everything is given back, and they come again
 *   foot     a chase on foot; he stands still with empty hands and is taken without harm
 *   respray  a stand-in for the paint shop: refused in sight, level 2 over out of sight, level 3 not
 *   block    level 3: a road block on the way he takes, over both directions, set out of his sight; he passes the gap with a patrol behind him
 *   phone    row and slip on four phone profiles, signed by thumb
 *   HEAT_GAME=stop,flee   some parts only. Pictures: tests/out/heat/*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.HEAT_GAME?.split(',');
const part = (name) => !only || only.includes(name);
const order = [...MANIFEST, ...(process.env.HEAT_WITH?.split(',') ?? []), 'heat', 'police'];
const manifest = [...new Set(order)];
const PLAY = '#card-menu li:first-child button';

/** Runs in the page: a stage, a clock, and a book of what must not happen. */
function tools() {
  const g = window.__game; const { ctx } = g; const S = ctx.systems; const { roads } = ctx.world;
  const T = window.__t = { told: [], jumps: [], popped: [] };
  S.economy?.add(5000, 'test'); const purse = S.economy?.money ?? 0; T.paid = () => (S.economy ? purse - S.economy.money : S.heat.owed);        // € that he has paid or owes
  for (const type of ['heat:change', 'heat:crime', 'police:order', 'police:arrest', 'police:block', 'player:hurt']) ctx.events.on(type, (e) => T.told.push([type, e.kind ?? e.level ?? e.by ?? e.cause, e.reason ?? null]));
  const seen = (x, y, z) => {                                    // could somebody see a car come here?
    const c = ctx.camera; c.updateMatrixWorld(true); const v = c.position.clone().set(x, y + 0.9, z); const d = v.distanceTo(c.position);
    if (d > 175 || v.clone().applyMatrix4(c.matrixWorldInverse).z > 0) return false;
    v.project(c); if (Math.abs(v.x) > 0.98 || Math.abs(v.y) > 0.98) return false;
    const f = c.position; const { physics } = S;
    return !physics.raycast({ x: f.x, y: f.y, z: f.z }, { x: x - f.x, y: y + 0.9 - f.y, z: z - f.z }, d - 3, physics.GROUPS.STATIC | physics.GROUPS.TERRAIN);
  };
  ctx.events.on('police:spawn', ({ unit }) => { if (!T.quiet && seen(unit.x, unit.y, unit.z)) T.popped.push([unit.kind, Math.round(unit.x), Math.round(unit.z), Math.round(unit.d)]); });
  const was = new Map();
  T.go = async (seconds, until = () => false) => {
    was.clear();
    for (let i = 0; i < seconds * 60; i += 6) {
      g.step(6);
      for (const u of S.police.units) { const l = was.get(u); const d = l ? Math.hypot(u.x - l[0], u.z - l[1]) : 0; if (d > 6.5) T.jumps.push([u.kind, +d.toFixed(1), u.mode]); was.set(u, [u.x, u.z]); }
      if (i % 48 === 0) await g.settle();
      if (until()) return true;
    }
    return false;
  };
  T.state = () => ({ ...g.cmd['heat.state'](), player: g.cmd['player.state'](), police: g.cmd['police.stats'](), told: T.told, owed: T.paid() });
  /** Him in a car on a lane, nobody else about, `units` behind him. */
  T.stage = async ({ x, z, heading, speed = 0, type = 'hatch_a', units = [], cars = 0 }) => {
    T.quiet = true; T.held?.(); T.held = null; g.cmd['heat.set'](0); g.cmd['police.clear']();
    await g.teleport(x, z, heading); await g.settle();
    g.cmd['traffic.force'](cars); if (!cars) S.traffic.clearArea(x, z, 400);
    const e = roads.nearestEdge(x, z, { connected: true, heading, headingTol: 1.2 }); const de = 2 * e.edge + e.dir; const p = roads.lanePoint(de, roads.laneCount(de) - 1, e.s);
    S.player.heal(100); S.freedrive.drive(type, { x: p[0], z: p[1], heading: p[2] }); g.step(5);
    const car = S.player.vehicle; if (speed) car.setSpeed(speed);
    for (const [kind, back, side = 0] of units) {
      const u = S.police.spawnUnit(kind, { x: p[0] - Math.sin(p[2]) * back + Math.cos(p[2]) * side, z: p[1] + Math.cos(p[2]) * back + Math.sin(p[2]) * side, heading: p[2] });
      if (speed) u.vehicle.setSpeed(speed);
    }
    T.quiet = false; T.told.length = 0;
    return { id: car.id };
  };
  /** Until an arrest has put him before the station. */
  T.free = async () => { for (let i = 0; i < 200 && S.police.arresting; i++) { await new Promise((r) => setTimeout(r, 30)); g.step(3); await g.settle(); } };
  /** Nobody of them comes, until the next stage at the latest. */
  T.hold = () => { const release = S.police.suspend('test'); T.held = release; return release; };
  T.driveTo = (id, x, z, speed) => g.cmd['vehicles.driveTo'](id, x, z, { speed, analogue: true });
  T.halt = (id) => g.cmd['vehicles.drive'](id, { throttle: 0, brake: 1 }, 1);
}
const open = async (session) => {
  const { page, game } = session;
  if (session.touch) await session.touch.tap(PLAY); else await page.click(PLAY);
  await page.waitForSelector('#card', { state: 'hidden' });
  await game.step(20); await game.settle();
  await game.eval(tools);
};
/** One beat; one that fails does not keep the others from being looked at. */
const failed = [];
const beat = async (name, fn) => { try { await fn(); } catch (error) { failed.push(name); console.log(`${name}: FAILED`, String(error.stack ?? error).slice(0, 900)); } };
const STRAIGHT = { x: 1660, z: -394, heading: 1.55 };          // the Marginal, 400 m without a bend
const FAR = [2560, -185];

if (['stop', 'flee', 'hide', 'escape', 'arrest', 'killed', 'foot', 'respray', 'block'].some(part)) await run({ task: 'heat.game', page: 'index', world: 'data', params: { roam: '1' }, quality: process.env.HEAT_TIER ?? 'low', manifest, viewport: { width: 960, height: 540 } }, async (session) => {
  const { page, game, shot } = session;
  await open(session);
  await game.setTime(17);

  if (part('stop')) await beat('stop', async () => {
    const { id } = await game.eval((o) => window.__t.stage(o), { ...STRAIGHT, speed: 22, units: [['patrol', 22]] });
    await game.eval(async ([car, x, z]) => { const T = window.__t; T.driveTo(car, x, z, 100); await T.go(14, () => window.__game.ctx.systems.heat.level > 0); }, [id, ...FAR]);
    let s = await game.eval(() => window.__t.state());
    assert.equal(s.level, 1, JSON.stringify(s.told)); assert.deepEqual(s.told[0].slice(0, 2), ['heat:change', 1]);
    assert.ok(s.told.some((t) => t[0] === 'heat:crime' && t[1] === 'speeding'));
    await game.eval(() => window.__t.go(1)); await game.render(); await shot('level-1-order');
    await game.eval((car) => window.__t.halt(car), id);
    await page.keyboard.down('Space');
    let out = false;
    await game.eval(() => window.__t.go(16, () => window.__game.ctx.systems.police.officers.some((o) => o.unit && o.d < 3)));
    await game.eval(() => window.__t.go(1.2)); await game.render(); await shot('level-1-word');
    out = await game.eval(() => window.__t.go(24, () => { const { heat, police } = window.__game.ctx.systems; police.answer('papers'); return heat.level === 0; }));      // the card is answered; each answer has its own test in police.stop.mjs
    await page.keyboard.up('Space');
    s = await game.eval(() => window.__t.state());
    assert.ok(out, `the word ends it: ${JSON.stringify([s.told, s.police.officers])}`);
    assert.equal(s.owed, 0, 'the first time only a word'); assert.ok(s.told.some((t) => t[2] === 'warning')); assert.ok(!s.told.some((t) => t[1] === 2), 'no level 2');
    console.log('stop: ok', JSON.stringify(s.told.map((t) => t.slice(0, 2).join(' '))));
  });

  if (part('flee') || part('hide')) await beat('flee', async () => {
    const { id } = await game.eval((o) => window.__t.stage(o), { ...STRAIGHT, speed: 22, units: [['patrol', 18]] });
    await game.eval(async ([car, x, z]) => { const T = window.__t; T.driveTo(car, x, z, 100); await T.go(12, () => window.__game.ctx.systems.heat.level === 1); T.driveTo(car, x, z, 62); await T.go(30, () => window.__game.ctx.systems.heat.level === 2); }, [id, ...FAR]);
    let s = await game.eval(() => window.__t.state());
    assert.equal(s.level, 2, JSON.stringify(s.told)); assert.ok(s.told.some((t) => t[1] === 'failToStop'));
    // Others are sent within seconds; who falls behind goes and another comes, so a single moment may show one alone.
    const after = await game.eval(() => { const T = window.__t; const { police } = window.__game.ctx.systems; const now = () => police.units.filter((u) => u.mode === 'chase' || u.mode === 'search').length; return T.go(16, () => now() >= 2); });
    s = await game.eval(() => window.__t.state());
    assert.ok(after, `others are sent: ${JSON.stringify(s.police.units)}`);
    await game.render(); await page.waitForTimeout(80); await shot('level-2-chase');
    await page.keyboard.down('KeyC'); await game.step(30); await game.render(); await shot('level-2-behind'); await page.keyboard.up('KeyC'); await game.step(20);
    console.log('flee: ok', JSON.stringify(s.police.units.map((u) => [u.kind, u.mode, u.how, Math.round(u.d)])));
    // Gone: their sight broken by putting him far away, where nobody is.
    const gone = await game.eval(async () => {
      const g = window.__game; const T = window.__t; const { player } = g.ctx.systems; T.quiet = true;
      const release = T.hold();
      player.vehicle.setPose(1911, undefined, -475, 1.5); await g.teleport(975, -484, 2.8); await g.settle(); T.quiet = false;
      g.step(120); const searching = { ...T.state() };
      const over = await T.go(40, () => g.ctx.systems.heat.level === 0); release();
      return { searching: { state: searching.state, bar: searching.bar, zone: searching.zone }, over };
    });
    assert.equal(gone.searching.state, 'search'); assert.ok(gone.searching.zone.r > 30 && gone.searching.bar < 1);
    assert.ok(gone.over, 'the search ends at 0');
    s = await game.eval(() => window.__t.state()); assert.ok(s.told.some((t) => t[2] === 'escaped'));
    console.log('hide: ok');
  });

  if (part('escape')) await beat('escape', async () => {
    const tries = [];
    for (let k = 0; k < 4 && !tries.some((t) => t.over); k++) {
      const { id } = await game.eval((o) => window.__t.stage(o), { ...STRAIGHT, speed: 20, units: [['patrol', 26]] });
      tries.push(await game.eval(async ([car, turn]) => {
        const T = window.__t; const g = window.__game; const { ctx } = g; const { heat, police, player, traffic } = ctx.systems; const { roads } = ctx.world; const { edges } = roads; const rank = (e) => ctx.world.classes.roadClass[edges.cls[e]].rank;
        g.cmd['heat.set'](2, true); void car;
        const driver = traffic.spawnScripted(player.vehicle, { driver: player.vehicle.driver }); let going = false; let legs = 0; let seen = 0; let near = 0; let n = 0; let units = 0; let calm = true;
        const over = await T.go(150, () => {
          n++; if (heat.state === 'seen') seen++; near = Math.max(near, police.units.filter((u) => u.mode === 'chase' && u.d < 60).length); units = Math.max(units, police.units.filter((u) => u.mode === 'chase' || u.mode === 'search').length);
          if (police.stats().suspended.length) calm = false;
          if (player.vehicle?.state.health < 0.6) player.vehicle.repair();
          if (!going && heat.level) {                         // the next side street, 120 to 300 m on
            going = true; const p = player.position; const a0 = turn * 1.3 + legs++ * 0.9;
            for (let i = 0; i < 40; i++) { const a = a0 + i * 2.4; const d = 120 + (i * 37) % 180; const e = roads.nearestEdge(p.x + Math.sin(a) * d, p.z - Math.cos(a) * d, { connected: true, maxDist: 30 }); if (!e || (rank(e.edge) < 5 && i < 30)) continue; driver.driveTo({ x: e.x, z: e.z }, { speed: 95, lawful: false }).then(() => { going = false; }); break; }
          }
          return heat.level === 0 || police.arresting;
        });
        const out = { over: over && T.told.some((t) => t[2] === 'escaped'), taken: police.arresting, level: heat.level, seconds: n / 10, seen: seen / n, near, units, legs, calm }; driver.release();
        return out;
      }, [id, k]));
      if (tries.at(-1).taken) { await game.step(80); await page.keyboard.press('Enter'); await game.step(40); await game.eval(() => window.__t.free()); }
    }
    console.log('escape:', JSON.stringify(tries));
    assert.ok(tries.some((t) => t.over && t.seen > 0.05 && t.near > 0 && t.calm), 'he gets away from those who are after him');
  });

  if (part('arrest')) await beat('arrest', async () => {
    const before = await game.eval(async (o) => {
      const T = window.__t; const g = window.__game; await T.stage(o); g.cmd['heat.set'](2, true); const { ctx } = g;
      await T.go(20, () => ctx.systems.police.holding > 0.5);
      return { owed: T.paid(), clock: ctx.time.clock, day: ctx.time.day, holding: ctx.systems.police.holding };
    }, { ...STRAIGHT, units: [['patrol', 16], ['patrol', 26, -3]] });
    assert.ok(before.holding > 0.5, JSON.stringify(before));
    await game.render(); await shot('level-2-boxed');
    await game.eval(() => window.__t.go(6, () => window.__t.told.some((t) => t[0] === 'police:arrest')));
    await game.step(70); await game.render(); await page.waitForTimeout(900); await shot('arrest-slip');
    const slip = await game.eval(() => document.querySelector('#heat-slip.on .paper, [data-hud=slip]')?.textContent ?? '');
    assert.match(slip, /Offence notice/i); assert.match(slip, /150/); assert.match(slip, /2/);
    await page.keyboard.press('Enter'); await game.step(40);
    await game.eval(async () => { const g = window.__game; await window.__t.free(); g.step(30); });
    const after = await game.eval(() => { const s = window.__t.state(); const a = window.__game.ctx.world.anchor('respawn.police'); return { ...s, away: Math.hypot(s.player.x - a.x, s.player.z - a.z), clock: window.__game.ctx.time.clock, slip: Boolean(document.querySelector('#heat-slip.on, [data-hud=slip]')) }; });
    assert.equal(after.level, 0); assert.ok(after.away < 6, `${after.away} m from the station`); assert.equal(after.player.state, 'foot'); assert.equal(after.slip, false);
    assert.equal(after.owed, before.owed + 150); assert.ok(Math.abs(((after.clock - before.clock + 24) % 24) - 4) < 0.4, `${before.clock} → ${after.clock}`);
    await page.waitForTimeout(600); await game.render(); await shot('arrest-after');
    console.log('arrest: ok');
  });

  if (part('killed')) await beat('killed', async () => {
    const state = () => game.eval(() => { const g = window.__game; const { player, heat, police } = g.ctx.systems; return { level: heat.level, arresting: police.arresting, state: player.state, health: player.health, scale: g.ctx.time.scale, locked: player.locked, slips: document.querySelectorAll('#heat-slip.on .paper, [data-hud=slip]').length, text: document.querySelector('#heat-slip.on .paper, [data-hud=slip]')?.textContent ?? '', filter: g.ctx.canvas.style.filter }; });
    await game.eval(async (o) => { const T = window.__t; const g = window.__game; await T.stage(o); const { player, police } = g.ctx.systems; player.leave(); g.step(90); g.cmd['heat.set'](2, true); T.hurt = player.hurt; void police.arrest(); }, { ...STRAIGHT, units: [['patrol', 24]] });
    await game.step(70); let s = await state(); assert.equal(s.slips, 1); assert.equal(s.arresting, true);
    await game.eval(() => { window.__game.ctx.systems.player.hurt(500); }); await game.step(5); s = await state(); assert.equal(s.health, 100, 'nothing harms him now');
    await game.eval(() => { window.__t.hurt(500); }); await game.step(400); s = await state();          // past the guard, as a fall or a train would
    assert.equal(s.health, 0); assert.equal(s.slips, 1); assert.match(s.text, /Offence notice/i); assert.equal(s.arresting, true);
    await page.keyboard.press('Enter'); await game.step(40); await game.eval(async () => { await window.__t.free(); window.__game.step(60); });
    s = await state(); assert.deepEqual([s.level, s.arresting, s.state, s.scale, s.locked, s.slips, s.filter], [0, false, 'foot', 1, false, 0, ''], JSON.stringify(s)); assert.ok(s.health >= 60);
    const walked = await game.eval(() => { const { x, z } = window.__game.ctx.systems.player.position; return [x, z]; });
    await page.keyboard.down('KeyW'); await game.step(60); await page.keyboard.up('KeyW');
    const p = await game.eval(() => { const { x, z } = window.__game.ctx.systems.player.position; return [x, z]; }); assert.ok(Math.hypot(p[0] - walked[0], p[1] - walked[1]) > 0.8, 'he walks');
    const come = await game.eval(async () => { const g = window.__game; g.cmd['heat.set'](2, true); return window.__t.go(20, () => g.ctx.systems.police.units.some((u) => u.mode === 'chase' || u.mode === 'search')); });
    assert.ok(come, 'they come again'); await game.eval(() => { window.__game.cmd['heat.set'](0); });
    console.log('killed: ok');
  });

  if (part('foot')) await beat('foot', async () => {
    const r = await game.eval(async (o) => {
      const T = window.__t; const g = window.__game; const { ctx } = g; const { player, heat, police } = ctx.systems;
      await T.stage(o); g.setTime(16); player.leave(); g.step(90); g.cmd['heat.set'](2, true);
      g.cmd['player.look'](1.55, -0.12);
      return { on: player.state, police: police.units.length, level: heat.level };
    }, { ...STRAIGHT, units: [['patrol', 24]] });
    assert.equal(r.on, 'foot');
    await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
    await game.eval(() => window.__t.go(5)); await game.render(); await shot('foot-chase');
    await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
    await game.eval(async () => {
      const g = window.__game; const { police, player } = g.ctx.systems;
      await window.__t.go(14, () => police.officers.some((o) => o.unit && o.d < 5) && g.cmd['police.stats']().hands > 1.6);
      const o = [...police.officers].sort((a, b) => a.d - b.d)[0]; if (o) g.cmd['player.look'](Math.atan2(o.x - player.position.x, player.position.z - o.z) + 0.35, -0.1); g.step(14);
    });
    await game.render(); await shot('foot-surrender');
    const taken = await game.eval(() => window.__t.go(25, () => window.__t.told.some((t) => t[0] === 'police:arrest')));
    const s = await game.eval(() => window.__t.state());
    assert.ok(taken, JSON.stringify([s.police, s.player.speed])); assert.equal(s.player.health, 100, 'no harm to one who gives up');
    await game.step(80); await page.keyboard.press('Enter'); await game.step(40);
    await game.eval(async () => { const g = window.__game; await window.__t.free(); });
    console.log('foot: ok');
  });

  if (part('respray')) await beat('respray', async () => {
    const r = await game.eval(async (o) => {
      const T = window.__t; const g = window.__game; const { heat } = g.ctx.systems; await T.stage(o); const release = T.hold();
      const out = {}; g.cmd['heat.set'](2, true); out.seen = heat.respray(); g.step(150); out.state = heat.state; out.unseen = heat.respray(); out.level = heat.level;
      g.cmd['heat.set'](3); out.three = heat.respray(); out.left = heat.level; g.cmd['heat.set'](0); release(); return out;
    }, STRAIGHT);
    assert.deepEqual(r, { seen: false, state: 'search', unseen: true, level: 0, three: false, left: 3 });
    console.log('respray: ok');
  });

  if (part('block')) await beat('block', async () => {
    await game.setTime(17);
    const { id } = await game.eval((o) => window.__t.stage(o), { ...STRAIGHT, speed: 20, units: [['patrol', 20]] });
    const b = await game.eval(async ([car, x, z]) => {
      const T = window.__t; const g = window.__game; const { ctx } = g; const { police, physics, player } = ctx.systems; const { world } = ctx; g.cmd['heat.set'](3, true); T.driveTo(car, x, z, 60);
      await T.go(40, () => police.blocks.length > 0);
      const q = police.blocks[0]; if (!q) return { state: T.state() };
      const me = player.position; const out = { x: q.x, z: q.z, heading: q.heading, side: q.gapSide, width: q.width, streets: q.edges.length, metres: Math.hypot(q.x - me.x, q.z - me.z), vehicles: q.units.length };
      // All the asphalt there is beside each other, and what of it a car could still drive through.
      const c = Math.cos(q.heading); const s = Math.sin(q.heading); const { asphalt, cobble } = world.ids.surface; const road = (k) => { const u = world.surfaceAt(q.x + c * k, q.z + s * k); return u === asphalt || u === cobble; };
      let from = -q.width / 2 + 1; let to = q.width / 2 - 1; while (from > -30 && road(from - 0.2)) from -= 0.2; while (to < 30 && road(to + 0.2)) to += 0.2;
      g.step(3); physics.sync(); const y = physics.groundAt(q.x, q.z) + 0.8; const holes = []; let run = 0;
      for (let k = from; k <= to + 0.1; k += 0.1) {
        const hit = physics.raycast({ x: q.x + c * k - s * 5, y, z: q.z + s * k + c * 5 }, { x: s, y: 0, z: -c }, 10, physics.GROUPS.VEHICLE | physics.GROUPS.STATIC);
        if (!hit) run += 0.1; if ((hit || k > to) && run > 0) { holes.push([run, k - run / 2]); run = 0; }
      }
      holes.sort((l, r) => r[0] - l[0]); out.asphalt = to - from; out.free = holes[0]?.[0] ?? 0; out.middle = holes[0]?.[1] ?? 0; out.other = holes[1]?.[0] ?? 0; return out;
    }, [id, ...FAR]);
    assert.ok(b.metres > 100, JSON.stringify(b)); assert.ok(b.free > 2.4 && b.free < 4.8, `gap ${b.free} m`); assert.ok(b.other < 1.7, `another hole: ${JSON.stringify(b)}`);
    await game.eval(() => window.__t.go(20, () => { const { police, player } = window.__game.ctx.systems; const q = police.blocks[0]; return !q || Math.hypot(q.x - player.position.x, q.z - player.position.z) < 42; }));
    await game.render(); await shot('level-3-block');
    const through = await game.eval(async ([car, q]) => {
      const g = window.__game; const T = window.__t; const { player, police } = g.ctx.systems; const c = Math.cos(q.heading); const s = Math.sin(q.heading); const at = (a) => [q.x + c * q.middle + s * a, q.z + s * q.middle - c * a, 34];
      const v = player.vehicle; const hp = v.state.health; g.cmd['vehicles.follow'](car, [at(-24), at(-12), at(0), at(12), at(30)], { analogue: true });
      let behind = 0; const ok = await T.go(20, () => { if (police.units.some((u) => u.mode === 'chase' && u.d < 45)) behind++; return (player.position.x - q.x) * s - (player.position.z - q.z) * c > 14; });
      return { ok, lost: hp - v.state.health, behind: behind / 10, suspended: police.stats().suspended, units: police.units.map((u) => [u.kind, u.mode, u.how, Math.round(u.d)].join(' ')) };
    }, [id, b]);
    assert.ok(through.ok && through.lost < 0.35 && through.behind > 0.5 && !through.suspended.length, JSON.stringify([through, b]));
    console.log('block: ok', JSON.stringify(b), JSON.stringify(through));
  });
  const book = await game.eval(() => ({ jumps: window.__t.jumps, popped: window.__t.popped }));
  assert.deepEqual(book.popped, [], 'nobody comes into being in view'); assert.deepEqual(book.jumps, [], 'nobody is moved');
});

if (part('phone')) {
  for (const [name, profile] of [['iphone-tall', PHONES.iphone.tall], ['iphone-wide', PHONES.iphone.wide], ['android-tall', PHONES.android.tall], ['android-wide', PHONES.android.wide]]) {
    await runPhone(profile, { task: 'heat.game', page: 'index', world: 'data', params: { roam: '1' }, quality: 'low', manifest, lang: name.startsWith('iphone') ? 'pt' : 'en' }, async (session) => {
      const { game, shot, touch } = session;
      await open(session);
      const row = await game.eval(async (o) => {
        const T = window.__t; const g = window.__game; await T.stage(o); g.cmd['heat.set'](2, true); await T.go(1.5); g.step(2);
        const e = document.querySelector('#heat-row.on, [data-hud=heat]'); const r = e?.getBoundingClientRect(); const pip = e?.querySelector('svg')?.getBoundingClientRect(); const view = g.ctx.canvas.getBoundingClientRect();
        const others = [...document.querySelectorAll('[data-touch]')].filter((q) => getComputedStyle(q).display !== 'none' && q.offsetParent !== null).map((q) => [q.dataset.touch, q.getBoundingClientRect()]).filter(([, q]) => r && q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top).map(([id]) => id);
        return r && { inside: r.left >= view.left && r.right <= view.right && r.top >= view.top && r.bottom <= view.bottom, pip: pip?.width, others };
      }, { ...STRAIGHT, units: [['patrol', 16], ['patrol', 26, -3]] });
      assert.ok(row?.inside && row.others.length === 0, JSON.stringify(row)); assert.ok(row.pip >= 7, `${row.pip} px`);
      // The light of the sirens behind him, held at its brightest for the picture: clear of the station card and of the strip with the hint.
      const glow = await game.eval(async () => {
        const e = document.createElement('style'); e.id = 'still'; e.textContent = '#heat-glow i{animation:none!important}'; document.head.append(e); window.__game.step(6);
        const g = document.querySelector('#heat-glow'); return { strength: Number(getComputedStyle(g).opacity), layout: document.querySelector('[data-layout]').dataset.layout };
      });
      assert.ok(glow.strength > 0.6, JSON.stringify(glow)); assert.equal(glow.layout, name.endsWith('tall') ? 'tall' : 'wide');
      await game.render(); await shot(`phone-${name}-row`); await game.eval(() => document.querySelector('#still').remove());
      const got = await game.eval(() => window.__t.go(25, () => window.__t.told.some((t) => t[0] === 'police:arrest')));
      assert.ok(got, 'arrested');
      await game.step(70); await game.render(); await session.page.waitForTimeout(500); await shot(`phone-${name}-slip`);
      const paper = await game.eval(() => { const r = document.querySelector('#heat-slip .paper, [data-hud=slip]').getBoundingClientRect(); return [r.left, window.innerWidth - r.right]; });
      assert.ok(paper[0] >= 0 && paper[1] >= 0, `the slip fits: ${paper}`);
      await touch.tap('#heat-slip button, [data-hud=slip] button'); await game.step(40);
      const left = await game.eval(async () => { const g = window.__game; await window.__t.free(); g.step(20); return [g.ctx.systems.heat.level, g.ctx.systems.player.state]; });
      assert.deepEqual(left, [0, 'foot']);
      console.log(`phone ${name}: ok`);
    });
  }
}
assert.deepEqual(failed, []);
console.log('heat.game: done');
