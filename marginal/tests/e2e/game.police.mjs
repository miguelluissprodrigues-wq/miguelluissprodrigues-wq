/**
 * The police as a player meets them, through `index.html` with the whole manifest on the real map, by keys, mouse and thumbs; each beat with its outcome:
 *   stop     too fast before a patrol, then he brakes: an officer at the door, a word, €60, over
 *   flee     the same, and he drives on: level 2, others and a motorcycle come with sirens; out of their sight the search drains and ends
 *   boxed    he stands between two patrol cars with a pistol in the pocket: the slip, the fine, his weapons gone, the pavement before the station
 *   foot     a chase on foot; with empty hands he stands still and is taken
 *   guns     a shot in the street: level 3, officers fire at him, he fires back and one of them falls
 *   down     they knock him out: the hospital's slip, its bill, the pavement before the hospital
 *   night    a pursuit in the dark: beacons, the car that has clothes of the force
 *   phones   the same row, zone, slip and buttons on phones upright and on their side: nothing lies on anything
 *   GAME_POLICE=stop,phones   some parts only; GAME_TIER=low|high (desktop, default high). Pictures: tests/out/game/police-*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { STRAIGHT, beats, begin, survey } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.GAME_POLICE?.split(','); const part = (name) => !only || only.includes(name);
const { beat, end } = beats();
const DESK = ['stop', 'flee', 'boxed', 'foot', 'guns', 'down', 'night'];

/** What is seen and what the display says of it. */
const look = async ({ game, page, shot }, name, { heat, has = [], not = [] } = {}) => {
  await game.settle(); await game.step(1); await game.render(); await page.waitForTimeout(350); await shot('police-' + name);
  const s = await survey(game); assert.deepEqual(s.bad, [], name + ': layout');
  if (heat !== undefined) assert.equal(s.heat, heat, `${name}: the row says ${s.heat}`);
  for (const id of has) assert.ok(s.hud.includes(id), `${name}: ${id} is not to be seen: ${s.hud}`);
  for (const id of not) assert.ok(!s.hud.includes(id), `${name}: ${id} is there: ${s.hud}`);
  return s;
};
const state = ({ game }) => game.eval(() => window.__t.state());
const book = async ({ game }) => { const b = await game.eval(() => ({ jumps: window.__t.jumps, popped: window.__t.popped })); assert.deepEqual(b, { jumps: [], popped: [] }, 'nobody is moved, nobody comes into being in view'); };

/** Keys of a driver. */
const driver = ({ page, game }) => {
  const down = {}; const set = async (key, on) => { if (Boolean(down[key]) !== on) { await page.keyboard[on ? 'down' : 'up'](key); down[key] = on; } };
  return {
    /** Along his lane until something is so, at most so many seconds. */
    async drive(limit, seconds, until) {
      for (let i = 0; i < seconds * 10; i++) {
        const o = await game.eval(async (n) => { const g = window.__game; if (n) await window.__t.go(0.1); return { steer: window.__t.wheel(), speed: g.ctx.systems.player.speed * 3.6, level: g.ctx.systems.heat.level, ordered: window.__t.heard('police:order').length > 0 }; }, i);
        if (until(o)) return true;
        await set('KeyW', o.speed < limit); await set('KeyS', o.speed > limit + 12); await set('KeyA', o.steer < 0); await set('KeyD', o.steer > 0);
      }
      return false;
    },
    async brake() { for (const k of ['KeyW', 'KeyA', 'KeyD']) await set(k, false); await set('Space', true); await set('KeyS', true); for (let i = 0; i < 60 && await game.eval(() => window.__game.ctx.systems.player.vehicle.state.speed > 0.6); i++) await game.eval(() => window.__t.go(0.1)); await set('KeyS', false); },
    async rest() { for (const k of Object.keys(down)) await set(k, false); },
  };
};

if (DESK.some(part)) await run({ task: 'game.police', page: 'index', world: 'data', quality: process.env.GAME_TIER ?? 'high', viewport: { width: 1024, height: 576 } }, async (s) => {
  const { page, game } = s; await begin(s); const hands = driver(s);
  await page.waitForFunction(() => window.__game.ctx.systems.audio.running); await game.setTime(17);
  const owed = () => game.eval(() => window.__game.ctx.systems.heat.owed);

  if (part('stop')) await beat('stop', async () => {
    const before = await owed();
    await game.eval((o) => window.__t.stage(o), { ...STRAIGHT, speed: 22, units: [['patrol', 20]] });
    assert.ok(await hands.drive(92, 14, (o) => o.level > 0), 'too fast before a patrol: ' + JSON.stringify((await state(s)).told));
    assert.ok(await hands.drive(45, 25, (o) => o.ordered), 'they tell him to stop: ' + JSON.stringify((await state(s)).police.units)); await game.eval(() => window.__t.go(0.4)); await look(s, 'stop-order', { heat: 1, has: ['heat', 'cluster', 'chart', 'purse', 'health', 'subtitles'] });
    await hands.brake();
    await game.eval(() => window.__t.go(18, () => window.__game.ctx.systems.police.officers.some((o) => o.unit && o.d < 3))); await game.eval(() => window.__t.go(1.4));
    await look(s, 'stop-word', { heat: 1 });
    const over = await game.eval(() => window.__t.go(18, () => window.__game.ctx.systems.heat.level === 0)); await hands.rest(); const t = await state(s);
    assert.ok(over && t.told.some((e) => e.endsWith('warning')) && !t.told.some((e) => e.startsWith('heat:change 2')), JSON.stringify([t.told, t.police.officers])); assert.equal(await owed(), before + 60);
  });

  if (part('flee')) await beat('flee', async () => {
    await hands.rest(); await game.eval((o) => window.__t.stage(o), { ...STRAIGHT, speed: 22, units: [['patrol', 20]] });
    assert.ok(await hands.drive(92, 14, (o) => o.level > 0), 'seen'); assert.ok(await hands.drive(60, 20, (o) => o.ordered), 'told to stop'); const ran = await hands.drive(75, 40, (o) => o.level > 1); let t = await state(s);
    assert.ok(ran && t.told.includes('heat:crime failToStop'), JSON.stringify(t.told));
    await hands.drive(62, 5, () => false); const siren = await game.eval(() => { window.__game.step(2); return window.__t.voices('siren'); });
    t = await state(s); await look(s, 'flee-ahead', { heat: 2, has: ['heat', 'cluster'] });
    await page.keyboard.down('KeyC'); await game.step(30); await look(s, 'flee-behind', { heat: 2 }); await page.keyboard.up('KeyC'); await hands.rest();
    await game.eval(() => window.__t.go(6)); t = await state(s);
    const after = t.police.units.filter((u) => ['chase', 'search'].includes(u.mode)); console.log('  after him', JSON.stringify(after.map((u) => [u.kind, u.how, Math.round(u.d)])), 'sirens heard', siren);
    assert.ok(after.length >= 2, JSON.stringify(t.police.units)); assert.ok(siren >= 1, 'a siren is heard');
    // Out of their sight, on the other side of the town, with all of them still looking for him.
    const gone = await game.eval(async () => {
      const g = window.__game; const T = window.__t; const { player, heat } = g.ctx.systems; T.quiet = true;
      player.vehicle.setPose(1911, undefined, -475, 1.5); await g.teleport(975, -484, 2.8); await g.settle(); T.quiet = false; await T.go(4); const at = { state: heat.state, bar: heat.bar, zone: heat.zone && { ...heat.zone } }; return at;
    });
    assert.ok(gone.state === 'search' && gone.bar < 1 && gone.zone.r > 30, JSON.stringify(gone)); await look(s, 'flee-search', { heat: 2 });
    // Who waits in the middle of the zone may be found there; he leaves it.
    await game.eval(async () => { const g = window.__game; const T = window.__t; T.quiet = true; const { player } = g.ctx.systems; player.vehicle.setPose(1911, undefined, -475, 1.5); await g.teleport(139, -45, 0); await g.settle(); T.quiet = false; });
    assert.ok(await game.eval(() => window.__t.go(60, () => window.__game.ctx.systems.heat.level === 0)), 'the search ends: ' + JSON.stringify(await state(s))); assert.ok((await state(s)).told.some((e) => e.endsWith('escaped')));
    await game.step(40); await look(s, 'flee-over', { heat: 0, not: ['heat'] });
  });

  if (part('boxed')) await beat('boxed', async () => {
    const before = await game.eval(async (o) => {
      const T = window.__t; const g = window.__game; await T.stage(o); const { combat, player, heat, police } = g.ctx.systems; combat.give(player, 'pistol'); combat.give(player, 'smg'); g.cmd['heat.set'](2, true);
      await T.go(20, () => police.holding > 0.4); return { owed: heat.owed, clock: g.ctx.time.clock, holding: police.holding, guns: Object.keys(combat.serialize().weapons).length };
    }, { ...STRAIGHT, units: [['patrol', 16], ['patrol', 26, -3]] });
    assert.ok(before.holding > 0.4 && before.guns === 2, JSON.stringify(before)); await look(s, 'boxed', { heat: 2 });
    assert.ok(await game.eval(() => window.__t.go(9, () => window.__t.heard('police:arrest').length > 0)), 'arrested'); await game.step(70); await page.waitForTimeout(600);
    await look(s, 'boxed-slip', { has: ['slip'] }); const words = await page.textContent('[data-hud=slip]'); assert.match(words, /Offence notice/); assert.match(words, /150/); assert.match(words, /Weapons seized\s*Yes/);
    await page.keyboard.press('Enter'); await game.step(40); await game.eval(async () => { await window.__t.free(); window.__game.step(40); });
    const a = await game.eval(() => { const { ctx } = window.__game; const q = ctx.world.anchor('respawn.police'); const p = ctx.systems.player.position; return { away: Math.hypot(p.x - q.x, p.z - q.z), clock: ctx.time.clock, level: ctx.systems.heat.level, state: ctx.systems.player.state, owed: ctx.systems.heat.owed, guns: Object.keys(ctx.systems.combat.serialize().weapons).length, armed: ctx.systems.player.armed, scale: ctx.time.scale }; });
    assert.ok(a.away < 6, JSON.stringify(a)); assert.deepEqual([a.level, a.state, a.owed - before.owed, a.guns, a.armed, a.scale], [0, 'foot', 150, 0, null, 1]); assert.ok(Math.abs(((a.clock - before.clock + 24) % 24) - 4) < 0.4, 'four hours later');
    await look(s, 'boxed-after', { heat: 0, not: ['heat', 'slip'] });
  });

  if (part('foot')) await beat('foot', async () => {
    await game.setTime(16); await game.eval(async (o) => { const T = window.__t; await T.stage(o); window.__game.cmd['heat.set'](2, true); }, { ...STRAIGHT, type: null, units: [['patrol', 26]] });
    await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
    const chased = await game.eval(async () => { const { police } = window.__game.ctx.systems; let on = 0;      // the car overtakes him, stops before him, and they get out
      await window.__t.go(15, () => { if (police.officers.some((o) => o.unit && !o.down && o.d < 25)) on++; return on > 12; }); return on; });
    await game.eval(() => { const { police, player } = window.__game.ctx.systems; const o = [...police.officers].sort((a, b) => a.d - b.d)[0]; if (o) window.__t.sight(o.x, o.y + 1.2, o.z); void player; }); await look(s, 'foot-chase', { heat: 2 });
    await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); const gave = (await state(s)).player.health;       // who runs may feel the baton
    assert.ok(chased > 0, 'somebody runs after him: ' + JSON.stringify((await state(s)).police.officers));
    const taken = await game.eval(() => window.__t.go(30, () => window.__t.heard('police:arrest').length > 0)); const t = await state(s); assert.ok(taken, JSON.stringify([t.police, t.player.speed])); assert.equal(t.player.health, gave, 'no harm to one who gives up: ' + JSON.stringify(await game.eval(() => window.__t.told)));
    await game.step(6); await look(s, 'foot-taken'); await game.step(80); await page.keyboard.press('Enter'); await game.step(40); await game.eval(() => window.__t.free());
  });

  if (part('guns')) await beat('guns', async () => {
    await game.setTime(17); await game.eval(async (o) => { const T = window.__t; await T.stage(o); const { combat, player } = window.__game.ctx.systems; combat.give(player, 'pistol', 100); combat.select(player, 'pistol'); await T.go(0.6); }, { ...STRAIGHT, type: null, units: [['patrol', 34], ['patrol', 46, -3]] });
    await page.mouse.move(512, 288); await page.mouse.down({ button: 'right' }); await game.step(20); await game.eval(() => { window.__game.cmd['player.look'](window.__t.h + 2.8, -0.05); window.__game.step(2); }); await page.mouse.down(); await game.step(6); await page.mouse.up(); await game.eval(() => window.__t.go(0.5)); await game.eval(() => { const u = window.__game.ctx.systems.police.units[0]; window.__t.sight(u.x, u.y + 1, u.z); }); let t = await state(s);
    assert.equal(t.level, 3, 'a shot in the street: ' + JSON.stringify(t.told)); await look(s, 'guns-shot', { heat: 3, has: ['weapon'] });
    // He stands with the gun in his hands: no giving up. Until one of them has fired and met.
    const met = await game.eval(() => { const T = window.__t; const { player } = window.__game.ctx.systems; return T.go(40, () => T.heard('player:hurt').length > 0, 6, () => { if (player.health < 30) player.heal(60); }); });
    t = await state(s); console.log('  ', JSON.stringify(t.police.officers), t.player.health); assert.ok(met && (await game.eval(() => window.__t.heard('combat:shot', (e) => e.by === 'officer').length)) > 0, 'officers fire: ' + JSON.stringify(t.told));
    const aim = () => game.eval(() => { const { police } = window.__game.ctx.systems; const o = police.officers.filter((q) => !q.down).sort((a, b) => a.d - b.d)[0]; if (o) window.__t.sight(o.x, o.y + 1.15, o.z); return Boolean(o); });
    await aim(); await look(s, 'guns-officer', { heat: 3, has: ['weapon', 'health'] });
    let fell = false;
    for (let i = 0; i < 60 && !fell; i++) { await aim(); await page.mouse.down(); await game.step(4); await page.mouse.up(); await game.eval(() => { const { player } = window.__game.ctx.systems; if (player.health < 40) player.heal(60); return window.__t.go(0.3); }); fell = await game.eval(() => window.__t.heard('combat:down', (e) => e.target === 'officer').length > 0); }
    await page.mouse.up({ button: 'right' }); assert.ok(fell, 'one of them falls: ' + JSON.stringify((await state(s)).told.slice(-20))); await game.eval(() => { const o = window.__game.ctx.systems.police.officers.find((q) => q.down); if (o) window.__t.sight(o.x, o.y + 0.4, o.z); }); await look(s, 'guns-fell', { has: ['heat'] }); t = await state(s); assert.ok(t.level >= 3 && t.told.includes('heat:crime officerDown'), JSON.stringify(t.told.slice(-20)));
  });

  if (part('down')) await beat('down', async () => {
    const before = await game.eval(async (o) => { const T = window.__t; await T.stage(o); const g = window.__game; const { player, combat, heat } = g.ctx.systems; combat.give(player, 'pistol', 100); combat.select(player, 'pistol'); g.cmd['heat.set'](3, true); player.hurt(85, { cause: 'fall' }); return { owed: heat.owed }; }, { ...STRAIGHT, type: null, units: [['patrol', 24], ['patrol', 34, -3]] });
    await page.mouse.move(512, 288); await page.mouse.down({ button: 'right' }); await game.step(10); await game.eval(() => { window.__game.cmd['player.look'](window.__t.h + 2.8, -0.05); window.__game.step(2); }); await look(s, 'down-hurt', { heat: 3, has: ['health', 'weapon'] });
    const down = await game.eval(() => window.__t.go(60, () => window.__t.heard('player:down').length > 0)); await page.mouse.up({ button: 'right' }); assert.ok(down, 'they knock him out: ' + JSON.stringify((await state(s)).told.slice(-12)));
    for (let i = 0; i < 40 && !(await page.$('[data-hud=slip]')); i++) { await game.step(12); await page.waitForTimeout(20); }
    await game.step(60); await page.waitForTimeout(700); await look(s, 'down-slip', { has: ['slip'] }); assert.match(await page.textContent('[data-hud=slip]'), /Hospital discharge/);
    await page.keyboard.press('Enter'); await game.step(40); await game.eval(async () => { await window.__t.free(); await window.__t.go(1); });
    const a = await game.eval(() => { const { ctx } = window.__game; const q = ctx.world.anchor('respawn.hospital'); const p = ctx.systems.player.position; return { away: Math.hypot(p.x - q.x, p.z - q.z), level: ctx.systems.heat.level, state: ctx.systems.player.state, health: ctx.systems.player.health, owed: ctx.systems.heat.owed, scale: ctx.time.scale }; });
    assert.ok(a.away < 6 && a.health >= 60 && a.owed - before.owed >= 200, JSON.stringify(a)); assert.deepEqual([a.level, a.state, a.scale], [0, 'foot', 1]); await look(s, 'down-after', { heat: 0, not: ['heat', 'slip'] });
  });

  if (part('night')) await beat('night', async () => {
    await game.setTime(22.5); await game.eval(async (o) => { const T = window.__t; await T.stage(o); window.__game.cmd['heat.set'](3, true); }, { ...STRAIGHT, speed: 18, units: [['patrol', 18], ['traffic', 28, -2], ['detective', 38], ['patrol', 48]] });
    await hands.drive(75, 4, () => false); await look(s, 'night-ahead', { heat: 3 }); await page.keyboard.down('KeyC'); await game.step(30); await look(s, 'night-behind', { heat: 3 }); await page.keyboard.up('KeyC'); await hands.rest();
    const dress = await game.eval(() => window.__game.ctx.systems.police.units.map((u) => [u.kind, u.vehicle.type, u.vehicle.visual?.livery ?? null, Boolean(u.vehicle.input?.lights?.siren)])); console.log('  ', JSON.stringify(dress)); assert.ok(dress.some((d) => d[3]), 'beacons are on'); await game.setTime(17);
  });
  await book(s);
});

if (part('phones')) for (const [name, phone, quality, lang] of [['pro-tall', PHONES.pro.tall, 'high', 'en'], ['iphone-wide', PHONES.iphone.wide, 'low', 'pt'], ['android-tall', PHONES.android.tall, 'low', 'pt'], ['android-wide', PHONES.android.wide, 'low', 'en']]) await beat('phone ' + name, () => runPhone(phone, { task: 'game.police', page: 'index', world: 'data', quality, lang }, async (s) => {
  const { game, page, touch } = s; await begin(s); await game.setTime(17); await game.step(270);                       // the hint has gone
  await look(s, `${name}-foot`, { heat: 0, has: ['chart', 'purse'] });
  await game.eval(async (o) => { const T = window.__t; await T.stage(o); const { combat, player } = window.__game.ctx.systems; combat.give(player, 'pistol'); combat.give(player, 'smg'); combat.select(player, 'pistol'); window.__game.cmd['heat.set'](2, true); }, { ...STRAIGHT, speed: 14, units: [['patrol', 16], ['traffic', 26, -2]] });
  // Away by thumb, a few seconds; the lamps of the sirens behind him.
  const gas = await touch.down('[data-touch=throttle]'); let turn = null; let side = 0;
  for (let i = 0; i < 30; i++) { const w = await game.eval(() => window.__t.wheel()); if (w !== side) { await turn?.up(); turn = w ? await touch.down(`[data-touch=${w < 0 ? 'steerL' : 'steerR'}]`) : null; side = w; } await game.eval(() => window.__t.go(0.1)); }
  const driving = await look(s, `${name}-chase`, { heat: 2, has: ['heat', 'health', 'cluster'] }); for (const id of ['throttle', 'brake', 'handbrake', 'steerL', 'steerR', 'horn', 'cameraNext', 'enterExit', 'pause', 'map', 'fire', 'weapon']) assert.ok(driving.touch.includes(id), `${id}: ${driving.touch}`);
  assert.ok(await game.eval(() => window.__game.ctx.systems.player.speed) > 8, 'he drives'); await turn?.up(); await gas.up();
  const brake = await touch.down('[data-touch=handbrake]'); const got = await game.eval(() => window.__t.go(40, () => window.__t.heard('police:arrest').length > 0)); await brake.up(); assert.ok(got, 'taken: ' + JSON.stringify((await state(s)).police));
  await game.step(70); await page.waitForTimeout(600); await look(s, `${name}-slip`, { has: ['slip'] }); await touch.tap('[data-hud=slip] button'); await game.step(40); await game.eval(async () => { await window.__t.free(); window.__game.step(30); });
  assert.deepEqual(await game.eval(() => { const { heat, player, combat } = window.__game.ctx.systems; return [heat.level, player.state, Object.keys(combat.serialize().weapons).length]; }), [0, 'foot', 0]);
  // On foot and armed, at level 3.
  await game.eval(async (o) => { const T = window.__t; await T.stage(o); const { combat, player } = window.__game.ctx.systems; combat.give(player, 'pistol', 60); combat.select(player, 'pistol'); window.__game.cmd['heat.set'](3, true); await T.go(2.5); }, { ...STRAIGHT, type: null, units: [['patrol', 26]] });
  const foot = await look(s, `${name}-armed`, { heat: 3, has: ['heat', 'weapon'] }); for (const id of ['attack', 'jump', 'aim', 'weapon', 'pause', 'map']) assert.ok(foot.touch.includes(id), `${id}: ${foot.touch}`); for (const id of ['throttle', 'steerL', 'horn']) assert.ok(!foot.touch.includes(id), id);
  assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []); await book(s);
}));
end();
