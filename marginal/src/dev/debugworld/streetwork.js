/**
 * Street geometry of one quadrant for `debugworld`: solids (kerbs, decks, barriers, rail)
 * and flat decals (road markings, parking slots). Kerbs, decks and mark outlines come from
 * the shared builders of `src/world/data`. No DOM, runs in Node.
 */
import { Vector2 } from 'three';
import { buildDeckMesh, buildKerbMesh, buildMarkOutline } from '../../world/data/index.js';
import { pacer, rgb, shade, trianglesUp } from './writer.js';

const LIFT = 0.03;                                  // decals above the road, on top of polygonOffset
const STEP = 2;                                     // metres between draped points of a decal
const BARRIER = {
  wall: '#E9E4D6', retainingWall: '#A79F90', fence: '#6D7B72', hedge: '#4C7A3A', guardRail: '#B9BFC4', gardenWall: '#F3EFE4',
};
const SLOT = { kerb: '#8FC1E8', bay: '#F2F2EC', taxi: '#E8C547', private: '#C7A2D8', moto: '#F2F2EC' };

/** Generator: append kerbs, decks, barriers and rail of quadrant q to `w`. */
export function* buildSolids(w, world, data, q) {
  const { surface, deckKind, barrierType } = world.classes;
  const due = pacer();
  const kerbs = buildKerbMesh(data, q, world);
  const pavement = rgb(surface[world.ids.surface.pavement].color);
  w.append(kerbs, kerbs.groups.top, pavement);
  w.append(kerbs, kerbs.groups.face, shade(pavement, 0.8));
  w.append(kerbs, kerbs.groups.back, shade(pavement, 0.8));
  if (due()) yield;

  const concrete = rgb('#B9B6AD');
  for (let i = data.decks.qStart[q]; i < data.decks.qStart[q + 1]; i++) {
    const deck = buildDeckMesh(data, i, world);
    w.append(deck, deck.groups.top, rgb(surface[world.ids.surface[deckKind[data.decks.kind[i]].surface]].color));
    w.append(deck, deck.groups.slab, shade(concrete, 0.85));
    w.append(deck, deck.groups.ends, concrete);
    w.append(deck, deck.groups.parapet, shade(concrete, 1.25));
    if (due()) yield;
  }

  const b = data.barriers;
  for (let i = b.qStart[q]; i < b.qStart[q + 1]; i++) {
    const type = barrierType[b.type[i]];
    const line = b.xz.subarray(2 * b.vertStart[i], 2 * b.vertStart[i + 1]);
    barrier(w, world, line, b.height[i], type, rgb(BARRIER[type.name] || '#C0C0C0'));
    if (due()) yield;
  }

  const r = data.rail;
  const gauge = world.manifest.constants.railGauge;
  for (let i = r.qStart[q]; i < r.qStart[q + 1]; i++) {
    const v0 = r.vertStart[i];
    const v1 = r.vertStart[i + 1];
    track(w, r.xz.subarray(2 * v0, 2 * v1), r.y.subarray(v0, v1), gauge, rgb(surface[world.ids.surface.ballast].color));
    if (due()) yield;
  }
}

/** Points of a polyline at most `step` apart: `[x, z]` list. */
function subdivide(line, step) {
  const out = [[line[0], line[1]]];
  for (let k = 2; k < line.length; k += 2) {
    const [x, z] = [line[k - 2], line[k - 1]];
    const parts = Math.max(1, Math.ceil(Math.hypot(line[k] - x, line[k + 1] - z) / step));
    for (let p = 1; p <= parts; p++) out.push([x + ((line[k] - x) * p) / parts, z + ((line[k + 1] - z) * p) / parts]);
  }
  return out;
}

/** Extruded wall along a polyline, draped; one box per piece, overlapping half a thickness at bends. */
function barrier(w, world, line, height, { name, thickness }, colour) {
  const thin = name === 'fence' ? 0.08 : name === 'guardRail' ? 0.1 : thickness;
  const low = name === 'guardRail' ? height * 0.45 : -0.25;
  for (let k = 2; k < line.length; k += 2) {
    const piece = subdivide(line.subarray(k - 2, k + 2), 4);
    const [x0, z0] = piece[0];
    const [x1, z1] = piece[piece.length - 1];
    const l = Math.hypot(x1 - x0, z1 - z0);
    if (l < 1e-3) continue;
    const dx = (x1 - x0) / l;
    const dz = (z1 - z0) / l;
    const rows = piece.map(([x, z], j) => {
      const e = j === 0 ? -thin / 2 : j === piece.length - 1 ? thin / 2 : 0;
      return { x: x + dx * e, z: z + dz * e, y: world.heightAt(x, z) };
    });
    prism(w, rows, dx, dz, thin / 2, low, height, colour);
    if (name === 'guardRail' || name === 'fence') {
      for (const r of rows) w.box(r.x, r.y + height / 2 - 0.1, r.z, 0.1, height + 0.2, 0.1, shade(colour, 0.7));
    }
  }
}

/** Box-section beam through rows `{ x, y, z }` in direction (dx, dz). */
function prism(w, rows, dx, dz, half, low, high, colour) {
  const at = (r, side, h) => [r.x - dz * half * side, r.y + h, r.z + dx * half * side];       // side +1 = right
  for (let j = 1; j < rows.length; j++) {
    const a = rows[j - 1];
    const b = rows[j];
    w.poly([at(a, 1, high), at(b, 1, high), at(b, -1, high), at(a, -1, high)], colour);
    w.poly([at(a, 1, low), at(b, 1, low), at(b, 1, high), at(a, 1, high)], colour);
    w.poly([at(b, -1, low), at(a, -1, low), at(a, -1, high), at(b, -1, high)], colour);
    w.poly([at(a, -1, low), at(b, -1, low), at(b, 1, low), at(a, 1, low)], colour);
  }
  const a = rows[0];
  const b = rows[rows.length - 1];
  w.poly([at(a, -1, low), at(a, 1, low), at(a, 1, high), at(a, -1, high)], colour);
  w.poly([at(b, 1, low), at(b, -1, low), at(b, -1, high), at(b, 1, high)], colour);
}

/** Ballast bed with sloped shoulders and two rails on the formation level. */
function track(w, xz, y, gauge, ballast) {
  const steel = rgb('#8C6A52');
  for (let k = 1; k < y.length; k++) {
    const dx = xz[2 * k] - xz[2 * k - 2];
    const dz = xz[2 * k + 1] - xz[2 * k - 1];
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) continue;
    const at = (j, o, h) => [xz[2 * j] - (dz / l) * o, y[j] + h, xz[2 * j + 1] + (dx / l) * o];
    const strip = (o0, h0, o1, h1, c) => w.poly([at(k - 1, o1, h1), at(k, o1, h1), at(k, o0, h0), at(k - 1, o0, h0)], c);
    strip(-1.5, 0.12, 1.5, 0.12, shade(ballast, 1.15));
    strip(1.5, 0.12, 2.4, -0.4, ballast);
    strip(-2.4, -0.4, -1.5, 0.12, ballast);
    for (const side of [-1, 1]) {
      const o = (side * gauge) / 2;
      strip(o - 0.05, 0.28, o + 0.05, 0.28, shade(steel, 1.8));
      strip(o + 0.05, 0.28, o + 0.05, 0.1, steel);
      strip(o - 0.05, 0.1, o - 0.05, 0.28, steel);
    }
  }
}

// One-record mark table: pieces of a mark go through the shared outline builder one by one.
const piece = {
  marks: {
    type: new Uint8Array(1), edge: new Uint32Array(1), s0: new Float64Array(1), s1: new Float64Array(1),
    o0: new Float64Array(1), o1: new Float64Array(1), dir: new Uint8Array(1),
  },
};

function outline(world, m, i, s0, s1, o0, o1) {
  const p = piece.marks;
  p.type[0] = m.type[i];
  p.edge[0] = m.edge[i];
  p.dir[0] = m.dir[i];
  p.s0[0] = s0;
  p.s1[0] = s1;
  p.o0[0] = o0;
  p.o1[0] = o1;
  return buildMarkOutline(piece, 0, world, STEP);
}

/** Generator: append road markings and parking slots of quadrant q to `w`. */
export function* buildDecals(w, world, data, q) {
  const due = pacer();
  const m = data.marks;
  for (let i = m.qStart[q]; i < m.qStart[q + 1]; i++) {
    mark(w, world, m, i);
    if (due()) yield;
  }
  const p = data.parking;
  for (let i = p.qStart[q]; i < p.qStart[q + 1]; i++) {
    slot(w, world, world.classes.parkingKind[p.kind[i]], p.xz[2 * i], p.y[i], p.xz[2 * i + 1], p.heading[i]);
    if (due()) yield;
  }
}

function mark(w, world, m, i) {
  const type = world.classes.markType[m.type[i]];
  const colour = rgb(type.color);
  const [s0, s1, o0, o1] = [m.s0[i], m.s1[i], m.o0[i], m.o1[i]];
  if (type.shape === 'line') {
    const o = (s) => (s1 > s0 ? o0 + ((o1 - o0) * (s - s0)) / (s1 - s0) : o0);
    const period = type.dash > 0 ? type.dash + type.gap : 0;
    const from = period ? Math.floor(s0 / period) : 0;
    const to = period ? Math.ceil(s1 / period) : 1;
    for (let k = from; k < to; k++) {
      const a = period ? Math.max(s0, k * period) : s0;
      const b = period ? Math.min(s1, k * period + type.dash) : s1;
      if (b - a < 0.05) continue;
      // Double: two lines with a gap of one line width between them.
      for (const side of type.double ? [-type.width, type.width] : [0]) {
        w.ribbon(outline(world, m, i, a, b, o(a) + side, o(b) + side), type.width, colour, LIFT);
      }
    }
  } else if (type.shape === 'band') {
    // Zebra: bars along the road, repeated across it. Other bands are plain areas.
    const period = type.dash > 0 ? type.dash + type.gap : 2;
    const bar = type.dash > 0 ? type.dash : 2;
    for (let a = o0; a < o1 - 0.02; a += period) {
      const b = Math.min(o1, a + bar);
      for (let s = s0; s < s1 - 0.02; s += STEP) area(w, outline(world, m, i, s, Math.min(s1, s + STEP), a, b), colour);
    }
  } else {
    area(w, outline(world, m, i, s0, s1, o0, o1), colour);
  }
}

/** Fill a closed outline of x, y, z triples, counter-clockwise from above. */
function area(w, line, colour) {
  const pts = [];
  for (let k = 0; k < line.length; k += 3) pts.push(new Vector2(line[k], line[k + 2]));
  const first = w.vertexCount;
  for (let k = 0; k < line.length; k += 3) w.vertex([line[k], line[k + 1] + LIFT, line[k + 2]], 0, 1, 0, colour);
  for (const [a, b, c] of trianglesUp([pts])) w.indices.push(first + a, first + b, first + c);
}

/** Outlined bay with a tick at the nose end. */
function slot(w, world, kind, x, y, z, heading) {
  const colour = rgb(SLOT[kind.name] || '#F2F2EC');
  const [fx, fz] = [Math.sin(heading), -Math.cos(heading)];
  const onDeck = Math.abs(y - world.heightAt(x, z)) > 0.3;
  const at = (forward, right) => {
    const px = x + fx * forward - fz * right;
    const pz = z + fz * forward + fx * right;
    return [px, onDeck ? y : world.heightAt(px, pz), pz];
  };
  const line = (f0, r0, f1, r1) => {
    const parts = Math.ceil(Math.hypot(f1 - f0, r1 - r0) / 1.5);
    const out = [];
    for (let k = 0; k <= parts; k++) out.push(...at(f0 + ((f1 - f0) * k) / parts, r0 + ((r1 - r0) * k) / parts));
    w.ribbon(out, 0.1, colour, LIFT);
  };
  const l = kind.length / 2 - 0.05;
  const h = kind.width / 2 - 0.05;
  line(-l, -h, l, -h);
  line(l, -h, l, h);
  line(l, h, -l, h);
  line(-l, h, -l, -h);
  line(l - 0.9, 0, l, 0);
}
