/**
 * The suburban train on the tracks of `roads.json`: where every train is follows from the time alone. Three-free.
 *
 * A run is one way over the rails: where two main tracks end side by side at a terminus it comes in on one, waits, and
 * goes back out over the crossover on to the other. Runs start every `HEADWAY` seconds between the first and the last hour.
 */
import { hyp } from './track.js';

const HEADWAY = 300;                   // s of play between two trains
const DWELL = 22;                      // s at a station
const TURN = 95;                       // s at a terminus
const TOP = 21;                        // m/s
const ACC = 0.75;                      // m/s²
const CARS = 4;
const CAR = 19.6;                      // m, with coupling
const LENGTH = CARS * CAR;
const FIRST = 5.4; const LAST = 24.9;  // hours in which runs start
const NEAR = 34;                       // m between the ends of two tracks of one terminus

export const TRAIN = { cars: CARS, car: CAR, length: LENGTH, width: 2.86, height: 3.85, bogie: 13.4 };

/** Way of a run: points every 2 m with heights. */
class Way {
  constructor() { this.x = []; this.y = []; this.z = []; this.stops = []; this.turn = -1; }

  get length() { return (this.x.length - 1) * 2; }

  at(s, out) {
    const n = this.x.length - 1;
    let i = Math.floor(s / 2);
    if (i < 0) i = 0; else if (i >= n) i = n - 1;
    const t = Math.min(1, Math.max(0, s / 2 - i));
    out[0] = this.x[i] + (this.x[i + 1] - this.x[i]) * t;
    out[1] = this.y[i] + (this.y[i + 1] - this.y[i]) * t;
    out[2] = this.z[i] + (this.z[i + 1] - this.z[i]) * t;
    return out;
  }
}

export class Trains {
  /** @param {object} world WorldData @param {() => number} clock s, growing; 120 s are a game hour */
  constructor(world, clock) {
    this.world = world;
    this.clock = clock;
    const { rail } = world.roads;
    const main = [];
    for (let t = 0; t < rail.count; t++) {
      const stations = [];
      for (let i = 0; i < rail.stations.count; i++) if (rail.stations.track[i] === t) stations.push({ s: rail.stations.s[i], name: world.roads.names[rail.stations.name[i]] });
      if (stations.length) main.push({ t, stations: stations.sort((a, b) => a.s - b.s), length: rail.length[t] });
    }
    this.runs = [];                                     // { way, legs, duration }
    const used = new Set();
    for (const a of main) {
      if (used.has(a.t)) continue;
      const end = this._end(a.t, a.length);
      const back = !this._border(end) && main.find((b) => b !== a && !used.has(b.t) && dist(end, this._end(b.t, 0)) < NEAR);
      if (!back && !this._border(this._end(a.t, 0)) && main.some((b) => b !== a && dist(this._end(a.t, 0), this._end(b.t, b.length)) < NEAR)) continue;   // the other one starts the run
      used.add(a.t);
      if (back) used.add(back.t);
      this.runs.push(this._run(a, back));
    }
    /** Level crossings: `{ edge, s, x, z, closed, runs: [[run, position]] }`. */
    this.crossings = this._crossings();
    /** Trains there are now: `{ run, s, v, stopped, station }`, refilled by `update`. */
    this.list = [];
    this._pool = [];
  }

  _end(track, s) { const p = this.world.roads.railAlong(track, s); return [p[0], p[2]]; }

  _border([x, z]) {
    const { xMin, xMax, zMin, zMax } = this.world.bounds;
    return Math.min(x - xMin, xMax - x, z - zMin, zMax - z) < 3;
  }

  _run(a, back) {
    const { roads } = this.world;
    const way = new Way();
    const put = (track, s) => { const p = roads.railAlong(track, s); way.x.push(p[0]); way.y.push(p[1]); way.z.push(p[2]); };
    for (let s = 0; s <= a.length; s += 2) put(a.t, s);
    for (const st of a.stations) way.stops.push({ s: Math.min(st.s + LENGTH / 2, way.length - 2), name: st.name, dwell: DWELL });
    if (back) {
      // In at the platform, out over the crossover: along the same rails for a while, then across.
      const last = way.stops[way.stops.length - 1];
      last.s = way.length - 2; last.dwell = TURN;
      way.turn = way.length;
      const cross = Math.min(430, a.length * 0.3, back.length * 0.3); const over = 70;
      for (let s = 2; s < back.length; s += 2) {
        const w = smooth((s - cross) / over);
        const p = roads.railAlong(back.t, s);
        const x = p[0]; const y = p[1]; const z = p[2];
        if (w < 1) {
          const q = roads.railAlong(a.t, way.turn - s);         // the very points it came in on
          way.x.push(q[0] + (x - q[0]) * w); way.y.push(q[1] + (y - q[1]) * w); way.z.push(q[2] + (z - q[2]) * w);
        } else { way.x.push(x); way.y.push(y); way.z.push(z); }
      }
      for (const st of back.stations.slice(1)) way.stops.push({ s: Math.min(way.turn + st.s + LENGTH / 2, way.length - 2), name: st.name, dwell: DWELL });
    }
    // ---- timetable: legs between stops. The front of the train is at s; it turns round where the way does.
    const legs = [];
    let t = 0; let s = 0; let v0 = TOP;                 // comes out of the world at full speed
    const go = (to, v1) => {
      const leg = { t, s, to, v0, v1, ...ride(to - s, v0, v1) };
      legs.push(leg);
      t += leg.time; s = to; v0 = v1;
    };
    for (const stop of way.stops) {
      if (stop.s <= s + 1) continue;
      go(stop.s, 0);
      legs.push({ t, s, to: s, stand: true, time: stop.dwell, name: stop.name });
      t += stop.dwell;
      if (back && stop.s >= way.turn - 3 && s < way.turn + 1) s = 2 * way.turn - stop.s + LENGTH;      // the other end is the front now
    }
    go(way.length, TOP);
    return { way, legs, duration: t };
  }

  _crossings() {
    const { roads } = this.world;
    const out = [];
    const { rail, edges } = roads;
    for (let t = 0; t < rail.count; t++) {
      for (let v = rail.vertStart[t]; v < rail.vertStart[t + 1] - 1; v++) {
        const ax = rail.xz[2 * v]; const az = rail.xz[2 * v + 1]; const bx = rail.xz[2 * v + 2]; const bz = rail.xz[2 * v + 3];
        for (const e of roads.edgesNear((ax + bx) / 2, (az + bz) / 2, hyp(bx - ax, bz - az) / 2 + 3)) {
          for (let k = edges.vertStart[e]; k < edges.vertStart[e + 1] - 1; k++) {
            const cx = edges.xz[2 * k]; const cz = edges.xz[2 * k + 1];
            const ex = edges.xz[2 * k + 2] - cx; const ez = edges.xz[2 * k + 3] - cz;
            const d = (bx - ax) * ez - (bz - az) * ex;
            if (Math.abs(d) < 1e-9) continue;
            const u = ((cx - ax) * ez - (cz - az) * ex) / d; const w = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d;
            if (u < 0 || u > 1 || w < 0 || w > 1) continue;
            const s = edges.cum[k] + (edges.cum[k + 1] - edges.cum[k]) * w;
            const y = rail.y[v] + (rail.y[v + 1] - rail.y[v]) * u;
            if (Math.abs(roads.heightAlong(e, s) - y) > 2.5) continue;           // a bridge
            const x = ax + (bx - ax) * u; const z = az + (bz - az) * u;
            const near = out.find((c) => c.edge === e && Math.abs(c.s - s) < 12);
            if (near) { near.from = Math.min(near.from, s); near.to = Math.max(near.to, s); near.s = (near.from + near.to) / 2; continue; }
            out.push({ edge: e, s, from: s, to: s, x, z, closed: false, half: 0, runs: [] });
          }
        }
      }
    }
    const p = [0, 0, 0];
    for (const c of out) {
      c.half = (c.to - c.from) / 2;
      this.runs.forEach((run, i) => {
        for (const [s0, s1] of run.way.turn < 0 ? [[0, run.way.length]] : [[0, run.way.turn], [run.way.turn, run.way.length]]) {
          let best = 12; let at = -1;
          for (let s = s0; s <= s1; s += 4) { run.way.at(s, p); const d = hyp(p[0] - c.x, p[2] - c.z); if (d < best) { best = d; at = s; } }
          if (at >= 0) c.runs.push([i, at]);
        }
      });
    }
    return out;
  }

  /** Front of a run `t` seconds after its start: `{ s, v, leg }`. */
  _where(run, t, out) {
    let leg = run.legs[0];
    for (const l of run.legs) { if (l.t > t) break; leg = l; }
    const u = t - leg.t;
    out.stopped = Boolean(leg.stand); out.station = leg.name ?? '';
    if (leg.stand) { out.s = leg.s; out.v = 0; return out; }
    const { t1, t2, top, v0, v1, time } = leg;
    if (u < t1) { out.v = v0 + Math.sign(top - v0) * ACC * u; out.s = leg.s + ((v0 + out.v) / 2) * u; } else if (u < t2) {
      out.v = top; out.s = leg.s + ((v0 + top) / 2) * t1 + top * (u - t1);
    } else {
      const left = Math.max(0, time - u);
      out.v = v1 + ACC * left; out.s = leg.to - ((v1 + out.v) / 2) * left;
    }
    return out;
  }

  /** Fill `list` and the state of the level crossings for now. */
  update() {
    const now = this.clock();
    const { list } = this;
    for (const o of list) this._pool.push(o);
    list.length = 0;
    for (let r = 0; r < this.runs.length; r++) {
      const run = this.runs[r];
      const n1 = Math.floor((now - r * HEADWAY * 0.5) / HEADWAY);
      for (let n = n1; n >= n1 - Math.ceil(run.duration / HEADWAY); n--) {
        const start = n * HEADWAY + r * HEADWAY * 0.5;
        const t = now - start;
        if (t < 0 || t > run.duration) continue;
        const hour = (((start / 120) % 24) + 24) % 24;
        if (hour < FIRST && hour > LAST - 24) continue;                          // nothing starts in the small hours
        const o = this._pool.pop() ?? { id: 0, run: null, r: 0, t: -0, s: -0, v: -0, stopped: false, station: '' };
        o.id = r * 100000 + n; o.run = run; o.r = r; o.t = t;
        list.push(this._where(run, t, o));
      }
    }
    for (const c of this.crossings) {
      c.closed = false;
      for (const o of list) {
        for (const [r, at] of c.runs) {
          if (r !== o.r) continue;
          const ahead = this._where(o.run, Math.min(o.t + 16, o.run.duration), AHEAD).s;
          const rear = o.s - LENGTH;
          if (at < ahead + 6 && at > rear - 8 && (o.run.way.turn < 0 || at < o.run.way.turn === o.s < o.run.way.turn + LENGTH)) c.closed = true;
        }
      }
    }
  }

  /**
   * Pose of one carriage: `out` = `{ x, y, z, heading, pitch, shown }`; `shown` false where the rails end.
   */
  car(o, i, out) {
    const { way } = o.run;
    const s = o.s - (i + 0.5) * CAR;
    // Just after it turned round the train still stands before the turn: mirror what lies behind it.
    const place = (u) => (way.turn >= 0 && o.s >= way.turn + LENGTH - 0.01 && u < way.turn ? 2 * way.turn - u : u);
    const f = way.at(place(s + TRAIN.bogie / 2), A); const r = way.at(place(s - TRAIN.bogie / 2), B);
    out.x = (f[0] + r[0]) / 2; out.y = (f[1] + r[1]) / 2; out.z = (f[2] + r[2]) / 2;
    const l = hyp(f[0] - r[0], f[2] - r[2]) || 1;
    out.heading = Math.atan2(f[0] - r[0], r[2] - f[2]);
    out.pitch = Math.atan2(f[1] - r[1], l);
    out.shown = s - CAR / 2 >= 0 && s + CAR / 2 <= way.length;
    return out;
  }
}

const A = [-0, -0, -0];
const B = [-0, -0, -0];
const AHEAD = { s: -0, v: -0, stopped: false, station: '' };
const dist = (p, q) => hyp(p[0] - q[0], p[1] - q[1]);
const smooth = (t) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };

/** Accelerate, roll, brake over `d` metres: `{ t1, t2, top, time }`. */
function ride(d, v0, v1) {
  let top = Math.sqrt(Math.max(0, ACC * d + (v0 * v0 + v1 * v1) / 2));
  top = Math.max(Math.min(top, TOP), v0, v1);
  const d1 = (top * top - v0 * v0) / (2 * ACC); const d2 = (top * top - v1 * v1) / (2 * ACC);
  const t1 = (top - v0) / ACC;
  const t2 = t1 + Math.max(0, d - d1 - d2) / Math.max(top, 0.1);
  return { t1, t2, top, time: t2 + (top - v1) / ACC };
}
