/**
 * People under the command of a script: `peds.spawnScripted(preset, opts)` → Actor. One command at a time: a new one ends the
 * one under way, whose promise then resolves with false.
 */
import { Party, headingTo, wrap } from './person.js';

const DIRECT = 14;                                  // nearer goals are walked to in a straight line when nothing is between (m)

export class Actor {
  constructor(sim, ped, { name = null } = {}) { this.sim = sim; this.ped = ped; this.name = name; this.turnNo = 0; this.done = null; this.loop = null; ped.scripted = true; ped.actor = this; }

  get position() { return this.ped.position; }
  get heading() { return this.ped.h; }
  get character() { return this.ped.character; }
  get alive() { return this.ped.alive; }
  get down() { return this.ped.state === 'down' || this.ped.state === 'rise'; }
  /** The vehicle this person sits in, or null. */
  get vehicle() { return this.ped.vehicle; }

  begin() { const p = this.ped; if (!p.busyBody()) { p.fear = null; p.show = null; } this.loop = null; this.finish(false); this.turnNo++; return new Promise((resolve) => { this.done = resolve; }); }
  finish(ok) { const f = this.done; this.done = null; f?.(ok); }
  /** Something came over him: a fall, a gun in his face, no way through. What he was doing ends with false; `guard` and `follow` go on when it is over. */
  interrupt() {
    const p = this.ped; const l = this.loop; this.turnNo++;
    if (l && (l.kind === 'guard' || l.kind === 'follow') && p.alive && !p.stays) { l.on = false; l.t = Math.max(l.t, 0.8); } else { this.loop = null; this.finish(false); }
    this.unplan();
  }
  /** Forget the way. */
  unplan() { const p = this.ped; p.target = null; p.after = null; p.fail = null; p.onArrive = null; p.fixedEnd = Infinity; p.group?.leave(p); p.group = null; p.onto = false; p.permit = -1; }

  /** Goal → { x, z, heading? }: a point, an anchor id, or anything with a `position`. */
  spotOf(goal) {
    if (typeof goal === 'string') { const a = this.sim.world.anchor(goal); if (!a) throw new RangeError('unknown anchor: ' + goal); return a; }
    const p = goal.position || goal.object3D?.position || goal; if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) throw new TypeError('goal needs x and z'); return p;
  }

  /** Walk to a point, along the paths when it is far. @returns {Promise<boolean>} true on arrival */
  walkTo(goal, { speed = 1.45, near = 0.25 } = {}) { return this.travel(goal, speed, near); }
  /** The same at a run. */
  runTo(goal, { speed = 3.8, near = 0.4 } = {}) { return this.travel(goal, speed, near); }

  travel(goal, speed, near) { const q = this.spotOf(goal); const promise = this.begin(); this.move(q, speed, near, (ok) => this.finish(ok)); return promise; }

  /** The walk itself; `done(ok)` at its end, unless another command has come. */
  move(q, speed, near, done) {
    const p = this.ped; const { sim } = this; const n = this.turnNo; const end = (ok) => { if (n === this.turnNo) done(ok); };
    if (p.busyBody()) { end(false); return; }
    p.pace = speed; p.stuck = 0; p.turnedBack = 0; const straight = () => p.go(q.x, q.z, () => { p.aim = p.h; p.until = Infinity; end(true); }, { speed, near, fail: () => { p.until = Infinity; end(false); } });
    const l = Math.hypot(q.x - p.x, q.z - p.z); this.freeHands();
    p.standUp(() => {
      if (n !== this.turnNo) { p.rest(); return; }
      p.freeSpot(); p.deckY = sim.deckAt(p.x, p.y, p.z);
      const paths = sim.world.paths; const route = l > DIRECT || !sim.walls.free(p.x, p.z, q.x, q.z, false) ? paths?.route({ x: p.x, z: p.z }, { x: q.x, z: q.z }) : null;
      if (!route || !route.edges.length) { straight(); return; }
      p.group?.leave(p); const g = new Party(sim, Array.from(route.edges), { fixed: true }); g.speed = speed; g.join(p); p.i = 0; p.sum = 0; p.permit = -1; p.lane = 0.15;
      const d0 = g.plan[0]; const d1 = g.plan[g.plan.length - 1]; const L0 = sim.net.length(d0); const L1 = sim.net.length(d1);
      p.d = d0 & 1 ? L0 - route.s0 : route.s0; p.fixedEnd = d1 & 1 ? L1 - route.s1 : route.s1; p.onto = sim.net.inRoad(d0);
      p.onArrive = () => { p.fixedEnd = Infinity; p.group?.leave(p); p.group = null; straight(); };
      const s = sim.net.point(d0, p.d, 0, [0, 0, 0]);
      if (Math.hypot(s[0] - p.x, s[1] - p.z) > 0.8) p.go(s[0], s[1], () => p.resumeWalk(), { speed, near: 0.5 }); else p.resumeWalk();
    });
  }
  freeHands() { this.ped.character.stop?.({ layer: 'upper' }); }

  /** Stay `distance` metres behind something that moves, until another command. */
  follow(target, { distance = 1.8, run = 3.8 } = {}) {
    const promise = this.begin(); this.loop = { kind: 'follow', target, distance, run, t: 0 }; this.stand(); return promise;
  }
  stand() { const p = this.ped; if (p.busyBody()) return; if (p.state !== 'settle') p.state = 'stay'; p.until = Infinity; p.aim = p.h; p.show = null; this.unplan(); }

  /** Turn to a heading (rad) or towards a point. */
  face(to) { const p = this.ped; const q = typeof to === 'number' ? null : this.spotOf(to); const promise = this.begin(); this.loop = { kind: 'face', h: q ? headingTo(q.x - p.x, q.z - p.z) : to }; this.stand(); p.aim = this.loop.h; return promise; }

  /** Speak: a subtitle through `ui`, with gestures. @param {string} key i18n key */
  say(key, { seconds = 3, speaker = this.name || 'peds.passerby' } = {}) { this.sim.ui()?.subtitle?.(speaker, key, seconds); this.sim.ctx?.events?.emit('speech', { kind: 'happening', speaker, key, seconds, body: this.ped }); if (!this.ped.busyBody()) this.ped.gesticulate('talk', seconds); }

  /** Play a clip of the characters; resolves true when it has ended by itself. */
  async play(clip, opts) {
    const p = this.ped; const promise = this.begin(); const n = this.turnNo; if (opts?.layer === 'upper') { const ok = await p.character.play(clip, opts); if (n === this.turnNo) this.finish(ok); return promise; }
    this.stand(); p.state = 'busy'; p.speed = 0; const ok = await p.character.play(clip, opts); if (n === this.turnNo) { p.state = 'stay'; this.finish(ok); } return promise;
  }

  /** End what is under way and stand. */
  stop() { this.loop = null; this.turnNo++; this.finish(false); const p = this.ped; if (p.vehicle) return; this.stand(); p.character.stop?.(); p.speed = 0; }

  /** Walk round the points for ever, pausing at each. @param {Array} route points or anchor ids */
  guard(route, { speed = 1.2, pause = 4 } = {}) { const promise = this.begin(); this.stand(); this.loop = { kind: 'guard', route: route.map((r) => ({ ...this.spotOf(r) })), speed, pause, k: 0, t: 0, on: false }; return promise; }

  /**
   * Does this person see it? Inside the cone of the head and nothing solid between.
   * @param {object} target `position`, or x, z (y = feet) @param {{ range?: number, angle?: number }} [o] metres; whole opening in radians
   */
  canSee(target, { range = 25, angle = 1.9 } = {}) {
    const p = this.ped; if (!p.alive || p.state === 'down') return false;
    const q = this.spotOf(target); const dx = q.x - p.x; const dz = q.z - p.z; const l = Math.hypot(dx, dz);
    if (l > range) return false; if (l < 1) return true;
    if (Math.abs(wrap(headingTo(dx, dz) - p.h)) > angle / 2) return false;
    return this.sim.sees(p, q.x, (q.y ?? p.y) + 1.3, q.z, target.body || target.entity?.body || null);
  }

  /** Walk to the door and get in. @param {object} vehicle a Vehicle @param {number} [seat] 0 = driver @returns {Promise<boolean>} */
  async enterVehicle(vehicle, seat = 0) {
    const { sim, ped: p } = this; const s = vehicle.seats[seat]; if (!s) throw new RangeError('no seat ' + seat);
    const side = s.door === 'R' ? 0.8 : -0.8; const place = () => sim.local(vehicle, s.x + side, s.z);
    const order = this.begin(); let n = this.turnNo; const broken = order.then(() => false);
    // A leg ends by itself, or with the order: when another comes, he falls, or he is sent away.
    const leg = (q, near) => Promise.race([broken, new Promise((done) => { this.move(q, 1.6, near, done); })]);
    const fail = () => { if (n === this.turnNo) { this.finish(false); this.stand(); } return false; };
    for (const q of this.around(vehicle, s.x + side)) if (!await leg(q, 0.35) || !vehicle.alive) return fail();
    let q = place(); let ok0 = await leg(q, 0.15); if (!ok0 || !vehicle.alive) return fail();
    q = place(); if (Math.hypot(q.x - p.x, q.z - p.z) > 1.2) { ok0 = await leg(q, 0.15); if (!ok0 || !vehicle.alive) return fail(); }
    if (n !== this.turnNo) return false;
    const face = this.face(q.h); n = this.turnNo; if (!await face || n !== this.turnNo) return false; if (!vehicle.alive) return fail();
    const promise = this.begin(); n = this.turnNo; q = place(); p.x = p.px = q.x; p.z = p.pz = q.z; p.h = p.ph = q.h; p.state = 'busy'; p.speed = 0; p.dropBody();
    const groundInVehicle = p.y - vehicle.object3D.position.y;
    const ok = await p.character.play('enterCar', { side: s.door === 'R' ? 'R' : 'L', seat: { x: -side, y: s.y - groundInVehicle, z: 0 } });
    if (n !== this.turnNo) return promise; if (ok && vehicle.alive) sim.seat(p, vehicle, seat); else this.stand();
    this.finish(!!ok && vehicle.alive); return promise;
  }
  /** Corners to pass on the way to a place `x` metres right of the vehicle's middle, when the vehicle is in between. */
  around(vehicle, x) {
    const { sim, ped: p } = this; const d = vehicle.spec.dims; const o = sim.local(vehicle, 0, 0); const rx = p.x - o.x; const rz = p.z - o.z; const s = Math.cos(o.h) * rx + Math.sin(o.h) * rz; const f = Math.sin(o.h) * rx - Math.cos(o.h) * rz;
    if (s * x > 0 && Math.abs(s) > d.width / 2) return [];
    const nose = d.wheelbase / 2 + d.overhangF + 0.9; const tail = nose - d.length - 1.8; const end = f > (nose + tail) / 2 ? -nose : -tail; const w = d.width / 2 + 0.7; const list = [];
    if (Math.abs(s) > 0.3 && f < nose && f > tail) list.push(sim.local(vehicle, Math.sign(s) * w, end)); list.push(sim.local(vehicle, Math.sign(x) * w, end)); return list;
  }
  /** Sit there at once, without walking. */
  sitIn(vehicle, seat = 0) { this.stop(); this.ped.dropBody(); this.sim.seat(this.ped, vehicle, seat); }
  /** Get out on the side of the door. */
  async exitVehicle() {
    const { sim, ped: p } = this; const v = p.vehicle; if (!v) return false; const s = v.seats[p.seat]; const promise = this.begin(); const n = this.turnNo;
    const side = s.door === 'R' ? 0.8 : -0.8; sim.unseat(p, side); const ground = p.y - (v.object3D ? v.object3D.position.y : p.y); p.state = 'busy';
    const ok = await p.character.play('exitCar', { side: s.door === 'R' ? 'R' : 'L', seat: { x: -side, y: s.y - ground, z: 0 }, fade: 0 });
    if (n === this.turnNo) { p.state = 'stay'; this.finish(!!ok); } return promise;
  }

  /** Let them go: they mingle with the others, and leave when out of sight. */
  release() {
    const p = this.ped; this.loop = null; this.turnNo++; this.finish(false); if (p.vehicle || !p.alive || p.actor !== this) return;
    this.unplan(); p.scripted = false; p.actor = null; this.sim.released(this); const { scare } = p; p.scare = null;
    if (p.busyBody() || p.frozen) return;                            // he lies, gets up or holds up his hands: that takes its course
    if (scare && p.age - p.scareAt < 2) { p.startFlee(scare); if (p.fear) return; }
    if (p.state === 'busy') p.character.stop?.({ fade: 0.2 }); p.standUp(() => p.resume());
  }
  dispose() { this.loop = null; this.finish(false); if (this.ped.alive) this.sim.drop(this.ped); }

  tick(h) {
    const l = this.loop; const p = this.ped; if (!l || p.busyBody() || p.frozen) return;
    if (l.kind === 'face') { if (Math.abs(wrap(l.h - p.h)) < 0.03) { this.loop = null; this.finish(true); } return; }
    l.t -= h; if (l.t > 0) return;
    if (l.kind === 'follow') {
      l.t = 0.3; const q = this.spotOf(l.target); const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < l.distance + 0.4) { if (p.state === 'goto' || p.state === 'walk') this.stand(); return; }
      const speed = d > 7 ? l.run : Math.min(l.run, 0.9 + (d - l.distance) * 0.5);
      if (d > DIRECT) { l.t = 1.2; this.move({ x: q.x, z: q.z }, speed, 0.5, () => {}); } else { this.unplan(); p.go(q.x - (q.x - p.x) / d * l.distance, q.z - (q.z - p.z) / d * l.distance, () => {}, { speed, near: 0.3 }); }
    } else if (l.kind === 'guard') {
      if (l.on) return; l.on = true; const q = l.route[l.k];
      this.move(q, l.speed, 0.3, () => { l.k = (l.k + 1) % l.route.length; l.on = false; l.t = l.pause; if (q.heading !== undefined) p.aim = q.heading; });
    }
  }
}
