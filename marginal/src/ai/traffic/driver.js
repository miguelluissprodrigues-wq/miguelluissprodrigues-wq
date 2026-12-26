/**
 * A driver that a mission or the police gives orders to. He drives a real vehicle along the streets, by the rules or not, and is
 * no agent of the simulation: everybody else sees him as a thing on the road and gets out of his way as far as they can.
 * Where no colliders exist his vehicle runs on rails along his way.
 */
import { Track, boxesOverlap } from './track.js';
import { Retreat, givesWay, wayBack } from './giveway.js';
import { drive, measure } from './wheelman.js';

const REPLAN = 1.6;                    // s between two looks at a moving target
const ASIDE = [-0.6, 0.5, -1.2, -1.8, -2.6, -3.4];          // m beside his line that he tries, + right
const SIGHT = 32;                      // m within which he steers straight for it
const ROOM = 1.6;                      // m behind him without which he does not back up
const FACE = 8;                        // s that somebody has stood nose to nose with him before he makes space
const MEET = 2;                        // s nose to nose with another driver under orders before one of them backs up
const WEDGED = 25;                     // s after which somebody who could not back up is asked again
const TURNS = 12;                      // s that each of two has when neither has a way back
const PACE = 1.5;                      // m/s backwards: a walk
const WALL = 0.4;                      // m that a wall behind him counts as farther off than it is: it does not come nearer by itself
const LEAVE = 0.7;                     // m he leaves to whoever stands behind him
const DISTANT = 28;                    // m from the player beyond which its wheels feel the ground in every fourth tick only
const LOOK = 3;                        // ticks between two looks at the road
const P = { x: 0, y: 0, z: 0 };
const D = [0, 0, 0, 0];
const POSE = {};
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The right-hand lanes of a route as one line with heights.
 * @returns {{ track: Track, ys: Float32Array, marks: { X: number, de: number }[] } | null} `marks`: ends of edges
 */
export function routeTrack(world, from, to, limit = Infinity) {
  const { roads } = world;
  const plan = to.edges ? to : roads.route(from, to);
  if (!plan || !plan.edges.length) return null;
  const { length, speed } = roads.edges;
  const ring = roads.flagMask('roundabout');
  const pts = []; const hs = []; const vs = []; const marks = [];
  const p = [0, 0, 0];
  let before = null;
  const last = plan.edges.length - 1;
  plan.edges.forEach((de, i) => {
    const e = de >> 1; const back = de & 1;
    const s0 = i === 0 && plan.s0 !== undefined ? plan.s0 : back ? length[e] : 0;
    const s1 = i === last && plan.s1 !== undefined ? plan.s1 : back ? 0 : length[e];
    const l = Math.abs(s1 - s0); const sign = Math.sign(s1 - s0) || 1;
    const pad = roads.edges.flags[e] & ring ? Math.min(3, l / 3) : Math.min(7, l / 3);
    const a = i ? pad : 0; const b = l - (i < last ? pad : 0);
    const n = Math.max(1, Math.round((b - a) / 4));
    const k = roads.laneCount(de) - 1;
    for (let j = 0; j <= n; j++) {
      const s = s0 + sign * (a + ((b - a) * j) / n);
      roads.lanePoint(de, k, s, p);
      const y = roads.heightAlong(e, s, roads.laneOffset(de, k));
      if (j === 0 && before) {
        // a bend between two edges
        const d = Math.hypot(p[0] - before[0], p[1] - before[1]) * 0.38;
        const steps = Math.max(2, Math.round(d * 1.4));
        for (let q = 1; q < steps; q++) {
          const t = q / steps; const u = 1 - t;
          const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
          pts.push(
            w[0] * before[0] + w[1] * (before[0] + Math.sin(before[2]) * d) + w[2] * (p[0] - Math.sin(p[2]) * d) + w[3] * p[0],
            w[0] * before[1] + w[1] * (before[1] - Math.cos(before[2]) * d) + w[2] * (p[1] + Math.cos(p[2]) * d) + w[3] * p[1],
          );
          hs.push(before[3] + (y - before[3]) * t); vs.push(speed[e] || 40);
        }
      }
      const m = pts.length;
      if (!m || Math.hypot(pts[m - 2] - p[0], pts[m - 1] - p[1]) > 0.3) { pts.push(p[0], p[1]); hs.push(y); vs.push(speed[e] || 40); }
      before = [p[0], p[1], p[2], y];
    }
    marks.push({ at: pts.length / 2 - 1, de });
  });
  if (pts.length < 4) return null;
  const track = new Track(pts, 1.5, 70, 2);
  const cum = [0];
  for (let i = 1; i < hs.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]));
  const ys = new Float32Array(track.n + 1);
  for (let i = 0, k = 1; i <= track.n; i++) {
    const s = i * track.step;
    while (k < cum.length - 1 && cum[k] < s) k++;
    ys[i] = hs[k - 1] + ((hs[k] - hs[k - 1]) * Math.min(1, Math.max(0, s - cum[k - 1]))) / Math.max(cum[k] - cum[k - 1], 1e-6);
    track.vmax[i] = Math.min(track.vmax[i], Math.min(limit, vs[k] / 3.6));
  }
  track.ease();
  return { track, ys, marks: marks.map((m) => ({ X: cum[m.at], de: m.de })) };
}

export class Driver {
  /**
   * @param {object} sys what traffic shares: `{ ctx, sim, signals, vehicles, boxes(x, z, r, not, out) }`
   * @param {object} vehicle a Vehicle @param {boolean} owned remove the vehicle with the driver
   */
  constructor(sys, vehicle, owned) {
    this.sys = sys;
    this.vehicle = vehicle;
    this.owned = owned;
    /** `'idle' | 'drive' | 'follow' | 'flee' | 'ram'` */
    this.order = 'idle';
    /** True once `driveTo` has arrived. */
    this.arrived = false;
    this.target = null;
    this.options = {};
    this.way = null;
    this.since = Infinity;
    this.stuck = 0;
    this.backing = 0;
    /** s that something standing has shut his way; X up to which he stays beside his line. */
    this.shut = 0;
    this.aside = -Infinity;
    /** s for which he has stood nose to nose with another driver under orders, and his way back when it is he who makes room (`giveway.js`). */
    this.nose = 0; this.retreat = null;
    /** Places he could not back up to (x, z in turn), and true while nobody has a way back: then he helps himself as against any other thing;
     *  s for which he is out of the question, since he stands with his back to something. */
    this.tried = []; this.lost = false; this.wedged = 0;
    this._done = null;
    this._turn = vehicle.id;
    /** m that he is still beside the way he is led along on rails; see `_rails`. */
    this.off = { x: 0, y: 0, z: 0 }; this.fresh = false;
    const { dims } = vehicle.spec;
    this.a = {
      X: 0, v: 0, a: 0, segs: [], front: 0, L: dims.length, hw: dims.width / 2, over: dims.overhangF, wb: dims.wheelbase, lat: 0, latTo: 0, latRate: 0,
      phys: { vehicle, input: { throttle: 0, brake: 0, steer: 0, handbrake: 0, horn: false, lights: undefined }, lamps: {} }, away: 0, horn: 0, hazard: 0, blinkL: false, blinkR: false,
    };
  }

  /** Siren and blue lights of his vehicle: drivers in front make way. The same as `vehicle.input.lights.siren`. */
  get siren() { return Boolean(this.vehicle.input.lights?.siren); }

  set siren(on) {
    const { input } = this.vehicle;
    const now = input.lights;
    input.lights = { ...(now === true ? { head: true } : now), siren: Boolean(on) };
  }

  /** Is the driver still at the wheel of a vehicle that goes? */
  get alive() { return this.vehicle.alive && !this.vehicle.state.wrecked && !this.released; }

  /**
   * Drive somewhere along the streets.
   * @param {{ x: number, z: number, y?: number } | { edges: ArrayLike<number>, s0?: number, s1?: number }} to a point, or a route of `world.roads.route`
   * @param {{ speed?: number, lawful?: boolean }} [o] `speed` km/h, most; `lawful` (default true): limits and lamps
   * @returns {Promise<boolean>} true on arrival, false when another order comes or the driver is gone
   */
  driveTo(to, o = {}) { return this._begin('drive', to, { lawful: true, ...o }); }

  /** Stay behind a vehicle, or anything with `{ x, z }`. @param {{ gap?: number, speed?: number }} [o] metres, km/h */
  follow(vehicle, o = {}) { return this._begin('follow', vehicle, { gap: 12, lawful: false, ...o }); }

  /** Get away. @param {{ x: number, z: number }} [from] from whom; default: from where he is @param {{ speed?: number }} [o] */
  flee(from = null, o = {}) { return this._begin('flee', from, { lawful: false, ...o }); }

  /** Drive into a vehicle. @param {{ speed?: number }} [o] */
  ram(vehicle, o = {}) { return this._begin('ram', vehicle, { lawful: false, ...o }); }

  /** Stop and stand. */
  stop() { this._begin('idle', null, {}); }

  /** Give the vehicle up: it stays where it is, without a driver, and traffic removes it later. */
  release() {
    if (this.released) return;
    this._finish(false);
    this.released = true;
    this.vehicle.distant = 0;
    this.sys.release(this);
  }

  _begin(order, target, options) {
    if (order === 'drive' && !target?.edges) place('driveTo', target);
    if (order === 'follow' || order === 'ram' || (order === 'flee' && target)) place(order, target);
    if (options.speed !== undefined && !(options.speed > 0)) throw new RangeError(`Driver.${order}: speed ${options.speed}`);
    if (options.gap !== undefined && !(options.gap >= 0)) throw new RangeError(`Driver.${order}: gap ${options.gap}`);
    this._finish(false);
    if (this.released || !this.vehicle.alive) return Promise.resolve(false);
    this.order = order;
    this.target = target;
    this.options = options;
    this.arrived = false;
    this.way = null; this.retreat = null;
    this.since = Infinity;
    return new Promise((resolve) => { this._done = resolve; });
  }

  _finish(ok) {
    const done = this._done;
    this._done = null;
    if (done) done(ok);
  }

  _where(target, out) {
    if (target?.body) return target.body.translation(out);
    out.x = target?.x ?? 0; out.z = target?.z ?? 0; out.y = target?.y ?? NaN;
    return out;
  }

  _plan(b) {
    const { world, rng } = this.sys.ctx;
    const from = { x: b.x, z: b.z, heading: b.heading, y: b.y };
    let to = this.target;
    if (this.order === 'flee') {
      const t = this.target ? this._where(this.target, P) : { x: b.x - Math.sin(b.heading) * 20, z: b.z + Math.cos(b.heading) * 20 };
      const away = Math.atan2(b.x - t.x, t.z - b.z) + (rng.value('traffic', 'flee', this.vehicle.id, this.sys.sim.tick) - 0.5) * 1.6;
      const { xMin, xMax, zMin, zMax } = world.bounds;
      const near = world.roads.nearestEdge(clamp(b.x + Math.sin(away) * 700, xMin + 60, xMax - 60), clamp(b.z - Math.cos(away) * 700, zMin + 60, zMax - 60), { connected: true });
      if (!near) return false;
      to = { x: near.x, z: near.z };
    } else if (!to.edges) { const t = this._where(to, P); to = { x: t.x, z: t.z, ...(Number.isFinite(t.y) ? { y: t.y } : {}) }; }
    let limit = this.options.speed ? this.options.speed / 3.6 : Infinity;
    if (!this.options.speed && !this.options.lawful) limit = 42;
    let way = null;
    const top = this.options.lawful ? limit : Infinity;
    try { way = routeTrack(world, from, to, top) ?? routeTrack(world, { x: b.x, z: b.z, y: b.y }, to, top); } catch { return false; }
    if (!way) return false;
    this.way = way;
    this.aside = -Infinity;                              // X starts anew
    this.fresh = true;
    this._turn = -1;                                     // look at once
    this.fast = limit;
    const { a } = this;
    a.segs = [{ seg: { track: way.track, len: way.track.len }, x0: 0 }];
    a.front = 0;
    way.track.project(b.x, b.z, 0, 40, D);
    a.X = Math.max(0, D[0]) + a.over + a.wb / 2;
    a.lat = a.latTo = clamp(D[1], -4, 4);
    return true;
  }

  /** Once a tick, before the vehicles. */
  tick(h) {
    const { vehicle, a, sys } = this;
    if (!vehicle.alive || this.released) { this._finish(false); return; }
    const { sim, vehicles } = sys;
    const rails = vehicle.mode === 'rails';
    if (!rails) {
      const f = sys.focus(); const p = vehicle.body.translation(P);
      vehicle.distant = this.order === 'idle' ? 0 : Math.hypot(p.x - f.x, p.z - f.z) > DISTANT ? 2 : 1;
      measure(a, sim, h);
    } else {
      const p = vehicle.body.translation(P);
      a.body = { x: p.x, y: p.y, z: p.z, heading: this.heading ?? 0, climb: 0 };
    }
    const b = a.body;
    this.since += h; if (this.wedged > 0) this.wedged -= h;
    if (this.order === 'idle' || vehicle.state.wrecked) {
      if (vehicle.state.wrecked) this._finish(false);
      if (!rails) vehicle.setInput({ throttle: 0, brake: 0.6, steer: 0 });
      else if (a.v = 0, this._solidHere(b)) { vehicle.setSpeed(0); vehicle.setRails(false); }      // on rails he is a rock that flings away what touches him
      return;
    }
    if (this.order === 'flee' && this.target?.alive === false) this.target = null;       // nobody to run from: on from where he is
    const chase = this.order === 'follow' || this.order === 'ram';
    let far = Infinity;
    const t = POSE;
    if (chase) {
      if (!this.target || this.target.alive === false) { this._finish(false); this.order = 'idle'; return; }
      const q = this._where(this.target, P);
      t.x = q.x; t.z = q.z;
      far = Math.hypot(t.x - b.x, t.z - b.z);
    }
    if (!this.way || (chase && this.since > REPLAN && far > SIGHT)) {
      if (this.since > 0.7) { this.since = 0; if (!this._plan(b) && !this.way && !chase) { this._finish(false); this.order = 'idle'; return; } }
    }
    if (rails) { this._rails(h); return; }
    if (this.retreat) {
      if (this.retreat.tick(h, b, this._behind())) return;
      if (this.retreat.wedged) this.wedged = WEDGED;
      if (this.retreat.failed) { const { pts } = this.retreat; this.tried.push(pts[pts.length - 2], pts[pts.length - 1]); if (this.tried.length > 12) this.tried.length = 0; } else this.tried.length = 0;
      this.retreat = null; this.way = null; this.since = Infinity; this.nose = -4;
      return;
    }
    if (this._backOut(h)) return;
    if (chase && far < SIGHT) { this._straight(t, far); return; }
    if (!this.way) { vehicle.setInput({ throttle: 0, brake: 0.4 }); return; }
    if (a.away > 1.2 && this.since > 1) { a.away = 0; this.since = 0; this._plan(b); }
    this._along(h);
    drive(a, sim, sys.lamps());
    if (!vehicles.solidAt(b.x + Math.sin(b.heading) * (6 + a.v * 0.4), b.z - Math.cos(b.heading) * (6 + a.v * 0.4))) { vehicle.setRails(true); this.heading = b.heading; }
  }

  /** Speed and place on the road for the way ahead: looked at in every third tick. */
  _along(h) {
    const { a } = this;
    if (++this._turn % LOOK === 0) this._ahead(LOOK * h);
    if (this.order === 'idle') return;
    a.lat += clamp(a.latTo - a.lat, -2.6 * h, 2.6 * h) * Math.min(1, a.v / 4);
    if (a.horn > 0) a.horn -= h;
  }

  _ahead(h) {
    const { a, way, options, sys } = this;
    const { track } = way;
    const left = track.len - a.X;
    const hot = !options.lawful;
    let v = track.speedAt(a.X - a.over + a.v * 0.3) * (hot ? 1.45 : 1);
    v = Math.min(v, this.fast);
    let acc = clamp((v - a.v) / 0.6, -6, hot ? 5 : 2);
    const stop = (d) => { const g = d - 0.5; acc = Math.min(acc, g <= 0.1 ? -5 : (a.v * a.v) / (2 * g) > 1.6 ? (-a.v * a.v) / (2 * g) : clamp(Math.sqrt(2 * g) - a.v, -2, 2)); };
    if (this.order === 'drive') {
      stop(left);
      if (left < 2.5 && a.v < 0.4) { this.arrived = true; this.order = 'idle'; this._finish(true); return; }
    } else if (left < 25) this.way = null;
    if (options.lawful) {
      const { signal } = sys.ctx.world.roads.edges;
      for (const m of way.marks) {
        const d = m.X - 5 - a.X;
        if (d < 0 || d > 45 || signal[m.de] < 0) continue;
        if (sys.signals.state(signal[m.de] >> 2, signal[m.de] & 3) !== 'green' && (a.v * a.v) / 6 < d) stop(d);
      }
    }
    // ---- who is in the way: past him if there is space, behind him if not
    const boxes = sys.boxes(a.body.x, a.body.z, 45, this.vehicle, AHEAD);
    const reach = Math.min(40, 8 + a.v * 1.6);
    let blocker = null;
    const free = (lat) => {
      for (let d = 1; d < reach; d += 2) {
        sys.sim.point(a, a.X + d, D, a.lat + (lat - a.lat) * Math.min(1, d / 9));
        ME.x = D[0]; ME.z = D[1]; ME.s = D[2]; ME.c = -D[3]; ME.hl = 1.2; ME.hw = a.hw + 0.2;
        for (const o of boxes) {
          const when = Math.min(d / Math.max(a.v, 2), 1.5);
          HIM.x = o.x + o.vx * when; HIM.z = o.z + o.vz * when; HIM.s = Math.sin(o.heading); HIM.c = Math.cos(o.heading); HIM.hl = o.hl; HIM.hw = o.hw;
          if (boxesOverlap(ME, HIM)) { blocker = o; return d; }
        }
      }
      return Infinity;
    };
    if (boxes.length) {
      const here = free(0);
      this._meet(here, blocker, h);
      if (here === Infinity) { if (hot || a.X > this.aside) a.latTo = 0; } else if (!hot) {
        // Parked, broken down, left standing: round it, slowly, on the side that needs the least room. Who drives is followed.
        // So is somebody who has come the other way and waits for him to make space.
        const facing = blocker.agent && blocker.agent.still > FACE && Math.cos(blocker.heading - a.body.heading) < -0.5;
        const still = (!blocker.agent || facing) && !blocker.person && Math.hypot(blocker.vx, blocker.vz) < 0.5;
        const side = still ? ASIDE.find((l) => free(l) === Infinity) : undefined;
        if (side !== undefined) {
          a.latTo = side; this.aside = a.X + a.L + 4;
          acc = Math.min(acc, clamp((4.5 - a.v) / 0.6, -4, 2));
        } else {
          stop(here - 1.5);
          if (still && here < 7 && a.v < 0.3) this.shut += h; else if (a.v > 1) this.shut = 0;
          if (this.shut > 4 && !this._meeting) { if (this._behind() > ROOM) { this.shut = -6; this.backing = 4; this.turn = 0.001; } else this.shut = 3; }      // too close to turn out; those behind him have to make the space
        }
      } else {
        let best = here; let lat = 0;
        for (const l of [-1.3, 1.3, -2.6, -3.6, 2.4]) { const d = free(l); if (d > best + 3) { best = d; lat = l; if (d === Infinity) break; } }
        a.latTo = lat;
        if (best < Infinity) acc = Math.min(acc, clamp((Math.sqrt(8 * Math.max(0, best - 2)) - a.v) / 0.4, -8, 5));
        if (here < 14) a.horn = 0.3;
      }
    } else a.latTo = 0;
    a.a = acc;
  }

  /** Another driver under orders stands before his nose and neither gets past: after two seconds one of them makes room. */
  _meet(here, o, h) {
    const { a, sys } = this; const b = a.body;
    const other = here < 9 && o?.vehicle && a.v < 0.5 && Math.hypot(o.vx, o.vz) < 0.5 && Math.cos(o.heading - b.heading) < -0.5 ? sys.driverOf(o.vehicle) : null;
    if (!other?.a.body || other.order === 'idle') { this.nose = Math.min(this.nose + h, 0); this.lost = false; return; }
    this.nose += h;
    if (other.retreat) this.lost = false;
    if (this.nose < MEET || other.retreat || this.vehicle.mode === 'rails' || other.vehicle.mode === 'rails') return;
    this.nose = MEET - 1;                                 // asked again after a second
    const { world } = sys.ctx; const all = sys.boxes(b.x, b.z, 240, null, ROUND).filter((q) => q.vehicle !== this.vehicle && q.vehicle !== o.vehicle);
    const mine = this.wedged > 0 ? null : wayBack(world, b, this.vehicle.spec, other.vehicle.spec, all, { avoid: other._edges(), tried: this.tried }); const his = other.wedged > 0 ? null : wayBack(world, other.a.body, other.vehicle.spec, this.vehicle.spec, all, { avoid: this._edges(), tried: other.tried });
    // No way back for either: they help themselves as with whatever else stands in the way, by turns: one moves, the other waits for it.
    this.lost = !mine && !his && (this.vehicle.id > other.vehicle.id) === (Math.floor(sys.sim.time / TURNS) % 2 === 0); if (!mine && !his) this.tried.length = 0;
    if (mine && givesWay({ cost: mine.cost, id: this.vehicle.id }, { cost: his ? his.cost : Infinity, id: other.vehicle.id })) this.retreat = new Retreat(this.vehicle, other.vehicle, mine.pts);
  }

  /** Nose to nose with one of whom it is settled, or will be in a moment, who makes room: the older ways out stay shut that long. */
  get _meeting() { return this.nose > 0 && !this.lost; }

  /** The edges on which he goes on from here. */
  _edges() {
    const { way, a } = this; const out = new Set();
    if (way) for (const m of way.marks) if (m.X > a.X) out.add(m.de >> 1);
    return out;
  }

  /** Straight at the target, or up behind it. */
  _straight(t, far) {
    const { a, vehicle, order, options } = this;
    const b = a.body;
    const speed = this.target.state?.speed ?? 0;
    let x = t.x; let z = t.z;
    if (order === 'ram' && this.target.forward) { const f = this.target.forward; const lead = Math.min(1.2, far / Math.max(a.v, 6)); x += f.x * speed * lead; z += f.z * speed * lead; }
    const angle = clamp(wrap(Math.atan2(x - b.x, b.z - z) - b.heading), -1, 1);
    const top = options.speed ? options.speed / 3.6 : 45;
    const v = order === 'ram' ? top : Math.max(0, Math.min(top, speed + (far - options.gap) * 0.7));
    const dv = v - a.v;
    vehicle.setInput({ throttle: dv > 0.3 ? clamp(dv * 0.4, 0.15, 1) : 0, brake: dv < -0.6 ? clamp(-dv * 0.2, 0.1, 1) : 0, steer: clamp(angle * 1.6, -0.997, 0.997) || 0.0011, handbrake: 0 });
    this.way = null;
  }

  /** Against something: back, wheel turned, and look again. */
  _backOut(h) {
    const { a, vehicle } = this;
    if (this.backing > 0) {
      const back = Math.max(0, -vehicle.state.speed);
      const slow = this._behind() < LEAVE + back * 0.15 + (back * back) / 6;
      this.backing = slow && back < 0.15 ? 0 : this.backing - (slow ? 0 : h);
      if (slow) vehicle.setInput({ throttle: 0, brake: 0.8, steer: this.turn, handbrake: 0 }); else vehicle.setInput({ throttle: back < PACE ? -0.45 : 0, brake: back > PACE + 0.4 ? 0.3 : 0, steer: this.turn, handbrake: 0 });
      if (this.backing <= 0) { this.way = null; this.since = Infinity; this.aside = -Infinity; }
      return true;
    }
    this.stuck = Math.abs(vehicle.state.speed) < 0.5 && vehicle.input.throttle > 0.2 ? this.stuck + h : Math.max(0, this.stuck - h);
    if (this._meeting) this.stuck = 0;
    if (this.stuck > 1.6 && vehicle.spec.reverse !== 0) { this.stuck = 0; if (this._behind() > ROOM) { this.backing = 2.2; this.turn = a.yaw > 0 ? -0.8 : 0.8; } }
    return false;
  }

  /** Metres of free road behind his rear bumper, less what those who come up will use of it within a second. */
  _behind() {
    const { a, sys } = this;
    const b = a.body;
    const s = Math.sin(b.heading); const c = Math.cos(b.heading);
    const tail = a.L - a.over - a.wb / 2;
    let room = Infinity;
    for (const o of sys.boxes(b.x, b.z, 16, this.vehicle, BEHIND)) {
      const dx = o.x - b.x; const dz = o.z - b.z;
      const back = c * dz - s * dx;                      // + behind him
      if (back <= 0) continue;
      const turn = o.heading - b.heading;
      const along = Math.abs(Math.cos(turn)); const across = Math.abs(Math.sin(turn));
      const aside = Math.abs(c * dx + s * dz) - a.hw - o.hw * along - o.hl * across; const gap = back - tail - o.hl * along - o.hw * across;
      if (aside > (gap < 0 ? 0.02 : 0.3)) continue;       // beside him already: he gets past by a hand
      room = Math.min(room, gap - Math.max(0, s * o.vx - c * o.vz));
    }
    // Walls, posts, trees: from both corners of the tail, as high as a bumper.
    const { physics } = sys.ctx.systems;
    if (physics) {
      RAY.dir.x = -s; RAY.dir.z = c;
      for (const side of [-0.85, 0.85]) {
        RAY.from.x = b.x - s * (tail - 0.3) + c * a.hw * side; RAY.from.y = b.y + 0.55; RAY.from.z = b.z + c * (tail - 0.3) + s * a.hw * side;
        const hit = physics.raycast(RAY.from, RAY.dir, 4, physics.GROUPS.STATIC | physics.GROUPS.TERRAIN, RAY.o);
        if (hit && Math.abs(hit.normal.y) < 0.7) room = Math.min(room, hit.distance - 0.3 + WALL);
      }
    }
    return room;
  }

  _rails(h) {
    const { a, way, vehicle, sys } = this;
    if (!way) return;
    this._along(h);
    if (this.order === 'idle') a.a = -3;
    a.v = clamp(a.v + a.a * h, 0, 60);
    a.X = Math.min(a.X + a.v * h, way.track.len);
    const p = sys.sim.pose(a, a.X, POSE);
    const y = (s) => way.ys[clamp(Math.round(s / way.track.step), 0, way.track.n)];
    const f = y(a.X - a.over); const r = y(a.X - a.over - a.wb);
    // The way may begin beside him (he left the street in a pursuit): over to it no faster than he drives, not in one step.
    const { off } = this; const b = a.body; let py = (f + r) / 2;
    if (this.fresh) { this.fresh = false; off.x = b.x - p.x; off.y = Number.isFinite(b.y) ? b.y - py : 0; off.z = b.z - p.z; }
    const l = Math.hypot(off.x, off.z);
    if (l > 0) { const k = Math.max(0, 1 - (Math.max(a.v, 4) * h) / l); off.x *= k; off.y *= k; off.z *= k; p.x += off.x; p.z += off.z; py += off.y; }
    vehicle.rail(p.x, py, p.z, p.heading, Math.atan2(f - r, a.wb), a.v, p.steer);
    this.heading = p.heading;
    if (this._solidHere(p)) vehicle.setRails(false);
  }

  /** Are the colliders there on which he and the metres before and behind him stand? */
  _solidHere({ x, z, heading }) {
    const { vehicles } = this.sys; const s = Math.sin(heading) * 8; const c = Math.cos(heading) * 8;
    return vehicles.solidAt(x, z) && vehicles.solidAt(x + s, z - c) && vehicles.solidAt(x - s, z + c);
  }
}

/** A vehicle, or something with a place: refused at the call, not in the middle of a tick. */
function place(order, t) {
  if (!t || typeof t !== 'object') throw new TypeError(`Driver.${order}: ${t} is no vehicle and no place`);
  if (t.body || t.alive === false) return;
  if (!Number.isFinite(t.x) || !Number.isFinite(t.z)) throw new RangeError(`Driver.${order}: x ${t.x}, z ${t.z}`);
}

const AHEAD = []; const BEHIND = []; const ROUND = [];   // boxes near him
const RAY = { from: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 0 }, o: { out: {} } };
const ME = {};
const HIM = {};
