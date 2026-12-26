/**
 * One vehicle of the police with its crew. A scripted driver of `traffic` has it: on patrol, on the way off, and wherever it runs on rails, he
 * drives by `driveTo`. In a pursuit he idles and the wheel and the pedals of the real vehicle are worked here (`helm.js`): along a line of points
 * (the streets, or the track of the fugitive), or at a point. Nobody is faster than his vehicle, nobody is moved.
 */
import { KINDS, PLAN, POLICE, STOP } from '../../content/police.js';
import { routeTrack } from '../traffic/driver.js';
import { aimAt, hyp, keepTo, pedals } from './helm.js';
import { against } from './plan.js';
import { PLACES, Trail, avoid, holdSpeed, pitAim, swerve, touching, yieldTo } from './pursuit.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const DIRECT = 34;                       // m within which he drives at what he sees
const GRIP = 6.4;                        // m/s² he takes a bend with
const P = { x: 0, y: 0, z: 0 }; const Q = { x: 0, y: 0, z: 0, w: 1 }; const V = { x: 0, y: 0, z: 0 };
const WAY = { side: 0, slow: Infinity, at: Infinity }; const ME = {}; const AIM = { x: 0, z: 0 }; const ANY = { maxDist: 90, connected: true }; const BACK = {}; const ANYHOW = {};
const goalOf = (x, z, y) => (Number.isFinite(y) ? { x, z, y } : { x, z });

export class Unit {
  /** @param {object} sys see index.js @param {string} kind of `KINDS` @param {object} vehicle @param {object|null} driver a scripted driver of `traffic` */
  constructor(sys, kind, vehicle, driver, crew = [1, 2, 3]) {
    Object.assign(this, { sys, kind, vehicle, driver, def: KINDS[kind] });
    /** Who sits on which seat: the seeds of their figures. */
    this.crew = crew.slice(0, KINDS[kind].crew);
    this.id = ++count;
    /** 'patrol' | 'chase' | 'search' | 'stop' | 'block' | 'leave' | 'lost' | 'free' (somebody else calls `road` and `steer`) */
    this.mode = 'patrol';
    this.place = 'behind';
    this.x = 0; this.y = 0; this.z = 0; this.heading = 0; this.v = 0; this.d = Infinity;
    /** Sees him (recognised); `clear`: nothing solid between; `open`: a car could go straight there. */
    this.sees = false; this.clear = false; this.open = false;
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0, off: 0, turn: 0 };
    this.firm = true; this.beside = 0; this.jam = 0; this.back = 0; this.backSteer = 0; this.lane = null;
    this.aim = { x: 0, z: 0 }; this.why = { want: 0, side: 0, at: 0, off: 0 };
    this.to = null; this.since = 9; this.pit = 0; this.age = 0; this.how = '';
    this.still = 0; this.out = [];
    this.lamps = null; this.flip = -1; this.arrived = false; this.goal = null; this.pass = 0; this.passAt = -9;      // all there is from the start: one shape for the compiler
    /** s between two decisions; a junction at which to be before him (`Plan.cut`), s that he waits there; whether he drives against the traffic of a fast road. */
    this.dt = 1 / 60; this.cut = null; this.waited = 0; this.wrong = false; this.wrongs = 0; this.looks = this.id;
    /** At a stop: the blue lamp without the siren, one burst of the siren, the head lamps flash, he stands behind him. */
    this.beacon = false; this.burst = false; this.flash = false; this.parked = false; this.flashes = 0; this.lit = false; this.shown = false;
    vehicle.police = this;
    for (let i = 1; i < Math.min(this.def.crew, vehicle.seats.length); i++) vehicle.setOccupant(i, 'dummy');
    this.read();
  }

  /** At the wheel of something that still goes? */
  get fit() { return this.vehicle.alive && !this.vehicle.state.wrecked && !this.vehicle.state.stalled && Boolean(this.driver?.alive) && this.mode !== 'lost'; }

  /** Seats taken by those who could get out. */
  get aboard() { let n = 0; for (let i = 1; i < this.vehicle.seats.length; i++) if (this.vehicle.seats[i].occupant === 'dummy') n++; return n; }

  read() {
    const { body, state } = this.vehicle;
    if (!body) return;
    const p = body.translation(P); const q = body.rotation(Q);
    this.x = p.x; this.y = p.y; this.z = p.z; this.v = state.speed;
    this.heading = Math.atan2(-2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
  }

  set siren(on) {
    if (this.lamps === on) return;
    this.lamps = on;
    if (this.driver) this.driver.siren = on; else this.vehicle.setInput({ lights: on ? { siren: true, hazard: true, head: true } : undefined });
  }

  get siren() { return Boolean(this.lamps); }

  // ---- ways of driving ------------------------------------------------------------------------

  /**
   * By the streets. A real vehicle follows the lanes of its way as fast as the bends allow; where there is nothing solid to drive on yet,
   * and for a quiet drive by the rules, the scripted driver does it by himself. @param {number} speed km/h
   */
  road(x, z, speed, { lawful = false, y } = ANYHOW) {
    this.how = 'road';
    const { to } = this;
    const moved = to ? hyp(to.x - x, to.z - z) : Infinity;
    if (lawful || this.vehicle.mode === 'rails' || !this.firm) {
      this.lane = null;
      const running = this.driver.order === 'drive';
      if (running && (moved < 10 + this.d * 0.12 || this.since < 1.6)) return;
      if (!running && this.since < 0.7) return;
      if (!this.sys.mayPlan()) return;
      this.since = 0; this.to = { x, z };
      this.driver.driveTo(goalOf(x, z, y), { speed, lawful });
      return;
    }
    let i = this.lane ? this.lane.near(this.x, this.z, 9) : -1;
    if (((i < 0 || moved > 10 + this.d * 0.12) && this.since > (i < 0 ? 0.5 : 1.4)) && this.sys.mayPlan()) {
      this.since = 0;
      const { world } = this.sys.ctx; const from = { x: this.x, z: this.z, y: this.y }; const goal = goalOf(x, z, y);
      // The street he is on, in the direction he faces if it is near; put off the road, any street and any direction.
      const near = world.roads.nearestEdge(this.x, this.z, { maxDist: 12, heading: this.heading, headingTol: 1.7, y: this.y, connected: true });
      let way = null;
      try { way = (near && routeTrack(world, { ...from, heading: this.heading }, goal)) ?? routeTrack(world, from, goal); } catch { way = null; }
      this.to = { x, z };
      this.lane = null;
      if (way) {
        const { track } = way;
        this.lane = new Trail({ step: track.step, count: Infinity });
        for (let k = 0; k <= track.n; k++) this.lane.pts.push({ x: track.xs[k], z: track.zs[k], wheels: true });
      }
      i = this.lane ? this.lane.near(this.x, this.z, 14) : -1;
    }
    if (i < 0) {                                          // back to the road first
      const e = this.sys.ctx.world.roads.nearestEdge(this.x, this.z, ANY, BACK);
      const far = e && e.dist > 3.5;
      this._go(far ? e.x + Math.sin(this.heading) * 5 : x, far ? e.z - Math.cos(this.heading) * 5 : z, 6, null);
      return;
    }
    const left = this.lane.left(i);
    this.arrived = left < 6;
    this._line(this.lane, i, Math.min(speed / 3.6, Math.sqrt(2 * 3 * left) + 2), 5.6);
  }

  /** Along a line of points, round what stands on it. */
  _line(line, i, most, grip, him = null) {
    const { vehicle } = this; const g = grip * this.sys.grip * (vehicle.tuning.lean ? 0.62 : 1); const v = Math.max(0, this.v);
    let want = Math.min(most, line.speed(i, 14 + (v * v) / 9, g, 5 * this.sys.grip, v));
    // What is in the way, along the line and not across the bends.
    const j = Math.min(line.pts.length - 1, i + Math.max(2, Math.round((5 + v * 0.7) / line.step)));
    ME.x = this.x; ME.z = this.z; ME.v = v; ME.hw = vehicle.tuning.lean ? 0.75 : vehicle.spec.dims.width / 2; ME.pts = line.pts; ME.i = i; ME.step = line.step; ME.over = this.beside; ME.self = vehicle; ME.other = him;
    avoid(ME, line.pts[j], this.sys.things(), WAY);
    ME.pts = null;
    want = Math.min(want, WAY.slow);
    if (Math.abs(this.input.off - this.beside) > 1.4) want = Math.min(want, 9);
    const slew = 4.2 * this.dt; const over = clamp(WAY.side - this.beside, -slew, slew); const held = Math.abs(over) > 0.01 && touching(ME, this.heading, this.sys.people(), Math.sign(over)); if (!held) this.beside += over; want = Math.min(want, swerve(WAY, this.beside, held));
    keepTo(vehicle, this, line.pts, i, this.beside, want, this.input);
    if (this.input.turn > 1.1) { const q = line.pts[Math.min(line.pts.length - 1, i + Math.round(8 / line.step))]; aimAt(vehicle, this, q.x, q.z, Math.min(want, 5), this.input); }
    const { why } = this; why.want = want; why.side = WAY.side; why.at = WAY.at; why.off = this.input.off;
    this._drive();
  }

  /** Straight at a point, at a speed in m/s. */
  steer(x, z, v) {
    if (v < 0.4) { this.stop(); return; }
    aimAt(this.vehicle, this, x, z, v, this.input);
    this._drive();
  }

  /** Give the input to the vehicle, unless he is stuck: then back, with the wheel the other way. */
  _drive() {
    const { input, vehicle, dt } = this;
    if (this.driver.order !== 'idle') this.driver.stop();
    if (vehicle.state.fallen) { input.throttle = 0.4; input.brake = 0; input.steer = 0.0011; this.jam = this.back = 0; } else if (this.back > 0) {
      this.back -= dt;
      input.throttle = -0.75; input.brake = 0; input.steer = this.backSteer;
      if (this.back <= 0) { this.lane = null; this.since = 9; }
    } else {
      const held = input.throttle > 0.2 ? 1 : 0.4;          // pushing at something, or waiting behind it
      this.jam = Math.abs(this.v) < 0.6 ? this.jam + held * dt : Math.max(0, this.jam - 2 * dt);
      if (this.jam > 1.3) { this.jam = 0; this.back = 1.1 + 0.25 * (this.id % 4); this.backSteer = clamp(-Math.sign(input.steer) * 0.85 * (this.flip = -this.flip), -0.9, 0.9); }
    }
    // Whoever walks in his way comes before everything, also before a push: the last word on the pedals.
    if (this.v > 2 && input.throttle > -0.5) { ME.x = this.x; ME.z = this.z; ME.v = this.v; ME.hw = vehicle.spec.dims.width / 2; const most = yieldTo(ME, this.heading, this.sys.people(), vehicle.spec.dims.length / 2); if (this.v > most) { input.throttle = 0; input.brake = clamp((this.v - most) * 0.5 + 0.35, 0, vehicle.tuning.lean ? 0.8 : 1); } }
    vehicle.setInput(input);
  }

  /** Between two decisions: hands and feet stay where they are, whatever the idle driver of `traffic` does meanwhile. */
  hold() { if (this.driver?.order === 'idle' && this.vehicle.mode !== 'rails') this.vehicle.setInput(this.input); }

  stop() {
    this.how = 'stop'; this.to = null; this.lane = null; this.jam = this.back = 0;
    if (!this.driver) return;
    if (this.driver.order !== 'idle') this.driver.stop();
    if (this.vehicle.mode === 'rails') return;
    pedals(this.vehicle, 0, this.input); this.input.steer = 0.0011;
    this.vehicle.setInput(this.input);
  }

  /** The last word before steering: who is in the way? */
  _go(x, z, v, him) {
    ME.x = this.x; ME.z = this.z; ME.v = Math.max(0, this.v); ME.hw = this.vehicle.tuning.lean ? 0.75 : this.vehicle.spec.dims.width / 2;
    AIM.x = x; AIM.z = z; ME.pts = null; ME.over = 0; ME.self = this.vehicle; ME.other = him;
    avoid(ME, AIM, this.sys.things(), WAY);
    v = Math.min(v, WAY.slow);
    if (WAY.side) {
      const l = hyp(x - this.x, z - this.z) || 1; const fx = (x - this.x) / l; const fz = (z - this.z) / l;
      const a = clamp(WAY.at, 5, 22);
      x = this.x + fx * a - fz * WAY.side; z = this.z + fz * a + fx * WAY.side;
    }
    // A sharp turn from where he looks now needs less speed.
    const off = Math.abs(wrap(Math.atan2(x - this.x, this.z - z) - this.heading));
    if (off > 0.5) v = Math.min(v, off > 1.3 ? 5 : 9);
    const { why } = this; why.want = v; why.side = WAY.side; why.at = WAY.at; why.off = off;
    this.aim.x = x; this.aim.z = z;
    this.steer(x, z, v);
  }

  // ---- a pursuit ------------------------------------------------------------------------------

  /** @param {number} h s @param {object} him see `target` in index.js @param {object} rules row of RESPONSE */
  pursue(h, him, rules) {
    const top = this.def.speed / 3.6; const skill = rules.skill ?? 1;
    const { trail } = this.sys; this.dt = h;
    if (this.vehicle.mode === 'rails' || !this.firm) { if (this.cut && him.vehicle && !him.wrong) this._ahead(h); else this.road(him.x, him.z, this.def.speed, { y: him.y }); return; }
    if (!him.vehicle) { this._onFoot(him); return; }
    if (this.wrong || him.wrong) { this._right(him, top); return; }
    if (this.cut && !(this.open && this.d < DIRECT)) { this._ahead(h); return; }
    // Straight at him: whoever dares less keeps to the way he took as long as he is quick, and loses ground in each bend.
    if (this.open && this.d < (him.speed > 7 && this.pit <= 0 ? DIRECT * skill * skill : DIRECT)) { this._round(h, him, rules, top); return; }
    const i = trail.near(this.x, this.z, POLICE.crumbs.reach);
    if (i >= 0 && trail.pts[i].wheels) {
      this.how = 'trail';
      const left = trail.left(i);
      const most = Math.min(top, left < 14 && !this.clear ? 9 : top, him.speed + Math.sqrt(2 * (this.vehicle.tuning.lean ? 1.6 : 3.5) * skill * Math.max(0, this.d - 6)) + 1);
      this._line(trail, i, most, GRIP * skill, him.vehicle);
      return;
    }
    const p = this.sys.meet(this.d);
    this.road(p.x, p.z, this.def.speed, { y: p.y });
  }

  /** He, or this one, is on the wrong side of a fast road: nobody goes after him there. By the lanes, the way they lead, to where he can come off it. */
  _right(him, top) {
    const p = this.sys.meet(this.d); this.how = 'right';
    if (!this.wrong) { this.road(p.x, p.z, Math.min(this.def.speed, top * 3.6), { y: p.y }); return; }
    if (Math.abs(this.v) > 3) { this.stop(); return; }
    this.road(p.x, p.z, 30, { y: p.y });
  }

  /** To a junction before him, by the shorter way; there he waits with his lamps on, and comes out when he comes. */
  _ahead(h) {
    const { cut } = this; const d = hyp(cut.x - this.x, cut.z - this.z);
    if (d < 13 || this.how === 'wait') {
      this.waited += h; if (this.waited > Math.max(PLAN.stay, cut.spare + 6) || d > 24) { this.cut = null; this.how = ''; return; }
      this.stop(); this.how = 'wait'; return;
    }
    this.road(cut.x, cut.z, this.def.speed, { y: undefined }); if (this.arrived) { this.stop(); this.how = 'wait'; } else this.how = 'cut';
  }

  /**
   * Behind him at a stop: up to a few metres off his bumper, the nose out to the left, so that whoever walks to the window has something between him and the traffic.
   * @returns {boolean} whether he stands there
   */
  pullUp(h, him) {
    this.dt = h; if (this.parked) { this.stop(); return true; }
    if (!him.vehicle) { this.d < 11 ? this.stop() : this._onFoot(him); this.parked = this.d < 20 && Math.abs(this.v) < 0.6 && him.speed < 2; return this.parked; }
    const fx = Math.sin(him.heading); const fz = -Math.cos(him.heading); const along = (this.x - him.x) * fx + (this.z - him.z) * fz; const side = -(this.x - him.x) * fz + (this.z - him.z) * fx;
    const flat = him.vehicle.spec.dims.length / 2 + this.vehicle.spec.dims.length / 2 + STOP.behind;
    if (him.speed > 2.5 || !this.open || this.d > 26 || along > -flat + 3 || Math.abs(side) > 6) { this.place = 'behind'; if (him.speed < 1.5 && this.d < 12) { this.stop(); this.parked = Math.abs(this.v) < 0.4; return this.parked; } this.pursue(h, him, SOFT); return false; }
    const left = -flat - along; if (left < 0.5) { this.stop(); this.parked = Math.abs(this.v) < 0.4; return this.parked; }
    const near = left < 6; const s = near ? -STOP.angle * 2 : 0.4; const a = near ? along + 7 : -flat - 4; this.how = 'pull';
    this._go(him.x + fx * a - fz * s, him.z + fz * a + fx * s, clamp(Math.sqrt(2 * 1.8 * left), 1.4, 9), him.vehicle);
    return false;
  }

  /** The lamps of a stop: the siren only for its burst, the head lamps on and off. */
  signals(h) {
    const want = this.burst; if (this.siren !== want) this.siren = want; this.beacon = true;
    const { input } = this.vehicle; if (!this.flash && !this.lit) return; this.flashes += h; const on = this.flash && this.flashes % 0.36 < 0.2;
    if (on !== this.lit || !this.flash) { this.lit = on; input.lights = { ...(typeof input.lights === 'object' ? input.lights : null), head: on }; if (!this.flash) { this.lit = false; delete input.lights.head; } }
  }

  /** At his place round him. */
  _round(h, him, rules, top) {
    this.how = this.place;
    const fx = Math.sin(him.heading); const fz = -Math.cos(him.heading); const rx = -fz; const rz = fx;
    const along = (this.x - him.x) * fx + (this.z - him.z) * fz; const side = (this.x - him.x) * rx + (this.z - him.z) * rz;
    const { pit } = POLICE;
    let { a, s } = PLACES[this.place];
    const his = him.speed;
    const flat = him.vehicle.spec.dims.length / 2 + this.vehicle.spec.dims.length / 2;
    if (this.place === 'behind') { const shy = 1 - (rules.skill ?? 1); a = -(flat + (his > 6 ? 2.6 + his * (0.16 + 2 * shy) : 1.4 + 7 * shy)); }      // who dares less keeps further off, and leaves him room to back out
    else if (this.place === 'tail' || this.place === 'second') a -= his * 0.35;
    else if (this.place === 'front') a = flat + (his > 6 ? 5 : 1.6);
    // ---- pushing: at the corner of his car, or into the back of it
    if (this.pit > 0) this.pit -= h; else if (rules.pit && this.def.role !== 'shadow' && his > pit.from && his < pit.to && along < 1 && along > -12 && this.place !== 'front' && this.sys.mayPush(rules.pit)) this.pit = 2.6;
    if (this.pit > 0) {
      const g = pitAim(along, side);
      const gap = g.a - along;
      this.steer(him.x + fx * (g.a + (g.push ? 5 : 3)) + rx * g.s, him.z + fz * (g.a + (g.push ? 5 : 3)) + rz * g.s, Math.min(top, g.push ? his + 2.2 : his + 2 + clamp(gap, -2, 6) * 0.8));
      this.how = 'pit';
      return;
    }
    const facing = Math.cos(this.heading - him.heading);
    if (facing < 0.2 && his > 4) { this._go(him.x + fx * 6, him.z + fz * 6, 8, him.vehicle); return; }      // he comes the other way: turn after him
    const px = him.x + fx * a + rx * s; const pz = him.z + fz * a + rz * s;
    const gap = a - along;
    if (his < 2) {
      const left = hyp(px - this.x, pz - this.z);
      if (left < 1.8 || this.d < flat * 0.8 + 1.2 || (this.place === 'behind' && gap < 0.8 && Math.abs(side) < 3)) { this.stop(); return; }
      this._go(px, pz, clamp(Math.sqrt(2 * 2.5 * left), 1.5, 11), him.vehicle);
      return;
    }
    const v = his + (holdSpeed(gap, his, top) - his) * (gap > 0 ? rules.skill ?? 1 : 1);
    const lead = clamp(6 + this.v * 0.5, 7, 22);
    const x = px + fx * Math.max(0, lead - Math.max(0, gap)); const z = pz + fz * Math.max(0, lead - Math.max(0, gap));
    this._go(x, z, v, him.vehicle);
  }

  /** He is on foot: near him, stand, never at him. */
  _onFoot(him) {
    const fx = Math.sin(him.heading); const fz = -Math.cos(him.heading); const along = (this.x - him.x) * fx + (this.z - him.z) * fz;
    if (him.speed > 3 && this.open && this.d < DIRECT && this.place !== 'tail') {      // he runs: past him, and stop before him
      if (along > 7) { this.stop(); return; }
      const side = -(this.x - him.x) * fz + (this.z - him.z) * fx;
      // On his own side of him, unless a post or a wall stands there.
      if (this.age - this.passAt > 0.25 || this.age < this.passAt) {
        this.passAt = this.age; const own = side < 0 ? -1 : 1; this.pass = 0;
        for (let i = 0; i < 3 && !this.pass; i++) { const w = i === 0 ? 3.6 * own : i === 1 ? 2.3 * own : -3.6 * own; if (this.sys.room(this, him.x + fx * 15 - fz * w, him.z + fz * 15 + fx * w)) this.pass = w; }
        if (!this.pass) this.pass = 2.3 * own;
      }
      const k = this.pass;
      this._go(him.x + fx * 15 - fz * k, him.z + fz * 15 + fx * k, Math.min(17, him.speed + 5 + clamp((this.d - 12) * 0.45, 0, 6)), null);
      return;
    }
    if (this.d < 12 || (this.d < 20 && this.open && him.speed < 2)) { this.stop(); return; }
    if (this.open && this.d < DIRECT) { this._go(him.x, him.z, clamp(Math.sqrt(2 * 2.6 * (this.d - 11)), 1.5, 13), null); return; }
    this.road(him.x, him.z, 90, { y: him.y });
  }

  /** Has it come to a stand? */
  tick(h) {
    this.age += h; this.since += h;
    this.read();
    const r = 9 + Math.max(0, this.v) * 0.6;
    if (this.looks % 24 === 0) { this.wrongs = this.v > 4 && this.mode !== 'block' && against(this.sys.ctx.world, this.x, this.y, this.z, this.heading) ? this.wrongs + 1 : 0; this.wrong = this.wrongs > 1; }      // past something that stands there is not yet against the traffic
    if (this.looks++ % 3 === 0) this.firm = !this.vehicle.frozen && this.sys.solidAt(this.x + Math.sin(this.heading) * r, this.z - Math.cos(this.heading) * r);
    // Come to a stand on rails (sent ahead over ground that was not solid yet) and now it is: a real vehicle again. Rails push, nothing pushes them: whoever ran into one was flung away.
    if (this.vehicle.mode === 'rails' && this.driver?.order === 'idle' && this.solid()) this.vehicle.setRails(false);
    this.still = Math.abs(this.v) < 1 ? this.still + h : 0;
  }

  /** Solid ground under all of it? */
  solid() {
    const { sys } = this; const s = Math.sin(this.heading) * 4; const c = Math.cos(this.heading) * 4;
    return sys.solidAt(this.x, this.z) && sys.solidAt(this.x + s, this.z - c) && sys.solidAt(this.x - s, this.z + c);
  }

  /** Where somebody stands who gets out at a seat. */
  door(seat, out = {}) {
    const s = this.vehicle.seats[seat]; const w = this.vehicle.spec.dims.width / 2 + 0.55; const x = s.door === 'R' ? w : -w;
    const c = Math.cos(this.heading); const n = Math.sin(this.heading);
    out.x = this.x + c * x - n * s.z; out.z = this.z + n * x + c * s.z; out.y = this.y; out.heading = this.heading; out.side = s.door;
    return out;
  }

  /** How fast it goes over the ground, whatever the wheels say. */
  get rush() { const u = this.vehicle.body?.linvel(V); return u ? hyp(u.x, u.z) : 0; }

  /** It is no unit of ours any more. */
  drop() {
    this.mode = 'lost';
    if (this.vehicle.police === this) this.vehicle.police = null;
    if (this.driver) { const { driver } = this; this.driver = null; driver.release(); }
  }
}
let count = 0; const SOFT = { skill: 0.9 };
