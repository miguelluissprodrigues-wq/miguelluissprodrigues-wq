/**
 * The stop of C11 on real physics, vehicles and traffic, in Node: each answer at the window, what else he can do meanwhile, a check, on foot with a weapon in the hand and with one put away, who is recognised, a year without helicopters; and the same powers in the player's
 * hands. The town's people are a stand-in here (`crowd`).
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { BADGE, CHECK, HEAT, MEMORY, STOP, TEMPERS } from '../../src/content/police.js';
import LINES from '../../src/content/dialogue/police.js';
import { CAR } from '../lib/police-words.mjs';
import { H, rig, stage } from '../lib/police-rig.mjs';

const r = await rig(); after(() => r.end()); const { scene, pose, settled } = stage(r); const { police, heat } = r;
const heard = (type) => r.told.filter(([t]) => t === type).map(([, e]) => e); const lines = () => heard('speech').map((e) => e.key);
/** Whoever stops him from now on has this temper; null: his own. */
let temper = null; r.ctx.events.on('police:order', () => { if (temper) { police.stop.temper = temper; if (police.stop.officer) police.stop.officer.temper = temper; } });
/** Until the card is open, and then an answer; until it is over. @returns {boolean} whether the stop ended */
const until = (what, seconds = 30, each = () => {}) => r.step(seconds, (i) => { each(i); return !what(); });
const asked = (seconds = 30) => until(() => police.stop?.phase === 'ask', seconds);
const over = (seconds = 14) => until(() => !police.stop, seconds);
let purse = 1000; r.ctx.systems.economy = { get money() { return purse; }, spend(n) { purse -= n; }, add(n) { purse += n; } };

test('at the wheel: signal, an officer at the driver\'s window, a card; papers without an offence are the end of it, and the patrol drives off', async () => {
  temper = 'easy'; const { car, units: [u] } = await scene({ units: [['patrol', 20]] }); r.step(0.3); assert.equal(police.check(), true); let burst = 0; let flash = 0; let card = null; heat.ask = (o) => { card = o; };
  assert.ok(until(() => police.stop?.phase === 'ask', 30, () => { if (u.siren) burst += H; if (u.vehicle.input.lights?.head) flash++; assert.equal(heat.level, 0, 'a check is no alert'); }));
  assert.ok(burst > STOP.burst * 0.8 && burst < STOP.burst * 1.4, `one burst: ${burst.toFixed(1)} s`); assert.ok(flash > 5); assert.equal(u.beacon, true, 'the blue lamp stays on');
  const [o] = police.officers; const s = car.seats[0]; const h = r.player.heading; const p = r.player.position; const side = (o.x - p.x) * Math.cos(h) + (o.z - p.z) * Math.sin(h); assert.ok(Math.sign(side) === (s.door === 'R' ? 1 : -1) && Math.abs(side) < 2, `at his door: ${side.toFixed(1)}`);
  const turn = Math.atan2(Math.sin(u.heading - h), Math.cos(u.heading - h)); const back = -((u.x - p.x) * Math.sin(h) - (u.z - p.z) * Math.cos(h)); assert.ok(back > 5 && back < 11, `behind: ${back.toFixed(1)}`); assert.ok(turn < -0.03 && turn > -0.8, `its nose out to the traffic: ${turn.toFixed(2)}`);
  assert.ok(u.vehicle.driver, 'the other one stays with the car'); assert.deepEqual(card.answers.map((a) => a.id), ['papers', 'talk', 'money']); const was = purse; card.done('papers'); assert.ok(over()); assert.equal(purse, was); assert.equal(heat.level, 0); assert.equal(heard('police:stop')[0].act, 'pass'); assert.ok(lines().some((k) => k.startsWith('police.talk.easy.pass')), lines().join());
  const speech = heard('speech').find((e) => e.key.startsWith('police.talk')); assert.equal(speech.temper, 'easy'); assert.equal(speech.body, o); assert.ok(until(() => u.mode === 'patrol' && !police.officers.includes(o) && u.v > 3, 25), 'he gets in and they drive off'); assert.equal(u.beacon || u.siren, false); delete heat.ask;
});

test('an offence: first a word, then the fine from his wallet; talk helps with the easy-going', async () => {
  for (const [answer, mood, act, cost] of [['papers', 'book', 'warn', 0], ['papers', 'book', 'fine', HEAT.fines[1]], ['talk', 'easy', null, null]]) {
    temper = mood; await scene({ units: [['patrol', 16]] }); const was = purse; heat.add('speeding', { seen: true }); assert.ok(asked()); assert.equal(heat.level, 1); police.answer(answer); assert.ok(over()); const [e] = heard('police:stop'); if (act) assert.equal(e.act, act); else assert.ok(['warn', 'fine'].includes(e.act)); assert.equal(was - purse, e.act === 'fine' ? HEAT.fines[1] : 0); if (cost !== null) assert.equal(was - purse, cost); assert.equal(heat.level, 0); assert.equal(heard('police:arrest').length, 0);
  }
});

test('money: refused it raises the alert to 2 and says why; a bent one takes it, lets him go and knows him the next time', async () => {
  temper = 'book'; await scene({ units: [['patrol', 16]] }); heat.add('redLight', { seen: true }); assert.ok(asked()); police.answer('money'); assert.ok(over(8)); assert.equal(heat.level, 2); assert.ok(r.kinds('heat:crime').includes('bribe')); assert.ok(lines().some((k) => k.startsWith('police.talk.book.refuse')));
  temper = 'bent'; let first = 0; let seeds = null;
  for (let k = 0; k < 2; k++) {
    const { units: [u] } = await scene({ units: [['patrol', 16]] }); if (seeds) u.crew = seeds; seeds = u.crew; const was = purse; heat.add('redLight', { seen: true }); assert.ok(asked()); police.answer('money'); assert.ok(over(8)); assert.equal(heat.level, 0); const paid = was - purse; assert.ok(paid >= 10 && paid <= STOP.bribe[1], `${paid}`);
    if (!k) first = paid; else { assert.ok(paid < first, 'the usual is cheaper'); assert.ok(lines().some((l) => l.startsWith('police.talk.bent.again'))); }
  }
});

test('he drives off from the window: a pursuit; he says nothing: the papers speak for him', async () => {
  temper = 'nervous'; const { car } = await scene({ units: [['patrol', 16]], s: 30 }); heat.add('speeding', { seen: true }); assert.ok(asked()); const { left } = police.stop; assert.equal(left, TEMPERS.nervous.patience); const g = pose(240); r.cmd['vehicles.driveTo'](car.id, g.x, g.z, { speed: 60, analogue: true }); assert.ok(until(() => heat.level === 2, 5)); assert.ok(r.kinds('heat:crime').includes('failToStop')); assert.equal(police.stop, null);
  await scene({ units: [['patrol', 16]] }); heat.add('speeding', { seen: true }); assert.ok(asked()); let t = 0; assert.ok(until(() => !police.stop, 20, () => { t += H; })); assert.ok(t > TEMPERS.nervous.patience, `${t}`); assert.equal(heat.level, 0); assert.ok(lines().some((k) => k.startsWith('police.talk.nervous.wait')), 'he asks again first');
});

test('getting out: by the book he has to get in again; a stolen car is found out by its papers and the bar begins; a body on the back seat', async () => {
  temper = 'book'; const { car } = await scene({ units: [['patrol', 16]] }); heat.add('speeding', { seen: true }); assert.ok(asked()); r.player.leave(); assert.ok(until(() => police.stop?.outs === 1, 3)); assert.ok(lines().some((k) => k.startsWith('police.talk.book.out'))); assert.equal(heat.level, 1); r.step(1.5); r.player.enter(car, { now: true }); assert.ok(until(() => police.stop?.phase === 'ask' && !police.stop.outs, 8)); police.answer('papers'); assert.ok(over());
  const b = await scene({ units: [['patrol', 16]] }); r.ctx.events.emit('crime', { kind: 'carTheft', x: 9e3, z: 9e3, severity: 1, vehicle: b.car }); r.step(0.4); r.told.length = 0; assert.equal(police.check(), true); assert.ok(asked()); police.answer('papers'); assert.ok(until(() => police.holding > 0.2, 12)); assert.ok(r.kinds('heat:crime').includes('stolen')); assert.ok(heat.level === 1 && heat.arrestable); assert.equal(police.arresting, false, 'he sees the bar'); assert.ok(until(() => police.arresting, 10)); await settled();
  const c = await scene({ units: [['patrol', 16]] }); c.car.load = { body: true }; r.step(0.4); assert.equal(police.check(), true); assert.ok(until(() => heat.level >= 3, 30)); assert.ok(lines().some((k) => k.includes('.body')));
});

test('an order he follows too late, and standing in the lane of a fast road: told once, then it is flight', async () => {
  temper = 'easy'; await scene({ units: [['patrol', 16]] }); const { nearestEdge } = r.world.roads; const { speed } = r.world.roads.edges; const old = Float32Array.from(speed); void nearestEdge; speed.fill(90); try {
    const w = r.world.roads.edges.width; const wide = Float32Array.from(w); w.fill(9.5); heat.add('speeding', { seen: true }); let edge = 0; assert.ok(until(() => heat.level === 2 || police.stop?.phase === 'ask', 30, () => { edge = Math.max(edge, police.stop?.edge ?? 0); })); w.set(wide); assert.equal(heat.level, 2); assert.ok(edge > STOP.move * 0.9, 'he had time'); assert.ok(lines().some((k) => k.includes('.notHere')));
  } finally { speed.set(old); }
});

test('on foot: a weapon in the hand has to be put away and is an arrest by the bar; one put away is a fine at most; nothing is a word', async () => {
  const gun = { id: 'pistol', clip: 8 }; const mine = { owned: () => own, armed: () => null, disarm: () => true, weapons: { pistol: { clip: 8 } } }; let own = []; r.ctx.systems.combat = mine;
  temper = 'book'; await scene({ foot: true, units: [['patrol', 14]] }); r.player.setArmed(gun); heat.add('punch', { seen: true }); assert.ok(until(() => police.stop?.drop > 0, 15), JSON.stringify([heat.level, heat.state, police.stats().order, r.player.armed, r.player.state])); assert.equal(heat.level, 1); r.step(1); r.player.setArmed(null); assert.ok(until(() => police.holding > 0.2, 15), JSON.stringify([r.kinds('heat:crime'), police.stats().order, police.officers.map((o) => [o.state, o.d, o.x, o.z]), r.player.position])); assert.ok(r.kinds('heat:crime').includes('carried')); assert.equal(heat.level, 1); heat.clear('test');
  await scene({ foot: true, units: [['patrol', 14]] }); r.player.setArmed(gun); heat.add('punch', { seen: true }); assert.ok(until(() => heat.level === 2, 25)); assert.ok(r.kinds('heat:crime').includes('weapon'), 'he kept it in his hand'); r.player.setArmed(null);
  own = ['pistol']; let fines = 0; for (let k = 0; k < 6; k++) { await scene({ foot: true, units: [['patrol', 14]] }); police.stats(); heat.add('punch', { seen: true }); assert.ok(asked()); police.answer('papers'); assert.equal(police.stop.phase, 'look'); assert.ok(over()); const [e] = heard('police:stop'); assert.ok(['fine', 'warn'].includes(e.act)); if (lines().some((l) => l.includes('.pocket'))) { fines++; assert.equal(e.sum, 2 * HEAT.fines[1]); } assert.equal(heard('police:arrest').length, 0); } assert.ok(fines > 1, `${fines} of 6`);
  own = []; delete r.ctx.systems.combat;
});

test('on foot nobody speaks of a car, and it never costs more than the card said: every temper, with and without a firearm under the coat, an offence or a check', async () => {
  let own = []; r.ctx.systems.combat = { owned: () => own, armed: () => null, disarm: () => true, weapons: { pistol: { clip: 8 } } }; const said = new Set(); let searched = 0; let card = null; heat.ask = (o) => { if (o) card = o; };
  try {
    for (const mood of Object.keys(TEMPERS)) for (let k = 0; k < 8; k++) {
      temper = mood; own = k % 4 === 3 ? [] : ['pistol']; const offence = k % 2 === 0; await scene({ foot: true, units: [['patrol', 14]] }); if (offence) heat.add('punch', { seen: true }); else { r.step(0.4); assert.equal(police.check(), true, `check ${mood} ${k}`); } card = null; assert.ok(asked(), `${mood} ${k}`);
      const answer = k % 8 < 5 ? 'papers' : 'talk'; const a = card.answers.find((q) => q.id === answer); if (own.length) { assert.match(a.hint, /[sS]earch$/); assert.equal(Number(a.vars.sum), HEAT.fines[1] * (offence ? 2 : 1)); } else assert.doesNotMatch(a.hint, /[sS]earch$/);
      const was = purse; police.answer(answer); assert.ok(over()); const paid = was - purse; assert.ok(paid <= Number(a.vars.sum), `${mood} ${k}: paid ${paid}, the card said ${a.vars.sum}`); if (paid > HEAT.fines[1]) searched++;
      for (const key of lines()) if (key.startsWith('police.talk')) said.add(key); for (const e of heard('speech')) if (e.key === 'police.both') said.add(e.vars.a);
    }
    assert.ok(searched > 0, 'somebody looked into his pockets'); assert.ok(said.size > 12, `${said.size}`); const at = (lang, key) => key.split('.').slice(1).reduce((o, k) => o[k], LINES[lang]);
    for (const key of said) { assert.doesNotMatch(at('en', key), CAR.en, key); assert.doesNotMatch(at('pt', key), CAR.pt, key); }
  } finally { delete heat.ask; delete r.ctx.systems.combat; }
});

test('checks: rare, seeded, never two in ten minutes, none in a mission; more of them when they remember him', async () => {
  temper = 'easy'; const { ctx } = r; let orders = 0; const off = ctx.events.on('police:order', () => { orders++; }); let car; let u;
  /** He drives before a patrol, again and again on the same piece of street; whoever stops him is sent on. */
  const drive = async (times, seconds, before = () => {}) => { orders = 0; const o = await scene({ units: [['patrol', 18]], s: 20 }); ({ car } = o); [u] = o.units; for (let k = 0; k < times; k++) { before(); u.age = 0; const q = pose(20); car.setPose(q.x, undefined, q.z, q.heading); const b = pose(2); u.vehicle.setPose(b.x, undefined, b.z, b.heading); u.mode = 'patrol'; r.step(seconds, () => { car.setSpeed(9); u.vehicle.setSpeed(9); return !police.stop; }); if (police.stop) { police.suspend('test')(); heat.clear('test'); } } return orders; };
  ctx.time.now += 700; const begin = ctx.time.now; assert.ok(await drive(40, 5) <= 1, `${orders} in ${Math.round(ctx.time.now - begin)} s`);
  const later = () => { ctx.time.now += 601; }; const random = await drive(40, 4, later); const known = await drive(40, 4, () => { later(); heat.add('speeding', { seen: true }); heat.clear('test'); }); assert.ok(random <= 6, `at random ${random} of 40`); assert.ok(known > random * 2 + 4, `remembered ${known} of 40, at random ${random}`); assert.ok(CHECK.first >= 200);
  const m = ctx.systems.missions; ctx.systems.missions = { current: { id: 'x' } }; assert.equal(await drive(30, 4, later), 0, 'not in a mission'); off?.(); ctx.systems.missions = m;
});

test('who is wanted is recognised by his plate, after a look; new paint ends that; another car, too', async () => {
  temper = 'book'; const { car } = await scene({ units: [['patrol', 18]] }); heat.add('gunfire', { seen: true }); assert.equal(heat.level, 3); heat.clear('escaped'); r.step(0.6); assert.equal(police.remembers.by, 'plate'); assert.ok(police.remembers.seconds > MEMORY.seconds[2]); for (const u of police.units) u.mode = 'patrol'; r.told.length = 0;
  assert.ok(until(() => heat.level === 1, 8)); assert.deepEqual(r.kinds('heat:crime'), ['wanted']); assert.ok(heat.arrestable); assert.ok(until(() => police.holding > 0.1, 25)); assert.ok(lines().some((k) => k === 'police.say.patrol.order'));
  const b = await scene({ units: [['patrol', 18]] }); heat.add('gunfire', { seen: true }); heat.clear('escaped'); police.forget(); assert.notEqual(police.remembers?.by, 'plate'); void b; void car;
  heat.add('gunfire', { seen: true }); heat.clear('escaped'); const other = r.vehicles.spawn('van_a', pose(110)); r.player.leave(); r.step(1.5); r.player.enter(other, { now: true }); assert.notEqual(police.remembers?.by, 'plate'); assert.notEqual(police.remembers?.by, 'car');
});

test('the year: one unit fewer, they take longer, no helicopter, fines in its money', async () => {
  temper = 'book'; r.ctx.era = { number: (n, o) => ({ 'police.units': -1, 'police.helicopter': 0, 'police.delay': 1.5 }[n] ?? o), money: (k) => ({ fines: [0, 1500, 4000, 8000, 15000, 25000], patrol: [1000, 5000] }[k] ?? null) };
  try {
    await scene({ units: [['patrol', 16]] }); police.stats(); const was = purse; heat.add('speeding', { seen: true }); assert.ok(asked()); const { sum } = { sum: police.stop.fine }; assert.equal(sum, 1500); police.answer('papers'); assert.ok(over()); assert.equal(was - purse, 1500);
    await scene({ units: [['patrol', 20]] }); r.cmd['heat.lock'](4); let most = 0; r.step(25, () => { heat.sight(true, r.player.position.x, r.player.position.z); most = Math.max(most, police.units.filter((u) => u.fit && u.mode === 'chase').length); assert.equal(police.helicopter, null); }); assert.ok(most <= 6, `${most}`); r.cmd['heat.lock'](null); heat.clear('test');
  } finally { delete r.ctx.era; }
});

/** People as `peds` has them, as far as `powers.js` needs them. */
function crowd() {
  const list = []; const actors = [];
  const ped = (o) => ({ state: 'stay', speed: 0, h: 0, stays: false, vehicle: null, scripted: false, ...o, get heading() { return this.h; }, get position() { return this; } });
  const peds = {
    list, actors, nearest(x, z, d, f) { let b = null; for (const p of list) if (Math.hypot(p.x - x, p.z - z) < d && f(p)) { d = Math.hypot(p.x - x, p.z - z); b = p; } return b; },
    clearArea(x, z, q) { for (let i = list.length - 1; i >= 0; i--) if (!list[i].scripted && Math.hypot(list[i].x - x, list[i].z - z) < q) list.splice(i, 1); },
    spawnScripted(preset, o) {
      const p = ped({ preset, scripted: true, x: o.x, y: o.y ?? 0, z: o.z, h: o.heading, seed: o.seed }); list.push(p); const done = () => { a.fin?.(false); a.fin = null; };
      const a = { ped: p, alive: true, down: false, goal: null, target: null, pace: 0, character: { play() {}, stop() {} }, get position() { return p; }, get vehicle() { return p.vehicle; }, stop() { done(); this.goal = this.target = null; }, face() { return Promise.resolve(true); }, runTo(g, q) { this.stop(); this.goal = g; this.pace = q.speed; return new Promise((f) => { this.fin = f; }); }, walkTo(g) { this.stop(); void g; return Promise.resolve(true); }, follow(t, q) { this.stop(); this.target = t; this.gap = q.distance; return new Promise(() => {}); }, enterVehicle(v, s) { this.stop(); p.vehicle = v; v.setOccupant(s, 'dummy'); p.seat = s; return Promise.resolve(true); }, exitVehicle() { p.vehicle.setOccupant(p.seat, null); p.vehicle = null; const q = r.player.position; p.x = q.x + 1.5; p.z = q.z; return Promise.resolve(true); }, release() { p.scripted = false; this.stop(); }, dispose() { this.alive = false; list.splice(list.indexOf(p), 1); } }; p.actor = a; actors.push(a); return a;
    },
    step(h) { for (const a of actors) { if (!a.alive) continue; if (p0(a).vehicle) { const t = p0(a).vehicle.body.translation(); a.ped.x = t.x; a.ped.z = t.z; continue; } const g = a.goal ?? (a.target && { x: a.target.position.x, z: a.target.position.z }); if (!g) continue; const d = Math.hypot(g.x - a.ped.x, g.z - a.ped.z); const v = a.goal ? a.pace : d > a.gap ? 3.8 : 0; if (d > 0.3) { a.ped.x += ((g.x - a.ped.x) / d) * v * h; a.ped.z += ((g.z - a.ped.z) / d) * v * h; } } },
    add(o) { const p = ped(o); list.push(p); return p; },
  }; const p0 = (a) => a.ped; return peds;
}

test('the badge: a driver answers the lamp and stops at the kerb; searched, fined, let go; who runs is a pursuit he leads', async () => {
  temper = null; await scene({ s: 30 }); heat.setBadge({ standing: 50 }); const peds = crowd(); r.ctx.systems.peds = peds; const ways = {}; const alone = police.suspend('test');
  try {
    let pocketed = 0;
    for (let k = 0; k < 14; k++) {
      heat.setBadge(null); await scene({ s: 24 }); heat.setBadge({ standing: 50 }); const q = pose(44); const v = r.vehicles.spawn('sedan_a', { ...q, seed: 40 + k }); const d = r.traffic.spawnScripted(v, { driver: 'dummy' }); const g = pose(250); void d.driveTo({ x: g.x, z: g.z }, { speed: 40 }); r.step(1.5); r.player.vehicle.setSpeed(9); const load = k % 3 === 0 ? [{ id: 'goods', worth: 0.9 }] : []; v.load = { items: load };
      let out = null; police.stopByPlayer(v).then((o) => { out = o; }); assert.equal(r.player.vehicle.input.lights?.siren || police.stats().badge.lamp, true); await tick(16, () => !out, true); assert.ok(out, `no answer ${k}`); ways[out.how] = (ways[out.how] ?? 0) + 1; const p = out.person;
      if (out.how === 'ran') { assert.ok(load.length || p.temper === 'nervous'); continue; }
      const e = r.world.roads.nearestEdge(p.x, p.z); const free = r.world.roads.edges.width[e.edge] / 2 - Math.abs(e.offset) - 0.9; assert.ok(free < 1.3, `at the kerb: ${free.toFixed(1)} m`); assert.ok(Math.abs(v.state.speed) < 1);
      r.player.leave(); r.step(1.5); r.cmd['player.place'](p.x + Math.cos(q.heading) * 1.7, p.z + Math.sin(q.heading) * 1.7, 0); let found = null; police.search(p).then((o) => { found = o; }); await tick(BADGE.search + 0.6, () => !found); assert.equal(found.ok, true); assert.deepEqual(found.found.map((i) => i.id), load.map((i) => i.id));
      const was = purse; const { standing } = heat.badge; const fine = police.fine(p, { pocket: k % 2 === 1 }); assert.equal(fine.ok, true); if (k % 2) { pocketed++; assert.equal(purse - was, fine.sum); assert.equal(fine.seen, false, 'nobody of the force stands there'); } else { assert.equal(purse, was); assert.ok(heat.badge.standing > standing || standing === 100); } assert.equal(p.state, 'free'); r.step(4); assert.ok(v.state.speed > 0.5, 'off he drives');
    }
    assert.ok(ways.stopped >= 7, JSON.stringify(ways)); assert.ok(pocketed > 1); assert.equal(heat.level, 0, 'he is never chased');
  } finally { alone(); heat.setBadge(null); delete r.ctx.systems.peds; }
  /** Steps with the promises let through; `drive`: he keeps rolling behind. */
  async function tick(seconds, going, drive = false) { for (let i = 0; i < seconds * 60 && going(); i++) { if (drive && r.player.vehicle && r.player.vehicle.state.speed < 6 && i < 200) r.player.vehicle.setSpeed(6); r.step(H); peds.step(H); if (i % 4 === 0) await Promise.resolve(); } await new Promise((f) => setTimeout(f, 0)); }
});

test('the badge: a walker is stopped, held by a bar of three seconds, and booked before the station; an arrest without evidence costs; a patrol comes when he calls; what is seen opens an eye', async () => {
  temper = null; const peds = crowd(); r.ctx.systems.peds = peds; const tick = async (seconds, going = () => true) => { for (let i = 0; i < seconds * 60 && going(); i++) { r.step(H); peds.step(H); if (i % 4 === 0) await Promise.resolve(); } await new Promise((f) => setTimeout(f, 0)); };
  try {
    heat.setBadge(null); await scene({ foot: true }); assert.deepEqual((await police.stopByPlayer()).how, 'badge', 'without the badge there are no powers'); heat.setBadge({ standing: 50 }); const at = r.player.position; let held = null; let p = null;
    for (let s = 1; s < 12 && !held?.ok; s++) { peds.list.length = 0; peds.add({ preset: 'casual', seed: s, x: at.x + 1.2, y: at.y, z: at.z }); let out = null; police.stopByPlayer().then((o) => { out = o; }); await tick(9, () => !out); if (!out?.ok) continue; p = out.person; assert.equal(police.stats().badge.people.length > 0, true); let bar = 0; held = null; police.arrestByPlayer(p, { report: 'true' }).then((o) => { held = o; }); await tick(4, () => { bar = Math.max(bar, police.stats().badge.task?.value ?? 0); return !held; }); if (held.ok) assert.ok(bar > 0.9); }
    assert.ok(held.ok); assert.equal(p.state, 'held'); const a = r.world.anchor('respawn.police'); await r.go(a.x, a.z); r.cmd['player.place'](a.x + 3, a.z, 0); p.actor.ped.x = a.x + 4; p.actor.ped.z = a.z; const { standing } = heat.badge; await tick(2, () => p.state !== 'gone'); const [b] = heard('badge:booked'); assert.equal(b.person, p); assert.equal(b.deed, 'empty'); assert.ok(heat.badge.standing < standing);
    // ---- colleagues
    await scene({ foot: true, s: 60 }); heat.setBadge({ standing: 10 }); assert.equal(police.callColleagues().why, 'standing'); heat.setBadge({ standing: 80 }); r.cmd['police.officer']('foot', at.x + 5, at.z, 0); const [o] = police.officers; o.temper = 'book'; const w = police.witness(); assert.equal(w, o); peds.list.length = 0; const q = r.player.position; let second = null;
    for (let s = 1; s < 12 && !second?.ok; s++) { peds.list.length = 0; peds.add({ preset: 'casual', seed: s, x: q.x + 1.2, y: q.y, z: q.z }); second = null; police.stopByPlayer().then((e) => { second = e; }); await tick(9, () => !second); } assert.ok(second.ok); const before = heat.badge.quarters; const gone = police.letGo(second.person, { price: 40 }); assert.equal(gone.seen, true); assert.equal(heat.badge.quarters, before + 2, 'half an eye: he is well thought of'); o.temper = 'bent'; assert.notEqual(police.witness(), o, 'this one looks elsewhere');
    const call = police.callColleagues(); assert.ok(call.ok, call.why); await tick(80, () => !heard('badge:help').length); assert.equal(heard('badge:help').length, 1); assert.ok(Math.hypot(call.unit.x - q.x, call.unit.z - q.z) < 28); assert.equal(heat.level, 0);
  } finally { heat.setBadge(null); delete r.ctx.systems.peds; }
});

test('the powers take nonsense for what it is, and a find is taken once; the list of the mission stays as it was', async () => {
  temper = null; const peds = crowd(); r.ctx.systems.peds = peds;
  try {
    await scene({ s: 24 }); heat.setBadge({ standing: 50 }); const q = pose(44); const v = r.vehicles.spawn('sedan_a', { ...q, seed: 5 }); r.traffic.spawnScripted(v, { driver: 'dummy' }); const mine = [{ id: 'goods', worth: 0.9 }, { id: 'cash', worth: 0.3 }]; v.load = { items: mine };
    const p = police.personOf(v); assert.deepEqual(police.seize(p), { items: [], kept: 0 }, 'nothing found yet'); p.state = 'stopped'; r.player.leave(); r.step(1.5); const look = async () => { r.cmd['player.place'](p.x + Math.cos(q.heading) * 1.7, p.z + Math.sin(q.heading) * 1.7, 0); let out = null; police.search(p).then((o) => { out = o; }); for (let i = 0; i < (BADGE.search + 1) * 60 && !out; i++) { p.t = 0; r.step(H); if (i % 4 === 0) await Promise.resolve(); } await new Promise((f) => setTimeout(f, 0)); return out; };
    assert.equal((await look()).found.length, 2);
    for (const share of [3, -0.1, NaN, Infinity]) assert.throws(() => police.seize(p, { share }), RangeError); const was = purse; const { standing } = heat.badge; for (const n of [Infinity, NaN, -5]) { assert.throws(() => police.fine(p, { pocket: true, sum: n }), RangeError); assert.throws(() => police.letGo(p, { price: n }), RangeError); } assert.equal(purse, was); assert.equal(heat.badge.standing, standing); assert.equal(p.state, 'stopped');
    const once = police.seize(p, { share: 0.5 }); assert.equal(once.items.length, 2); assert.ok(Math.abs(once.kept - 0.6) < 1e-9); assert.deepEqual(police.seize(p, { share: 0.5 }), { items: [], kept: 0 }); assert.ok(Math.abs(p.kept - 0.6) < 1e-9); assert.equal(mine.length, 2, 'the mission still has its list'); assert.equal(police.loadOf(p).length, 0);
    police.loadOf(p).push({ id: 'blade', worth: 0.2, planted: true }); const again = await look(); assert.deepEqual(again.found.map((i) => i.id), ['blade']); assert.equal(p.found.length, 3, 'what he took is still evidence'); const more = police.seize(p); assert.equal(more.items.length, 1); assert.equal(more.kept, 0); assert.ok(Math.abs(p.kept - 0.6) < 1e-9); assert.equal(p.seized.length, 3);
  } finally { heat.setBadge(null); delete r.ctx.systems.peds; }
});

test('whoever carries the badge is watched, not chased: a small offence is a quarter, a bystander three eyes; the fifth takes it away', async () => {
  temper = null; await scene({ units: [['patrol', 16]] }); heat.setBadge({ standing: 40 }); heat.add('speeding', { seen: true }); assert.equal(heat.level, 0); assert.equal(heat.badge.quarters, 1); assert.equal(police.stop, null); heat.add('killing', { seen: true }); assert.equal(heat.badge.eyes, 3); assert.equal(heat.level, 0); heat.add('assault', { seen: true }); assert.equal(heat.badge.suspended, true); assert.equal(heard('badge:change').at(-1).eyes, 5); r.ctx.time.now += 10; heat.add('redLight', { seen: true }); assert.equal(heat.level, 1, 'without it he is anybody'); heat.setBadge(null); heat.clear('test');
});
