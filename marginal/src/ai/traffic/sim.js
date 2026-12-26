/**
 * The drivers. Every vehicle of the traffic is an agent that moves along a chain of lanes and moves (`network.js`).
 * Three times out of sixty a second it thinks: how fast may I go, who is ahead, may I enter what comes next. Three-free and free of
 * physics: whoever owns a real vehicle writes the measured position back (`agent.X`, `agent.v`).
 *
 * How it stays free of collisions and jams:
 *  - Who follows somebody keeps a gap (`follow`), whatever the lane does.
 *  - A junction or a stretch too narrow for two is a gate. A driver passes only with a grant, and gets one
 *    only when nobody in there crosses his way, when it is his turn by the rules of the road, and when there is room to leave.
 *  - What lies between two places where a vehicle can stand without being in the way is granted at once or not
 *    at all, so nobody waits inside a junction for somebody who waits for him.
 *
 *  - Past what stands in the way drives who has tested the whole manoeuvre beforehand (`passing.js`).
 *
 * Positions `X` are metres along the agent's own way, of its front bumper.
 */
import { hash32 } from '../../core/hash.js';
import { boxesOverlap, hyp } from './track.js';
import { around, backUp, behindHim, block, blockAhead, cleared, laneFree, latAt, lineInto, profile, slideSpeed, slopeAt, unblock } from './passing.js';

export const THINK = 3;                // ticks between two decisions of a driver; twice as many for one whom the owner calls `lazy`, because he is far from the player
const TOWARDS = 35;                    // m before a stretch for one direction at a time within which somebody who drives up to it counts as in it
const HEADWAY = 1.15;                  // s
const STAND = 1.9;                     // m between standing vehicles
const LINE = 0.35;                     // m between a stopping front bumper and the line
const HARD = 7.5;                      // m/s²
const LOOK = 70;                       // m of way that is always decided
const ROOM = 0.9;                      // m of slack behind a junction
const BEYOND_RAILS = 5.5;              // m from the middle of a level crossing to where a vehicle may stand
const ROUND = 25;                       // s at a line, after which only the first of two lamps in a row counts
const PATIENCE = 7;                    // s after which the right of way counts less than who came first
const STUCK = 28;                      // s
const CROSS = 2.7;                     // m from the middle of a crossing to where a driver waits

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const O = -0;                          // zero, but no integer to the engine
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const P = [O, O, O, O];
const Q = [O, O, O, O];
const E = [O, O, O, O];                // for `_oncoming` alone
const PATIENT = 4;                     // s that a vehicle stands before others drive round it
const SIGNED = 10;                     // s, where it may be waiting for its turn at a junction
const RETRY = 0.7;                     // s between two attempts

// What the driver who thinks at the moment wants: the least acceleration anybody asks for, and why.
let ACC = 0; let WHY = '';
function limit(x, why) { if (x < ACC) { ACC = x; WHY = why; } }
/** The first gate he has no grant for. */
function shut(o) { for (const g of o.gates) if (!g.ok) return g; return undefined; }

/** Time to cover `d` metres from speed v with acceleration a up to `top`. */
function timeFor(d, v, a, top) {
  if (d <= 0) return 0;
  const u = Math.max(top, v, 0.5);
  const dv = u - v;
  const da = (u * u - v * v) / (2 * a);
  if (da >= d) return (Math.sqrt(v * v + 2 * a * d) - v) / a;
  return dv / a + (d - da) / u;
}

export class Sim {
  /**
   * @param {object} o
   * @param {import('./network.js').Network} o.net @param {import('./signals.js').Signals} o.signals
   * @param {number} [o.seed]
   * @param {(crossing: number) => number} [o.crossing] people a driver has to let pass at a crossing: those on the carriageway, and at a
   *   zebra without a signal those who wait at the kerb
   * @param {(agent: object) => boolean} [o.unseen] may this vehicle vanish now?
   */
  constructor({ net, signals, seed = 1, crossing = () => 0, unseen = () => true }) {
    this.net = net;
    this.signals = signals;
    this.seed = seed;
    this.crossing = crossing;
    this.unseen = unseen;
    this.control = net.world.ids.control;
    /** @type {object[]} */
    this.agents = [];
    /** Things on the road that are no agents: `{ x, z, heading, vx, vz, hl, hw, box? }`, refilled by the owner. */
    this.obstacles = [];
    this.time = 0;
    this.tick = 0;
    this.nextId = 1;
    this.draws = 0;
    /** Factor on a way out of a junction, for everybody: how the owner keeps the streets round the player busy. @type {(move: object) => number} */
    this.pull = () => 1;
    /** Edges nobody chooses: `traffic.reserve`. @type {(edge: number, lane: object) => boolean} */
    this.closed = () => false;
    /** Edges that drivers learned to avoid, with the time until which: something blocks them. @type {Map<number, number>} */
    this.avoid = new Map();
    /** Edges with something solid in the carriageway, found out the hard way. */
    this.walls = new Set();
    this.suspects = new Set();
    this.stats = { spawned: 0, removed: 0, stuck: 0, rerouted: 0, vanished: 0, distance: 0, seconds: 0, horns: 0 };
    this.onRemove = () => {};
  }

  _random() {
    return hash32(this.seed, 811, this.draws++) / 4294967296;
  }

  // ---- agents -----------------------------------------------------------------------------

  /**
   * Put a vehicle on a lane.
   * @param {{ type: string, dims: object, cls: string }} spec
   * @param {object} lane @param {number} s front bumper, m along the lane @param {number} v m/s
   * @returns {object|null} null when there is no room
   */
  add(spec, lane, s, v) {
    const { dims } = spec;
    const L = dims.length;
    if (lane.longs && dims.length > 5.8) return null;
    if (s < L + 0.2 || s > lane.len - 0.3) return null;
    for (const z of lane.zones) if (s > z.u0 - 1 && s - L < z.u1 + 1) return null;
    for (const { agent: o, x0 } of lane.occ) {
      const front = o.X - x0;
      const gap = front > s ? front - o.L - s : s - L - front;
      if (gap < STAND + Math.max(0, front > s ? v - o.v : o.v - v) * 1.5 + 0.4 * v) return null;
    }
    if (lane.used) {                                    // somebody may be about to turn into it
      for (const o of this.agents) for (const p of o.segs) if (p.seg === lane && o.X < p.x0 && s - L + p.x0 - o.X < 6 + o.v * 3) return null;
    }
    const big = dims.length > 7 ? 2 : dims.length > 5.8 ? 1 : 0;
    const id = this.nextId++;
    const mood = hash32(this.seed, 77, id) / 4294967296;
    const light = spec.cls === 'scooter' || spec.cls === 'moto';
    // Every field from the start, and fractions as such (O): one shape for all, or the engine makes garbage of every number.
    const agent = {
      id, spec, type: spec.type, L, hw: dims.width / 2 + 0.05, over: dims.overhangF, wb: dims.wheelbase, big: big > 1, large: big > 0, mood, slow: false, look: null, item: 0,
      accel: big > 1 ? 1.0 : big ? 1.3 : light ? 2.1 : 1.5 + 0.5 * mood, brake: big > 1 ? 1.6 : 2, tempo: 0.9 + 0.14 * mood, top: spec.topSpeed ? spec.topSpeed / 3.6 : 60,
      // where he is, and his way
      X: s + O, v: v + O, a: O, seen: s + O, spin: O, segs: [], front: 0, end: O, finish: Infinity, gates: [], stops: [], holds: [], after: [], rounds: 0, bias: null,
      // beside his line
      lat: O, latTo: O, latRate: O, latR: O, goal: O, slides: false, prof: profile(), swerve: O, ghost: null,
      // what he does and why
      still: O, wait: O, reason: '', dwell: O, panic: O, halt: O, pull: O, horn: O, quiet: O, hazard: O, sounded: false, blinkL: false, blinkR: false, brakeLamp: false, ahead: null, lead: { gap: O, v: O, agent: null },
      letUntil: O, letNext: O, letting: null, hits: 0, tried: O, gone: false, counted: false,
      // what stands in his way
      block: null, blockX: O, blockFor: O, tryAt: O, bypass: null, plan: profile(), clear: [], blocks: [], backs: 0, reverse: -Infinity, reverseEnd: O, push: O, keep: O, wedges: 0, onRails: O,
      // his body, kept by the owner
      phys: null, body: null, lazy: false, box: { x: O, y: O, z: O, s: O, c: O, hl: O, hw: O }, off: O, yaw: O, away: O, back: false, near: O,
    };
    this._push(agent, lane, 0);
    lane.occ.push({ agent, x0: 0 });
    this._extend(agent, s + LOOK);
    // No faster than what still stops where he may have to.
    for (const x of [agent.gates[0], agent.stops.find((c) => c.d > s)]) if (x) agent.v = Math.min(agent.v, Math.sqrt(3 * Math.max(0, x.d - s - 1)));
    this.agents.push(agent);
    this.stats.spawned++;
    return agent;
  }

  remove(agent) {
    if (agent.gone) return;
    agent.gone = true;
    unblock(agent);
    for (const p of agent.segs) this._leave(p.seg, agent);
    if (agent.ghost) { this._leave(agent.ghost.seg, agent, agent.ghost.x0); agent.ghost = null; }      // the lane he was leaving: nobody waits behind him there for ever
    for (const p of agent.segs) this._used(p.seg, -1);
    for (const h of agent.holds) drop(h.gate.kind === 'move' ? h.gate.seg.cluster.holders : h.gate.zone.holders, h);
    for (const g of agent.gates) this._unqueue(g);
    agent.holds.length = agent.segs.length = agent.gates.length = 0;
    drop(this.agents, agent);
    this.stats.removed++;
    this.onRemove(agent);
  }

  _used(seg, d) {
    const lane = seg.kind === 'lane' ? seg : seg.to;
    lane.used += d;
  }

  /** `x0`: only the entry of that passage, for a way that comes round to the same lane again. */
  _leave(seg, agent, x0) {
    const i = seg.occ.findIndex((o) => o.agent === agent && (x0 === undefined || o.x0 === x0));
    if (i >= 0) seg.occ.splice(i, 1);
  }

  _unqueue(g) {
    if (!g.queued) return;
    g.queued = false;
    drop(g.kind === 'move' ? g.seg.cluster.waiting : g.zone.waiting, g);
  }

  // ---- the way ahead ----------------------------------------------------------------------

  /** Add a lane or move to the end of the way, with its gates and stops. */
  _push(agent, seg, x0) {
    agent.segs.push({ seg, x0 });
    this._used(seg, 1);
    agent.end = x0 + seg.len;
    if (seg.kind === 'move') {
      this.net.open(seg.cluster);
      agent.rounds = seg.ring && !seg.out ? agent.rounds + 1 : 0;
      agent.gates.push({ kind: 'move', d: x0 + seg.hold, x0, end: x0 + seg.len + seg.extra, seg, zone: null, dir: 0, ok: false, queued: false, came: -1, stopped: false, deny: '', agent });
      for (const c of seg.stops) agent.stops.push({ d: x0 + c.at - CROSS, at: x0 + c.at, c, inside: true });
      return;
    }
    if (agent.large && seg.longs) agent.gates.push({ kind: 'zone', d: x0, x0, end: x0 + seg.len, seg, zone: seg.longs, dir: seg.de & 1, ok: false, queued: false, came: -1, stopped: false, deny: '', agent });
    for (const z of seg.zones) agent.gates.push({ kind: 'zone', d: x0 + Math.max(z.u0 - 0.6, 0), x0: x0 + z.u0, end: x0 + z.u1, seg, zone: z.zone, dir: z.dir, ok: false, queued: false, came: -1, stopped: false, deny: '', agent });
    for (const c of seg.stops) agent.stops.push({ d: x0 + c.at - (c.rail ? 5 : CROSS), at: x0 + c.at, c, inside: false });
    if (agent.big) for (const at of seg.bus) agent.stops.push({ d: x0 + at + agent.L * 0.45, at: x0 + at, c: null, inside: false });
  }

  /** Decide the way up to `to`. */
  _extend(agent, to) {
    while (agent.end < to && agent.finish === Infinity) {
      const { seg } = agent.segs[agent.segs.length - 1];
      if (seg.kind === 'move') { this._push(agent, seg.to, agent.end); continue; }
      const move = this._choose(agent, seg);
      if (!move) { agent.finish = agent.end; break; }
      this._push(agent, move, agent.end);
    }
  }

  _choose(agent, lane, not = null) {
    const moves = this.net.movesOf(lane);
    let sum = 0;
    let best = null;
    for (let pass = 0; pass < 2 && !best; pass++) {
      sum = 0;
      for (const m of moves) sum += m === not ? 0 : this._weight(agent, m, pass);
      if (sum <= 0) continue;
      let r = this._random() * sum;
      for (const m of moves) {
        if (m === not) continue;
        r -= this._weight(agent, m, pass);
        if (r <= 0) { best = m; break; }
      }
    }
    return best;
  }

  _weight(agent, m, pass) {
    const { net } = this;
    if (this.closed(m.to.edge, m.to)) return pass ? 1e-4 : 0;
    if (!m.to.end && !net.movesOf(m.to).length) return pass ? 1e-5 : 0;        // no way on from there
    let w = (net.weight[m.to.cls] + 0.012) * (m.through ? 2.2 : 1);
    if (this.avoid.size && this.avoid.get(m.to.edge) > this.time) w *= 0.002;
    if (m.share > 1 && m.to.k === m.share - 1) w *= 2;                        // keep right
    if (agent.large && !net.fits(m.to, agent.spec.dims)) w *= pass ? 0.0005 : 0;
    if (m.to.narrow) w *= 0.15;
    else if (m.to.zones.length) w *= 0.6;
    if (agent.big) {
      const tight = !(net.roads.edges.flags[m.to.edge] & net.flags.oneway) && net.roads.laneWidth(m.to.edge) < 2.9;    // two buses do not meet there
      if (m.minRadius < 4.8 || tight || m.to.zones.length || net.weight[m.to.cls] < 0.5) w *= pass ? 0.001 : 0;
      else {
        this.net.open(m.cluster);
        if (m.minRadius < 7.5 || m.sweeps) w *= pass ? 0.05 : m.sweeps ? 0 : 0.2;
      }
      if (Math.min(m.to.track.minRadius, m.from.track.minRadius) < 30) w *= 0.03;
      if (m.to.bus.length) w *= 3;
    } else if (agent.large ? m.minRadius < 6 : m.minRadius < 4.2) w *= 0.05;
    if (m.back || Math.abs(m.turn) > 2.2) w *= 0.02;
    if (m.to.used) for (const p of agent.segs) if (p.seg === m.to) w *= 1e-3;   // back to where he comes from: his own followers stand there
    if (m.ring && !m.out && agent.rounds > 2) w *= 0.1 ** (agent.rounds - 2);   // once round is enough
    if (agent.slow && net.rank[m.to.cls] < 2) w *= 0.001;                      // no three-wheeler on the motorway
    return w * (agent.bias ? agent.bias(m) : this.pull(m));
  }

  /** Give up the way after the present lane and take another; where that lane leads one way only, after the next one. @returns {boolean} */
  reroute(agent) {
    if (agent.segs[agent.front].seg.kind !== 'lane' || agent.bypass) return false;
    for (let i = agent.front, n = 0; i < agent.segs.length && n < 3; i += 2, n++) {
      const { seg, x0 } = agent.segs[i];
      const next = agent.segs[i + 1]?.seg;
      for (const h of agent.holds) if (h.gate.x0 >= x0 + seg.len - 0.01) return false;
      if (this.net.movesOf(seg).length < 2) continue;
      const move = this._choose(agent, seg, next);
      if (!move) continue;
      const old = shut(agent);
      this._cut(agent, i);
      this._push(agent, move, agent.end);
      this._extend(agent, agent.X + LOOK);
      const now = shut(agent);
      if (old && now && now !== old) { now.came = old.came; now.stopped = old.stopped; }       // he has waited here all the same
      this.stats.rerouted++;
      return true;
    }
    return false;
  }

  /** Something solid stands where this piece of road should be free: avoid it, and tell the owner, who can pass it on rails. */
  wall(seg) {
    const edge = seg.kind === 'lane' ? seg.edge : seg.to.edge;
    if (!this.suspects.has(edge)) { this.suspects.add(edge); return; }          // once may be bad luck
    this.walls.add(edge);
    this.shun(edge, 900);
  }

  /** Nobody gets through this street for so many seconds: who is about to turn into it takes another way if he can. */
  shun(edge, seconds) {
    const known = this.avoid.get(edge) > this.time;
    this.avoid.set(edge, Math.max(this.avoid.get(edge) ?? 0, this.time + seconds));
    if (known) return;
    for (const a of this.agents) {
      const next = a.segs[a.front + 1]?.seg;
      if (a.segs[a.front].seg.kind === 'lane' && next?.to?.edge === edge && this.net.movesOf(next.from).length > 1) this.reroute(a);
    }
  }

  /** Forget everything after segment i. */
  _cut(agent, i) {
    const from = agent.segs[i].x0 + agent.segs[i].seg.len;
    for (const p of agent.segs.splice(i + 1)) this._used(p.seg, -1);
    agent.gates = agent.gates.filter((g) => { if (g.x0 < from - 0.01) return true; this._unqueue(g); return false; });
    agent.stops = agent.stops.filter((c) => c.at < from);
    agent.end = from;
    agent.finish = Infinity;
  }

  /**
   * Change to the neighbouring lane k of the same road, if it is free there.
   * @param {number} [waited] s for which he stands behind something and has to get out; undefined: just to be faster
   * @returns {boolean}
   */
  change(agent, k, waited) {
    const p0 = agent.segs[agent.front];
    const { seg, x0 } = p0;
    const forced = waited !== undefined;
    if (seg.kind !== 'lane' || agent.X - x0 < agent.L + 1 || agent.bypass) return false;
    if ((agent.lat || agent.latTo || agent.ghost) && !(forced && agent.v < 1)) return false;
    if (!forced && agent.ahead && agent.ahead.gap < 6 + agent.v * 0.7) return false;
    const next = this.net.lane(seg.de, k);
    if (!next || next === seg) return false;
    const s = ((agent.X - x0) / seg.len) * next.len;
    if (next.len - s < (forced ? 5 + agent.v * 2 : 25 + agent.v * 3.5)) return false;
    for (const h of agent.holds) if (h.gate.d < agent.X + 1) return false;       // still in a junction
    if (agent.holds.length && !forced) return false;
    seg.track.at(agent.X - x0, P); next.track.at(s, Q);
    const lat = (P[0] - Q[0]) * -Q[3] + (P[1] - Q[1]) * Q[2] + agent.lat;
    const prof = lineInto(this, agent, next, s, lat, forced ? agent.blockX - agent.X : agent.ahead ? agent.ahead.gap : 40, forced ? 6 : 40);
    if (!prof) return false;
    const end = s + (prof.x1 - agent.X) + 2;
    if (!laneFree(this, agent, next, s - agent.L - 1.5, end, true, s, 3, forced && waited > 5)) {
      if (forced && waited > 3) block(this, agent, next, s - agent.L - 1.5, end, false);
      return false;
    }
    unblock(agent);
    if (agent.holds.length) this._giveBack(agent, 0);
    this._cut(agent, agent.front);
    for (const p of agent.segs) { this._leave(p.seg, agent); this._used(p.seg, -1); }
    if (agent.ghost) this._leave(agent.ghost.seg, agent, agent.ghost.x0);
    agent.segs.length = 0;
    agent.gates = []; agent.stops = [];
    const start = agent.X - s;
    this._push(agent, next, start);
    agent.stops = agent.stops.filter((c) => c.d > agent.X);
    next.occ.push({ agent, x0: start });
    // stay in the way of those behind in the old lane until he is across
    seg.occ.push({ agent, x0 });
    agent.ghost = { seg, x0, until: prof.x1 + agent.L * 0.6 };
    agent.front = 0;
    agent.prof = prof;
    agent.slides = true;
    agent.latR += lat - agent.lat;
    agent.lat = lat;
    agent.latTo = agent.goal = 0;
    agent.still = 0; agent.backs = 0;
    if (lat > 0) agent.blinkL = true; else agent.blinkR = true;
    this._extend(agent, agent.X + LOOK);
    return true;
  }

  // ---- geometry ---------------------------------------------------------------------------

  /** Point of the way at X: `out` = [x, z, dx, dz]; `lat` metres to the right of it. */
  point(agent, X, out, lat = 0) {
    const { segs } = agent;
    let i = Math.min(agent.front, segs.length - 1);
    while (i > 0 && segs[i].x0 > X) i--;
    while (i < segs.length - 1 && segs[i + 1].x0 <= X) i++;
    segs[i].seg.track.at(X - segs[i].x0, out);
    if (lat) { out[0] -= out[3] * lat; out[1] += out[2] * lat; }
    return out;
  }

  /** Which piece of the way holds X. */
  segAt(agent, X) {
    const { segs } = agent;
    let i = 0;
    while (i < segs.length - 1 && segs[i + 1].x0 <= X) i++;
    return segs[i];
  }

  /**
   * Pose on rails: both axles on the way. `out` = { x, z, heading, fx, fz, rx, rz } with the two axles.
   */
  pose(agent, X, out) {
    const f = this.point(agent, X - agent.over, P, agent.lat);
    out.fx = f[0]; out.fz = f[1];
    const dirx = f[2]; const dirz = f[3];
    const r = this.point(agent, X - agent.over - agent.wb, Q, agent.latR ?? agent.lat - agent.latRate * agent.wb);
    out.rx = r[0]; out.rz = r[1];
    out.x = (f[0] + r[0]) / 2; out.z = (f[1] + r[1]) / 2;
    out.heading = Math.atan2(f[0] - r[0], r[1] - f[1]);
    out.steer = clamp(wrap(Math.atan2(dirx, -dirz) - out.heading), -0.7, 0.7);
    return out;
  }

  // ---- a tick -----------------------------------------------------------------------------

  /** One fixed step. Agents with `phys` are moved by somebody else, who has set X and v already. */
  step(h) {
    this.time += h;
    this.tick++;
    this.stats.seconds += h * this.agents.length;
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      const every = a.lazy ? 2 * THINK : THINK;
      if ((this.tick + a.id) % every === 0) this._think(a, h * every);
    }
    for (const a of this.agents) {
      if (a.reverse > -Infinity) {
        if (!a.phys) { a.v = 0; a.X -= 1.1 * h; }
        if (a.X <= a.reverse || this.time > a.reverseEnd) { a.reverse = -Infinity; a.tryAt = this.time + 0.6; }
      } else if (!a.phys) {
        a.v = Math.max(0, a.v + a.a * h);
        if (a.v < 0.02 && a.a <= 0) a.v = 0;
        a.X += a.v * h;
      }
      this.stats.distance += a.v * h;
      a.spin += (a.v * h);
      // Who goes straight on needs no more between two decisions; whoever moves sideways, or changes lanes, does.
      if ((this.tick + a.id) % (a.lazy ? 2 * THINK : THINK) === 0 || a.slides || a.bypass || a.ghost || a.latTo !== a.goal) { this._aside(a); this._advance(a); }
    }
  }

  /** How far beside his line he is now, front and rear axle. */
  _aside(a) {
    if (a.latTo !== a.goal && !a.bypass) {              // somebody wants him elsewhere: over so many metres
      const d = Math.abs(a.latTo - a.lat);
      const p = a.prof;
      p.x0 = a.X; p.x1 = a.X + Math.max(6, a.v * Math.sqrt(3 * d) * (a.swerve > 0 ? 0.6 : 1));
      p.l0 = a.lat; p.l1 = p.l2 = a.goal = a.latTo;
      p.y0 = p.y1 = Infinity;
      a.slides = true;
    }
    if (a.slides) {
      const p = a.prof;
      a.lat = latAt(p, a.X);
      a.latRate = slopeAt(p, a.X + 0.2);
      if (a.X >= (p.y1 < Infinity ? p.y1 : p.x1)) { a.slides = false; a.lat = a.goal; a.latRate = 0; }
    }
    const ds = a.X - a.seen;
    a.seen = a.X;
    if (ds > 0) a.latR += (a.lat - a.latR) * Math.min(1, ds / a.wb);
    if (a.bypass && a.X > a.bypass.to) { a.bypass = null; unblock(a); }
  }

  /** Bring the lists of who is where up to date. */
  _advance(a) {
    const { segs } = a;
    while (a.front < segs.length - 1 && segs[a.front + 1].x0 <= a.X) {
      a.front++;
      const p = segs[a.front];
      p.seg.occ.push({ agent: a, x0: p.x0 });
    }
    const rear = a.X - a.L;
    while (a.front > 0 && segs[0].x0 + segs[0].seg.len < rear - 0.2) {
      const p = segs.shift();
      this._leave(p.seg, a, p.x0);
      this._used(p.seg, -1);
      a.front--;
    }
    if (a.ghost && a.X > a.ghost.until) {
      const g = a.ghost;
      a.ghost = null;
      this._leave(g.seg, a, g.x0);
    }
    for (let i = a.holds.length - 1; i >= 0; i--) {
      const { gate } = a.holds[i];
      if (rear > gate.end + 0.3) {
        drop(gate.kind === 'move' ? gate.seg.cluster.holders : gate.zone.holders, a.holds[i]);
        a.holds.splice(i, 1);
      }
    }
    while (a.gates.length && a.gates[0].ok && a.gates[0].end < rear) a.gates.shift();
    while (a.stops.length && a.stops[0].at < rear - 1) a.stops.shift();
  }

  /** Acceleration towards an object `gap` metres ahead that moves at `vl`. */
  follow(a, gap, vl, v0, stand = STAND) {
    const { v } = a;
    const dv = v - vl;
    const want = stand + Math.max(0, v * HEADWAY + (v * dv) / (2 * Math.sqrt(a.accel * a.brake)));
    const g = Math.max(gap, 0.05);
    let acc = a.accel * (1 - (v / Math.max(v0, 0.5)) ** 4 - (want / g) ** 2);
    // Never faster than what still stops behind a leader that brakes with all it has.
    const room = Math.max(0, gap - 0.7);
    const safe = -0.6 + Math.sqrt(0.36 + vl * vl + 2 * 5.5 * room);
    if (v > safe) acc = Math.min(acc, (safe - v) / 0.12);
    return Math.max(acc, -HARD);
  }

  /** Acceleration that stops the front bumper at a line `d` metres ahead. */
  halt(a, d) {
    const { v } = a;
    const g = d - LINE;
    if (g <= 0.05) return v > 0 ? -Math.max(3, Math.min(HARD, (v * v) / 0.6)) : -1;
    const need = (v * v) / (2 * g);
    if (need > a.brake * 0.8) return -Math.min(HARD, need * 1.08);
    const creep = Math.sqrt(2 * a.brake * 0.7 * g);
    return clamp((creep - v) / 0.5, -a.brake, a.accel);
  }

  _think(a, dt) {
    const v0 = this._speed(a);
    this._extend(a, a.X + LOOK + (a.v * a.v) / 3);
    if (a.reverse > -Infinity && (behindHim(this, a) || this.agents.some((o) => o.ahead?.agent === a && o.ahead.gap < 1.3 + o.v))) a.reverse = -Infinity;      // somebody has come up
    ACC = a.v > v0 + 0.05 ? Math.max((v0 - a.v) / 0.7, -4) : a.accel * (1 - (a.v / Math.max(v0, 0.5)) ** 4);
    WHY = '';

    const lead = this._leader(a, 30 + a.v * 4);
    a.ahead = lead;
    if (lead) limit(this.follow(a, lead.gap, lead.v, v0, a.keep > this.time ? STAND + 5 : STAND), 'leader');      // `keep`: he made room
    if (a.finish < Infinity) {
      limit(this.halt(a, a.finish - a.X - 1), 'end');
      if (a.finish - a.X < 25 && a.v < 8) this._vanish(a);
      if (a.gone) return;
    }
    this._gates(a);
    for (let i = a.after.length - 1; i >= 0; i--) {
      const w = a.after[i];
      const o = w.hold.agent;
      const { gate: his } = w.hold; const { gate } = w;
      const merge = his.seg.to === gate.seg.to;         // into one lane: once side by side, behind him
      if (o.gone || !o.holds.includes(w.hold) || o.X - o.L - his.x0 > w.until || (!merge && a.X > w.at + 1.5)) { a.after.splice(i, 1); continue; }
      if (a.X <= w.at + 1.5) limit(this.halt(a, w.at - a.X), 'busy');
      else if (o.v > 0.3 || a.v > 0.3) {
        const gap = gate.x0 + gate.seg.len - a.X - (his.x0 + his.seg.len - o.X) - o.L;
        if (gap > -o.L) limit(this.follow(a, gap, o.v, v0), 'leader');
      }
    }
    this._stops(a, dt);
    const let_ = blockAhead(this, a);
    if (let_ < Infinity) limit(this.halt(a, let_), 'let');
    a.block = null;
    if (this.obstacles.length) this._obstacles(a, v0);
    if (a.halt > 0) { if (a.v < 0.5) a.halt -= dt; a.hazard = Math.max(a.hazard, 2); limit(a.v > 0.1 ? -4 : -1, 'bump'); }
    if (a.pull > 0) {
      a.pull -= dt;
      if (!a.bypass && !a.ghost) a.latTo = 0.75;
      limit(clamp((2 - a.v) / 0.8, -3, 1), 'siren');
      if (a.pull <= 0) a.latTo = 0;
    }
    if (a.panic > 0) { a.panic -= dt; if (a.panic <= 0) a.bias = null; }
    a.a = ACC;
    a.reason = WHY;
    this._pass(a, dt);
    const reason = WHY;
    a.brakeLamp = a.reverse === -Infinity && (ACC < -0.6 || (a.v < 0.1 && ACC <= 0));
    if (a.horn > 0) a.horn -= dt;
    if (a.hazard > 0) a.hazard -= dt;
    this._blink(a);
    if (a.v < 0.15) a.still += dt; else a.still = 0;
    if (a.phys && ACC > 0.3 && a.v < 0.15 && a.reverse === -Infinity) a.push += dt; else a.push = 0;
    if (a.push > 4 && this.time > a.tried) this._wedged(a);
    if (a.still > STUCK) this._stuck(a, reason);
    else if (reason === 'leader' && lead && a.v > 4 && (a.id + this.tick) % 40 < THINK) this._overtake(a, lead, v0);
  }

  /** Something stands in his way: how long has it, and is it time to drive round it? */
  _pass(a, dt) {
    const o = a.block;
    if (a.bypass && a.still > 6 && WHY === 'leader' && Math.abs(a.lat) < 0.4) {      // somebody got between: give the other lane free again
      a.bypass = null; a.slides = false; a.latTo = 0; a.goal = NaN;
      unblock(a);
    }
    if (!o || hyp(o.vx, o.vz) > 0.5) { a.blockFor = 0; if (a.blocks.length && !a.bypass) unblock(a); return; }
    let patience = o.person ? 6 : PATIENT;
    for (const g of a.gates) {                           // does it wait for a lamp, or for its turn?
      if (g.kind !== 'move' || g.d < a.blockX - 1) continue;
      if (g.d - a.blockX > 28) break;
      if (g.seg.sig >= 0) { if (this._lamp(g.seg.sig) !== 'green') { a.blockFor = 0; return; } } else if (g.seg.control !== this.control.free) patience = SIGNED;
      break;
    }
    for (const c of a.stops) if (c.c && c.at > a.blockX - 1 && c.at - a.blockX < 28 && this._shut(c.c)) { a.blockFor = 0; return; }
    a.blockFor += dt;
    const known = Math.max(a.blockFor, patience < SIGNED && o.since !== undefined ? this.time - o.since : 0);
    if (known < patience || WHY !== 'obstacle' || a.halt > 0 || a.reverse > -Infinity || this.time < a.tryAt || (a.bypass && a.still < 4)) return;
    if (a.ahead && a.ahead.gap < a.blockX - a.X && !a.ahead.agent.bypass) return;      // it is his turn first
    a.tryAt = this.time + RETRY;
    if (this._around(a, a.blockFor - patience + (a.v < 0.5 ? PATIENT : 0)) || a.blockFor < 12 || a.v > 0.5) return;
    const { seg } = a.segs[a.front];
    if (seg.kind === 'lane' && !a.blocks.length) this.shun(seg.edge, 25);        // no space, as long as this stands there
  }

  /** Is a crossing or level crossing closed to vehicles now? */
  _shut(c) {
    return c.rail ? c.rail.closed : (c.signal >= 0 && this.signals.state(c.signal, 0) !== 'green') || (c.crossing >= 0 && this.crossing(c.crossing) > 0);
  }

  /** Allowed speed here, with an eye on what follows the present piece. */
  _speed(a) {
    const { segs } = a;
    let v = segs[a.front].seg.track.speedAt(a.X - segs[a.front].x0);
    const reach = (a.v * a.v) / 3 + 4;
    for (let i = a.front + 1; i < segs.length; i++) {
      const d = segs[i].x0 - a.X;
      if (d > reach) break;
      const u = segs[i].seg.track.vmax[0];
      v = Math.min(v, Math.sqrt(u * u + 3.4 * d));
    }
    if (a.big) v = Math.min(v, segs[a.front].seg.kind === 'move' ? 5.5 : 22);
    if (a.slides && !(a.swerve > 0)) v = Math.min(v, slideSpeed(a.prof, a.X));
    return Math.min(v * (a.panic > 0 ? 1.5 : a.tempo), a.top);
  }

  /** Nearest agent ahead on the way within `reach`. */
  _leader(a, reach) {
    const { segs } = a;
    let gap = Infinity; let who = null;
    for (let i = a.front; i < segs.length; i++) {
      const { seg, x0 } = segs[i];
      if (x0 - a.X > reach) break;
      const mine = a.X - x0;
      for (const { agent: o, x0: y0 } of seg.occ) {
        if (o === a) continue;
        const front = o.X - y0;
        if (front < mine || (front === mine && o.id > a.id)) continue;
        const g = front - o.L - mine;
        if (g < gap) { gap = g; who = o; }
      }
      if (seg.kind === 'move') {                        // others from the same lane, until the ways part
        for (const m of seg.from.moves) {
          if (m === seg) continue;
          for (const { agent: o, x0: y0 } of m.occ) {
            if (o === a) continue;
            const front = o.X - y0;
            const rear = front - o.L;
            if (front < mine) continue;
            const c = this.net.conflict(seg, m, a.large || o.large ? 1 : 0);
            if (!c || rear > c[3]) continue;
            const g = rear - mine;
            if (g < gap) { gap = g; who = o; }
          }
        }
      }
      if (who) break;
    }
    if (!who) return null;
    const { lead } = a;
    lead.gap = gap; lead.v = who.v; lead.agent = who;
    return lead;
  }

  // ---- gates ------------------------------------------------------------------------------

  _gates(a) {
    for (let i = 0; i < a.gates.length; i++) {
      const g = a.gates[i];
      const d = g.d - a.X;
      if (g.ok) {
        if (a.v < 0.3 && d > 1.5 && a.still > 1.5) { this._giveBack(a, i); return; }    // stands behind somebody: others may go
        // A lamp that turned amber: whoever can still stop does.
        if (g.kind === 'move' && g.seg.sig >= 0 && !g.late && d > 0.3 && this._lamp(g.seg.sig) !== 'green' && (a.v * a.v) / (2 * 2.6) < d - LINE) this._giveBack(a, i);
        else continue;
      }
      const reach = (a.v * a.v) / (2 * a.brake * 0.72) + 7 + a.v * 0.9;
      if (d < 45 + a.v * 3 && !g.queued) {
        g.queued = true;
        (g.kind === 'move' ? g.seg.cluster.waiting : g.zone.waiting).push(g);
      }
      if (d > reach) return;
      if (g.came < 0 && (a.v < 0.6 && d < 4)) g.came = this.time;
      if (a.still > 0.6 && d < 1.6) g.stopped = true;
      if (this._ask(a, i)) continue;
      a.wait = g.came >= 0 ? this.time - g.came : 0;
      limit(this.halt(a, d > 8 && g.kind === 'move' && this._busComes(g.seg) ? d - 7.5 : d), g.deny);
      return;
    }
  }

  _lamp(sig) {
    return this.signals.state(sig >> 2, sig & 3);
  }

  _giveBack(a, i) {
    a.after = a.after.filter((w) => a.gates.indexOf(w.gate) < i);
    for (let k = a.gates.length - 1; k >= i; k--) {
      const g = a.gates[k];
      if (!g.ok) continue;
      g.ok = false;
      const at = a.holds.findIndex((h) => h.gate === g);
      if (at >= 0) { drop(g.kind === 'move' ? g.seg.cluster.holders : g.zone.holders, a.holds[at]); a.holds.splice(at, 1); }
    }
  }

  /** May the agent pass gate i? Grants it, and all that has to come with it, or says why not. */
  _ask(a, i) {
    const g = a.gates[i];
    let last = i;
    let end = g.end;
    if (g.kind === 'move' && a.ahead && a.ahead.gap < g.d - a.X) {               // the one before me has to go first
      const first = shut(a.ahead.agent);
      if (first && first.seg.from === g.seg.from) { g.deny = 'behind'; return false; }
    }
    for (;;) {
      this._extend(a, end + a.L + 25);
      const next = a.gates[last + 1];
      if (!next || next.d - end >= a.L + ROOM) break;
      last++;
      if (g.came >= 0 && this.time - g.came > 15 && next.came < 0) {             // needs that one too: gets in line there as well
        next.came = g.came;
        if (!next.queued) { next.queued = true; (next.kind === 'move' ? next.seg.cluster.waiting : next.zone.waiting).push(next); }
      }
      end = Math.max(end, next.end);
      if (last - i > 9) break;
    }
    AFTER.length = 0;
    // Two junctions with no room to stand between them and lamps that are never green together: who has waited a round goes by the first.
    const late = g.came >= 0 && this.time - g.came > ROUND;
    for (let k = i; k <= last; k++) {
      const no = this._refuse(a, a.gates[k], k === i, late);
      if (no) { g.deny = no; g.by = a.gates[k].by; return false; }
    }
    if (!this._room(a, end, a.gates[last + 1])) { g.deny = 'room'; return false; }
    for (let k = i; k <= last; k++) {
      const gate = a.gates[k];
      gate.ok = true;
      gate.late = late && k > i;
      gate.deny = '';
      this._unqueue(gate);
      const hold = { agent: a, gate };
      a.holds.push(hold);
      (gate.kind === 'move' ? gate.seg.cluster.holders : gate.zone.holders).push(hold);
    }
    for (const w of AFTER) a.after.push(w);
    return true;
  }

  /** '' or the reason why this gate stays shut. */
  _refuse(a, g, first, late = false) {
    if (g.kind === 'zone') return this._refuseZone(a, g);
    const { seg } = g;
    if (seg.sig >= 0 && (first || !late) && this._lamp(seg.sig) !== 'green') return 'signal';
    if (first && seg.control === this.control.stop && !g.stopped && !(a.panic > 0)) return 'stop';
    for (const c of seg.stops) {
      if (c.signal >= 0 && this.signals.state(c.signal, 0) !== 'green') return 'signal';
      if (this.crossing(c.crossing) > 0) return 'crossing';
    }
    const { net } = this;
    const { cluster } = seg;
    for (const h of cluster.holders) {
      const o = h.agent;
      if (o === a) continue;
      const m = h.gate.seg;
      if (o.bypass && o.bypass.wide === cluster) { g.by = o.id; return 'busy'; }   // drives round something in there
      if (m.from === seg.from) continue;                // he is ahead of me: I follow
      const c = net.conflict(seg, m, (a.large ? 1 : 0) + (o.large ? 1 : 0));
      const rear = o.X - o.L - h.gate.x0;
      if (!c || rear > c[3]) continue;
      // Gone before I get there? Then I may set off behind his back, and stop short should he not be.
      const his = o.v > 2 && o.a > -1 && o.reason !== 'obstacle' ? timeFor(c[3] - rear, o.v, o.accel * 0.6, Math.max(o.v, 4)) : Infinity;
      if (his + 0.9 > timeFor(Math.max(0, g.x0 - a.X) + c[0] - 1, a.v, a.accel, seg.track.speedAt(c[0]))) { g.by = o.id; return 'busy'; }
      AFTER.push({ gate: g, hold: h, at: g.x0 + c[0] - 1, until: c[3] });
    }
    if (a.large && seg.sweeps && (g.by = this._swept(a, seg))) return 'swept';
    // whose turn is it?
    const dist = Math.max(0, g.x0 - a.X);
    for (const w of cluster.waiting) {
      const o = w.agent;
      if (o === a || w.ok) continue;
      const m = w.seg;
      if (m.from === seg.from) continue;
      const c = net.conflict(seg, m, (a.large ? 1 : 0) + (o.large ? 1 : 0));
      if (!c || !this._yields(a, g, o, w)) continue;
      const v = Math.max(3, seg.track.speedAt((c[0] + c[1]) / 2));
      const mine = timeFor(dist + c[1] + a.L, a.v, a.accel * 0.85, v);
      const his = timeFor(Math.max(0, w.x0 - o.X) + c[2], o.v, o.accel, m.track.speedAt(c[2]) * 1.05);
      let margin = g.came >= 0 && this.time - g.came > 25 ? 0.3 : 1.1;
      if (m.to === seg.to) margin += Math.max(0, o.v - v) * 0.35;              // he comes up behind me
      const long = w.came >= 0 && this.time - w.came > 40;                       // no more slipping through before him
      if (long || his < mine + margin) { g.by = o.id; return 'yield'; }
    }
    return '';
  }

  /** Is a long vehicle turning, or has it waited for long to turn, whose tail needs the space at the line of this move? */
  _busComes(move) {
    for (const h of move.cluster.holders) if (h.agent.large && h.gate.seg.sweeps && h.gate.seg.from !== move.from) return true;
    for (const w of move.cluster.waiting) if (w.agent.large && w.seg.sweeps && w.seg.from !== move.from && w.came >= 0 && this.time - w.came > 12) return true;
    return false;
  }

  /** Whom does the tail of a long vehicle sweep over where he waits? His id, or 0. */
  _swept(a, move) {
    for (const w of move.cluster.waiting) {
      const o = w.agent;
      if (o === a || w.seg.from === move.from || w.d - o.X > 9 + o.v * 2) continue;
      const front = o.v > 0.5 ? Math.max(o.X, w.d) : o.X;                        // where he will come to stand
      this.point(o, front - o.L / 2, P, o.lat);
      BOX.x = P[0]; BOX.z = P[1]; BOX.s = P[2]; BOX.c = -P[3]; BOX.hl = o.L / 2 + 0.1; BOX.hw = o.hw + 0.12;
      if (this.net.brushes(move, BOX)) return o.id;
    }
    return 0;
  }

  /** 0 has priority … 3 stop sign. */
  _rank(move) {
    const { control: c } = this;
    if (move.sig >= 0) return 0;
    switch (move.control) {
      case c.stop: return 3;
      case c.giveWay: case c.roundabout: return 2;
      case c.yieldRight: return 1;
      default: return 0;
    }
  }

  /** Has the driver of `a` at gate g to let `o` at gate w go first? */
  _yields(a, g, o, w) {
    if (a.panic > 0) return false;
    const A = g.seg; const B = w.seg;
    if (B.sig >= 0 && this._lamp(B.sig) !== 'green') return false;
    // Whoever cannot go himself, has nothing to insist on.
    const first = shut(o);
    const { deny } = first ?? w;
    if (first !== w && !(first && (first.d > w.d || first.came === w.came))) return false;   // the last: he needs both at once
    if (deny === 'swept' && first.by === a.id) return false;                    // he waits for me to clear the line
    const mine = g.came >= 0 ? this.time - g.came : -1;
    const his = w.came >= 0 ? this.time - w.came : -1;
    if (o.halt > 0 || o.dwell > 0 || (o.v < 0.5 && (deny === 'behind' || deny === 'room' || deny === 'zone' || deny === 'crossing' || deny === 'signal' || o.reason === 'obstacle'))) return false;
    if (o.finish < w.d) return false;
    if (A.cluster.allWay) {
      if (his < 0) return false;
      if (mine < 0) return true;
      if (Math.abs(mine - his) > 0.3) return his > mine;
      return this._right(A, B, a, o);
    }
    if (mine > 30 && his < 0 && o.v > 0.5) return w.d - o.X < (o.v * o.v) / 3.5 + 6;    // somebody lets him in at last
    if (his > 30 && mine < 0) return g.d - a.X > (a.v * a.v) / 5 + 1;
    if (his > 30 && his > mine + 5) return true;
    if (mine > PATIENCE && o.v < 0.5) {
      if (Math.abs(mine - his) > 0.1) return his > mine;
      return o.id < a.id;
    }
    const ra = this._rank(A); const rb = this._rank(B);
    if (ra !== rb) return ra > rb;
    const turn = Math.abs(wrap(A.heading - B.heading));
    if (turn > 2.1) {                                   // head-on: whoever turns left waits
      const la = A.turn < -0.6 && !A.through; const lb = B.turn < -0.6 && !B.through;
      if (la !== lb) return la;
      return o.id < a.id;
    }
    if (turn < 0.5) return w.d - o.X < g.d - a.X;       // side by side into one lane
    return this._right(A, B, a, o);
  }

  _right(A, B, a, o) {
    const s = Math.sin(B.heading - A.heading);
    if (Math.abs(s) < 0.2) return o.id < a.id;
    return s < 0;
  }

  _refuseZone(a, g) {
    g.by = 0;
    for (const h of g.zone.holders) if (h.gate.dir !== g.dir) { g.by = h.agent.id; return 'zone'; }
    if (g.seg.kind === 'lane' && this._oncoming(g)) return 'zone';
    for (const w of g.zone.waiting) {
      if (w.dir === g.dir || w.ok || w.came < 0) continue;
      if ((w.deny === 'busy' || w.deny === 'zone') && w.by === a.id && w.agent.v < 0.3) continue;         // he waits for me to be gone: from a junction, or a stretch that I still hold
      if (this.time - w.came > 5 && (g.came < 0 || w.came < g.came) && shut(w.agent) === w && w.deny !== 'room') return 'zone';
    }
    return '';
  }

  /** Does somebody who is none of ours, the player above all, come through this stretch the other way, or drive up to its far end? */
  _oncoming(g) {
    const { track, len } = g.seg;
    let u0 = 0;
    for (const p of g.agent.segs) if (p.seg === g.seg) u0 = g.x0 - p.x0;
    const u1 = Math.min(len, u0 + g.end - g.x0);
    for (const o of this.obstacles) {
      if (o.agent || o.person || !o.vehicle?.driver) continue;
      const fx = Math.sin(o.heading); const fz = -Math.cos(o.heading);
      track.at(u1, E);
      const dx = E[0] - o.x; const dz = E[1] - o.z;
      const d = hyp(dx, dz);
      if (d > u1 - u0 + TOWARDS) continue;
      if (d < TOWARDS && !o.still && dx * fx + dz * fz > 0.85 * d && E[2] * fx + E[3] * fz < 0.5) return true;
      track.project(o.x, o.z, (u0 + u1) / 2, len, E);
      if (E[0] > u0 && E[0] < u1 && Math.abs(E[1]) < g.agent.hw + o.hw + 0.3 && E[2] * fx + E[3] * fz < -0.3) return true;
    }
    return false;
  }

  /** Is there space to stand behind `end` (X), given who is on his way there? */
  _room(a, end, next) {
    const { segs } = a;
    let taken = 0;
    let free = next ? next.d - end : Infinity;
    for (let i = a.front; i < segs.length; i++) {
      const { seg, x0 } = segs[i];
      if (x0 > end + a.L + 40) break;
      if (seg.kind === 'lane') for (const b of seg.blocks) if (b.taken && b.agent !== a && x0 + b.u1 > end) free = Math.min(free, Math.max(0, x0 + b.u0 - end));
      for (const { agent: o, x0: y0 } of seg.occ) {
        if (o === a) continue;
        const front = o.X - y0 + x0;
        if (front <= a.X) continue;
        const rear = front - o.L;
        if (rear < end) {
          // Before `end`, wherever: he stands behind it before me and takes his part of the space.
          if (!o.counted) { o.counted = true; COUNTED.push(o); taken += o.L + STAND; }
        } else free = Math.min(free, rear - end + (o.v > 2 ? o.v * 1.4 : 0));
      }
    }
    for (const o of COUNTED) o.counted = false;
    COUNTED.length = 0;
    return free - taken >= a.L + ROOM;
  }

  // ---- crossings, bus stops ---------------------------------------------------------------

  _stops(a, dt) {
    for (const s of a.stops) {
      const d = s.d - a.X;
      if (d > 60) break;
      if (s.c === null) {                               // a bus stop
        if (s.done || d < -1) continue;
        limit(this.halt(a, d), 'bus');
        if (a.v < 0.1 && d < 1.2) {
          a.dwell += dt;
          if (a.dwell > 7 + 5 * a.mood) { s.done = true; a.dwell = 0; }
        }
        break;
      }
      if (d < -0.8) continue;
      const { c } = s;
      // Nobody stands on the rails: only when there is room behind them.
      if (c.rail && a.ahead && a.ahead.agent.v < 5 && a.ahead.gap < s.at - a.X + BEYOND_RAILS + a.L && (a.v * a.v) / 6.4 < d + 0.6) { limit(this.halt(a, d), 'room'); continue; }
      if (!this._shut(c)) continue;
      const hard = c.rail || c.signal >= 0 ? 3.2 : 6;
      if ((a.v * a.v) / (2 * hard) > d + 0.6) continue;                          // too late to stop
      if (s.inside && c.signal >= 0) continue;                                   // was asked at the line
      limit(this.halt(a, d), c.rail ? 'rail' : c.signal >= 0 ? 'signal' : 'crossing');
    }
  }

  // ---- what is no agent -------------------------------------------------------------------

  /** Brake for the player, wrecks and whoever drives by other rules. */
  _obstacles(a, v0) {
    this.point(a, a.X, P);
    const reach = Math.min(LOOK, 12 + a.v * 1.2 + (a.v * a.v) / 4);
    let near = false;
    const beside = a.bypass || a.ghost;
    for (const o of this.obstacles) if (o.agent !== a && !(beside && cleared(a, o)) && (o.x - P[0]) ** 2 + (o.z - P[1]) ** 2 < (reach + o.hl + 14 + hyp(o.vx, o.vz) * 2) ** 2) { o.near = true; near = true; } else o.near = false;
    if (!near) return;
    for (let d = 0.3; d < reach; d += d < 14 ? 1 : 2) {
      const lat = a.slides ? latAt(a.prof, a.X + d) : a.lat;
      const p = this.point(a, a.X + d, Q, lat);
      const t = Math.min(d / Math.max(a.v, 1.5), 2.2);
      for (const o of this.obstacles) {
        if (!o.near) continue;
        const speed = hyp(o.vx, o.vz);
        for (let pass = speed > 0.8 && d > 1.5 ? 1 : 0; pass >= 0; pass--) {
          const x = p[0] - o.x - (pass ? o.vx * t : 0); const z = p[1] - o.z - (pass ? o.vz * t : 0);
          const s = Math.sin(o.heading); const c = Math.cos(o.heading);
          const along = x * s - z * c; const aside = x * c + z * s;
          const slant = Math.abs(Math.sin(o.heading - Math.atan2(p[2], -p[3])));
          if (Math.abs(along) > o.hl + a.hw * slant + 0.25 || Math.abs(aside) > o.hw + a.hw * (1 - slant * 0.4) + (o.person ? 0.5 : 0.22)) continue;
          const vl = o.vx * p[2] + o.vz * p[3];
          const gap = d - 0.5;
          a.block = o; a.blockX = a.X + d;
          const acc = this.follow(a, gap, Math.max(0, vl), v0, vl < 0.3 && !o.person ? (this.time - o.since > PATIENT ? (a.big ? 11 : a.large ? 8 : 6) : Math.min(5.5, STAND + a.v * 0.5 + 2)) : STAND);
          limit(acc, 'obstacle');
          if (vl < -2 && gap < (a.v - vl) * 2.2 && !a.big) {                    // head-on: aside, to the right
            if (!a.bypass && !a.ghost && !this._beside(a)) { a.latTo = 1.3; a.swerve = 1.6; }
            this._honk(a, 0.8);
          } else if (acc < -4.2) this._honk(a, 0.5);
          return;
        }
      }
    }
  }

  /** Does somebody drive to the right of him, where he would swerve to? */
  _beside(a) {
    const [x, z, dx, dz] = this.point(a, a.X - a.L / 2, SWERVE);
    for (const o of this.agents) {
      if (o === a) continue;
      const p = this.point(o, o.X - o.L / 2, SWERVE, o.lat);
      const along = (p[0] - x) * dx + (p[1] - z) * dz; const aside = (p[1] - z) * dx - (p[0] - x) * dz;
      const room = (a.L + o.L) / 2 + 3;
      if (aside > 0.3 && aside < 5 && along < room + a.v * 0.5 && along > -room - o.v * 0.6) return true;
    }
    return false;
  }

  _honk(a, seconds) {
    if (a.horn > 0 || a.quiet > this.time) return;
    a.horn = seconds;
    a.quiet = this.time + 3 + 5 * a.mood;
    this.stats.horns++;
  }

  // ---- lamps, overtaking, jams ------------------------------------------------------------

  _blink(a) {
    const { segs } = a;
    a.blinkL = a.blinkR = false;
    if (a.ghost) { if (a.lat > 0) a.blinkL = true; else a.blinkR = true; }
    if (a.pull > 0 || (a.dwell > 0 && a.big)) a.blinkR = true;
    if (a.bypass) { if ((a.X < a.prof.y0 - 2) === (a.bypass.side < 0)) a.blinkL = true; else a.blinkR = true; }
    if (a.swerve > 0) { a.swerve -= THINK / 60; if (a.swerve <= 0 && !a.bypass) a.latTo = 0; }
    for (let i = a.front; i < segs.length; i++) {
      const { seg, x0 } = segs[i];
      if (x0 - a.X > 32) break;
      if (seg.kind !== 'move') continue;
      if (seg.out) a.blinkR = true;                     // leaving a roundabout
      else if (seg.ring && !seg.through && seg.via.length) { if (seg.turn > 0.4 || a.X > x0 + seg.len * 0.4) a.blinkR = true; } else if (seg.ring) a.blinkR = false;
      else if (!seg.through && seg.turn > 0.45) a.blinkR = true;
      else if (!seg.through && seg.turn < -0.45) a.blinkL = true;
      break;
    }
  }

  /** Two lanes: past somebody who is much slower, and back to the right afterwards. */
  _overtake(a, lead, v0) {
    const { seg } = a.segs[a.front];
    if (seg.kind !== 'lane' || a.big || lead.v > v0 * 0.8 || lead.gap > 30) return;
    if (seg.k > 0) this.change(a, seg.k - 1) || this.change(a, seg.k + 1);
    else this.change(a, seg.k + 1);
  }

  /** At the end of the world or of the road: gone as soon as nobody looks. */
  _vanish(a) {
    if (!this.unseen(a)) return;
    this.stats.vanished++;
    this.remove(a);
  }

  /** He steps on it and nothing moves: against a wall or a kerb. Back a little and once more; after that this is no way for anybody. */
  _wedged(a) {
    a.tried = this.time + 8;
    this.stats.stuck++;
    a.wedges++;
    a.slides = false; a.goal = a.latTo;
    if (backUp(this, a, 3)) return;
    if (a.off !== undefined) this.wall(a.segs[a.front].seg);
    if (a.still > 20 && this.unseen(a)) { this.stats.vanished++; this.remove(a); }
  }

  _stuck(a, reason) {
    if (reason === 'signal' || reason === 'bus' || reason === 'rail' || reason === 'bump' || reason === 'let') { if (a.still < 150) return; }
    if (reason === 'leader') { if (a.still > 100 && this.unseen(a)) { this.stats.stuck++; this.stats.vanished++; this.remove(a); } return; }
    if (this.time < a.tried) return;
    a.tried = this.time + 9;
    this.stats.stuck++;
    if (reason === 'obstacle') this._honk(a, 0.9);      // `_pass` tries all the time
    if (this.reroute(a)) return;
    if (a.still > 55 && this.unseen(a)) { this.stats.vanished++; this.remove(a); }
  }

  /** Drive round what stands in the way: on in the next lane if there is one, else past it and back. @returns {boolean} */
  _around(a, waited) {
    const { seg, x0 } = a.segs[a.front];
    if (seg.kind === 'lane' && a.blockX < x0 + seg.len + 4 && !a.big && (this.change(a, seg.k - 1, waited) || this.change(a, seg.k + 1, waited))) return true;
    return around(this, a, waited) === '';
  }

  // ---- checks for tests and the soak ------------------------------------------------------

  /** Pairs of agents whose bodies overlap by more than `slack` metres. */
  collisions(slack = 0.1, out = []) {
    out.length = 0;
    const list = this.agents;
    for (const a of list) a.box = this._box(a, a.box);
    for (let i = 0; i < list.length; i++) {
      for (let k = i + 1; k < list.length; k++) {
        const A = list[i].box; const B = list[k].box;
        if ((A.x - B.x) ** 2 + (A.z - B.z) ** 2 > (A.hl + B.hl + 1) ** 2 || Math.abs(A.y - B.y) > 3) continue;
        if (boxesOverlap(A, B, slack)) out.push([list[i], list[k]]);
      }
    }
    return out;
  }

  _box(a, box = {}) {
    const p = a.body ?? this.pose(a, a.X, POSE);
    const s = Math.sin(p.heading); const c = Math.cos(p.heading);
    const ahead = a.wb / 2 + a.over - a.L / 2;
    box.x = p.x + s * ahead; box.z = p.z - c * ahead;
    box.s = s; box.c = c; box.hl = a.L / 2; box.hw = a.hw - 0.05;
    const { seg, x0 } = a.segs[a.front];
    box.y = this.net.height(seg, a.X - x0, p.x, p.z);
    return box;
  }
}

const SWERVE = [O, O, O, O];
const COUNTED = [];
const AFTER = [];
const POSE = { x: O, y: O, z: O, heading: O, fx: O, fz: O, rx: O, rz: O, steer: O };
const BOX = {};

function drop(list, item) {
  const i = list.indexOf(item);
  if (i >= 0) list.splice(i, 1);
}
