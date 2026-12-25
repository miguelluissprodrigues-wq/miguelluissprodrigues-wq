/**
 * Fists and firearms in the game itself (`index.html`, the real map, alert and police at work), by real mouse, keys and touches; each part with its outcome:
 *   range    dummies at 5, 20 and 50 m: the share of shots that meet lies in the band that `src/content/weapons.js` promises, by mouse and by thumb
 *   fists    three blows fell a man; held, the button shoves
 *   guard    an armed guard notices, fires, is hit, falls or gives up; the player is hurt and stays in the fight
 *   drive    from the wheel to the side; a gunman in another car answers
 *   tyre     a round in a tyre of a moving car pulls it to that side
 *   people   an officer hit in the arm and in the leg; the same wounds when the pace keeper sheds; a driver of the traffic
 *   gore     pools, a limb, prints of soles; "reduced" and "off" draw what they say
 *   phone    weapon, aim, fire, reload on an iPhone upright and on its side, by thumb
 *   cost     what combat adds: script a frame and draw calls, idle and in a fight
 *   COMBAT_GAME=range,fists   some parts only; COMBAT_TIER=low|high. Pictures: tests/out/combat/*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { WEAPONS } from '../../src/content/weapons.js';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { light } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.COMBAT_GAME?.split(','); const part = (name) => !only || only.includes(name);
const manifest = [...new Set([...MANIFEST, 'heat', 'police', 'combat'])]; const quality = process.env.COMBAT_TIER ?? 'low'; const PLAY = '#card-menu li:first-child button';

/** Runs in the page. */
function tools() {
  const g = window.__game; const { ctx } = g; const S = ctx.systems; const T = window.__c = { told: [], dummies: [] };
  for (const type of ['combat:shot', 'combat:hit', 'combat:down', 'crime', 'player:hurt']) ctx.events.on(type, (e) => T.told.push({ type, mine: (e.by ?? null) === S.player, target: e.target === S.player ? 'player' : e.target?.id ?? null, kind: e.kind ?? null, zone: e.zone ?? null, stay: e.stay ?? null, weapon: e.weapon ?? null }));
  T.heard = (type, f = () => true) => T.told.filter((e) => e.type === type && f(e));
  T.at = (d, side = 0) => { const p = S.player.position; const h = T.h; return { x: p.x + Math.sin(h) * d + Math.cos(h) * side, z: p.z - Math.cos(h) * d + Math.sin(h) * side }; };
  /** The Marginal, straight and level for 400 m, nobody about. */
  T.stage = async (o = {}) => {
    g.cmd['heat.set'](0); g.cmd['police.clear'](); T.release?.(); T.release = S.police.suspend('test'); g.cmd['combat.clear'](); S.combat.disarm(S.player, { all: true }); for (const d of T.dummies.splice(0)) { d.handle.remove(); d.character.dispose(); }
    if (S.player.vehicle) { S.player.vehicle.setSpeed(0); S.player.leave(); g.step(90); }
    await g.teleport(o.x ?? 1660, o.z ?? -394, o.heading ?? 1.55); await g.settle(); g.cmd['traffic.force'](0); S.traffic.clearArea(1660, -394, 500); for (const v of [...S.vehicles.list]) if (!v.parked && v !== S.player.vehicle) v.despawn();
    T.h = o.heading ?? 1.55; g.cmd['player.place'](o.x ?? 1660, o.z ?? -394, T.h); g.cmd['player.look'](T.h, -0.08); if (S.player.health <= 0) await S.player.respawn({ x: 1660, z: -394, heading: T.h }); S.player.heal(100); g.step(30); g.cmd['combat.seed'](o.seed ?? 1); T.told.length = 0;
  };
  /** Somebody who stands there and counts. */
  T.dummy = (d, side = 0, o = {}) => {
    const q = T.at(d, side); const c = S.characters.create({ seed: 40 + T.dummies.length, preset: o.preset ?? 'worker' }); c.object3D.position.set(q.x, S.physics.groundAt(q.x, q.z), q.z); c.object3D.rotation.y = -(T.h + Math.PI);
    const t = { id: 'dummy' + T.dummies.length, position: c.object3D.position, height: c.height, character: c, threat: o.threat !== false, hits: 0, taken: 0, hurt(n) { this.hits++; this.taken += n; return false; } }; t.handle = S.combat.targets.add(t); T.dummies.push(t); return t;
  };
  /** A hand that keeps the sight on a chest. */
  T.sight = (t, up = 0.68) => { for (let i = 0; i < 3; i++) { const a = S.player.aim(); const dx = t.position.x - a.origin.x; const dz = t.position.z - a.origin.z; g.cmd['player.look'](Math.atan2(dx, -dz), Math.atan2(t.position.y + t.height * up - a.origin.y, Math.hypot(dx, dz))); g.step(1); } };
  T.arm = (id, rounds = 400) => { S.combat.give(S.player, id, rounds); S.combat.select(S.player, id); g.step(30); };
  T.state = () => ({ ...g.cmd['combat.state'](), health: S.player.health, heat: S.heat.level });
}
const open = async ({ page, game, touch }) => { if (touch) await touch.tap(PLAY); else await page.click(PLAY); await page.waitForSelector('#card', { state: 'hidden' }); await game.step(20); await game.settle(); await game.eval(tools); };
const failed = []; const beat = async (name, fn) => { try { await fn(); console.log(`${name}: ok`); } catch (error) { failed.push(name); console.log(`${name}: FAILED`, String(error.stack ?? error).slice(0, 900)); } };
/** The band itself, but for one round: every stage begins with the same random numbers and is driven by stepped frames, so a run gives what the last one gave. */
const ROUNDS = 60; const band = (share, id, d, n) => { const [lo, hi] = WEAPONS[id].hits[d]; const one = 1 / n + 1e-9; assert.ok(share >= lo - one && share <= hi + one, `${id} at ${d} m: ${share.toFixed(3)} of ${n}, promised ${lo}…${hi}`); };
const DESK = ['range', 'fists', 'guard', 'drive', 'tyre', 'people', 'gore', 'cost'];

if (DESK.some(part)) await run({ task: 'combat.game', page: 'index', world: 'data', params: { roam: '1' }, quality, manifest, viewport: { width: 960, height: 540 } }, async (session) => {
  const { page, game, shot } = session; await open(session); await light(session); await game.setTime(16);         // `light`: buttons as events made in the page, or a busy machine keeps them back for minutes

  if (part('range')) await beat('range', async () => {
    const rows = [];
    for (const id of ['pistol', 'revolver', 'smg', 'shotgun', 'rifle']) for (const d of [5, 20, 50]) {
      await game.eval(async ([w, far]) => { const T = window.__c; await T.stage(); window.t = T.dummy(far); T.arm(w); }, [id, d]);
      await page.mouse.move(480, 270); await page.mouse.down({ button: 'right' }); await game.step(24); await game.eval(() => window.__c.sight(window.t)); await page.mouse.down();
      const r = await game.eval((most) => { const T = window.__c; const { combat, player } = window.__game.ctx.systems; const n = () => T.heard('combat:shot').length; for (let i = 0; i < 1200 && n() < most; i++) { window.__game.step(2); T.sight(window.t); if (i % 100 === 99) combat.give(player, combat.armed(player).id, 60); } return { shots: n(), met: window.t.hits }; }, ROUNDS);
      await page.mouse.up(); await page.mouse.up({ button: 'right' }); await game.step(5); rows.push([id, d, r.shots, +(r.met / r.shots).toFixed(3)]); if (process.env.SHOW) console.log('  ', rows.at(-1).join(' '), Math.round(performance.now() / 1000) + ' s'); assert.ok(r.shots >= ROUNDS, JSON.stringify(r)); band(r.met / r.shots, id, d, r.shots);
    }
    console.log('  by mouse', JSON.stringify(rows));
  });

  if (part('fists')) await beat('fists', async () => {
    await game.eval(async () => { const T = window.__c; await T.stage(); const { characters, physics } = window.__game.ctx.systems; const q = T.at(1.05); const c = characters.create({ seed: 3, preset: 'business' }); c.object3D.position.set(q.x, physics.groundAt(q.x, q.z), q.z); c.object3D.rotation.y = -(T.h + Math.PI); window.man = c; window.__game.step(20); });
    await page.mouse.move(480, 270); await game.step(2); for (let i = 0; i < 3; i++) { await game.eval(() => { window.__game.cmd['player.look'](window.__c.h + 0.5, -0.12); }); await page.mouse.down(); await game.step(3); await page.mouse.up(); await game.step(11); if (i === 0) { await game.eval(() => { window.__game.cmd['player.look'](window.__c.h + 0.9, -0.12); }); await game.step(2); await game.render(); await shot('fists-1'); } await game.step(16); }
    await game.eval(() => { window.__game.cmd['player.look'](window.__c.h + 0.9, -0.12); }); await game.step(6); await game.render(); await shot('fists-2'); const told = await game.eval(() => window.__c.told); const hits = told.filter((e) => e.type === 'combat:hit'); assert.equal(hits.length, 3, JSON.stringify(told)); assert.equal(told.filter((e) => e.type === 'combat:down').length, 1); assert.ok(told.some((e) => e.type === 'crime' && e.kind === 'punch') && told.some((e) => e.type === 'crime' && e.kind === 'assault'));
    await game.eval(() => { window.man.dispose(); });
  });

  if (part('guard')) await beat('guard', async () => {
    await game.eval(async () => { const T = window.__c; await T.stage(); T.arm('pistol'); const q = T.at(18); window.g1 = window.__game.ctx.systems.combat.enemies.spawn({ ...q, heading: T.h + Math.PI, weapon: 'pistol' }); });
    const first = await game.eval(() => { const T = window.__c; for (let i = 0; i < 120 && T.heard('combat:shot').length < 3; i++) window.__game.step(6); return { state: window.g1.state, shots: T.heard('combat:shot').length, s: i0(T) }; function i0(X) { return X.state().fighters; } });
    assert.ok(first.shots >= 3, 'he fires: ' + JSON.stringify(first)); await game.render(); await shot('guard-fires');
    await page.mouse.move(480, 270); await page.mouse.down({ button: 'right' }); await game.step(20); await page.mouse.down();
    const end = await game.eval(() => { const T = window.__c; const { g1 } = window; for (let i = 0; i < 240 && !g1.down && !['yield', 'leave', 'gone'].includes(g1.state); i++) { T.sight({ position: g1.position, height: g1.height }); window.__game.step(4); if (i % 7 === 6) { const k = window.__game.ctx.input; k.release('Mouse0'); window.__game.step(1); k.press('Mouse0'); } } return { state: g1.state, health: g1.health, mine: T.state().health, seconds: 0 }; });
    await page.mouse.up(); await page.mouse.up({ button: 'right' }); assert.ok(['down', 'yield', 'leave'].includes(end.state), JSON.stringify(end)); assert.ok(end.mine > 0, 'one guard does not kill him at once: ' + JSON.stringify(end)); await game.step(80); await game.eval(() => { window.__c.sight({ position: window.g1.position, height: 0.6 }); window.__game.step(20); }); await game.render(); await shot('guard-ends'); console.log('  ', JSON.stringify(end));
    assert.ok(!(await game.eval(() => window.__c.heard('crime', (e) => e.mine && e.kind !== 'gunfire').length)), 'he had begun it');
  });

  if (part('drive')) await beat('drive', async () => {
    await game.eval(async () => {
      const T = window.__c; const g = window.__game; const S = g.ctx.systems; await T.stage(); S.combat.give(S.player, 'smg', 240); S.freedrive.drive('sedan_a', { ...T.at(0), heading: T.h }); g.step(20); const p = T.at(2, -5); const v = S.vehicles.spawn('hatch_a', { ...p, heading: T.h }); g.step(20); window.other = v; window.mine = S.player.vehicle; S.combat.gunner(v, { weapon: 'smg', seconds: 40 }); T.told.length = 0;
      for (const c of [v, window.mine]) c.setSpeed(8);
    });
    await page.mouse.move(480, 270); await page.mouse.down();
    const r = await game.eval(() => { const T = window.__c; const g = window.__game; for (let i = 0; i < 50; i++) { g.cmd['player.look'](T.h - 1.3, -0.05); g.step(6); if (window.__game.ctx.systems.player.health < 50) window.__game.ctx.systems.player.heal(100); } return { mine: T.heard('combat:shot', (e) => e.mine).length, his: T.heard('combat:shot', (e) => !e.mine).length, met: T.heard('combat:hit', (e) => e.mine && e.kind === 'shot').length, back: T.heard('combat:hit', (e) => !e.mine).length, health: window.other.state.health }; });
    await game.render(); await shot('drive-by'); await page.mouse.up(); assert.ok(r.mine > 10 && r.met > 4 && r.health < 1, JSON.stringify(r)); assert.ok(r.his >= 5 && r.back > 0, JSON.stringify(r)); console.log('  ', JSON.stringify(r)); await game.eval(() => { window.other.despawn(); });
  });

  if (part('tyre')) await beat('tyre', async () => {
    const turn = async (flat) => game.eval(async (shoot) => {
      const T = window.__c; const g = window.__game; const S = g.ctx.systems; await T.stage(); T.arm('rifle'); const v = S.vehicles.spawn('sedan_a', { ...T.at(6, -4), heading: T.h }); g.step(40); let r = null;
      if (shoot) { const w = v.wheels.findIndex((o) => o.x > 0 && o.z > 0); const q = v.object3D.localToWorld(v.object3D.position.clone().set(v.wheels[w].x, v.spec.dims.wheelRadius, v.wheels[w].z)); const o = { x: S.player.position.x, y: S.player.position.y + 1.42, z: S.player.position.z }; r = S.combat.fire(S.player, { x: q.x - o.x, y: q.y - o.y, z: q.z - o.z }, { spread: 0 }); }
      v.setInput({ throttle: 0.3, steer: 0, brake: 0, handbrake: 0 }); v.setSpeed(15); const a0 = Math.atan2(v.forward.x, -v.forward.z); g.step(110); const a = Math.atan2(v.forward.x, -v.forward.z) - a0; const flats = v.flat; v.despawn(); return { what: r?.what ?? null, flats, turn: (Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI };
    }, flat);
    const none = await turn(false); const one = await turn(true); assert.equal(one.what, 'tyre', JSON.stringify(one)); assert.equal(one.flats.length, 1); assert.ok(one.turn - none.turn > 2, `whole ${none.turn.toFixed(1)}°, right rear flat ${one.turn.toFixed(1)}°`); console.log('  ', none.turn.toFixed(1), one.turn.toFixed(1));
  });

  if (part('people')) await beat('people', async () => {
    // Real people of the police and the town: what a round in an arm or a leg does, and the crime that is told of it.
    const officer = await game.eval(async () => {
      const T = window.__c; const g = window.__game; const S = g.ctx.systems; const { Officer } = await import(new URL('src/ai/police/officer.js', document.baseURI).href); const out = {};
      for (const [zone, bone] of [['arm', 'foreR'], ['leg', 'thighR']]) {
        await T.stage(); T.arm('pistol'); const q = T.at(6); const o = new Officer({ ctx: g.ctx, physics: S.physics }, 'patrol', { ...q, y: S.physics.groundAt(q.x, q.z), heading: T.h + Math.PI }); S.police.officers.push(o); S.combat.give(o, 'pistol', 60); g.step(20); g.render(); T.told.length = 0;
        const { boneAt } = await import(new URL('src/gameplay/combat/anatomy.js', document.baseURI).href); const p = boneAt(o.who, bone); S.combat.damage(o, 27, { source: S.player, kind: 'shot', zone, x: p.x, y: p.y, z: p.z }); out[zone] = { state: o.state, health: o.health, holds: S.combat.armed(o)?.id ?? null, crimes: T.heard('crime').map((c) => c.kind) }; window.o = o; g.step(40); if (zone === 'arm') { T.sight({ position: o.position, height: 1.78 }); g.step(4); }
        if (zone === 'leg') { g.step(330); out.leg.later = o.state; } else { S.police.officers.splice(S.police.officers.indexOf(o), 1); o.leave(0); }
      }
      S.police.officers.splice(S.police.officers.indexOf(window.o), 1); window.o.leave(0); return out;
    });
    console.log('  ', JSON.stringify(officer)); assert.equal(officer.arm.holds, null); assert.equal(officer.arm.state === 'down', false); assert.equal(officer.leg.state, 'down'); assert.notEqual(officer.leg.later, 'down'); assert.ok(officer.leg.health > 0);
    // The pace keeper thins what there is of it, and takes no kind away: the wound is there, and the arm hangs.
    const shed = await game.eval(async () => { const T = window.__c; const g = window.__game; const S = g.ctx.systems; const out = []; for (const level of [0, 1]) { await T.stage(); g.ctx.gfx.knobs.shed(new Map([['combat.blood', level]])); T.arm('pistol'); const f = S.combat.enemies.spawn({ ...T.at(5), heading: T.h + Math.PI, hostile: false, weapon: 'pistol' }); g.step(20); S.combat.damage(f, 20, { source: S.player, kind: 'shot', zone: 'arm', x: f.x, y: f.y + 1.2, z: f.z }); g.step(5); out.push([S.combat.gore, f.who.injury?.wounds.length ?? 0, f.maimed]); } g.ctx.gfx.knobs.shed(new Map()); return out; });
    assert.deepEqual(shed, [['full', 1, true], ['full', 1, true]]);
    // A driver of the traffic, through the side window.
    const drive = await game.eval(async () => {
      const T = window.__c; const g = window.__game; const S = g.ctx.systems; await T.stage(); g.cmd['traffic.force'](14); let v = null; for (let i = 0; i < 200 && !v; i++) { g.step(20); v = S.vehicles.list.find((o) => S.traffic.agentOf(o) && o.spec.wheels === 4 && o.driver === 'dummy' && !o.police && o.spec.class !== 'bus') ?? null; } if (!v) return null;
      const c = v.object3D.position; const f = v.forward; g.cmd['player.place'](c.x - f.z * 4, c.z + f.x * 4, 0); T.arm('pistol'); T.told.length = 0; let shots = 0;
      for (; shots < 30 && v.driver === 'dummy'; shots++) { const s = v.seats[0]; const w = v.object3D.localToWorld(v.object3D.position.clone().set(s.x, v.spec.dims.height * 0.8, s.z)); const o = S.player.position; S.combat.fire(S.player, { x: w.x - o.x, y: w.y - o.y - 1.42, z: w.z - o.z }, { spread: 0 }); g.step(14); if (S.combat.armed(S.player).dry) { S.combat.reload(S.player); g.step(100); } }
      const at0 = v.object3D.position.clone(); g.step(420); const out = { shots, driver: v.driver, agent: Boolean(S.traffic.agentOf(v)), speed: v.state.speed, rolled: at0.distanceTo(v.object3D.position), crimes: T.heard('crime').map((e) => e.kind) }; g.cmd['traffic.force'](0); return out;
    });
    console.log('  ', JSON.stringify(drive)); assert.ok(drive && drive.driver === null && !drive.agent, JSON.stringify(drive)); assert.ok(drive.crimes.includes('killing')); assert.ok(Math.abs(drive.speed) < 1.5, 'it has rolled to a stop: ' + drive.speed);
  });

  if (part('gore')) await beat('gore', async () => {
    const kill = async (level, weapon, zone) => game.eval(async ([l, w, z]) => {
      const T = window.__c; const g = window.__game; const S = g.ctx.systems; await T.stage(); S.combat.setGore(l); T.arm(w); const q = T.at(3.2); const f = S.combat.enemies.spawn({ ...q, heading: T.h + Math.PI, hostile: false, weapon: 'pistol', health: 40 }); g.step(20); window.f = f; g.render(); const { boneAt } = await import(new URL('src/gameplay/combat/anatomy.js', document.baseURI).href); const p = boneAt(f.who, z); const o = S.player.position;
      S.combat.fire(S.player, { x: p.x - o.x, y: p.y - (o.y + 1.42), z: p.z - o.z }, { spread: w === 'shotgun' ? 1 : 0 }); return true;
    }, [level, weapon, zone]);
    await kill('full', 'shotgun', 'shinR'); await game.step(3); await game.render(); await shot('gore-burst'); await game.step(60); await game.render();
    let s = await game.cmd('combat.state'); assert.equal(s.blood.level, 'full'); assert.ok(s.blood.limbs === 1 && s.blood.marks > 0, JSON.stringify(s.blood)); await game.step(420); await game.render(); s = await game.cmd('combat.state'); assert.ok(s.blood.pools.length >= 1 && s.blood.pools[0].r > 0.2, JSON.stringify(s.blood)); await shot('gore-pool');
    // He walks through it: prints.
    const prints = await game.eval(() => { const T = window.__c; const g = window.__game; const S = g.ctx.systems; const o = T.state().blood.pools[0]; const h = T.h; g.cmd['player.place'](o.x, o.z, h); g.step(4); const n = T.state().blood.marks; S.combat.select(S.player, null); g.cmd['player.look'](h, -0.35); g.ctx.input.press('KeyW'); g.step(120); g.ctx.input.release('KeyW'); return T.state().blood.marks - n; }); assert.ok(prints >= 4, `${prints} prints`); await game.eval(() => { const T = window.__c; window.__game.cmd['player.look'](T.h + Math.PI, -0.5); window.__game.step(30); }); await game.render(); await shot('gore-prints');
    await kill('reduced', 'shotgun', 'shinR'); await game.step(200); s = await game.cmd('combat.state'); assert.ok(s.blood.pools.length === 0 && s.blood.limbs === 0 && s.blood.marks > 0, JSON.stringify(s.blood));
    await kill('off', 'pistol', 'chest'); await game.step(3); s = await game.cmd('combat.state'); assert.ok(s.blood.marks === 0, JSON.stringify(s.blood)); await game.eval(() => { window.__game.ctx.systems.combat.setGore('full'); });
  });

  if (part('cost')) await beat('cost', async () => {
    const r = await game.eval(async () => {
      const T = window.__c; const g = window.__game; const S = g.ctx.systems; await T.stage(); const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0); const look = () => { g.render(); const s = g.stats(); return { calls: sum(s.calls), triangles: sum(s.triangles), ms: s.ms?.combat }; };
      const mean = (n) => { const out = []; for (let i = 0; i < n; i++) { const t = performance.now(); S.combat.fixedUpdate(1 / 60); S.combat.update(1 / 60); S.combat.lateUpdate(1 / 60); out.push(performance.now() - t); } out.sort((a, b) => a - b); return +out[n >> 1].toFixed(3); };
      const idle = { ...look(), median: mean(400) }; T.arm('smg'); for (let i = 0; i < 4; i++) { const q = T.at(9 + i * 2, i * 2 - 3); S.combat.enemies.spawn({ ...q, heading: T.h + Math.PI, weapon: 'smg' }); } g.step(200); const fight = { ...look(), median: mean(60) };
      for (const f of S.combat.enemies.list) S.combat.damage(f, 200, { source: S.player, kind: 'shot', zone: 'torso' }); g.step(300); return { idle, fight, after: { ...look(), median: mean(400) } };
    }); console.log('  ', JSON.stringify(r)); assert.ok(r.idle.median < 0.2, 'next to nothing while nobody fights'); assert.ok(r.after.calls - r.idle.calls <= 24, JSON.stringify(r));
  });
});

if (part('phone')) for (const [name, phone] of [['tall', PHONES.pro.tall], ['wide', PHONES.pro.wide]]) await beat('phone ' + name, () => runPhone(phone, { task: 'combat.game', page: 'index', world: 'data', params: { roam: '1' }, quality: 'low', manifest }, async (session) => {
  const { page, game, touch, shot } = session; await open(session); await game.setTime(17); await game.eval(async () => { const T = window.__c; await T.stage(); const { combat, player } = window.__game.ctx.systems; combat.give(player, 'pistol', 200); combat.give(player, 'shotgun', 40); window.near = T.dummy(12, 3); window.far = T.dummy(24, -5); }); await game.step(10);
  const shown = () => page.$$eval('#touch button', (l) => l.filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.arm ?? e.dataset.touch, x: r.x, y: r.y, w: r.width, h: r.height }; }).filter((e) => e.id));
  await touch.tap('[data-arm=weapon]'); await game.step(2); assert.deepEqual(await page.$$eval('[data-pick]', (l) => l.map((e) => e.dataset.pick)), ['fists', 'pistol', 'shotgun'], 'the row of what he has'); await touch.tap('[data-pick=pistol]'); await game.step(30); assert.equal((await game.cmd('combat.state')).arm?.id, 'pistol', 'the second tap draws');
  const list = await shown(); for (const b of list) assert.ok(b.w >= 47.5 && b.h >= 47.5, `${b.id}: ${b.w} × ${b.h}`); for (const a of list) for (const b of list) if (a !== b && a.id < b.id) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} lies on ${b.id}`);
  assert.ok(list.some((b) => b.id === 'aim') && list.some((b) => b.id === 'attack')); await game.render(); await shot(`phone-${name}-drawn`);
  const thumb = await touch.down('[data-touch=attack]'); await game.step(70); let s = await game.cmd('combat.state'); assert.equal(s.lock?.kind, 'target', 'he is held'); let n = await game.eval(() => [window.near.hits, window.far.hits]); assert.ok(n[0] >= 1 && n[1] === 0, JSON.stringify(n)); await game.render(); await shot(`phone-${name}-fire`);
  // A flick to the left takes the other one.
  await thumb.by(-60, 0, 2); await game.step(80); n = await game.eval(() => [window.near.hits, window.far.hits]); assert.ok(n[1] >= 1, 'the other after a flick: ' + JSON.stringify(n)); await thumb.up(); await game.step(70);
  assert.ok((await shown()).some((b) => b.id === 'reload')); await touch.tap('[data-arm=reload]'); await game.step(110); s = await game.cmd('combat.state'); assert.equal(s.arm.clip, WEAPONS.pistol.clip);
  // A short tap from a lowered gun, twice each: something leaves the barrel every time.
  const taps = {}; await game.eval(async () => { const T = window.__c; await T.stage(); window.t = T.dummy(12, 2); }); for (const id of ['pistol', 'smg', 'rifle']) { await game.eval((w) => window.__c.arm(w), id); taps[id] = []; for (let i = 0; i < 2; i++) { await game.step(90); await game.eval(() => { window.__c.told.length = 0; }); assert.equal(await game.eval(() => window.__game.ctx.systems.player.aiming), false); const f = await touch.down('[data-touch=attack]'); await game.step(7); await f.up(); await game.step(70); taps[id].push(await game.eval(() => window.__c.heard('combat:shot').length)); } }
  console.log('   taps', name, JSON.stringify(taps)); for (const [id, n] of Object.entries(taps)) assert.ok(n.every((k) => k >= 1 && k <= 3), `${id}: ${n}`);
  // The bands by thumb.
  const rows = []; for (const d of [5, 20, 50]) { await game.eval(async (far) => { const T = window.__c; await T.stage(); window.t = T.dummy(far, 0); T.arm('pistol'); }, d); const f = await touch.down('[data-touch=attack]'); const r = await game.eval((most) => { const T = window.__c; for (let i = 0; i < 1200 && T.heard('combat:shot').length < most; i++) window.__game.step(4); return [T.heard('combat:shot').length, window.t.hits]; }, ROUNDS); await f.up(); await game.step(60); rows.push([d, r[0], +(r[1] / r[0]).toFixed(3)]); assert.ok(r[0] >= ROUNDS, JSON.stringify(r)); band(r[1] / r[0], 'pistol', d, r[0]); }
  console.log('   pistol by thumb', name, JSON.stringify(rows));
  // At the wheel.
  await game.eval(async () => { const T = window.__c; const S = window.__game.ctx.systems; await T.stage(); S.combat.give(S.player, 'smg', 200); S.freedrive.drive('hatch_a', { ...T.at(0), heading: T.h }); window.__game.step(20); window.t = T.dummy(4, -8); }); await game.step(20);
  const ride = await shown(); for (const a of ride) for (const b of ride) if (a !== b && a.id < b.id) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} lies on ${b.id}`); const f = await touch.down('[data-arm=fire]'); await game.step(60); await game.render(); await shot(`phone-${name}-wheel`); await f.up(); assert.ok(await game.eval(() => window.t.hits) > 4);
}));
if (failed.length) { console.log('FAILED: ' + failed.join(', ')); process.exit(1); }
