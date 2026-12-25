/**
 * The first minutes as a player has them, through `index.html` with the whole manifest on the real map, by keyboard and by thumb:
 * new game on foot, thirty metres on foot, into the waiting car, 300 m among the traffic, out again; to Estoril by the menu, a parked car
 * of the traffic, up behind somebody who waits at a lamp, his driver out, away in his car; pause and resume. In every beat: he stands on the
 * ground or sits in the seat, the camera is not in a wall and sees him, no control overlaps another, no console error.
 *   GAME_PLAY_FROM=second   begins with the second half
 *   GAME_PLAY=desktop,iphone-tall,iphone-wide,android-tall,android-wide,pro-tall,places,every,sound,story   some parts only
 * `pro-tall`: the opening and the menu on the reference phone, on High as there. `places`: by the menu to the places on the rocks and slopes; a car comes, he walks away over the ground.
 * `story`: New game instead: on foot without a car, the objective; he gives the job up, and a car of his is there, which he takes.
 * `every`: in and out of a motorcycle, a three-wheeler, a van and a bus, brought by the page "Free roam". `sound`: what is heard on the way.
 * Pictures: tests/out/game/play-<part>-<beat>.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { PLAY, light, survey } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.GAME_PLAY?.split(',');
const DESKTOP = { width: 1280, height: 720 };

/** Runs in the page: what the hands are told by the eyes. */
function eyes() {
  const g = window.__game; const { ctx } = g; const { world } = ctx;
  const S = () => ctx.systems;
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const E = window.__eyes = { impacts: [], crimes: [], alerts: [], looks: 0, hidden: 0, inside: 0, worst: [] };
  ctx.events.on('vehicle:impact', ({ vehicle, impulse, other }) => { if (vehicle === S().player.vehicle) E.impacts.push({ dv: +(impulse / vehicle.mass).toFixed(1), kind: other.kind, who: other.entity?.type ?? other.source }); });
  ctx.events.on('crime', (e) => E.crimes.push(e.kind)); ctx.events.on('heat:crime', (e) => E.alerts.push(e.kind));
  ctx.events.on('heat:change', (e) => E.alerts.push([e.level, e.reason]));

  /** The camera: is it in something solid, is something solid between it and him? Posts and trunks do not count; the player's own system lets them pass at speed. */
  E.camera = () => {
    const { physics, player } = S(); const c = ctx.camera.position; const p = player.position; const { GROUPS, RAPIER } = physics;
    const filter = (k) => !['prop', 'tree'].includes(physics.tagOf(k).source);
    const from = { x: p.x, y: p.y + 1.45, z: p.z }; const d = { x: c.x - from.x, y: c.y - from.y, z: c.z - from.z }; const l = Math.hypot(d.x, d.y, d.z);
    const hidden = Boolean(l > 0.1 && physics.raycast(from, d, l, GROUPS.STATIC | GROUPS.TERRAIN, { filter }));
    const inside = Boolean(physics.shapeCast(new RAPIER.Ball(0.12), c, null, { x: 0, y: 1, z: 0 }, 0.01, GROUPS.STATIC | GROUPS.TERRAIN, { filter }));
    E.looks++; if (hidden) E.hidden++; if (inside) E.inside++;
    if (hidden || inside) E.worst.push([hidden, inside, player.state, ...[p.x, p.z, c.x, c.y, c.z].map((v) => +v.toFixed(1))]);
    return { hidden, inside, distance: l };
  };

  /** Him: what he does, how far his feet are from what is solid, and for a driver how far his hip is from the seat. */
  E.him = () => {
    const { player, physics } = S(); const s = g.cmd['player.state'](); const p = player.position; const who = player.character; const v = player.vehicle;
    const out = { ...s, feet: p.y - physics.groundAt(p.x, p.z, p.y + 1), device: ctx.input.device, context: ctx.input.context };
    if (who) { const at = who.object3D.position; out.visible = who.object3D.visible; if (v) { const seat = v.seats[0]; out.seat = Math.hypot(at.x - seat.x, at.z - seat.z); out.inCar = who.object3D.parent === v.object3D; } else out.drawn = Math.hypot(at.x - p.x, at.z - p.z) + Math.abs(at.y - p.y); }
    if (v) { const t = v.body.translation(); out.wheels = v.state.onGround; out.type = v.type; out.owner = v.owner; out.off = Math.abs(t.y - physics.groundAt(t.x, t.z, t.y + 1)); }
    return out;
  };

  /** One decision of the walker towards a point: turn the view to the free way nearest to it. @returns metres left */
  E.walk = (x, z, ticks) => {
    const { physics, player } = S(); const p = player.position; const { GROUPS, RAPIER } = physics;
    const dx = x - p.x; const dz = z - p.z; const left = Math.hypot(dx, dz);
    const want = Math.atan2(dx, -dz); const ball = new RAPIER.Ball(0.38);
    const free = (a, d) => !physics.shapeCast(ball, { x: p.x, y: p.y + 0.95, z: p.z }, null, { x: Math.sin(a), y: 0, z: -Math.cos(a) }, d, GROUPS.STATIC | GROUPS.VEHICLE);
    // Standing against something the ball did not see: the other way round it.
    if (E.at && Math.hypot(p.x - E.at.x, p.z - E.at.z) < 0.06 * (ticks / 10)) E.stuck = 5; E.at = { x: p.x, z: p.z };
    let best = want; const far = Math.min(left, 2.6);
    if (E.stuck > 0) { E.stuck--; g.cmd['player.look'](want + (E.side || 1) * 1.7, -0.12); g.step(ticks); if (!E.stuck) E.side = -(E.side || 1); return left; }
    if (!free(want, far)) {
      const side = E.side || 1;
      for (let k = 1; k <= 8; k++) { if (free(want + side * k * 0.35, 2.2)) { best = want + side * k * 0.35; break; } if (free(want - side * k * 0.35, 2.2)) { best = want - side * k * 0.35; E.side = -side; break; } }
    }
    g.cmd['player.look'](best, -0.12); g.step(ticks);
    return left;
  };
  /** A way on foot of so many metres that nothing blocks, level, away from the street if there is one: its end. */
  E.stroll = (metres) => {
    const { physics, player } = S(); const p = player.position; const { GROUPS, RAPIER } = physics; const ball = new RAPIER.Ball(0.45); let best = null;
    for (let k = 0; k < 32; k++) {
      const a = (k * Math.PI) / 16; const hit = physics.shapeCast(ball, { x: p.x, y: p.y + 1, z: p.z }, null, { x: Math.sin(a), y: 0, z: -Math.cos(a) }, metres + 2, GROUPS.STATIC | GROUPS.VEHICLE);
      let score = Math.min(hit ? hit.distance - 1 : metres, metres);
      for (let d = 3; d < score; d += 3) { const id = world.surfaceAt(p.x + Math.sin(a) * d, p.z - Math.cos(a) * d); if (id === world.ids.surface.asphalt) score -= 1; }
      if (!best || score > best.score) best = { score, x: p.x + Math.sin(a) * Math.min(metres, hit ? hit.distance - 1 : metres), z: p.z - Math.cos(a) * Math.min(metres, hit ? hit.distance - 1 : metres) };
    }
    return best;
  };
  /** Beside the driver's door of a vehicle, or the other one when something stands there. */
  E.door = (v) => {
    const { physics } = S(); const f = v.forward; const t = v.body.translation(); const seat = v.seats[0]; const first = seat.door === 'R' ? 1 : -1; const { GROUPS, RAPIER } = physics;
    const at = (side) => { const w = side * (v.spec.dims.width / 2 + 0.75); return { x: t.x - f.z * w - f.x * seat.z, z: t.z + f.x * w - f.z * seat.z }; };
    for (const side of [first, -first]) { const q = at(side); const y = physics.groundAt(q.x, q.z, t.y + 1); if (Math.abs(y - t.y) < 0.6 && !physics.shapeCast(new RAPIER.Ball(0.35), { x: q.x, y: y + 0.95, z: q.z }, null, { x: 0, y: 1, z: 0 }, 0.01, GROUPS.STATIC | GROUPS.VEHICLE)) return q; }
    return at(first);
  };

  /** The way to a place along the lanes, as points. */
  E.route = async (to) => {
    const { laneRoute } = await import('/src/vehicles/autodrive.js');
    const { player } = S(); const p = player.position; const line = laneRoute(world, { x: p.x, z: p.z, heading: player.heading }, to) ?? laneRoute(world, { x: p.x, z: p.z }, to);
    if (!line) return null;
    const at = [0]; for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    E.way = { line, at, length: at[at.length - 1], s: 0, last: null, rate: 0, shift: 0 };
    return E.way.length;
  };
  const point = (s) => { const { line, at } = E.way; let i = 1; while (i < line.length - 1 && at[i] < s) i++; const f = Math.min(Math.max((s - at[i - 1]) / (at[i] - at[i - 1] || 1), 0), 1); const dx = line[i][0] - line[i - 1][0]; const dz = line[i][1] - line[i - 1][1]; const l = Math.hypot(dx, dz) || 1; const { shift } = E.way; return [line[i - 1][0] + dx * f - (dz / l) * shift, line[i - 1][1] + dz * f + (dx / l) * shift]; };
  /** Where a point lies along the way, from here on: `[along, beside]`. */
  const project = (x, z, from, to) => { let best = [0, Infinity]; for (let s = from; s < Math.min(to, E.way.length); s += 1) { const [px, pz] = point(s); const d = Math.hypot(px - x, pz - z); if (d < best[1]) best = [s, d]; } return best; };

  /** One decision of a driver who looks: steering, a pedal, who is ahead and which lamp. */
  E.drive = (limit, ticks = 4) => {
    const { player, traffic, vehicles } = S(); const v = player.vehicle; const W = E.way; const p = player.position; const h = player.heading; const speed = Math.max(v.state.speed, 0);
    W.s = project(p.x, p.z, W.s, W.s + 14)[0]; const off = Math.hypot(point(W.s)[0] - p.x, point(W.s)[1] - p.z);
    W.rate = W.last === null ? 0 : wrap(h - W.last) / (ticks / 60); W.last = h;
    let safe = limit;
    for (let d = 0; d < 12 + (speed * speed) / 6; d += 3) {                       // bends
      const [ax, az] = point(W.s + d - 4); const [bx, bz] = point(W.s + d); const [ex, ez] = point(W.s + d + 4);
      const area = Math.abs((bx - ax) * (ez - az) - (bz - az) * (ex - ax)); if (area < 1e-3 || W.s + d > W.length - 1) continue;
      const radius = Math.max((Math.hypot(bx - ax, bz - az) * Math.hypot(ex - bx, ez - bz) * Math.hypot(ex - ax, ez - az)) / (2 * area), 5);
      safe = Math.min(safe, Math.sqrt(2.4 * radius + 7 * Math.max(d - 3, 0)));
    }
    const nose = v.spec.dims.length / 2; let ahead = null;
    const others = [...traffic.carsNear(p.x, p.z, 60).map((c) => ({ x: c.x, z: c.z, speed: c.speed * Math.cos(c.heading - h), length: c.length, width: c.width, v: c.vehicle })),
      ...vehicles.list.filter((o) => o !== v && !o.agent && o.body && Math.hypot(o.body.translation().x - p.x, o.body.translation().z - p.z) < 40).map((o) => ({ x: o.body.translation().x, z: o.body.translation().z, speed: 0, length: o.spec.dims.length, width: o.spec.dims.width, v: o })),
      // People on the street and about to step onto it.
      ...(S().peds?.list ?? []).filter((o) => o.alive && Math.hypot(o.x - p.x, o.z - p.z) < 40).map((o) => ({ x: o.x + Math.sin(o.h) * o.speed, z: o.z - Math.cos(o.h) * o.speed, speed: 0, length: 0.8, width: 1.5, v: null, person: true }))];
    // Past what nobody drives, on its left, as the others do.
    const { shift } = W; W.shift = 0;
    const standing = others.some((o) => { if (o.speed > 0.5 || o.v?.agent || o.person) return false; const [s, beside] = project(o.x, o.z, W.s - 6, W.s + 28); return beside < 1.05 + o.width / 2 && s > W.s - 5; });
    W.shift = shift + Math.min(Math.max((standing ? -3.1 : 0) - shift, -0.13), 0.13) * Math.min(speed / 3, 1);
    for (const o of others) {
      const [s, beside] = project(o.x, o.z, W.s + 1, W.s + 45);
      if (beside > 1.05 + o.width / 2 || s < W.s + 1.5) continue;
      const gap = s - W.s - nose - o.length / 2;
      if (!ahead || gap < ahead.gap) ahead = { gap, speed: o.speed, id: o.v?.id ?? null, driven: Boolean(o.v?.agent || o.person) };
    }
    if (ahead) safe = Math.min(safe, Math.sqrt(Math.max(Math.max(ahead.speed, 0) ** 2 + 6 * (ahead.gap - 2.6), 0)));
    const { roads } = world; const e = roads.nearestEdge(p.x, p.z, { heading: h, maxDist: 10, y: p.y }); let lamp = null;
    if (e) {
      const de = 2 * e.edge + e.dir; const code = roads.edges.signal[de];
      if (code >= 0) { const record = roads.controlRecord(de); const stop = record >= 0 ? roads.controls.s[record] : e.dir ? 0 : roads.edges.length[e.edge]; const dist = (e.dir ? e.s - stop : stop - e.s) - nose; const state = traffic.signalState(code >> 2, code & 3); lamp = { dist, state, left: traffic.signalRemaining(code >> 2, code & 3) }; if (dist > -1 && (state === 'red' || (state === 'amber' && dist > speed))) safe = Math.min(safe, Math.sqrt(Math.max(6 * (dist - 1), 0))); }
    }
    const reach = Math.max(5.5, speed * 0.8); const [tx, tz] = point(W.s + reach); const err = wrap(Math.atan2(tx - p.x, -(tz - p.z)) - (h + W.rate * 0.3));
    const need = (2 * Math.max(speed, 0.5) * Math.sin(err)) / reach - W.rate * 0.55; const slack = 0.05 + 0.06 * Math.min(8 / Math.max(speed, 1), 1);
    g.step(ticks);
    return { s: W.s, left: W.length - W.s, off, speed, safe, steer: need > slack ? 1 : need < -slack ? -1 : 0, ahead, lamp };
  };
}

/** Keys or fingers behind the same words: `hold({ gas, brake, steer })`, `walk(on)`, `press(action)`, `tap(selector)`. */
class Hands {
  constructor(session, phone) { Object.assign(this, { page: session.page, touch: session.touch, game: session.game, phone }); this.down = {}; }

  async set(id, key, on) {
    if (Boolean(this.down[id]) === on) return;
    if (this.phone) { if (on) this.down[id] = await this.touch.down(`[data-touch=${id}]`); else { await this.down[id].up(); this.down[id] = null; } } else { await this.page.keyboard[on ? 'down' : 'up'](key); this.down[id] = on; }
  }

  async hold({ gas = false, brake = false, steer = 0 } = {}) {
    // A finger that leaves goes first: one thumb cannot be on two pedals.
    const want = [['throttle', 'KeyW', gas], ['brake', 'KeyS', brake], ['steerL', 'KeyA', steer < 0], ['steerR', 'KeyD', steer > 0]];
    for (const [id, key, on] of [...want.filter((w) => !w[2]), ...want.filter((w) => w[2])]) await this.set(id, key, on);
  }

  async walk(on) {
    if (Boolean(this.down.walk) === on) return;
    if (!this.phone) { await this.page.keyboard[on ? 'down' : 'up']('KeyW'); this.down.walk = on; return; }
    if (!on) { await this.down.walk.up(); this.down.walk = null; return; }
    const { width, height } = this.phone.viewport;
    this.down.walk = await this.touch.down(width > height ? [width * 0.2, height * 0.62] : [width * 0.22, height * 0.82]);
    await this.down.walk.by(0, -60, 3);
  }

  async press(id, key) { if (this.phone) await this.touch.tap(`[data-touch=${id}]`); else await this.page.keyboard.press(key); }

  async tap(selector) { if (this.phone) await this.touch.tap(selector); else await this.page.click(selector); }
}

/** One player from the title to the last beat. */
class Play {
  constructor(session, name, phone) { Object.assign(this, session); this.session = session; this.name = name; this.phone = phone; this.hands = new Hands(session, phone); this.beats = 0; this.log = []; }

  him() { return this.game.eval(() => window.__eyes.him()); }

  async open() {
    await light(this);
    const { page, game } = this;
    await this.hands.tap(PLAY);
    await page.waitForSelector('#card', { state: 'hidden' });
    await game.eval(eyes);
    await game.step(30); await game.settle(); await game.step(30);
  }

  /** The end of a beat: a picture, the camera, him, the controls. */
  async beat(what, { state } = {}) {
    const { game, shot } = this;
    await game.settle(); await game.render();
    await shot(`play-${this.name}-${++this.beats}-${what}`);
    const s = await this.him(); const c = await game.eval(() => window.__eyes.camera()); const l = await survey(game);
    this.log.push(what);
    console.log(`${this.name} ${this.beats} ${what}: ${s.state}${s.type ? ' ' + s.type : ''} at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}, camera ${c.distance.toFixed(1)} m; ${l.touch.join(' ')} | ${l.hud.join(' ')}`);
    if (state) assert.equal(s.state, state, what);
    assert.deepEqual(l.bad, [], `${this.name} ${what}: layout`);
    assert.ok(!c.inside, `${what}: the camera is in a wall`);
    if (s.state === 'foot') {
      assert.ok(s.grounded && Math.abs(s.feet) < 0.12 && s.drawn < 0.15, `${what}: stands on the ground: ${JSON.stringify([s.feet, s.drawn])}`);
      assert.equal(s.context, 'foot');
    }
    if (s.state === 'vehicle') {
      assert.ok(s.inCar && s.seat < 0.35, `${what}: sits in the seat, ${s.seat} m off`);
      assert.ok(s.wheels >= 2 && s.off < 0.35 && s.owner === 'player', `${what}: the vehicle stands: ${JSON.stringify([s.wheels, s.off, s.owner])}`);
      assert.equal(s.context, ['pause', 'roam', 'volumes'].includes(what) ? 'menu' : 'vehicle');
    }
    if (this.phone && s.context !== 'menu') {
      const want = s.context === 'vehicle' ? ['brake', 'cameraNext', 'enterExit', 'handbrake', 'horn', 'pause', 'steerL', 'steerR', 'throttle'] : ['attack', 'jump', 'pause'];
      for (const id of [...want, 'map']) assert.ok(l.touch.includes(id), `${what}: ${id} is on the screen: ${l.touch}`);
      for (const id of s.context === 'vehicle' ? ['jump', 'attack'] : ['throttle', 'steerL', 'aim']) assert.ok(!l.touch.includes(id), `${what}: ${id} answers nothing here`);
    } else if (!this.phone) assert.deepEqual(l.touch, []);
    // The display: map, plates, clock and money always, the cluster at the wheel; in the menu nothing of it.
    if (s.context === 'menu') assert.ok(!l.hud.length, `${what}: the display stands beside the menu: ${l.hud}`); else {
      // A street sign only where a street with a name is within thirty metres.
      const street = await game.eval(() => { const { ctx } = window.__game; const p = ctx.systems.player.position; return ctx.world.streetAt(p.x, p.z); });
      if (!street) assert.ok(!l.hud.includes('street') || s.speed > 1, `${what}: a street sign without a street: ${l.hud}`);
      for (const id of ['chart', 'zone', ...(street ? ['street'] : []), 'purse', ...(s.state === 'vehicle' ? ['cluster'] : [])]) assert.ok(l.hud.includes(id), `${what}: ${id} is on the display: ${l.hud}`);
      if (s.state === 'foot') assert.ok(!l.hud.includes('cluster'), `${what}: no cluster on foot`);
    }
    return s;
  }

  /** On foot to a point; `each`: called now and then, true ends it. @returns {number} metres walked */
  async walkTo(x, z, { close = 1, most = 60, each } = {}) {
    let metres = 0; let last = await this.him();
    await this.hands.walk(true);
    for (let i = 0; i < most * 6; i++) {
      const left = await this.game.eval(([a, b, n]) => window.__eyes.walk(a, b, n), [x, z, 10]);
      const s = await this.him();
      metres += Math.hypot(s.x - last.x, s.z - last.z); last = s;
      if (i % 4 === 0) await this.game.eval(() => { window.__eyes.camera(); });
      if (i % 12 === 11) await this.game.settle();
      if (left < close || metres > most || (each && await each(s, metres))) break;
    }
    await this.hands.walk(false);
    await this.game.step(12);
    return metres;
  }

  /** The button, until he sits. @returns {number} seconds */
  async getIn() {
    await this.hands.press('enterExit', 'KeyF');
    for (let i = 0; i < 90; i++) { await this.game.step(4); if ((await this.him()).state === 'vehicle') return ((i + 1) * 4) / 60; }
    throw new Error('he does not get in: ' + JSON.stringify(await this.him()));
  }

  /** The brake until it stands, the button, until he stands beside it. */
  async getOut() {
    await this.stop();
    await this.hands.press('enterExit', 'KeyF');
    for (let i = 0; i < 60; i++) { await this.game.step(4); if ((await this.him()).state === 'foot') { await this.game.step(30); return; } }
    throw new Error('he does not get out: ' + JSON.stringify(await this.him()));
  }

  async stop() {
    await this.hands.hold({ brake: true });
    for (let i = 0; i < 150 && Math.abs((await this.him()).speed) > 0.4; i++) await this.game.step(3);
    await this.hands.hold();
    await this.game.step(10);
  }

  /** At the wheel along a way among the others; `until(o)` ends it. */
  async drive(limit, { metres = Infinity, seconds = 120, until, queue = false } = {}) {
    let o; let top = 0; let off = 0; let i = 0; let stood = 0; let idle = 0; let waited = 0; let jam = 0;
    for (; i < seconds * 15; i++) {
      o = await this.game.eval((v) => window.__eyes.drive(v), limit / 3.6);
      if (i % 8 === 0) { await this.game.settle(); await this.game.eval(() => { window.__eyes.camera(); }); }
      top = Math.max(top, o.speed * 3.6); if (o.s > 12) off = Math.max(off, o.off);
      if (o.speed < 0.3) stood++;
      // Too close behind something that nobody drives, or against something: back a little, with the wheel the other way.
      idle = o.speed < 0.3 && (o.safe > 1.5 || (o.ahead && !o.ahead.driven && o.ahead.gap < 6)) ? idle + 1 : 0;
      // Nose to nose with somebody who waits for him: he gives way after a quarter of a minute, as one would.
      jam = o.speed < 0.3 && o.ahead?.driven && o.ahead.gap < 1.5 && o.lamp?.state !== 'red' ? jam + 1 : 0; if (jam > 220) { jam = 0; idle = 15; }
      if (idle > 14) { idle = 0; await this.hands.hold({ brake: true, steer: o.safe > 1.5 ? -o.steer : 0 }); await this.game.step(90); await this.hands.hold({ gas: true }); await this.game.step(20); }
      if (until && await until(o)) break;
      if (o.s >= metres || o.left < 6) break;
      // Who wants somebody before him at the lamp stops short of it and lets them by, for a minute and a half at most.
      if (queue && o.lamp && o.lamp.dist > 20 && o.lamp.dist < 45 && !(o.lamp.state === 'red' && o.ahead?.driven && o.ahead.gap < 46 && o.ahead.speed < 1) && waited < 1350) { waited++; idle = 0; o.safe = 0; } else if (!o.lamp) waited = 0;
      await this.hands.hold({ gas: o.speed < o.safe - 0.6, brake: o.speed > o.safe + 0.8 || (o.safe < 0.5 && o.speed > 0.1), steer: o.steer });
    }
    await this.hands.hold();
    return { ...o, top: Math.round(top), worst: +off.toFixed(1), seconds: Math.round(i / 15), stood: Math.round(stood / 15) };
  }
}

/** The opening, up to getting out of the first car. */
async function opening(p) {
  const { game } = p;
  let s = await p.beat('start', { state: 'foot' });
  const waiting = await game.eval(() => { const { ctx } = window.__game; const v = ctx.systems.freedrive.waiting; const t = v.body.translation(); const a = ctx.world.anchor('spawn.default'); const q = ctx.systems.player.position; return { d: Math.hypot(t.x - q.x, t.z - q.z), free: v.free, spawn: Math.hypot(q.x - a.x, q.z - a.z) }; });
  assert.ok(waiting.d <= 15 && waiting.free && waiting.spawn < 1, JSON.stringify(waiting));

  const goal = await game.eval(() => window.__eyes.stroll(34));
  let shown = false;
  let metres = await p.walkTo(goal.x, goal.z, { most: 34, each: async (q, m) => { if (m > 14 && !shown) { shown = true; assert.ok(q.speed > 3, `he runs: ${JSON.stringify(q)}`); await game.render(); await p.shot(`play-${p.name}-walking`); } return m >= 31; } });
  const door = () => game.eval(() => window.__eyes.door(window.__game.ctx.systems.freedrive.waiting));
  let at = await door();
  metres += await p.walkTo(at.x, at.z, { close: 0.7, most: 70 });
  assert.ok(metres >= 30, `${metres} m on foot`);
  await p.beat('car', { state: 'foot' });
  s = await p.him();
  assert.equal(s.prompt?.action, 'enterExit');
  const took = await p.getIn();
  assert.ok(took < 2.5, took + ' s');
  assert.deepEqual(await game.eval(() => [window.__eyes.crimes, window.__eyes.alerts]), [[], []], 'the waiting car is his');
  await p.beat('seat', { state: 'vehicle' });

  const way = await game.eval(() => window.__eyes.route({ x: 1866, z: -330 }));
  assert.ok(way > 1000);
  const d = await p.drive(50, { metres: 320, seconds: 150 });
  console.log(`${p.name}: on foot ${metres.toFixed(0)} m, in after ${took.toFixed(1)} s, drive ${JSON.stringify(d)}, hits ${JSON.stringify(await game.eval(() => window.__eyes.impacts))}, crimes ${JSON.stringify(await game.eval(() => [window.__eyes.crimes, window.__eyes.alerts]))}`);
  assert.ok(d.s >= 300, `${d.s} m driven`); assert.deepEqual(await game.eval(() => window.__eyes.alerts), [], 'nobody is after one who has just driven off');
  await p.beat('drive', { state: 'vehicle' });
}

/** The page "Free roam": a place, by its row. */
async function menu(p, row, pick, beat) {
  const { game } = p;
  await p.hands.press('pause', 'KeyP');
  await game.step(2);
  await p.hands.tap('#menu [data-id=freedrive]');
  if (beat) await p.beat(beat);
  await p.hands.tap(`#menu [data-id=${row}] .go`);
  await p.hands.tap(`#menu [data-id="${pick}"] .go`);
  await p.page.waitForFunction(() => !window.__game.ctx.time.paused);
  await game.step(30); await game.settle();
}

/** Estoril: a car from the rank, the lamp, the driver out. */
async function second(p) {
  const { game } = p;
  // What he does here is no business of this test's police (`game.police`); those who see it still phone, and the display shows the alert.
  await game.eval(() => { window.__game.ctx.systems.police.suspend('game.play'); });
  await menu(p, 'place', 'meet.estoril_gardens', 'roam');
  assert.equal((await p.him()).state, 'vehicle', 'the car comes along');
  // The nearest car that is parked; on the way it turns from a picture into a vehicle.
  const parked = () => game.eval(() => {
    const { traffic, player, vehicles } = window.__game.ctx.systems; const q = player.position; let best = null;
    for (const r of traffic._parking.records.values()) { if (!r.full || !(r.item || r.vehicle) || r.slot.kind.name === 'private' || r.slot.kind.name === 'moto') continue; const d = Math.hypot(r.slot.x - q.x, r.slot.z - q.z); if (!best || d < best.d) best = { d, x: r.slot.x, z: r.slot.z, id: r.vehicle?.id ?? null, kind: r.slot.kind.name }; }
    if (best?.id != null) { const v = vehicles.list.find((o) => o.id === best.id); best.door = window.__eyes.door(v); }
    return best;
  });
  // To the kerb near it, as one would.
  let goal = await parked();
  assert.ok(goal, 'cars are parked here');
  if (goal.d > 18 && await game.eval((g) => window.__eyes.route(g), { x: goal.x, z: goal.z })) {
    await p.drive(35, { seconds: 90, until: async () => { goal = await parked(); return goal.d < 14; } });
  }
  await p.getOut();
  await p.beat('out', { state: 'foot' });
  const first = await game.eval(() => { const v = window.__first = window.__game.ctx.systems.player.lastVehicle; return { owner: v.owner, driver: v.driver }; });
  assert.deepEqual(first, { owner: 'player', driver: null });

  goal = await parked();
  console.log(`${p.name}: a parked car ${goal.d.toFixed(0)} m away, ${goal.kind}`);
  await p.walkTo(goal.x, goal.z, { close: 5, most: 90 });
  for (let i = 0; i < 6; i++) { goal = await parked(); if (goal.door) break; await p.walkTo(goal.x, goal.z, { close: 3.4 }); }
  assert.ok(goal.door, 'it can be got into: ' + JSON.stringify([goal, await p.him()]));
  await p.walkTo(goal.door.x, goal.door.z, { close: 0.6 });
  const s = await p.him();
  assert.equal(s.prompt?.key, 'player.enterNamed', JSON.stringify(s.prompt));
  await p.getIn();
  await p.beat('taken', { state: 'vehicle' });
  assert.deepEqual(await game.eval(() => [window.__eyes.crimes.at(-1), window.__game.ctx.systems.player.vehicle !== window.__first, window.__first.owner]), ['carTheft', true, null], 'a theft; the first car is nobody\'s now');

  await lampAndDriver(p);
}

/** Behind somebody at a lamp, wherever the way leads to one. */
async function lampAndDriver(p) {
  const { game } = p;
  /** On from here through the next lamps: far along the Marginal. */
  await game.eval(() => window.__eyes.route({ x: 139, z: -45 }));
  let held = null; let jacked = null;
  for (let tries = 0; tries < 8 && !jacked; tries++) {
    await game.setTime(17.5);                                                  // enough people on the road, however long it takes
    held = await p.drive(45, { seconds: 330, queue: true, until: async (o) => o.speed < 0.4 && o.ahead?.driven && Math.abs(o.ahead.speed) < 0.4 && o.ahead.gap < 5 && o.lamp?.state === 'red' && o.lamp.left > 9 });
    assert.ok(held.ahead && held.lamp?.state === 'red', `nobody at a lamp: ${JSON.stringify(held)}`);
    await p.stop();
    if (!p.log.includes('lamp')) await p.beat('lamp', { state: 'vehicle' });
    await p.getOut();
    const his = await game.eval((id) => { const v = window.__game.ctx.systems.vehicles.list.find((o) => o.id === id); return v?.agent && Math.abs(v.state.speed) < 1 ? window.__eyes.door(v) : null; }, held.ahead.id);
    if (his) {
      await p.walkTo(his.x, his.z, { close: 0.8, most: 25 });
      const s = await p.him();
      if (s.prompt?.key === 'player.stealNamed') { jacked = s.target.id; break; }
    }
    // The lamp was quicker: back into the car, on to the next.
    const own = await game.eval(() => window.__eyes.door(window.__game.ctx.systems.player.lastVehicle));
    await p.walkTo(own.x, own.z, { close: 0.7, most: 40 });
    await p.getIn();
    await game.eval(() => window.__eyes.route({ x: 139, z: -45 }));
  }
  assert.ok(jacked !== null, 'a driver at a lamp');
  await p.hands.press('enterExit', 'KeyF');
  await game.step(40);
  await p.beat('pulled');
  for (let i = 0; i < 60 && (await p.him()).state !== 'vehicle'; i++) await game.step(4);
  const s = await p.beat('his', { state: 'vehicle' });
  assert.equal(s.vehicle.id, jacked);
  assert.equal(await game.eval(() => window.__eyes.crimes.at(-1)), 'carjack');
  await game.eval(() => window.__eyes.route({ x: 139, z: -45 }));
  const d = await p.drive(50, { metres: 90, seconds: 100 });
  assert.ok(d.s > 60, 'away in it: ' + JSON.stringify(d));
  await p.beat('away', { state: 'vehicle' });
  console.log(`${p.name}: alerts ${JSON.stringify(await game.eval(() => window.__eyes.alerts))}`);
  const all = await game.eval(() => { const { vehicles, player, traffic } = window.__game.ctx.systems; return { nobody: vehicles.list.filter((v) => !v.agent && !v.slot && !v.owner && !v.driver).length, loose: traffic.stats().loose, owned: vehicles.list.filter((v) => v.owner === 'player').map((v) => v === player.vehicle) }; });
  assert.deepEqual(all.owned, [true], 'one car is his');
  assert.ok(all.nobody <= all.loose, `everything that stands about is known to the traffic: ${JSON.stringify(all)}`);
}

/** Pause, resume, and the sum of the way. */
async function ending(p) {
  const { game } = p;
  await p.hands.press('pause', 'KeyP');
  await game.step(2);
  await p.beat('pause');
  assert.ok(await game.eval(() => { const b = document.querySelector('#menu [data-id=resume]').getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight; }), 'Resume is in sight');
  const a = await p.him();
  await game.step(30);
  assert.equal((await p.him()).x, a.x);
  await p.hands.tap('#menu [data-id=resume]');
  await game.step(5);
  assert.equal(await game.eval(() => window.__game.ctx.time.paused), false);
  const sum = await game.eval(() => { const { looks, hidden, inside, worst, impacts } = window.__eyes; return { looks, hidden, inside, worst: worst.slice(0, 12), impacts }; });
  console.log(`${p.name}: ${JSON.stringify(sum)}`);
  assert.equal(sum.inside, 0, 'the camera was in a wall');
  assert.ok(sum.hidden <= sum.looks * 0.03, `something solid before the camera in ${sum.hidden} of ${sum.looks} looks`);
  assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
}

/** Without the opening, for whoever works on what comes after it. */
const atTheWheel = async ({ game }) => { await game.cmd('freedrive.reset'); await game.step(10); };

const common = { task: 'game.play', page: 'index', world: 'data' };
const parts = {
  desktop: ['high', null], 'iphone-tall': ['low', PHONES.iphone.tall], 'iphone-wide': ['low', PHONES.iphone.wide], 'android-tall': ['low', PHONES.android.tall], 'android-wide': ['low', PHONES.android.wide], 'pro-tall': ['high', PHONES.pro.tall],
};
const failed = [];
for (const [name, [quality, phone]] of Object.entries(parts)) {
  if (only && !only.includes(name)) continue;
  const go = async (session) => {
    const p = new Play(session, name, phone);
    try {
      await p.open();
      if (process.env.GAME_PLAY_FROM === 'second') { await atTheWheel(p); } else await opening(p);
      if (name !== 'pro-tall') await second(p);
      await ending(p);
    } catch (error) { console.log(`${name}: `, JSON.stringify(await p.game.eval(() => [window.__eyes?.impacts, window.__eyes?.crimes, window.__eyes?.alerts]))); await p.game.render(); await p.shot(`play-${name}-failed`); throw error; }
  };
  // One that fails does not keep the others from being tried.
  try {
    if (phone) await runPhone(phone, { ...common, quality, lang: name === 'iphone-wide' ? 'pt' : 'en' }, go); else await run({ ...common, quality, viewport: DESKTOP }, go);
    console.log(`${name}: done`);
  } catch (error) { failed.push(name); console.error(name, error); }
}

/** Places where the ground rises steeply under him: on foot by the menu, a car waits, and he stays on the ground in every direction. */
if (!only || only.includes('places')) await run({ ...common, quality: 'low', viewport: DESKTOP }, async (session) => {
  const p = new Play(session, 'places', null); const { game } = p;
  await p.open();
  for (const id of ['meet.view_parede', 'meet.boca', 'meet.malveira_layby', 'meet.view_marina']) {
    await menu(p, 'place', id);
    const s = await p.beat(id.split('.')[1], { state: 'foot' });
    const car = await game.eval(() => { const { waiting } = window.__game.ctx.systems.freedrive; const text = [...document.querySelectorAll('#shell .lines div, #hud .note')].map((e) => e.textContent).filter(Boolean); return { type: waiting?.type ?? null, text }; });
    assert.equal(car.type, 'hatch_a', `${id}: ${JSON.stringify(car)}`);
    assert.ok(car.text.some((t) => t.includes('Yours: ')), `${id}: he is told of it: ${JSON.stringify(car.text)}`);
    let worst = 0;
    for (let k = 0; k < 6; k++) {
      await game.eval(([x, y, z, h]) => { window.__game.cmd['player.place'](x, z, h, y); window.__game.cmd['player.look'](h, -0.12); }, [s.x, s.y, s.z, (k * Math.PI) / 3]);
      await p.hands.walk(true);
      for (let i = 0; i < 36; i++) {
        const under = await game.eval(() => { let most = 0; for (let n = 0; n < 10; n++) { window.__game.step(1); const { player } = window.__game.ctx.systems; const q = player.position; if (player.phase !== 'swim') most = Math.max(most, window.__game.ctx.world.heightAt(q.x, q.z) - q.y); } return most; });
        worst = Math.max(worst, under);
      }
      await p.hands.walk(false);
      if (k === 0) { await game.settle(); await game.render(); await p.shot(`play-places-${id.split('.')[1]}-walked`); }
    }
    console.log(`${id}: at most ${worst.toFixed(2)} m under the ground; ${car.text.join(' | ')}`);
    assert.ok(worst < 0.12, `${id}: ${worst} m under the ground`);
  }
});

/** The game as the player has it: the story sends him on foot; between missions a car waits for him. */
if (!only || only.includes('story')) await runPhone(PHONES.iphone.wide, { ...common, quality: 'low', params: { roam: '0' } }, async (session) => {
  const p = new Play(session, 'story', PHONES.iphone.wide); const { game } = p;
  await p.open(); for (let i = 0; i < 200 && await game.eval(() => window.__game.ctx.systems.missions.current?.state !== 'play'); i++) { await game.step(4); await p.page.waitForTimeout(10); await game.settle(); }
  await game.step(200); await p.beat('start', { state: 'foot' }); const l = await survey(game); assert.ok(l.hud.includes('objective'), 'he is told what to do: ' + l.hud);
  assert.equal(await game.eval(() => window.__game.ctx.systems.freedrive.waiting), null, 'no car for one who is to walk');
  await game.cmd('missions.leave'); await game.step(240); const v = await game.eval(() => { const g = window.__game.ctx.systems.freedrive.waiting; return g && { d: window.__eyes.door(g) }; }); assert.ok(v, 'now one waits');
  await p.walkTo(v.d.x, v.d.z, { close: 0.7 }); await p.getIn(); await p.beat('seat', { state: 'vehicle' }); await ending(p);
  console.log('story: done');
});

/** In and out of what is no car, each brought by the menu. */
if (!only || only.includes('every')) await run({ ...common, quality: 'medium', viewport: DESKTOP }, async (session) => {
  const p = new Play(session, 'every', null); const { game } = p;
  await p.open();
  await game.teleport(1059, -365, -2.67); await game.step(20);
  for (const type of ['moto_a', 'tuk_a', 'van_a', 'bus_a']) {
    await menu(p, 'vehicle', type);
    const v = await game.eval(() => { const g = window.__game.ctx.systems.freedrive.waiting; return g && { type: g.type, door: window.__eyes.door(g) }; });
    assert.equal(v?.type, type, 'it is brought');
    await p.walkTo(v.door.x, v.door.z, { close: 0.7 });
    if (type === 'bus_a') await p.beat(type + '-beside', { state: 'foot' });
    await p.getIn();
    await game.step(60);
    const s = await p.beat(type, { state: 'vehicle' });
    assert.equal(s.type, type);
    await p.hands.hold({ gas: true }); await game.step(100); await p.hands.hold();
    assert.ok((await p.him()).speed > 2, type + ' drives');
    await p.getOut();
    await p.beat(type + '-out', { state: 'foot' });
  }
});

/**
 * What the owner hears, by the counts and levels of `audio`: nothing before the tap, the town on foot, steps, door, engine, horn, a blow, the
 * menu, the mute; then a browser without sound, where the opening is the same.
 */
if (!only || only.includes('sound')) {
  await runPhone(PHONES.pro.tall, { ...common, quality: 'low' }, async (session) => {
    const p = new Play(session, 'sound', PHONES.pro.tall); const { game } = p;
    const state = () => game.cmd('audio.stats').then((s) => s.state);
    /** Frames until the clock of the sound has gone on by so many seconds; the mean level. */
    const hear = (seconds) => game.eval(async (n) => {
      const { audio } = window.__game.ctx.systems; const from = audio.now(); let sum = 0; let k = 0; let peak = 0;
      for (let i = 0; i < 3000 && audio.now() < from + n; i++) { window.__game.step(1); await new Promise((r) => { setTimeout(r, 4); }); const l = window.__game.cmd['audio.level'](); if (l) { sum += l.rms ** 2; k++; peak = Math.max(peak, l.peak); } }
      return { rms: Math.sqrt(sum / Math.max(k, 1)), peak };
    }, seconds);
    const make = async () => { for (let i = 0; i < 3; i++) { await game.step(20); await game.settle(); await game.eval(() => { window.__game.ctx.scheduler.flush(); }); } };
    const tally = () => game.cmd('audio.tally');
    assert.equal(await state(), 'waiting', 'no sound before the tap');
    await p.open();
    await p.page.waitForFunction(() => window.__game.ctx.systems.audio.running);
    await make();
    const town = await hear(2); assert.ok(town.rms > 0.008, `the town is heard: ${town.rms}`);
    const car = await game.eval(() => window.__eyes.door(window.__game.ctx.systems.freedrive.waiting));
    await p.walkTo(car.x, car.z, { close: 0.7 });
    let t = await tally(); assert.ok(Object.keys(t).some((k) => k.startsWith('step.')), `steps: ${JSON.stringify(t)}`);
    await p.getIn(); await make();
    t = await tally(); assert.ok(t['door.close'] >= 1 && t.starter >= 1, `door and starter: ${JSON.stringify(t)}`);
    const idle = await hear(1.5);
    await game.eval(() => { window.__game.ctx.systems.radio.tune('off'); });
    await p.hands.hold({ gas: true }); const pull = await hear(2); await p.hands.hold();
    assert.ok((await game.cmd('audio.own')).ready, 'the engine');
    const horn = await session.touch.down('[data-touch=horn]'); await hear(0.4);
    assert.ok((await game.cmd('audio.voices')).some((v) => v.name.startsWith('horn.')), 'the horn'); await horn.up();
    await game.eval(() => { const { ctx } = window.__game; const v = ctx.systems.player.vehicle; ctx.events.emit('vehicle:impact', { vehicle: v, other: { kind: 'static' }, impulse: v.mass * 4, point: null, normal: { x: 1, y: 0, z: 0 } }); });
    await hear(0.3); t = await tally(); assert.ok(t['impact.metal'] >= 1, 'a blow');
    // The page "Sound": three volumes and the mute, by thumb.
    await p.stop(); await p.hands.press('pause'); await game.step(2);
    await p.hands.tap('#menu [data-id=settings]'); await game.step(2); await p.hands.tap('#menu [data-id=sound] .go'); await p.beat('volumes');
    assert.deepEqual(await game.eval(() => [...document.querySelectorAll('#menu .row')].map((r) => r.dataset.id)), ['on', 'master', 'effects', 'music']);
    assert.ok((await tally())['ui.confirm'] >= 1, 'the menu clicks');
    await p.hands.tap('#menu [data-id=on] button[data-value=false]'); await hear(0.8);
    await game.eval(() => { window.__game.ctx.systems.audio.play('ui.passed'); }); const mute = await hear(0.5); assert.ok(mute.peak < 0.002, `muted: ${mute.peak}`);
    await p.hands.tap('#menu [data-id=on] button[data-value=true]'); await hear(0.6);
    await game.eval(() => { window.__game.ctx.systems.audio.play('ui.passed'); }); assert.ok((await hear(0.5)).peak > 0.01, 'and back');
    console.log(`sound: town ${town.rms.toFixed(3)}, at the wheel ${idle.rms.toFixed(3)}, pulling away ${pull.rms.toFixed(3)}; ${JSON.stringify(t)}`);
  });
  for (const [what, init] of [['missing', () => { delete window.AudioContext; }], ['refused', () => { window.AudioContext = class { constructor() { throw new Error('refused'); } }; }]]) {
    await run({ ...common, quality: 'low', viewport: { width: 640, height: 360 }, init }, async (session) => {
      const p = new Play(session, 'silent', null); await p.open();
      const car = await p.game.eval(() => window.__eyes.door(window.__game.ctx.systems.freedrive.waiting));
      await p.walkTo(car.x, car.z, { close: 0.7 }); await p.getIn(); await p.hands.hold({ gas: true }); await p.game.step(90); await p.hands.hold();
      assert.ok((await p.him()).speed > 3, `drives with sound ${what}`);
    });
  }
  console.log('sound: done');
}
assert.deepEqual(failed, [], 'parts that failed');
