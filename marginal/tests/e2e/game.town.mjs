/**
 * The people of the town as the player meets them, through `index.html` with the game's own manifest on the real map, in free roam:
 *   walk     half a minute through the old town on foot, half a minute at the wheel through Estoril: how many there are, nobody comes into being in view, nobody stands in a carriageway
 *   car      a car at people on a square: they get out of its way; the horn turns heads
 *   gun      aimed at: hands up. A shot: he falls and bleeds, the others run, one of them phones, the alert rises; nothing is paid. Who comes past a body looks
 *   police   an officer sees somebody shot; people run while he fires
 *   GAME_TOWN=desktop,wide   some profiles only   GAME_TOWN_PART=walk,car,gun   some parts only. Pictures: tests/out/game/town-<profile>-<beat>.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { STRAIGHT, beats, begin, survey } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.GAME_TOWN?.split(','); const parts = process.env.GAME_TOWN_PART?.split(','); const part = (n) => !parts || parts.includes(n);
const PROFILES = { desktop: ['high', null], wide: ['low', PHONES.pro.wide] };
const { beat, end } = beats();

/** Runs in the page: who comes into being in view, and who stands in a street. */
function census(near) {
  window.__near = near;            // m; further off people may dissolve in before his eyes (`hidden` of the tier)
  const g = window.__game; const { ctx } = g; const S = ctx.systems; const known = new Set(); const still = new Map();
  const C = window.__c = { popped: [], stands: [], most: 0, least: 999, near: 0, looks: 0 };
  const seen = (p) => {
    const c = ctx.camera; c.updateMatrixWorld(true); const v = c.position.clone().set(p.x, p.y + 1.1, p.z); const d = v.distanceTo(c.position); if (d > window.__near || v.clone().applyMatrix4(c.matrixWorldInverse).z > 0) return false;
    const w = v.clone().project(c); if (Math.abs(w.x) > 0.97 || Math.abs(w.y) > 0.97) return false; const f = c.position; const { physics } = S;
    return !physics.raycast({ x: f.x, y: f.y, z: f.z }, { x: p.x - f.x, y: p.y + 1.1 - f.y, z: p.z - f.z }, d - 0.6, physics.GROUPS.STATIC | physics.GROUPS.TERRAIN | physics.GROUPS.VEHICLE);
  };
  C.know = () => { for (const p of S.peds.list) known.add(p.id); };
  C.fresh = () => { known.clear(); for (const p of S.peds.list) known.add(p.id); still.clear(); };
  /** So many frames; who is new is looked for at once: he may step out from behind a wall a moment later. */
  C.go = (n) => { for (let i = 0; i < n; i++) { g.step(1); for (const p of S.peds.list) if (!known.has(p.id)) { known.add(p.id); if (!p.scripted && seen(p)) C.popped.push([p.preset, Math.round(p.x), Math.round(p.z), Math.round(Math.hypot(p.x - ctx.camera.position.x, p.z - ctx.camera.position.z)), p.state]); } } };
  C.look = (h) => {
    const me = S.player.position; let near = 0; C.looks++;
    for (const p of S.peds.list) {
      if (Math.hypot(p.x - me.x, p.z - me.z) < 40) near++;
      // On asphalt, not on a crossing, not hurt or afraid, and at the same place for eight seconds.
      const l = still.get(p.id); const there = ctx.world.surfaceAt(p.x, p.z) === ctx.world.ids.surface.asphalt && !['down', 'rise', 'ride', 'cower', 'hands', 'busy'].includes(p.state) && !(Math.abs(p.y - ctx.world.heightAt(p.x, p.z)) > 0.4);
      if (!there || !l || Math.hypot(p.x - l.x, p.z - l.z) > 0.8) still.set(p.id, { x: p.x, z: p.z, t: 0 }); else if ((l.t += h) > 8 && !l.told) { l.told = true; const e = ctx.world.roads.nearestEdge(p.x, p.z, { maxDist: 6 }); if (e && Math.abs(e.offset) < ctx.world.roads.edges.width[e.edge] / 2 - 0.4) C.stands.push([p.preset, p.state, Math.round(p.x), Math.round(p.z)]); }
    }
    const n = S.peds.list.length; C.most = Math.max(C.most, n); C.least = Math.min(C.least, n); C.near += near;
  };
  C.fresh();
}

for (const [name, [quality, phone]] of Object.entries(PROFILES)) {
  if (only && !only.includes(name)) continue;
  const go = async (s) => {
    const { game, page, touch } = s; await begin(s); await game.eval(census, phone ? 66 : 115);
    const look = async (what, { has = [] } = {}) => { await game.settle(); await game.step(1); await game.render(); await page.waitForTimeout(250); await s.shot(`town-${name}-${what}`); const l = await survey(game); assert.deepEqual(l.bad, [], what + ': layout'); for (const id of has) assert.ok(l.hud.includes(id), `${what}: ${id}: ${l.hud}`); return l; };
    const go2 = async (id, h) => { await game.eval(async ([a, hour]) => { const { ctx } = window.__game; const S = ctx.systems; if (S.player.vehicle) { S.player.leave(); window.__game.step(90); } const q = ctx.world.anchor(a); await ctx.game.teleport(q.x, q.z, q.heading, q.y); S.environment.setTime(hour); }, [id, h]); await game.settle(); for (let i = 0; i < 8; i++) { await game.step(60); await game.settle(); } await game.eval(() => window.__c.fresh()); };

    if (part('walk')) await beat(name + ' walk', async () => {
      await go2('meet.oldtown_square', 18.5); await look('oldtown');
      // Along the paths people use: from one of them to the next.
      const walked = await game.eval(async () => {
        const g = window.__game; const { ctx } = g; const { player, physics } = ctx.systems; let m = 0; let last = { ...player.position }; let turn = player.heading; let was = turn; const { GROUPS, RAPIER } = physics; const ball = new RAPIER.Ball(0.4); const real = ctx.input.axis.bind(ctx.input); ctx.input.axis = (n) => (n === 'moveY' ? 1 : real(n));
        for (let i = 0; i < 180; i++) { const p = player.position; if (i % 3 === 0) { let best = -1; let to = turn; for (const a of [0, 0.4, -0.4, 0.9, -0.9, 1.6, -1.6, 2.6]) { const h = turn + a; const hit = physics.shapeCast(ball, { x: p.x, y: p.y + 1, z: p.z }, null, { x: Math.sin(h), y: 0, z: -Math.cos(h) }, 9, GROUPS.STATIC | GROUPS.VEHICLE); const d = (hit ? hit.distance : 9) - Math.abs(a); if (d > best) { best = d; to = h; } } turn = to; } if (Math.abs(turn - was) > 0.3) { g.cmd['player.look'](turn, -0.1); g.step(2); window.__c.know(); } was = turn;      // a view thrown round in one frame shows whoever has just come behind his back
          g.cmd['player.look'](turn, -0.1); window.__c.go(10); window.__c.look(1 / 6); if (i % 9 === 0) await g.settle(); m += Math.hypot(player.position.x - last.x, player.position.z - last.z); last = { ...player.position }; }
        ctx.input.axis = real; return m;
      });
      const c = await game.eval(() => ({ ...window.__c })); console.log(`  ${name} on foot ${walked.toFixed(0)} m: ${c.least} to ${c.most} people, ${(c.near / c.looks).toFixed(1)} within 40 m; popped ${JSON.stringify(c.popped)}, in the street ${JSON.stringify(c.stands)}`); await look('walk');
      assert.ok(walked > 30); assert.ok(c.most >= (phone ? 14 : 40), 'people about: ' + c.most); assert.ok(c.near / c.looks >= (phone ? 2 : 5), 'near him: ' + c.near / c.looks); assert.deepEqual(c.popped, []); assert.deepEqual(c.stands, []);
      await go2('meet.estoril_gardens', 18); await game.eval(() => { const { freedrive, traffic } = window.__game.ctx.systems; traffic.density(0.5); freedrive.drive('hatch_a'); window.__game.step(30); window.__c.popped.length = window.__c.stands.length = 0; window.__c.near = window.__c.looks = 0; });
      const drove = await game.eval(async () => {
        const g = window.__game; const { ctx } = g; const { traffic, player } = ctx.systems; const v = player.vehicle; const p = player.position; const d = traffic.spawnScripted(v, { x: p.x, z: p.z, y: p.y, heading: player.heading }); const a = ctx.world.anchor('meet.station'); void d.driveTo({ x: a.x, z: a.z }, { speed: 55, lawful: false });
        let m = 0; let top = 0; let last = { ...player.position }; let hit = 0; const off = ctx.events.on('ped:knockdown', ({ by }) => { if (by === v) hit++; });
        for (let i = 0; i < 180; i++) { window.__c.go(10); window.__c.look(1 / 6); if (i % 4 === 0) await g.settle(); top = Math.max(top, player.speed * 3.6); m += Math.hypot(player.position.x - last.x, player.position.z - last.z); last = { ...player.position }; if (i === 90) window.__mid = 1; } off?.(); d.release(); return { m, top, hit };
      });
      const e = await game.eval(() => ({ ...window.__c })); console.log(`  ${name} at the wheel ${JSON.stringify(drove)}: ${(e.near / e.looks).toFixed(1)} within 40 m; popped ${JSON.stringify(e.popped)}, in the street ${JSON.stringify(e.stands)}`); await look('drive', { has: ['cluster'] });
      assert.ok(drove.m > 120 && drove.top > 30, JSON.stringify(drove)); assert.deepEqual(e.popped, []); assert.deepEqual(e.stands, []);
    });

    if (part('car')) await beat(name + ' car', async () => {
      await go2('meet.oldtown_square', 18.5);
      const r = await game.eval(async () => {
        const g = window.__game; const { ctx } = g; const S = ctx.systems; const { peds, player, vehicles, physics } = S; let dodged = 0; let hit = 0; let looked = 0; const who = [];
        const p0 = player.position; const spot = { x: p0.x, y: p0.y, z: p0.z }; const h = player.heading; const v = vehicles.spawn('hatch_a', { x: spot.x, y: spot.y + 0.1, z: spot.z, heading: h }); physics.sync(); player.enter(v, { now: true }); g.step(30);
        const off = ctx.events.on('ped:knockdown', () => { hit++; });
        for (let i = 0; i < 6; i++) { const d = 7 + i * 1.5; const x = spot.x + Math.sin(h) * d + (i % 2 ? 0.7 : -0.7) * Math.cos(h); const z = spot.z - Math.cos(h) * d + (i % 2 ? 0.7 : -0.7) * Math.sin(h); const a = peds.spawnScripted('casual', { x, z, heading: h }); const { ped } = a; a.release(); ped.state = 'stay'; ped.until = 1e9; who.push(ped); }
        g.step(10); v.setInput({ horn: true }); const real = ctx.input.down.bind(ctx.input); ctx.input.down = (n) => n === 'horn' || real(n); g.step(90); looked = who.filter((p) => p.lookFor > 0 || p.state === 'dodge').length; ctx.input.down = real; window.__who = who; await g.settle(); g.render(); return new Promise((ok) => { ok({ looked, dodged, hit, off: Boolean(off) }); });
      }); await look('horn');
      const f = await game.eval(async () => { const g = window.__game; const { player } = g.ctx.systems; const who = window.__who; let hit = 0; const away = new Set(); const off = g.ctx.events.on('ped:knockdown', () => { hit++; }); player.vehicle.setSpeed(8); for (let i = 0; i < 100; i++) { g.step(1); for (const p of who) if (p.state === 'dodge' || p.fear) away.add(p.id); if (i === 40) { g.render(); } } off?.(); player.vehicle.setSpeed(0); return { away: away.size, hit }; });
      console.log(`  ${name} horn: ${r.looked} of 6 look or step aside; car at 29 km/h: ${f.away} jump, ${f.hit} hit`); await look('car'); assert.ok(r.looked >= 3, JSON.stringify(r)); assert.ok(f.away >= 2, JSON.stringify(f));
    });

    if (part('gun')) await beat(name + ' gun', async () => {
      await go2('meet.oldtown_square', 18.5);
      const near = await game.eval(async () => {
        const g = window.__game; const { ctx } = g; const S = ctx.systems; const p = S.player.position; S.heat.clear('test'); g.cmd['police.clear'](); window.__t.told.length = 0; window.__before = S.economy?.money ?? 0;
        S.combat.give(S.player, 'pistol', 60); S.combat.select(S.player, 'pistol'); const { physics } = S;
        // Where nothing stands between: neither before him nor before the camera at his shoulder.
        const open = (a) => [-0.8, 0, 0.8].every((w) => !physics.raycast({ x: p.x + Math.cos(a) * w, y: p.y + 1.35, z: p.z + Math.sin(a) * w }, { x: Math.sin(a), y: 0, z: -Math.cos(a) }, 8, physics.GROUPS.STATIC | physics.GROUPS.TERRAIN | physics.GROUPS.CHARACTER | physics.GROUPS.VEHICLE, { exclude: S.player.body }));
        let h = S.player.heading; for (let k = 0; k < 24 && !open(h); k++) h += 0.26; g.cmd['player.look'](h, -0.1); g.step(20); let q = null; for (const d of [6, 5, 4]) { const x = p.x + Math.sin(h) * d; const z = p.z - Math.cos(h) * d; const a = S.peds.spawnScripted('casual', { x, z, heading: h + Math.PI }); q = a.ped; a.release(); q.state = 'stay'; q.until = 1e9; g.step(6); if (q.alive) break; }
        window.__w = q; g.step(20); return S.peds.list.length;
      });
      const sight = (up = 1.2) => game.eval((h) => { const w = window.__w; window.__t.sight(w.x, w.y + h, w.z); }, up); let held = null; if (phone) { await sight(); held = await page.evaluate(() => [...document.querySelectorAll('[data-touch=aim], [data-arm=aim]')].map((e) => [e.dataset.arm ? 'arm' : 'touch', e.checkVisibility()]).find((q) => q[1])?.[0]); assert.ok(held, 'a button to aim'); await touch.tap(`[data-${held}=aim]`); } else { await page.mouse.move(640, 360); await page.mouse.down({ button: 'right' }); }
      let hands = false; for (let i = 0; i < 10; i++) { await sight(); await game.step(12); hands ||= await game.eval(() => window.__w.state === 'hands' && window.__w.character.anim?.clip?.name === 'handsUp'); if (hands && i > 4) break; }
      assert.ok(hands, 'hands up: ' + JSON.stringify(await game.eval(() => { const { player, combat, physics } = window.__game.ctx.systems; const w = window.__w; const a = player.aim(); return [w.state, w.character.anim?.clip?.name, player.aiming, player.state, window.__game.cmd['combat.state'](), Math.hypot(w.x - player.position.x, w.z - player.position.z), a, w.x, w.y, w.z]; }))); await look('hands', { has: ['weapon'] });
      for (let i = 0; i < 30 && !(await game.eval(() => window.__w.state === 'down')); i++) { await sight(); if (phone) await touch.tap('[data-touch=attack]'); else { await page.mouse.down(); await game.step(3); await page.mouse.up(); } await game.step(16); }
      const shot = await game.eval(() => { const S = window.__game.ctx.systems; return { state: window.__w.state, fled: S.peds.list.filter((p) => p.fear).length, cower: S.peds.list.filter((p) => p.state === 'cower').length, blood: window.__game.cmd['combat.state']().blood?.marks }; }); await sight(0.3); await look('shot'); if (phone) await touch.tap(`[data-${held}=aim]`); else await page.mouse.up({ button: 'right' });
      console.log(`  ${name} ${near} people: ${JSON.stringify(shot)}`); assert.equal(shot.state, 'down'); assert.ok(shot.fled >= 3, 'the others run: ' + JSON.stringify(shot)); assert.ok(shot.blood > 0);
      const told = await game.eval(() => window.__t.go(45, () => window.__game.ctx.systems.heat.level > 0)); const t = await game.eval(() => window.__t.state()); assert.ok(told, 'somebody phones: ' + JSON.stringify(t.told.slice(-12))); await look('alert', { has: ['heat'] });
      assert.equal(await game.eval(() => window.__game.ctx.systems.economy?.money ?? 0), await game.eval(() => window.__before), 'nothing is paid for it');
      // Dead, after a while: who comes past looks at him.
      const seen = await game.eval(async () => { const g = window.__game; const S = g.ctx.systems; const w = window.__w; if (!w.alive || w.state !== 'down') return null; S.heat.clear('test'); S.combat.disarm(S.player, { all: true }); const a = S.peds.spawnScripted('casual', { x: w.x + 3, z: w.z + 2, heading: 0 }); const q = a.ped; a.release(); q.state = 'stay'; q.until = 1e9; for (let i = 0; i < 20 && !(q.lookFor > 0 || q.fear); i++) g.step(12); return Boolean(q.lookFor > 0 || q.fear); }); assert.notEqual(seen, false, 'he looks at the body');
    });

    if (part('police')) await beat(name + ' police', async () => {
      await game.eval(async (o) => { const T = window.__t; await T.stage(o); const { peds, combat, player } = window.__game.ctx.systems; T.men = []; for (let i = 0; i < 4; i++) { const q = T.at(9 + 2 * i, 3.6); const a = peds.spawnScripted('casual', { ...q, heading: T.h }); a.release(); a.ped.state = 'stay'; a.ped.until = 1e9; T.men.push(a.ped); } window.__game.step(10); combat.give(player, 'pistol', 60); combat.select(player, 'pistol'); }, { ...STRAIGHT, type: null, units: [['patrol', 26]] });
      await game.eval(() => { const S = window.__game.ctx.systems; const w = window.__t.men[0]; S.combat.damage(w, 200, { source: S.player, kind: 'shot', zone: 'torso' }); window.__game.ctx.events.emit('crime', { kind: 'gunfire', x: S.player.position.x, z: S.player.position.z, severity: 3, witnessed: false, by: S.player }); });
      const seen = await game.eval(() => window.__t.go(12, () => window.__game.ctx.systems.heat.level >= 2)); const t = await game.eval(() => ({ s: window.__t.state(), men: window.__t.men.map((m) => [m.state, Boolean(m.fear)]) })); console.log(`  ${name} police: level ${t.s.level}, ${JSON.stringify(t.men)}`); await look('police', { has: ['heat'] });
      assert.ok(seen, JSON.stringify(t.s.told.slice(-10))); assert.equal(t.men[0][0], 'down'); assert.ok(t.men.slice(1).some((m) => m[1] || ['walk', 'cower'].includes(m[0])), 'the others do not stand there');
    });
    assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
  };
  const o = { task: 'game.town', page: 'index', world: 'data', quality };
  await beat(name, () => (phone ? runPhone(phone, o, go) : run({ ...o, viewport: { width: 1280, height: 720 } }, go)));
}
end();
