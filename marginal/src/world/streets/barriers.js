/**
 * Walls, fences, hedges and guard rails (DATA_FORMAT 7.8): continuous strips along the centre line with mitred
 * corners, draped on the ground. Three-free.
 */
import { hypot, temp } from '../data/arena.js';
import { hash32 } from '../data/hashes.js';
import { mitres } from '../data/meshbuilder.js';
import { CODE, rgb } from './writer.js';

const SINK = 0.35;                                  // metres below the ground, for banks beside the line
const STEP = 5;                                     // longest piece where lamplight is stored per vertex
const RENDERS = ['#F4F0E6', '#F1ECDF', '#F6F3EC', '#EFE6CF', '#F3EFE4', '#EAD9B4', '#F5F1E8', '#E9D2BE', '#F2EEE4', '#E4DCCB'].map((c) => rgb(c));
const STONE = rgb('#B0A58E');
const COPING = rgb('#CFC7B6');
const TILE = rgb('#B4633F');
const HEDGE = ['#46602F', '#3E5A2D', '#53692F'].map((c) => rgb(c));
const ZINC = rgb('#A7ADB0');
const FENCE = rgb('#55695A');
const RAILING = rgb('#E9E9E4');
const LEAF = ['#2F4A3C', '#3A3F42', '#ECEAE2', '#6B4A33', '#2B4E70', '#7C8185'].map((c) => rgb(c));
const TILE_WHITE = rgb('#EEF0F0');
const TILE_BLUE = rgb('#2C4F8C');
const PLOT = 22;                                    // metres of garden wall per house, about
const PILLAR = 0.34;

/** Points of a polyline refined so that it follows the ground: a flat x, z list, in `temp` (`data/arena.js`). */
export function follow(world, line, step = STEP, error = 0.04) {
  FOUND.n = 0;
  found(line[0], line[1]);
  for (let k = 2; k < line.length; k += 2) refine(world, line[k - 2], line[k - 1], line[k], line[k + 1], step, error);
  const { at, n } = FOUND;
  const out = temp.flat(n);
  for (let k = 0; k < n; k++) out[k] = at[k];
  return out;
}

const FOUND = { at: new Float64Array(256), n: 0 };
function found(x, z) {
  if (FOUND.n + 2 > FOUND.at.length) {
    const more = new Float64Array(2 * FOUND.at.length);
    more.set(FOUND.at);
    FOUND.at = more;
  }
  FOUND.at[FOUND.n++] = x;
  FOUND.at[FOUND.n++] = z;
}

function refine(world, x0, z0, x1, z1, step, error) {
  const l = hypot(x1 - x0, z1 - z0);
  if (l < 0.02) return;
  const xm = (x0 + x1) / 2;
  const zm = (z0 + z1) / 2;
  if (l > step || (l > 1.6 && Math.abs(world.heightAt(xm, zm) - (world.heightAt(x0, z0) + world.heightAt(x1, z1)) / 2) > error)) {
    refine(world, x0, z0, xm, zm, step, error);
    refine(world, xm, zm, x1, z1, step, error);
  } else found(x1, z1);
}

/**
 * What identifies a wall across the cuts at quadrant lines: a cut end when it has one (both pieces share it), else
 * its first vertex.
 */
function identity(data, line) {
  const half = (data.x1 - data.x0) / 2;
  const cut = (x, z) => Math.abs((x - data.x0) / half - Math.round((x - data.x0) / half)) * half < 0.02
    || Math.abs((z - data.z0) / half - Math.round((z - data.z0) / half)) * half < 0.02;
  const n = line.length;
  const at = !cut(line[0], line[1]) && cut(line[n - 2], line[n - 1]) ? n - 2 : 0;
  return hash32(Math.round(line[at] * 10), Math.round(line[at + 1] * 10));
}

/** Cross-sections of a strip: position, mitred right direction and ground height at every point. */
function sections(world, line) {
  const n = line.length / 2;
  const closed = n > 3 && Math.hypot(line[0] - line[2 * n - 2], line[1] - line[2 * n - 1]) < 0.02;
  const m = mitres(line, closed);
  const y = new Float64Array(n);
  const u = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    y[k] = world.heightAt(line[2 * k], line[2 * k + 1]);
    if (k) u[k] = u[k - 1] + hypot(line[2 * k] - line[2 * k - 2], line[2 * k + 1] - line[2 * k - 1]);
  }
  return { n, closed, line, m, y, u, at: (k, o, h) => temp.three(line[2 * k] + m[2 * k] * o, y[k] + h, line[2 * k + 1] + m[2 * k + 1] * o) };
}

/** Unit direction of piece k → k + 1. */
function along(s, k) {
  const { line, u } = s;
  const l = u[k + 1] - u[k];
  return temp.two((line[2 * k + 2] - line[2 * k]) / l, (line[2 * k + 3] - line[2 * k + 1]) / l);
}

/** A strip between two rails of the cross-section, offset o0 at height h0 and o1 at h1, facing `side` (+1 right, −1 left, 0 up). */
function strip(w, s, o0, h0, o1, h1, side) {
  let on = false;                                   // does the piece go on in the line of the one before it?
  let lx = 0;
  let lz = 0;
  let b = 0;
  let c = 0;
  const tall = Math.abs(h1 - h0);
  const leans = side && tall > 1e-6 && Math.abs(o1 - o0) > 1e-6;
  const slope = leans ? hypot(h1 - h0, o1 - o0) : 1;
  const { line, u } = s;
  const { point: p } = w;
  p[6] = p[7] = 0;
  for (let k = 0; k < s.n - 1; k++) {
    const l = u[k + 1] - u[k];
    const dx = (line[2 * k + 2] - line[2 * k]) / l;
    const dz = (line[2 * k + 3] - line[2 * k + 1]) / l;
    p[3] = side ? -dz * side : 0;
    p[4] = side ? 0 : 1;
    p[5] = side ? dx * side : 0;
    if (leans) {                                    // a face that leans inwards looks up a little
      p[3] = (p[3] * tall) / slope;
      p[4] = (-(o1 - o0) * side) / slope;
      p[5] = (p[5] * tall) / slope;
    }
    // Pieces in one line share their corners.
    on = k > 0 && (!side || lx * dx + lz * dz > 0.9995);
    const a = on ? b : railPoint(w, s, k, o0, h0);
    const d = on ? c : railPoint(w, s, k, o1, h1);
    b = railPoint(w, s, k + 1, o0, h0);
    c = railPoint(w, s, k + 1, o1, h1);
    lx = dx;
    lz = dz;
    // a b c d runs along the strip and up: its front is the right face, or the underside of a level strip.
    if (side > 0 || (!side && o1 < o0)) w.indices.push(a, b, c, a, c, d);
    else w.indices.push(a, c, b, a, d, c);
  }
  w.foot = null;
}

/** A vertex on a rail of the cross-section, towards the normal in hand. */
function railPoint(w, s, k, o, h) {
  const { point: p } = w;
  w.foot = s.y[k];                                  // stains count from the ground right here
  p[0] = s.line[2 * k] + s.m[2 * k] * o;
  p[1] = s.y[k] + h;
  p[2] = s.line[2 * k + 1] + s.m[2 * k + 1] * o;
  return w.put(p);
}

/** `caps` of a box from h0 to h1. */
function boxCaps(w, s, half, h0, h1) {
  if (!s.closed) caps(w, s, [[-half, h0], [half, h0], [half, h1], [-half, h1]]);
}

/** Closed end faces of an open strip whose outline is `[offset, height]` corners. */
function caps(w, s, outline) {
  if (s.closed) return;
  for (let sign = -1; sign < 2; sign += 2) {
    const k = sign < 0 ? 0 : s.n - 1;
    const [dx, dz] = along(s, sign < 0 ? 0 : s.n - 2);
    const p = temp.list(outline.length);
    for (let i = 0; i < p.length; i++) p[i] = s.at(k, outline[i][0], outline[i][1]);
    w.foot = s.y[k];
    for (let i = 3; i < p.length; i += 2) w.quad(p[0], p[i - 2], p[i - 1], p[i], dx * sign, 0, dz * sign);
  }
  w.foot = null;
}

/** Points every `gap` metres along the strip: `f(x, y, z, dx, dz)`. */
function posts(s, gap, f) {
  const total = s.u[s.n - 1];
  const n = Math.max(1, Math.round(total / gap));
  for (let i = s.closed ? 1 : 0, k = 0; i <= n; i++) {
    const d = (total * i) / n;
    while (k < s.n - 2 && s.u[k + 1] < d) k++;
    const t = (d - s.u[k]) / (s.u[k + 1] - s.u[k]);
    const [dx, dz] = along(s, k);
    f(s.line[2 * k] + (s.line[2 * k + 2] - s.line[2 * k]) * t, s.y[k] + (s.y[k + 1] - s.y[k]) * t,
      s.line[2 * k + 1] + (s.line[2 * k + 3] - s.line[2 * k + 1]) * t, dx, dz);
  }
}

/**
 * Gates in a garden wall: openings `[from, to, drive]` along it, in metres. A wall is shared out in plots of about 22 m;
 * most plots have a gate for people, those with the room one for a car beside it. Never at a corner, nor across a
 * steep place. `seed`: the identity of the wall.
 */
export function gatesOf(s, seed) {
  const total = s.u[s.n - 1];
  if (s.closed || total < 4) return [];
  const out = [];
  const plots = Math.max(1, Math.round(total / PLOT));
  const span = total / plots;
  const clear = 0.5 + PILLAR;
  const straight = (a, b) => {
    let k = 0;
    while (k < s.n - 2 && s.u[k + 1] <= a) k++;
    const [dx, dz] = along(s, k);
    for (let j = k + 1; j < s.n - 1 && s.u[j] < b; j++) {
      const [ex, ez] = along(s, j);
      if (dx * ex + dz * ez < 0.998) return false;
    }
    const height = (d) => {
      let j = 0;
      while (j < s.n - 2 && s.u[j + 1] < d) j++;
      return s.y[j] + ((s.y[j + 1] - s.y[j]) * (d - s.u[j])) / (s.u[j + 1] - s.u[j]);
    };
    return Math.abs(height(a) - height(b)) < 0.12 * (b - a);
  };
  for (let p = 0; p < plots; p++) {
    const h = hash32(seed, p, 71);
    if (h % 10 > 6) continue;
    const drive = span > 8.5;
    const wide = drive ? 3 : 1;
    const both = drive && span > 11;
    const need = wide + (both ? 1 + PILLAR : 0);
    const room = span - need - 2 * clear;
    if (room < 0) continue;
    const a = p * span + clear + (room * ((h >>> 8) & 255)) / 255;
    if (!straight(a - clear, a + need + clear)) continue;
    out.push([a, a + wide, drive]);
    if (both) out.push([a + wide + PILLAR, a + need, false]);
  }
  return out;
}

/** Points of a strip between two arc lengths, as a flat x, z list. */
function stretch(s, from, to) {
  FOUND.n = 0;
  pointOf(s, from);
  for (let k = 1; k < s.n - 1; k++) if (s.u[k] > from + 0.02 && s.u[k] < to - 0.02) found(s.line[2 * k], s.line[2 * k + 1]);
  pointOf(s, to);
  const out = temp.flat(FOUND.n);
  for (let k = 0; k < out.length; k++) out[k] = FOUND.at[k];
  return out;
}

/** The point d metres along a strip, into `FOUND`. */
function pointOf(s, d) {
  let k = 0;
  while (k < s.n - 2 && s.u[k + 1] < d) k++;
  const t = (d - s.u[k]) / (s.u[k + 1] - s.u[k]);
  found(s.line[2 * k] + (s.line[2 * k + 2] - s.line[2 * k]) * t, s.line[2 * k + 1] + (s.line[2 * k + 3] - s.line[2 * k + 1]) * t);
}

/** Pillars and closed leaves of the gates of a garden wall `h` high and `2t` thick. Closed: the collider has no gap either. */
function buildGates(out, world, s, gates, h, t, colour, id) {
  const w = out.solid;
  const seed = id & 255;
  const leaf = LEAF[(id >>> 20) % LEAF.length];
  const solidLeaf = (id >>> 5) % 5 < 2;
  const placed = [];
  const pillar = (d, tile) => {
    if (placed.some((v) => Math.abs(v - d) < 0.05)) return;
    placed.push(d);
    const ends = stretch(s, d - PILLAR / 2, d + PILLAR / 2);
    const [x, z] = ends;
    const [x1, z1] = [ends[ends.length - 2], ends[ends.length - 1]];
    const [dx, dz] = [(x1 - x) / PILLAR, (z1 - z) / PILLAR];
    const [cx, cz] = [(x + x1) / 2, (z + z1) / 2];
    const y = world.heightAt(cx, cz);
    const half = Math.max(PILLAR / 2, t + 0.04);
    w.foot = y;
    w.look(CODE.RENDER, colour, seed).box(cx, y - 0.2, cz, dx, dz, PILLAR / 2, half, h + 0.32, false);
    w.look(CODE.COPING, COPING, seed).box(cx, y + h + 0.12, cz, dx, dz, PILLAR / 2 + 0.035, half + 0.035, 0.06);
    if (tile) {                                     // number on a glazed tile, on both sides
      for (const side of [-1, 1]) {
        const plate = (r, o) => {
          const at = (a, up) => temp.three(cx + dx * a - dz * side * (half + o), y + Math.min(1.25, h - 0.12) + up, cz + dz * a + dx * side * (half + o));
          w.quad(at(-r, -r), at(r, -r), at(r, r), at(-r, r), -dz * side, 0, dx * side);
        };
        w.look(CODE.PAINT, TILE_BLUE);
        plate(0.085, 0.004);
        w.look(CODE.PAINT, TILE_WHITE);
        plate(0.066, 0.007);
      }
    }
    w.foot = null;
  };
  for (const [from, to, drive] of gates) {
    pillar(from - PILLAR / 2, !drive);
    pillar(to + PILLAR / 2, false);
    const g = sections(world, stretch(s, from, to));
    const top = Math.max(1, h - 0.06);
    const rail = (h0, h1, half) => {
      w.look(CODE.PAINT, leaf, seed);
      strip(w, g, half, h0, half, h1, 1);
      strip(w, g, -half, h0, -half, h1, -1);
      strip(w, g, -half, h1, half, h1, 0);
    };
    if (solidLeaf) rail(0.06, top, 0.022);
    else {
      panel(out.panel, g, 1, leaf, 0.08, top);
      rail(0.08, 0.13, 0.02);
      rail(top - 0.05, top, 0.02);
    }
    if (drive) {                                    // two leaves meet in the middle
      const [mx, mz] = [(g.line[0] + g.line[2 * g.n - 2]) / 2, (g.line[1] + g.line[2 * g.n - 1]) / 2];
      const [dx, dz] = along(g, 0);
      w.look(CODE.PAINT, leaf.map((c) => c * 0.72), seed).box(mx, world.heightAt(mx, mz) + 0.06, mz, dx, dz, 0.025, 0.032, top - 0.05);
    }
  }
}

/** Panel standing on the strip, seen from both sides. `code` 0 welded mesh, 1 upright bars, 2 horizontal rails. */
function panel(w, s, code, tint, h0, h1) {
  w.look(code, tint);
  for (let k = 0; k < s.n - 1; k++) {
    const [dx, dz] = along(s, k);
    const a = s.at(k, 0, h0);
    const b = s.at(k + 1, 0, h0);
    const c = s.at(k + 1, 0, h1);
    const d = s.at(k, 0, h1);
    const u = s.u[k] % 100;
    const v = u + s.u[k + 1] - s.u[k];
    const i = w.vertex(a[0], a[1], a[2], -dz, 0, dx, u, 0);
    w.vertex(b[0], b[1], b[2], -dz, 0, dx, v, 0);
    w.vertex(c[0], c[1], c[2], -dz, 0, dx, v, h1 - h0);
    w.vertex(d[0], d[1], d[2], -dz, 0, dx, u, h1 - h0);
    w.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
}

/**
 * Append barrier i of a tile.
 * @param {{ solid, panel, shadow }} out writers (`shadow` may be null)
 * @param {{ rich: boolean }} detail rich: copings, posts and profiles; else plain boxes
 */
export function buildBarrier(out, world, data, i, detail) {
  temp.reset();
  const b = data.barriers;
  const type = world.classes.barrierType[b.type[i]];
  const line = b.xz.subarray(2 * b.vertStart[i], 2 * b.vertStart[i + 1]);
  const h = b.height[i];
  const id = identity(data, line);
  const pts = detail.rich ? follow(world, line) : follow(world, line, 14, 0.12);
  if (pts.length < 4) return;
  const s = sections(world, pts);
  const w = out.solid;
  const t = type.thickness / 2;
  const seed = id & 255;
  const wall = (half, code, tint, top, r = s) => {
    w.look(code, tint, seed);
    strip(w, r, half, -SINK, half, top, 1);
    strip(w, r, -half, -SINK, -half, top, -1);
    boxCaps(w, r, half, -SINK, top);
  };
  const cap = (half, code, tint, from, to, r = s) => {
    w.look(code, tint, seed);
    if (detail.rich) {
      strip(w, r, half, from, half, to, 1);
      strip(w, r, -half, from, -half, to, -1);
      boxCaps(w, r, half, from, to);
    }
    strip(w, r, -half, to, half, to, 0);
  };
  const sheet = (top) => {
    if (!out.shadow) return;
    for (let k = 0; k < s.n - 1; k++) {
      const v = out.shadow.bare(s.at(k, 0, -SINK));
      out.shadow.bare(s.at(k + 1, 0, -SINK));
      out.shadow.bare(s.at(k + 1, 0, top));
      out.shadow.bare(s.at(k, 0, top));
      out.shadow.indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  };

  switch (type.name) {
    case 'gardenWall': {
      const colour = RENDERS[(id >>> 8) % RENDERS.length];
      const tiled = (id >>> 16) % 5 === 0;
      const gates = detail.rich && out.panel ? gatesOf(s, id) : [];
      // The wall runs from gate to gate.
      let from = 0;
      for (const [a, b] of [...gates, [s.u[s.n - 1] + PILLAR, 0]]) {
        const run = gates.length ? (a - PILLAR - from > 0.05 ? sections(world, stretch(s, from, a - PILLAR)) : null) : s;
        from = b + PILLAR;
        if (!run) continue;
        wall(t - 0.03, CODE.RENDER, colour, h - 0.07, run);
        cap(t + 0.03, tiled ? CODE.PAINT : CODE.COPING, tiled ? TILE : COPING, h - 0.07, h, run);
      }
      if (gates.length) buildGates(out, world, s, gates, h, t, colour, id);
      sheet(h);
      break;
    }
    case 'wall': {
      const stone = (id >>> 8) % 3 === 0;
      wall(t - 0.02, stone ? CODE.RUBBLE : CODE.RENDER, stone ? STONE : RENDERS[(id >>> 12) % RENDERS.length], h - 0.08);
      cap(t + 0.04, CODE.COPING, COPING, h - 0.08, h);
      sheet(h);
      break;
    }
    case 'retainingWall':
      wall(t - 0.03, CODE.RUBBLE, STONE, h - 0.12);
      cap(t + 0.04, CODE.COPING, COPING, h - 0.12, h);
      sheet(h);
      break;
    case 'hedge': {
      w.look(CODE.HEDGE, HEDGE[(id >>> 8) % 3], seed);
      const belly = t * 1.04;
      const shoulder = t * 0.72;
      strip(w, s, t * 0.86, -0.1, belly, h * 0.55, 1);
      strip(w, s, -t * 0.86, -0.1, -belly, h * 0.55, -1);
      strip(w, s, belly, h * 0.55, shoulder, h, 1);
      strip(w, s, -belly, h * 0.55, -shoulder, h, -1);
      strip(w, s, -shoulder, h, shoulder, h, 0);
      caps(w, s, [[-t * 0.86, -0.1], [t * 0.86, -0.1], [belly, h * 0.55], [shoulder, h], [-shoulder, h], [-belly, h * 0.55]]);
      sheet(h);
      break;
    }
    case 'guardRail': {
      // W profile of galvanised steel on posts, 31 cm high, drawn from both sides.
      const top = h;
      const p = [[0.05, top - 0.31], [0.09, top - 0.23], [0.045, top - 0.155], [0.09, top - 0.08], [0.05, top]];
      w.look(CODE.METAL, ZINC, seed);
      if (detail.rich) for (let k = 1; k < p.length; k++) strip(w, s, p[k - 1][0], p[k - 1][1], p[k][0], p[k][1], 1);
      else strip(w, s, p[0][0], p[0][1], p[4][0], p[4][1], 1);
      strip(w, s, 0.02, p[0][1], 0.02, top, -1);
      strip(w, s, 0.02, top, 0.05, top, 0);
      posts(s, detail.rich ? 4 : 8, (x, y, z, dx, dz) => w.box(x - dz * -0.04, y - 0.2, z + dx * -0.04, dx, dz, 0.03, 0.05, top + 0.12, detail.rich));
      sheet(top);
      break;
    }
    default: {
      // Fence: low ones are railings with upright bars, high ones welded mesh on posts.
      const low = h < 1.35;
      const tint = low ? RAILING : FENCE;
      panel(out.panel, s, low ? 1 : 0, tint, 0.05, h);
      if (!detail.rich) break;
      w.look(CODE.PAINT, tint, seed);
      posts(s, 2.5, (x, y, z, dx, dz) => w.box(x, y - 0.2, z, dx, dz, 0.025, 0.025, h + 0.23));
      if (low) {
        strip(w, s, 0.03, h - 0.02, 0.03, h + 0.03, 1);
        strip(w, s, -0.03, h - 0.02, -0.03, h + 0.03, -1);
        strip(w, s, -0.03, h + 0.03, 0.03, h + 0.03, 0);
      }
    }
  }
}

/** Barriers worth drawing from a distance. */
const FAR = { gardenWall: CODE.RENDER, wall: CODE.RENDER, retainingWall: CODE.RUBBLE, hedge: CODE.HEDGE };

/** The far version: one upright sheet with a material for both sides. */
export function buildBarrierFar(w, world, data, i) {
  temp.reset();
  const b = data.barriers;
  const { name } = world.classes.barrierType[b.type[i]];
  if (!(name in FAR) || b.height[i] < 0.9) return;
  const line = b.xz.subarray(2 * b.vertStart[i], 2 * b.vertStart[i + 1]);
  const id = identity(data, line);
  const pts = follow(world, line, 40, 0.2);
  if (pts.length < 4) return;
  const s = sections(world, pts);
  let code = FAR[name];
  let tint = RENDERS[(id >>> 8) % RENDERS.length];
  if (name === 'hedge') tint = HEDGE[(id >>> 8) % 3];
  else if (name === 'retainingWall') tint = STONE;
  else if (name === 'wall') {
    if ((id >>> 8) % 3 === 0) [code, tint] = [CODE.RUBBLE, STONE];
    else tint = RENDERS[(id >>> 12) % RENDERS.length];
  }
  w.look(code, tint, id);
  for (let k = 0; k < s.n - 1; k++) {
    const [dx, dz] = along(s, k);
    // Sunk by a metre: the ground of LOD1 cuts banks.
    w.quad(s.at(k, 0, -1), s.at(k + 1, 0, -1), s.at(k + 1, 0, b.height[i]), s.at(k, 0, b.height[i]), -dz, 0, dx);
  }
}
