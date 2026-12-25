/** Each happening from its cue to its ends, with stand-ins for the town (`activities.stand-in.mjs`); what they pay, what they leave behind, what breaks them off. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAPPENINGS } from '../../src/content/happenings.js';
import { rig } from './activities.stand-in.mjs';

const end = (r) => r.ends().at(-1); const of = (id) => HAPPENINGS.find((d) => d.id === id);
const begin = async (id, o, place) => { const r = rig(o); assert.ok(await r.start(id, place), id); await r.go(0.3); assert.equal(r.system.active()?.id, id); return r; };
const said = (r, k) => r.subtitles.some((s) => s[1].endsWith('.say.' + k));

test('snatch: caught by the arm and given back; kept; got away; knocked down', async () => {
  let r = await begin('snatch'); assert.ok(said(r, 'cue')); const { victim, thief } = r.scene().people; await r.go(1, () => { r.by(thief.position); }); assert.ok(r.scene().joined || r.offered().includes('grab')); await r.use('grab'); assert.ok(said(r, 'caught')); r.by(victim.position); await r.use('give'); assert.equal(end(r).outcome, 'done'); assert.equal(r.economy.money, 245); assert.ok(r.system.people().find((p) => p.id === 'celeste').heard);
  r = await begin('snatch'); await r.go(1, () => { r.by(r.scene().people.thief.position); }); await r.use('grab'); r.stand(140, 0); await r.go(6); assert.equal(end(r).outcome, 'kept'); assert.ok(r.told.some((e) => e[0] === 'crime' && e[1].witnessed));
  r = await begin('snatch'); await r.go(40, () => r.system.active() !== null); assert.equal(end(r).outcome, 'away'); assert.equal(r.economy.money, 200);
  r = await begin('snatch'); const t = r.scene().people.thief; r.by(t.position); r.ctx.events.emit('ped:knockdown', { ped: t.ped, by: r.player }); await r.go(0.2); assert.equal(r.system.active().id, 'snatch', 'a thief may be felled'); await r.use('give'); r.by(r.scene().people.victim.position); await r.use('give'); assert.equal(end(r).outcome, 'done');
});

test('bump: a lift to the yard in time, too late, peace for thirty euros, and off they go by themselves', async () => {
  let r = await begin('bump'); const a = r.scene().people.a; r.by(a.position); await r.use('ask'); await r.answer('yes'); const v = r.car('hatch_a', a.position.x + 3, a.position.z); r.sit(v); await r.go(1); assert.equal(a.vehicle, v); v.at(600, 5); await r.go(1); assert.equal(end(r).outcome, 'done'); assert.equal(r.economy.money, 260); assert.equal(a.vehicle, null);
  r = await begin('bump'); r.by(r.scene().people.a.position); await r.use('ask'); await r.answer('no'); await r.go(3); assert.equal(end(r).outcome, 'settled'); assert.equal(r.economy.money, 170);
  r = await begin('bump', { money: 10 }); r.by(r.scene().people.a.position); await r.use('ask'); await r.answer('no'); assert.ok(r.system.active(), 'without the money nothing is settled'); await r.use('ask'); await r.answer('yes'); const w = r.car('city_a', 32, 0); r.sit(w); await r.go(1); await r.go(300, () => !r.scene() || r.scene().card.timer > -1); w.at(600, 0); await r.go(1); assert.equal(end(r).outcome, 'late'); assert.equal(r.economy.money, 20);
  r = await begin('bump'); r.stand(-60, 0); await r.go(of('bump').wait + 2); assert.equal(end(r).outcome, 'off');
});

test('visitor: the sun as the clock; no; the passenger who is left in the car', async () => {
  let r = await begin('visitor', { clock: 18 }); const { guest } = r.scene().people; r.by(guest.position); await r.use('ask'); await r.answer('yes'); r.sit(r.car('hatch_a', 33, 2)); await r.go(1); r.player.vehicle.at(3, 700); await r.go(1); assert.equal(end(r).outcome, 'done'); assert.equal(r.economy.money, 280);
  r = await begin('visitor', { clock: 18 }); r.by(r.scene().people.guest.position); await r.use('ask'); await r.answer('no'); assert.equal(end(r).outcome, 'refused');
  r = await begin('visitor', { clock: 18 }); r.by(r.scene().people.guest.position); await r.use('ask'); await r.answer('yes'); r.sit(r.car('hatch_a', 33, 2)); await r.go(1); const g = r.scene().people.guest; r.out(3); r.stand(200, 200); await r.go(2); assert.equal(end(r).outcome, 'lost'); assert.equal(g.vehicle, null, 'he gets out');
  r = await begin('visitor', { clock: 18 }); r.by(r.scene().people.guest.position); await r.use('ask'); await r.answer('yes'); const off = r.car('hatch_a', 60, 20); r.sit(off); await r.go(16); assert.ok(r.scene().people.guest.vehicle === off, 'he comes to who waits for him at the street'); r.scene().end('left'); r = await begin('visitor', { clock: 18 }); r.by(r.scene().people.guest.position); await r.use('ask'); await r.answer('yes'); const two = r.car('coupe_a', 33, 2); two.seats.length = 1; r.sit(two); await r.go(2); assert.equal(r.scene().people.guest.vehicle, null, 'no seat, no ride');
});

test('crates: all loaded; run over; he gathers them himself', async () => {
  let r = await begin('crates'); const s = r.scene(); for (let i = 0; i < 4; i++) { const c = s.things.filter((t) => t.alive)[0]; r.by(c, 0.5); await r.use('take'); const g = s.goal(); r.stand(g.x, g.z); await r.use('put'); } assert.equal(end(r).outcome, 'done'); assert.equal(r.economy.money, 255);
  r = await begin('crates'); const v = r.car('van_a'); r.sit(v); r.player.speed = 9; const list = r.scene().things.slice(); for (const c of list.slice(0, 2)) { v.at(c.x, c.z + 1); await r.go(0.1); } assert.equal(end(r).outcome, 'smashed'); assert.ok(said(r, 'smash')); assert.ok(r.economy.money <= 200);
  r = await begin('crates'); await r.go(of('crates').wait + 1); assert.equal(end(r).outcome, 'off');
});

test('challenge: won, lost, refused, and she loses interest in who walks', async () => {
  const race = async () => { const r = rig(); r.sit(r.car('hatch_a')); assert.ok(await r.start('challenge', { x: 0, z: 40, heading: 0 })); await r.go(1); const { rival } = r.scene().cars; rival.at(3, 4); await r.go(0.5); assert.ok(said(r, 'cue')); await r.use('ask'); return { r, rival }; };
  let { r, rival } = await race(); await r.answer('yes'); await r.go(4); assert.equal(rival.by.order, 'drive'); const g = r.scene().goal(); r.player.vehicle.at(g.x, g.z); await r.go(0.3); assert.equal(end(r).outcome, 'won'); assert.equal(r.economy.money, 300);
  ({ r, rival } = await race()); await r.answer('yes'); await r.go(4); const q = r.scene().goal(); rival.at(q.x, q.z); await r.go(0.3); assert.equal(end(r).outcome, 'lost'); assert.equal(r.economy.money, 150);
  ({ r } = await race()); await r.answer('no'); assert.equal(end(r).outcome, 'refused'); assert.equal(r.economy.money, 200);
  r = rig(); r.sit(r.car('hatch_a')); await r.start('challenge', { x: 0, z: 40, heading: 0 }); await r.go(0.5); r.out(); await r.go(0.5); assert.equal(end(r).outcome, 'off');
});

test('slip: nine heaves; a rope, gently; a rope, too fast', async () => {
  let r = await begin('slip'); const boat = r.scene().things[0]; for (let i = 0; i < 9; i++) { r.stand(boat.x, boat.z + 2.9); await r.use('push'); await r.go(0.7); } await r.go(1); assert.equal(end(r).outcome, 'done'); assert.ok(boat.z < -3, 'it moved'); assert.equal(r.economy.money, 265);
  for (const [speed, outcome] of [[3, 'done'], [9, 'broken']]) { r = await begin('slip'); const v = r.car('pickup_a', 30, -7); r.sit(v); r.player.speed = 0; await r.use('hook'); r.player.speed = speed; await r.go(6, () => { v.at(v.x, v.z - speed / 30); return r.system.active() !== null; }); assert.equal(end(r).outcome, outcome); }
});

test('push: he walks behind it and it rolls; a blow is no push', async () => {
  let r = await begin('push'); const { car } = r.scene().cars; r.input.axes.moveY = 1; const f = () => { car.at(car.x, car.z + car.v.z / 30); r.stand(car.x, car.z + 2.8); r.player.heading = 0; return r.system.active() !== null; }; await r.go(20, f); assert.equal(end(r).outcome, 'done'); assert.ok(car.z < -10); assert.equal(r.economy.money, 240);
  r = await begin('push'); r.ctx.events.emit('vehicle:impact', { vehicle: r.scene().cars.car, impulse: 1200 * 5, other: { kind: 'vehicle' } }); await r.go(0.1); assert.equal(end(r).outcome, 'hit');
  r = await begin('push'); r.sit(r.scene().cars.car); await r.go(0.2); assert.equal(end(r).outcome, 'stolen');
});

test('chase: stopped by the player, the bag from the window, or past they go', async () => {
  let r = await begin('chase', {}, { x: 0, z: 150, heading: 0 }); let { runner, patrol } = r.scene().cars; assert.ok(r.scene().drivers.patrol.siren); r.sit(r.car('suv_a', 0, 5)); runner.at(0, 20); patrol.at(0, 40); runner.state.speed = 12; await r.go(0.3); r.ctx.events.emit('vehicle:impact', { vehicle: runner, impulse: 5000, other: { kind: 'vehicle', entity: r.player.vehicle } }); runner.state.speed = 0; await r.go(3); assert.equal(end(r).outcome, 'done'); assert.equal(r.economy.money, 350);
  for (const [far, outcome] of [[120, 'loot'], [25, 'seen']]) { r = await begin('chase', {}, { x: 0, z: 150, heading: 0 }); ({ runner, patrol } = r.scene().cars); runner.state.speed = 14; runner.at(0, 24); await r.go(0.3); const sack = r.scene().things[0]; assert.ok(sack); patrol.at(sack.x, sack.z + far); runner.at(0, -150); r.stand(sack.x + 1, sack.z); await r.use('take'); assert.equal(end(r).outcome, outcome); assert.equal(r.economy.money, 290); assert.equal(r.told.some((e) => e[0] === 'crime'), outcome === 'seen'); }
  r = await begin('chase', {}, { x: 0, z: 150, heading: 0 }); r.scene().cars.runner.at(0, 400); r.scene().cars.patrol.at(0, 380); r.scene().cars.runner.state.speed = 20; await r.go(60); assert.equal(end(r).outcome, 'past');
});

test('wedding: gently, roughly, not at all, and with their car but without them', async () => {
  const drive = async () => { const r = await begin('wedding'); r.by(r.scene().people.bride.position); await r.use('ask'); await r.answer('yes'); const { car } = r.scene().cars; r.sit(car); await r.go(1); assert.ok(r.scene().people.groom.vehicle === car && r.scene().people.bride.vehicle === car); return { r, car }; };
  let { r, car } = await drive(); let g = r.scene().goal(); car.at(g.x, g.z); await r.go(0.5); assert.equal(end(r).outcome, 'done'); assert.ok(r.economy.money >= 320);
  ({ r, car } = await drive()); for (let i = 0; i < 3; i++) r.ctx.events.emit('vehicle:impact', { vehicle: car, impulse: 1200 * 8, other: { kind: 'static' } }); await r.go(0.2); assert.ok(said(r, 'rough')); g = r.scene().goal(); car.at(g.x, g.z); await r.go(0.5); assert.equal(end(r).outcome, 'poor');
  r = await begin('wedding'); r.by(r.scene().people.bride.position); await r.use('ask'); await r.answer('no'); assert.equal(end(r).outcome, 'refused');
  r = await begin('wedding'); r.sit(r.scene().cars.car); const w = r.player.vehicle; const home = { x: w.x, z: w.z }; await r.go(0.2); w.at(home.x, home.z + 60); r.scene().play.middle = () => home; await r.go(0.2); assert.equal(end(r).outcome, 'stolen');
});

test('busker: the one who cannot keep still; the wrong one; a tip', async () => {
  let wins = 0; let r = await begin('busker'); r.by(r.scene().place, 2); await r.go(7); r.by(r.scene().people.player.position); await r.use('tip'); assert.equal(r.economy.money, 195); assert.ok(said(r, 'hint'));
  for (const role of ['one', 'two', 'three']) { r = await begin('busker'); const a = r.scene().people[role]; await r.go(6.5); await r.go(4, () => { r.by(a.position, 0.6); return a.goes !== null; }); await r.use('hold'); await r.go(12, () => { if (!r.system.active()) return false; r.by(a.position, 0.6); if (r.offered().includes('grab')) void r.items.find((o) => String(o.prompt).endsWith('.grab')).onUse(); return true; }); const { outcome } = end(r); assert.ok(['done', 'wrong'].includes(outcome), outcome); if (outcome === 'done') { wins++; assert.equal(r.economy.money, 250); } } assert.equal(wins, 1, 'one of them is it');
});

test('busker: his strings are notes on the clock of the sound, louder near him, and end with the song', async () => {
  const r = rig(); const notes = []; const node = () => ({ gain: { value: 1 }, pan: { value: 0 }, playbackRate: { value: 1 }, connect() {}, disconnect() {}, start(t) { notes.push([t, this.playbackRate.value]); } }); let made = 0; const context = { state: 'running', get currentTime() { return r.ctx.time.now; }, sampleRate: 8000, createBuffer: (c, n) => { made++; const d = new Float32Array(n); return { getChannelData: () => d, d }; }, createBufferSource: node, createGain: node, createStereoPanner: node };
  Object.assign(r.ctx.systems.audio, { context, running: true, bus: () => ({}) }); await r.start('busker'); await r.go(5); assert.ok(notes.length > 12 && notes.length < 30, String(notes.length)); assert.equal(made, 1); assert.ok(notes.every(([t, v], i) => Number.isFinite(t) && v > 0.4 && v < 4 && (!i || t > notes[i - 1][0]))); r.system.end(); const n = notes.length; await r.go(2); assert.equal(notes.length, n); r.stand(500, 0); await r.go(1);
});

test('film: the take, too slow three times, over the cones, into the shot', async () => {
  const ready = async () => { const r = await begin('film'); assert.equal(r.traffic.reserved, 1); r.by(r.scene().people.director.position); await r.use('ask'); await r.answer('yes'); const v = r.car('hatch_a', 60, 60); r.sit(v); await r.go(0.2); return { r, v, p: r.scene().place }; };
  const take = async ({ r, v, p }, speed, to = 30) => { v.at(p.x, p.z + 40); r.player.speed = 0; await r.go(2.2); r.player.speed = speed; await r.go(12, () => { if (!r.system.active()) return false; v.at(p.x, v.z - speed / 30); if (v.z < p.z - to) return false; return true; }); r.player.speed = 0; await r.go(0.2); };
  let q = await ready(); await take(q, 15, 20); assert.equal(end(q.r).outcome, 'done'); assert.equal(q.r.economy.money, 330); await q.r.go(3); assert.equal(q.r.traffic.reserved, 0, 'the street is open again');
  q = await ready(); for (let i = 0; i < 3; i++) await take(q, 8, 5); assert.equal(end(q.r).outcome, 'failed'); q = await ready(); await take(q, 15, 40); assert.ok(said(q.r, 'over')); assert.ok(q.r.system.active(), 'another take');
  const r = await begin('film'); const v = r.car('hatch_a', r.scene().place.x, r.scene().place.z); r.sit(v); r.player.speed = 10; await r.go(0.2); assert.equal(end(r).outcome, 'ruined');
});

test('market: three crates; a peach heals; without money no peach', async () => {
  let r = await begin('market', { clock: 9 }); const s = r.scene(); for (let i = 0; i < 3; i++) { const c = s.things.filter((t) => t.kind === 'fruit' && t.alive)[0]; r.by(c, 0.3); await r.use('take'); const g = s.goal(); r.stand(g.x, g.z); await r.use('put'); if (i < 2) { const u = r.items.filter((o) => String(o.prompt).endsWith('.take')); assert.equal(u.length, 2 - i); } } assert.equal(end(r).outcome, 'done'); assert.equal(r.economy.money, 230);
  r = await begin('market', { clock: 9 }); r.by(r.scene().people.seller.position); await r.use('buy'); assert.equal(r.player.health, 95); assert.equal(r.economy.money, 197); r = await begin('market', { clock: 9, money: 1 }); r.by(r.scene().people.seller.position); await r.use('buy'); assert.ok(said(r, 'poor')); assert.equal(r.player.health, 60);
});

test('fireworks: watched to the end; the last battery', async () => {
  let r = await begin('fireworks', { clock: 22 }); r.by(r.scene().place, 8); await r.go(115, () => r.system.active() !== null); assert.equal(end(r).outcome, 'watched');
  r = await begin('fireworks', { clock: 22 }); r.by(r.scene().place, 8); await r.go(77); const g = r.scene().goal(); r.stand(g.x + 1, g.z); await r.use('light'); await r.go(12); assert.equal(end(r).outcome, 'done'); assert.equal(r.economy.money, 230);
});

test('what breaks off any of them: distance, an alert, a mission, hospital, a blow; everybody and everything leaves', async () => {
  for (const d of HAPPENINGS) {
    const r = rig({ clock: d.hours ? (d.hours[0] + 0.5) % 24 : 12 }); if (d.id === 'challenge') r.sit(r.car()); assert.ok(await r.start(d.id)); await r.go(0.3); const s = r.scene(); s.end('left'); await r.go(3); assert.equal(end(r).outcome, 'left'); if (r.player.vehicle) { const v = r.player.vehicle; r.out(); v.despawn(); } r.stand(2500, 2500); await r.go(4); assert.equal(r.items.length, 0, d.id + ': a prompt is left'); assert.equal(s.things.filter((t) => t.alive).length, 0, d.id + ': a thing is left'); assert.ok(Object.values(s.people).every((p) => p.released || !p.alive), d.id + ': somebody is left'); assert.ok(r.cars.length === 0, d.id + ': a vehicle is left ' + r.cars.length); assert.equal(r.ui.card ?? null, null); assert.ok(!r.markers.has('activity'));
  }
  let r = await begin('snatch'); r.scene().forced = false; r.ctx.events.emit('heat:change', { level: 1, prev: 0 }); assert.equal(end(r).outcome, 'alert'); r = await begin('bump'); r.scene().forced = false; r.ctx.events.emit('mission:start', { id: 'x' }); assert.equal(end(r).outcome, 'mission'); r = await begin('bump'); r.ctx.events.emit('player:down', {}); assert.equal(end(r).outcome, 'down'); r = await begin('bump'); const { a } = r.scene().people; r.ctx.events.emit('ped:knockdown', { ped: a.ped, by: r.player }); assert.equal(end(r).outcome, 'hurt'); assert.equal(r.economy.money, 200); await r.go(1); assert.ok(a.fled);
  r = await begin('bump'); r.stand(-400, 0); await r.go(0.1); assert.equal(end(r).outcome, 'left');
});
