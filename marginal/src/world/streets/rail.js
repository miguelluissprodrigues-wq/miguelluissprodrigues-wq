/**
 * The railway (DATA_FORMAT 7.11): ballast bed, sleepers and rails of the track pieces, masts and overhead line at a
 * regular spacing along the whole tracks of `world.roads.rail`. Three-free.
 */
import { temp } from '../data/arena.js';
import { hang, wire } from './wires.js';
import { CODE, rgb } from './writer.js';

export { MAST_GAP, mastsOf } from '../data/masts.js';

const SLEEPER = 0.6;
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
    const at = (t, o, h) => temp.three(x0 + dx * l * t - dz * o, y0 + (y1 - y0) * t + h, z0 + dz * l * t + dx * o);
    temp.reset();
    const strip = (w, o0, h0, o1, h1, nx, ny, nz, a = 0) => {
      const { point } = w;
      point[3] = nx; point[4] = ny; point[5] = nz;
      point[6] = a; point[7] = 0;
      const j = w.n;
      for (let c = 0; c < 4; c++) {
        const p = at(c === 1 || c === 2 ? 1 : 0, c < 2 ? o0 : o1, c < 2 ? h0 : h1);
        point[0] = p[0]; point[1] = p[1]; point[2] = p[2];
        w.put(point);
      }
      w.indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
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
      temp.reset();
    }
    run += l;
    yield;
  }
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
