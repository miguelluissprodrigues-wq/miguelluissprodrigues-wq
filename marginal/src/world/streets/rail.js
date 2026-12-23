/**
 * The railway (DATA_FORMAT 7.11): ballast bed, sleepers and rails of the track pieces, masts and overhead line at a
 * regular spacing along the whole tracks of `world.roads.rail`. Three-free.
 */
import { hang, wire } from './wires.js';
import { CODE, rgb } from './writer.js';

export const MAST_GAP = 50;                         // metres between two masts
const SIDING_LENGTH = 400;                          // tracks shorter than this have no overhead line
const SLEEPER = 0.6;
const MAST_OFFSET = 2.75;                           // from the centre of the track
const CONTACT = 5.4;                                // heights above the formation
const CARRIER = 6.55;
const BED = 0.14;
const RAIL_TOP = 0.36;
const CONCRETE = rgb('#A8A296');
const RUST = rgb('#7A5644');

/** Ballast, sleepers and rails of piece i. Generator. */
export function* buildTrack(out, world, data, i, { rich }) {
  const { rail } = data;
  const v0 = rail.vertStart[i];
  const n = rail.vertStart[i + 1] - v0;
  const ballast = world.ids.surface.ballast;
  const g = world.manifest.constants.railGauge / 2 + 0.035;
  let run = rail.s0[i];
  for (let k = 0; k < n - 1; k++) {
    const v = v0 + k;
    const [x0, z0, x1, z1] = [rail.xz[2 * v], rail.xz[2 * v + 1], rail.xz[2 * v + 2], rail.xz[2 * v + 3]];
    const [y0, y1] = [rail.y[v], rail.y[v + 1]];
    const l = Math.hypot(x1 - x0, z1 - z0);
    if (l < 1e-3) continue;
    const [dx, dz] = [(x1 - x0) / l, (z1 - z0) / l];
    const at = (t, o, h) => [x0 + dx * l * t - dz * o, y0 + (y1 - y0) * t + h, z0 + dz * l * t + dx * o];
    const strip = (w, o0, h0, o1, h1, nx, ny, nz, a) => {
      const c = [at(0, o0, h0), at(1, o0, h0), at(1, o1, h1), at(0, o1, h1)];
      const j = c.map((p) => w.vertex(p[0], p[1], p[2], nx, ny, nz, a));
      w.indices.push(j[0], j[1], j[2], j[0], j[2], j[3]);
    };
    const [rx, rz] = [-dz, dx];
    strip(out.paved, 1.45, BED, -1.45, BED, 0, 1, 0, ballast);
    strip(out.paved, 2.3, -0.35, 1.45, BED, rx * 0.5, 0.87, rz * 0.5, ballast);
    strip(out.paved, -1.45, BED, -2.3, -0.35, -rx * 0.5, 0.87, -rz * 0.5, ballast);
    const w = out.solid;
    for (const side of [-1, 1]) {
      const o = side * g;
      w.look(CODE.RAIL, RUST, 0);
      strip(w, o + 0.036, RAIL_TOP, o - 0.036, RAIL_TOP, 0, 1, 0);
      strip(w, o + 0.036, BED, o + 0.036, RAIL_TOP, rx, 0, rz);
      strip(w, o - 0.036, RAIL_TOP, o - 0.036, BED, -rx, 0, -rz);
    }
    yield;
    w.look(CODE.CONCRETE, CONCRETE, 9);
    let made = 0;
    for (let q = Math.ceil(run / SLEEPER); q * SLEEPER < run + l; q++) {
      const s = q * SLEEPER - run;
      const [a, b] = [(s - 0.12) / l, (s + 0.12) / l];
      const top = BED + 0.07;
      w.quad(at(a, -1.3, top), at(b, -1.3, top), at(b, 1.3, top), at(a, 1.3, top), 0, 1, 0);
      if (rich) {
        w.quad(at(a, -1.3, BED), at(a, 1.3, BED), at(a, 1.3, top), at(a, -1.3, top), -dx, 0, -dz);
        w.quad(at(b, -1.3, BED), at(b, 1.3, BED), at(b, 1.3, top), at(b, -1.3, top), dx, 0, dz);
      }
      if (++made % 60 === 0) yield;
    }
    run += l;
    yield;
  }
}

/** Which side of track t is free of other tracks at arc length s: +1 right, −1 left. */
function freeSide(world, t, s, p) {
  const { rail } = world.roads;
  const count = [0, 0];
  const [rx, rz] = [Math.cos(p[3]), Math.sin(p[3])];
  for (let u = 0; u < rail.count; u++) {
    if (u === t) continue;
    for (let v = rail.vertStart[u]; v < rail.vertStart[u + 1] - 1; v++) {
      const [x0, z0, x1, z1] = [rail.xz[2 * v], rail.xz[2 * v + 1], rail.xz[2 * v + 2], rail.xz[2 * v + 3]];
      if (Math.min(x0, x1) > p[0] + 9 || Math.max(x0, x1) < p[0] - 9 || Math.min(z0, z1) > p[2] + 9 || Math.max(z0, z1) < p[2] - 9) continue;
      const [dx, dz] = [x1 - x0, z1 - z0];
      const f = Math.max(0, Math.min(1, ((p[0] - x0) * dx + (p[2] - z0) * dz) / (dx * dx + dz * dz || 1)));
      const [ox, oz] = [x0 + dx * f - p[0], z0 + dz * f - p[2]];
      if (Math.hypot(ox, oz) < 8) count[ox * rx + oz * rz > 0 ? 1 : 0]++;
    }
  }
  return count[1] > count[0] ? -1 : 1;
}

/**
 * All masts of the railway: `{ x, y, z, heading, track, s, side, arm }`; the arm reaches along the heading over the
 * track. Computed once for the world.
 */
export function mastsOf(world) {
  const { rail } = world.roads;
  const out = [];
  for (let t = 0; t < rail.count; t++) {
    const length = rail.length[t];
    if (length < Math.min(SIDING_LENGTH, MAST_GAP * 4)) continue;
    const n = Math.round(length / MAST_GAP);
    for (let k = 0; k <= n; k++) {
      const s = Math.min(length - 0.5, Math.max(0.5, (length * k) / n));
      const p = world.roads.railAlong(t, s, [0, 0, 0, 0]).slice();
      const side = freeSide(world, t, s, p);
      const [rx, rz] = [Math.cos(p[3]), Math.sin(p[3])];
      const x = p[0] + rx * side * MAST_OFFSET;
      const z = p[2] + rz * side * MAST_OFFSET;
      out.push({ x, y: Math.min(p[1], world.heightAt(x, z) + 0.6), z, base: p[1], heading: p[3] - (side * Math.PI) / 2, track: t, s, side });
    }
  }
  return out;
}

/** The overhead line of the span that begins at mast k of `masts`: carrier with droppers, and contact wire. */
export function buildCatenary(w, world, masts, k) {
  const a = masts[k];
  const b = masts[k + 1];
  if (!b || b.track !== a.track) return;
  const over = (s, h) => {
    const p = world.roads.railAlong(a.track, s, [0, 0, 0, 0]);
    return [p[0], p[1] + h, p[2]];
  };
  const n = 6;
  const ideal = hang([0, CARRIER, 0], [0, CARRIER, 0], 0.75, n);
  const contact = [];
  const carrier = [];
  for (let i = 0; i <= n; i++) {
    const s = a.s + ((b.s - a.s) * i) / n;
    contact.push(over(s, CONTACT));
    carrier.push(over(s, ideal[i][1]));
  }
  wire(w, contact, 0.008, 60);
  wire(w, carrier, 0.008, 60);
  for (let i = 1; i < n; i++) wire(w, [carrier[i], contact[i]], 0.003, 70);
}
