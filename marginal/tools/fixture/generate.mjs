/**
 * Fixture world generator: writes the 1 × 1 km hand-made world of docs/DATA_FORMAT.md
 * section 15 in exactly the shipped data format. Deterministic, Node only.
 *
 *   node tools/fixture/generate.mjs [output directory]    default tests/fixtures/world
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHeightField } from '../../src/world/data/heightfield.js';
import * as C from './content.mjs';
import {
  qk, q10, dm, byZX, canonicalRing, rect, disc, ribbon, clipRing, cutLine, lineLength, simplify, contours, same,
} from './geom.mjs';
import { encodePng } from './png-encode.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLASSES_FILE = join(HERE, '../pipeline/overrides/classes.json');
const DEFAULT_OUT = join(HERE, '../../tests/fixtures/world');

const TILE = 500;
const CHUNK_TILES = 5;
const STEP = 5;
const SCALE = 0.02;
const OFFSET = -100;
const { xMin, xMax, zMin, zMax } = C.BOUNDS;
const TILES_X = (xMax - xMin) / TILE;
const TILES_Z = (zMax - zMin) / TILE;
const GRID_W = (xMax - xMin) / STEP + 1;
const GRID_H = (zMax - zMin) / STEP + 1;
const BACKDROP = { file: 'terrain/backdrop.png', w: 64, h: 64, xMin: -3900, zMin: -4100, size: 8000 };
const ATTRIBUTION = 'Map data © OpenStreetMap contributors (ODbL), via Overture Maps Foundation. '
  + 'Elevation: Mapzen Terrain Tiles on AWS (EU-DEM, SRTM, GMTED, ETOPO1).';

const classes = JSON.parse(readFileSync(CLASSES_FILE, 'utf8'));
const id = (kind, name) => {
  const e = classes[kind].find((c) => c.name === name);
  if (!e) throw new Error(`no ${kind} "${name}"`);
  return e.id;
};
const bits = (kind, names) => names.reduce((m, n) => m | (1 << id(kind, n)), 0);

/** Lexicographic comparison of number arrays, shorter first when one is a prefix. */
const cmp = (a, b) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
};
const deltas = (pts) => pts.flatMap(([x, z], i) => (i ? [x - pts[i - 1][0], z - pts[i - 1][1]] : [x, z]));
const runDeltas = (v) => v.map((y, i) => (i ? y - v[i - 1] : y));

// ---- addressing ---------------------------------------------------------------------------

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** Tile, quadrant and tile origin of a point in world decimetres (DATA_FORMAT 2.1). */
function place([X, Z]) {
  const T = TILE * 10;
  const ix = clamp(Math.floor((X - xMin * 10) / T), 0, TILES_X - 1);
  const iz = clamp(Math.floor((Z - zMin * 10) / T), 0, TILES_Z - 1);
  const x0 = xMin * 10 + T * ix;
  const z0 = zMin * 10 + T * iz;
  return { ix, iz, x0, z0, q: (X >= x0 + T / 2 ? 1 : 0) + 2 * (Z >= z0 + T / 2 ? 1 : 0) };
}
const cutsX = Array.from({ length: 2 * TILES_X + 1 }, (_, i) => xMin * 10 + (i * TILE * 10) / 2);
const cutsZ = Array.from({ length: 2 * TILES_Z + 1 }, (_, i) => zMin * 10 + (i * TILE * 10) / 2);

function midpoint(pts) {
  let left = lineLength(pts) / 2;
  for (let i = 1; ; i++) {
    const l = lineLength(pts.slice(i - 1, i + 1));
    if (left <= l || i === pts.length - 1) {
      const t = left / l;
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
    }
    left -= l;
  }
}

// ---- terrain ------------------------------------------------------------------------------

const heightGrid = new Uint16Array(GRID_W * GRID_H);
const coverGrid = new Uint8Array(GRID_W * GRID_H);
for (let j = 0; j < GRID_H; j++) {
  for (let i = 0; i < GRID_W; i++) {
    const x = xMin + STEP * i;
    const z = zMin + STEP * j;
    heightGrid[i + j * GRID_W] = qk(C.terrainHeight(x, z) - OFFSET, 1 / SCALE);
    coverGrid[i + j * GRID_W] = id('surface', C.coverName(x, z));
  }
}
const grid = { step: STEP, w: GRID_W, h: GRID_H, scale: SCALE, offset: OFFSET };
const { heightAt } = createHeightField({ xMin, zMin, ...grid }, heightGrid, coverGrid);

const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function heightPng() {
  const d = new Uint8Array(GRID_W * GRID_H * 3);
  heightGrid.forEach((v, p) => d.set([v >> 8, v & 255, coverGrid[p]], 3 * p));
  return encodePng(GRID_W, GRID_H, 3, d);
}

function overviewPng() {
  const w = GRID_W - 1;
  const h = GRID_H - 1;
  const d = new Uint8Array(w * h * 3);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) d.set(hexRgb(classes.surface[coverGrid[i + j * GRID_W]].color), 3 * (i + j * w));
  }
  return encodePng(w, h, 3, d);
}

function backdropPng() {
  const { w, h, size } = BACKDROP;
  const cell = size / w;
  const d = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const y = C.backdropHeight(BACKDROP.xMin + (i + 0.5) * cell, BACKDROP.zMin + (j + 0.5) * cell);
      const v = qk((y === null ? -5 : y) - OFFSET, 1 / SCALE);
      d.set([v >> 8, v & 255, y === null ? 0 : 255, 255], 4 * (i + j * w));
    }
  }
  return encodePng(w, h, 4, d);
}

// ---- road geometry ------------------------------------------------------------------------

const edgeLine = (e) => [C.NODES[e.a], ...e.via, C.NODES[e.b]].map((p) => [p[0], p[1]]);
/** Edge polylines as stored, in metres. */
const EDGE_LINES = C.EDGES.map((e) => dm(edgeLine(e)).map(([x, z]) => [x / 10, z / 10]));

/** Point at arc length s and offset o right of a→b, metres. */
function onEdge(edge, s, o = 0) {
  const line = EDGE_LINES[edge];
  for (let i = 1; ; i++) {
    const [ax, az] = line[i - 1];
    const dx = line[i][0] - ax;
    const dz = line[i][1] - az;
    const l = Math.hypot(dx, dz);
    if (s <= l || i === line.length - 1) {
      return { x: ax + (dx * s) / l - (dz / l) * o, z: az + (dz * s) / l + (dx / l) * o, heading: (Math.atan2(dx, -dz) * 180) / Math.PI };
    }
    s -= l;
  }
}

/** Distance of a point to a segment, metres. */
function toSegment(x, z, [ax, az], [bx, bz]) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

const nodeEdges = (n) => C.EDGES.filter((e) => e.a === n || e.b === n);
/** Half-width of the junction area of a node: the widest carriageway that meets there; 0 = no junction. */
const junctionRadius = (n) => (nodeEdges(n).length >= 3 ? Math.max(...nodeEdges(n).map((e) => e.width)) / 2 : 0);

/** Metres from a point to the nearest carriageway but `own`'s, or junction area; negative inside one. */
function clearOfRoads(x, z, own) {
  let d = Math.hypot(x - C.RING.x, z - C.RING.z) - C.RING_SURFACE.outer;       // the island counts as junction
  C.EDGES.forEach((e, i) => {
    if (i === own || e.level > 0) return;
    const line = EDGE_LINES[i];
    for (let k = 1; k < line.length; k++) d = Math.min(d, toSegment(x, z, line[k - 1], line[k]) - e.width / 2);
  });
  C.NODES.forEach((p, n) => { if (junctionRadius(n)) d = Math.min(d, Math.hypot(x - p[0], z - p[1]) - junctionRadius(n)); });
  return d;
}

/** Place of the sign of a control record: `C.SIGNS`. */
function signPlace(de, s) {
  const e = de >> 1;
  const back = de & 1;
  const side = (C.EDGES[e].width / 2 + C.SIGNS.clearance) * (back ? -1 : 1);   // the driver's right
  const length = lineLength(EDGE_LINES[e]);
  for (let at = s; at >= 0 && at <= length; at += back ? C.SIGNS.step : -C.SIGNS.step) {
    const c = onEdge(e, at, side);
    if (clearOfRoads(c.x, c.z, e) >= C.SIGNS.clearance) return c;
  }
  throw new Error(`control on ${de}: no place for its sign`);
}

// ---- tile sections ------------------------------------------------------------------------

/** Records per tile key and section: `{ q, sort, … }` in world decimetres until written. */
const tiles = new Map();
function put(section, at, record) {
  const key = `${at.ix}_${at.iz}`;
  if (!tiles.has(key)) tiles.set(key, { ix: at.ix, iz: at.iz, x0: at.x0, z0: at.z0, sections: {} });
  const t = tiles.get(key).sections;
  (t[section] ||= []).push({ q: at.q, ...record });
}

function addSurfaces() {
  const shapes = [];
  const add = (name, outer, holes = []) => shapes.push({ cls: id('surface', name), rings: [dm(outer), ...holes.map(dm)] });
  for (const [name, s] of Object.entries(C.SURFACES)) {
    for (const r of s.rect || []) add(name, rect(...r));
    for (const [x, z, r, n] of s.disc || []) add(name, disc(x, z, r, n));
    for (const [line, w] of s.line || []) add(name, ribbon(line, -w / 2, w / 2));
    for (const e of s.strip || []) add(name, ribbon(edgeLine(C.EDGES[e]), -C.EDGES[e].width / 2, C.EDGES[e].width / 2));
  }
  const beach = [];
  for (let x = C.BEACH.x0; x <= C.BEACH.x1; x += C.BEACH.step) beach.push([x, C.shoreZ(x)]);
  add('sand', [...beach.map(([x, z]) => [x, z - C.BEACH.depth]), ...beach.slice().reverse()]);
  C.NODES.forEach(([x, z], n) => {
    if (junctionRadius(n)) add('asphalt', disc(x, z, junctionRadius(n), 16));
  });
  const { outer, inner, n } = C.RING_SURFACE;
  add('asphalt', disc(C.RING.x, C.RING.z, outer, n), [disc(C.RING.x, C.RING.z, inner, n)]);
  for (const k of C.KERBS) {
    const closed = same(k.line[0], k.line[k.line.length - 1]);
    // Around an island narrower than twice the pavement the ribbon covers the whole island.
    add('pavement', closed ? k.line.slice(0, -1) : ribbon(k.line, -k.width, 0));
  }

  const margin = C.CONSTANTS.surfMargin * 10;
  for (let iz = 0; iz < TILES_Z; iz++) {
    for (let ix = 0; ix < TILES_X; ix++) {
      const x0 = (xMin + TILE * ix) * 10;
      const z0 = (zMin + TILE * iz) * 10;
      const box = (g) => ({ x0: x0 - g, z0: z0 - g, x1: x0 + TILE * 10 + g, z1: z0 + TILE * 10 + g });
      for (const { cls, rings } of shapes) {
        if (!clipRing(rings[0], box(0)).length) continue;           // only in the margin, or elsewhere
        const cut = rings.map((r, i) => canonicalRing(clipRing(r, box(margin)), i > 0));
        put('surf', { ix, iz, x0, z0, q: 0 }, { cls, rings: cut, sort: [classes.surface[cls].layer, cls] });
      }
    }
  }
}

/** Cut a polyline record into its quadrants. */
function putLine(section, line, sort, record, y = null) {
  for (const p of cutLine(dm(line), cutsX, cutsZ, y && y.map(q10))) {
    put(section, place(midpoint(p.pts)), { sort, pts: p.pts, y: p.extra, along: p.s, ...record(p) });
  }
}

function addLines() {
  for (const k of C.KERBS) putLine('kerbs', k.line, [], () => ({ width: q10(k.width) }));
  for (const b of C.BARRIERS) {
    const type = id('barrierType', b.type);
    putLine('barriers', b.line, [type], () => ({ type, height: q10(b.height) }));
  }
  for (const d of C.DECKS) {
    const kind = id('deckKind', d.kind);
    const [first, last] = [dm(d.line)[0], dm(d.line)[d.line.length - 1]];
    const end = (pt, own, name) => id('deckEnd', same(pt, own) ? name : 'cut');
    putLine('decks', d.line, [kind], (p) => ({
      kind, width: q10(d.width), edge: d.edge,
      ends: end(p.pts[0], first, d.ends[0]) + 4 * end(p.pts[p.pts.length - 1], last, d.ends[1]),
    }), d.line.map(() => d.y));
  }
  C.TRACKS.forEach((t, track) => {
    putLine('rail', t.line, [track], (p) => ({ track, s0: qk(p.s, 1), sort: [track, qk(p.s, 1)] }), t.y);
  });
}

function addMarks() {
  for (const m of C.MARKS) {
    const type = id('markType', m.type);
    const pieces = [];
    if (classes.markType[type].shape !== 'line') {
      pieces.push([m.s0, m.s1]);
    } else {
      // Cut where the centreline crosses a tile border or quadrant line.
      let from = m.s0;
      let s = 0;
      for (const piece of cutLine(dm(EDGE_LINES[m.edge]), cutsX, cutsZ)) {
        s = (piece.s + lineLength(piece.pts)) / 10;
        if (s > from && s < m.s1) {
          pieces.push([from, s]);
          from = s;
        }
      }
      pieces.push([from, m.s1]);
    }
    for (const [s0, s1] of pieces) {
      const o = (at) => (m.s1 > m.s0 && m.o1 !== m.o0 && classes.markType[type].shape === 'line'
        ? m.o0 + ((m.o1 - m.o0) * (at - m.s0)) / (m.s1 - m.s0) : at === s0 ? m.o0 : m.o1);
      const c = onEdge(m.edge, (s0 + s1) / 2);
      const r = { type, edge: m.edge, s0: q10(s0), s1: q10(s1), o0: q10(o(s0)), o1: q10(s0 === s1 ? m.o1 : o(s1)), dir: m.dir };
      put('marks', place([q10(c.x), q10(c.z)]), { ...r, sort: [r.edge, r.s0, r.type, r.o0, r.s1, r.o1, r.dir] });
    }
  }
}

// ---- buildings ----------------------------------------------------------------------------

/** Lowest terrain height under a ring (metres): ring vertices, edges and grid nodes inside. */
function lowestUnder([x0, x1, z0, z1]) {
  let low = Infinity;
  for (let i = 0; i <= 40; i++) {
    const x = x0 + ((x1 - x0) * i) / 40;
    const z = z0 + ((z1 - z0) * i) / 40;
    low = Math.min(low, heightAt(x, z0), heightAt(x, z1), heightAt(x0, z), heightAt(x1, z));
  }
  for (let x = Math.ceil(x0 / STEP) * STEP; x <= x1; x += STEP) {
    for (let z = Math.ceil(z0 / STEP) * STEP; z <= z1; z += STEP) low = Math.min(low, heightAt(x, z));
  }
  return low;
}

/** Outer ring of an axis-aligned box with vertices inserted at the ends of shared walls (D 7). */
function sharedRing(part, others) {
  const ring = dm(rect(...part.rect));
  const out = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % 4];
    const axis = a[0] === b[0] ? 1 : 0;              // the coordinate that varies along this edge
    const stops = [];
    for (const o of others) {
      for (const p of dm(rect(...o.rect))) {
        const onLine = p[1 - axis] === a[1 - axis];
        if (onLine && (p[axis] - a[axis]) * (p[axis] - b[axis]) < 0) stops.push(p);
      }
    }
    stops.sort((p, r) => Math.abs(p[axis] - a[axis]) - Math.abs(r[axis] - a[axis]));
    out.push(a, ...stops);
  });
  return canonicalRing(out);
}

const onBoundary = ([x, z], [x0, x1, z0, z1]) => {
  const X = [q10(x0), q10(x1)];
  const Z = [q10(z0), q10(z1)];
  return x >= X[0] && x <= X[1] && z >= Z[0] && z <= Z[1] && (X.includes(x) || Z.includes(z));
};

function massCentroid(m) {
  let A = 0;
  let X = 0;
  let Z = 0;
  for (const { rect: [x0, x1, z0, z1], hole } of m.parts) {
    for (const [r, s] of [[[x0, x1, z0, z1], 1], ...(hole ? [[hole, -1]] : [])]) {
      const a = (r[1] - r[0]) * (r[3] - r[2]) * s;
      A += a;
      X += (a * (r[0] + r[1])) / 2;
      Z += (a * (r[2] + r[3])) / 2;
    }
  }
  return { area: A, x: X / A, z: Z / A };
}

/** Masses numbered as DATA_FORMAT 14 rule 6 demands; the authored order must already comply. */
const masses = C.MASSES.map((m, i) => ({ ...m, index: i, ...massCentroid(m) }));
masses.map((m) => {
  const t = place([q10(m.x), q10(m.z)]);
  return { i: m.index, key: [t.iz, t.ix, q10(m.z), q10(m.x)] };
}).sort((a, b) => cmp(a.key, b.key)).forEach((m, i) => {
  if (m.i !== i) throw new Error('MASSES are not in canonical order at ' + i);
});

const wallHeight = (m, floors) => {
  if (m.height !== undefined) return m.height;
  const k = classes.buildingKind[id('buildingKind', m.kind)];
  return k.groundH + (floors - 1) * k.floorH;
};

function addBuildings() {
  const refs = {
    landmark: (r) => C.LANDMARKS.findIndex((l) => l.id === r), venue: (r) => C.ANCHORS.findIndex((a) => a.id === r),
  };
  for (const m of masses) {
    for (const part of m.parts) {
      const others = m.parts.filter((p) => p !== part);
      const rings = [sharedRing(part, others)];
      if (part.hole) rings.push(canonicalRing(dm(rect(...part.hole)), true));
      const all = rings.flat();
      const party = new Array(Math.ceil(all.length / 32)).fill(0);
      rings[0].forEach((a, k) => {
        const b = rings[0][(k + 1) % rings[0].length];
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (others.some((o) => onBoundary(mid, o.rect))) party[k >> 5] = (party[k >> 5] | (1 << (k & 31))) >>> 0;
      });
      const annex = part.flags.includes('annex');
      const floors = annex ? 1 : m.floors;
      const [x0, x1, z0, z1] = part.rect;
      const refFlag = part.flags.find((f) => refs[f]);
      put('bld', place([q10((x0 + x1) / 2), q10((z0 + z1) / 2)]), {
        sort: [m.index], rings, base: q10(lowestUnder(part.rect)), height: q10(wallHeight(m, floors)), floors,
        kind: id('buildingKind', m.kind), roof: id('roofType', annex ? 'flat' : m.roof), palette: id('palette', m.palette),
        style: id('style', annex ? 'blank' : m.style), mass: m.index, flags: bits('bldFlag', part.flags), party,
        ref: refFlag ? refs[refFlag](part.ref) : null,
      });
    }
  }
}

function farChunk() {
  const rows = masses.map((m) => {
    const x0 = Math.min(...m.parts.map((p) => p.rect[0]));
    const x1 = Math.max(...m.parts.map((p) => p.rect[1]));
    const z0 = Math.min(...m.parts.map((p) => p.rect[2]));
    const z1 = Math.max(...m.parts.map((p) => p.rect[3]));
    const [main, extra] = m.parts;
    // Every mass is a full rectangle except the villa with its annex on the east wall.
    const outline = m.parts.length === 2 && extra.flags.includes('annex')
      ? [...rect(...main.rect).slice(0, 3), [main.rect[1], extra.rect[3]], [extra.rect[1], extra.rect[3]],
        [extra.rect[1], extra.rect[2]], [main.rect[1], extra.rect[2]], rect(...main.rect)[3]]
      : rect(x0, x1, z0, z1);
    const roof = classes.roofType[id('roofType', m.roof)];
    const span = Math.min(main.rect[1] - main.rect[0], main.rect[3] - main.rect[2]);
    const rise = (Math.tan((roof.pitch * Math.PI) / 180) * span) / 2;
    const ground = Math.min(...m.parts.map((p) => lowestUnder(p.rect)));
    const eave = Math.max(...m.parts.filter((p) => !p.flags.includes('annex')).map((p) => lowestUnder(p.rect))) + wallHeight(m, m.floors);
    const base = Math.floor(ground);
    const t = place([q10(m.x), q10(m.z)]);
    return {
      ix: t.ix, iz: t.iz, ring: canonicalRing(outline.map(([x, z]) => [qk(x - xMin, 1), qk(z - zMin, 1)])),
      base, height: Math.max(2, qk(eave + rise / 2 - base, 1)), tone: id('palette', m.palette), area: qk(m.area, 1),
    };
  });
  rows.sort((a, b) => a.iz - b.iz || a.ix - b.ix || b.area - a.area || byZX(a.ring[0], b.ring[0]));
  const table = [];
  rows.forEach((r, i) => {
    const last = table[table.length - 1];
    if (last && last[0] === r.ix && last[1] === r.iz) last[3]++;
    else table.push([r.ix, r.iz, i, 1]);
  });
  return {
    v: 1, cx: 0, cz: 0, tiles: table.flat(), n: rows.map((r) => r.ring.length), xz: rows.flatMap((r) => deltas(r.ring)),
    base: rows.map((r) => r.base), height: rows.map((r) => r.height), tone: rows.map((r) => r.tone), area: rows.map((r) => r.area),
  };
}

// ---- point sections -----------------------------------------------------------------------

function putPoint(section, cls, x, z, record) {
  const p = [q10(x), q10(z)];
  put(section, place(p), { sort: [cls, p[1], p[0]], p, ...record });
}

function addPoints() {
  const props = [...C.PROPS];
  for (const [de, s, kind] of C.CONTROLS) {
    const c = signPlace(de, s);
    const travel = c.heading + (de & 1 ? 180 : 0);
    props.push({ type: kind === 'stop' ? 'signStop' : 'signGiveWay', x: c.x, z: c.z, heading: (qk(travel, 1) + 180 + 720) % 360 });
  }
  for (const p of props) {
    const type = id('propType', p.type);
    const ref = p.anchor ? C.ANCHORS.findIndex((a) => a.id === p.anchor) : p.ref ?? null;
    putPoint('props', type, p.x, p.z, { type, heading: p.heading, y: p.y === undefined ? null : q10(p.y), ref });
  }
  for (const t of C.TREES) putPoint('trees', id('treeSpecies', t.species), t.x, t.z, { species: id('treeSpecies', t.species), scale: t.scale });
  for (const s of C.PARKING) {
    const kind = id('parkingKind', s.kind);
    putPoint('parking', kind, s.x, s.z, { kind, heading: s.heading, y: s.y === undefined ? null : q10(s.y) });
  }
}

// ---- writing tiles ------------------------------------------------------------------------

function tileJson(t) {
  const loc = (pts) => pts.map(([x, z]) => [x - t.x0, z - t.z0]);
  const get = (name) => {
    const list = t.sections[name] || [];
    // Quadrant, the section's keys, the first vertex by z then x, vertex count, remaining integers.
    for (const r of list) {
      const pts = r.rings ? r.rings.flat() : r.pts || [];
      r.key = [r.q, ...r.sort, ...(pts.length ? [pts[0][1], pts[0][0], pts.length, ...deltas(pts)] : []), r.heading ?? 0];
    }
    list.sort((a, b) => cmp(a.key, b.key));
    return list;
  };
  const q = (list) => [0, 1, 2, 3].map((k) => list.filter((r) => r.q === k).length);
  const col = (list, name) => list.map((r) => r[name]);
  const sparse = (list, name) => list.flatMap((r, i) => (r[name] === null ? [] : [i, r[name]]));
  const ringN = (list) => list.flatMap((r) => r.rings.map((g, i) => (i ? -g.length : g.length)));
  const ringXZ = (list) => list.flatMap((r) => r.rings.flatMap((g) => deltas(loc(g))));
  const lineN = (list) => list.map((r) => r.pts.length);
  const lineXZ = (list) => list.flatMap((r) => deltas(loc(r.pts)));
  const pointXZ = (list) => list.flatMap((r) => loc([r.p])[0]);

  const surf = get('surf');
  const kerbs = get('kerbs');
  const marks = get('marks');
  const bld = get('bld');
  const trees = get('trees');
  const props = get('props');
  const barriers = get('barriers');
  const parking = get('parking');
  const decks = get('decks');
  const rail = get('rail');
  return {
    v: 1, ix: t.ix, iz: t.iz,
    surf: { cls: col(surf, 'cls'), n: ringN(surf), xz: ringXZ(surf) },
    kerbs: { q: q(kerbs), width: col(kerbs, 'width'), n: lineN(kerbs), xz: lineXZ(kerbs) },
    marks: {
      q: q(marks), type: col(marks, 'type'), edge: col(marks, 'edge'), s0: col(marks, 's0'), s1: col(marks, 's1'),
      o0: col(marks, 'o0'), o1: col(marks, 'o1'), dir: col(marks, 'dir'),
    },
    bld: {
      q: q(bld), n: ringN(bld), xz: ringXZ(bld), base: col(bld, 'base'), height: col(bld, 'height'), floors: col(bld, 'floors'),
      kind: col(bld, 'kind'), roof: col(bld, 'roof'), palette: col(bld, 'palette'), style: col(bld, 'style'),
      mass: col(bld, 'mass'), flags: col(bld, 'flags'), party: bld.flatMap((r) => r.party), ref: sparse(bld, 'ref'),
    },
    trees: { q: q(trees), xz: pointXZ(trees), species: col(trees, 'species'), scale: col(trees, 'scale') },
    props: {
      q: q(props), type: col(props, 'type'), xz: pointXZ(props), heading: col(props, 'heading'),
      y: sparse(props, 'y'), ref: sparse(props, 'ref'),
    },
    barriers: { q: q(barriers), type: col(barriers, 'type'), height: col(barriers, 'height'), n: lineN(barriers), xz: lineXZ(barriers) },
    parking: { q: q(parking), kind: col(parking, 'kind'), xz: pointXZ(parking), heading: col(parking, 'heading'), y: sparse(parking, 'y') },
    decks: {
      q: q(decks), kind: col(decks, 'kind'), width: col(decks, 'width'), ends: col(decks, 'ends'), edge: col(decks, 'edge'),
      n: lineN(decks), xz: lineXZ(decks), y: decks.flatMap((r) => runDeltas(r.y)),
    },
    rail: { q: q(rail), track: col(rail, 'track'), s0: col(rail, 's0'), n: lineN(rail), xz: lineXZ(rail), y: rail.flatMap((r) => runDeltas(r.y)) },
  };
}

// ---- graphs -------------------------------------------------------------------------------

function roadsJson() {
  const E = C.EDGES;
  const nodes = C.NODES.map((p) => [q10(p[0]), q10(p[1])]);
  const withY = E.map((e, i) => i).filter((i) => E[i].y);
  const rail = C.TRACKS.map((t) => dm(t.line));
  return {
    v: 1,
    nodes: { xz: nodes.flat(), flags: C.NODES.map((p) => bits('nodeFlag', p.slice(2))) },
    edges: {
      a: E.map((e) => e.a), b: E.map((e) => e.b), n: E.map((e) => e.via.length),
      xz: E.flatMap((e) => deltas([nodes[e.a], ...dm(e.via)]).slice(2)),
      cls: E.map((e) => id('roadClass', e.cls)), name: E.map((e) => e.name), lanesF: E.map((e) => e.lanesF),
      lanesB: E.map((e) => e.lanesB), speed: E.map((e) => e.speed), width: E.map((e) => q10(e.width)),
      flags: E.map((e) => bits('edgeFlag', e.flags)), level: E.map((e) => e.level),
      ctlF: E.map((e) => id('control', e.ctlF)), ctlR: E.map((e) => id('control', e.ctlR)),
      yEdge: withY, y: withY.flatMap((i) => runDeltas(E[i].y.map(q10))),
    },
    names: C.NAMES,
    turns: C.TURNS,
    controls: { de: C.CONTROLS.map((c) => c[0]), s: C.CONTROLS.map((c) => q10(c[1])), kind: C.CONTROLS.map((c) => id('control', c[2])) },
    signals: {
      kind: C.SIGNALS.map((s) => id('signalKind', s.kind)), ref: C.SIGNALS.map((s) => s.ref), n: C.SIGNALS.map((s) => s.de.length),
      de: C.SIGNALS.flatMap((s) => s.de), group: C.SIGNALS.flatMap((s) => s.group),
    },
    crossings: {
      edge: C.CROSSINGS.map((c) => c[0]), s: C.CROSSINGS.map((c) => q10(c[1])), flags: C.CROSSINGS.map((c) => bits('crossingFlag', c[2])),
    },
    busStops: {
      edge: C.BUS_STOPS.map((c) => c[0]), s: C.BUS_STOPS.map((c) => q10(c[1])), flags: C.BUS_STOPS.map((c) => bits('busStopFlag', c[2])),
    },
    rail: {
      n: rail.map((r) => r.length), xz: rail.flatMap(deltas), y: C.TRACKS.flatMap((t) => runDeltas(t.y.map(q10))),
      stations: { track: C.STATIONS.map((s) => s.track), s: C.STATIONS.map((s) => q10(s.s)), name: C.STATIONS.map((s) => s.name) },
    },
  };
}

function pathsJson() {
  const E = C.PATH_EDGES.map(([a, b, kind, more = {}]) => ({ a, b, kind: id('pathKind', kind), ...more }));
  const withY = E.map((e, i) => i).filter((i) => E[i].y);
  return {
    v: 1,
    nodes: { xz: dm(C.PATH_NODES).flat() },
    edges: {
      a: E.map((e) => e.a), b: E.map((e) => e.b), n: E.map((e) => (e.via || []).length),
      xz: E.flatMap((e) => deltas(dm([C.PATH_NODES[e.a], ...(e.via || [])])).slice(2)), kind: E.map((e) => e.kind),
      width: E.map((e) => q10(classes.pathKind[e.kind].width)), ref: E.flatMap((e, i) => (e.ref === undefined ? [] : [i, e.ref])),
      yEdge: withY, y: withY.flatMap((i) => runDeltas(E[i].y.map(q10))),
    },
  };
}

// ---- places and chart ---------------------------------------------------------------------

function placesJson() {
  const rings = C.ZONES.map((z) => (z.rect ? [canonicalRing(dm(rect(...z.rect)))] : []));
  const hundredM2 = (z) => (z.rect ? qk((z.rect[1] - z.rect[0]) * (z.rect[3] - z.rect[2]), 0.01) : 0);
  const fac = C.FACILITIES.map(([kind, x, z, heading]) => ({ kind: id('facilityKind', kind), p: [q10(x), q10(z)], heading }))
    .sort((a, b) => a.kind - b.kind || byZX(a.p, b.p));
  const A = C.ANCHORS;
  return {
    v: 1,
    zones: {
      name: C.ZONES.map((z) => z.name), kind: C.ZONES.map((z) => id('zoneKind', z.kind)), label: C.ZONES.flatMap((z) => z.label.map(q10)),
      area: C.ZONES.map(hundredM2), rings: rings.map((r) => r.length), n: rings.flatMap((r) => r.map((g) => g.length)),
      xz: rings.flatMap((r) => r.flatMap(deltas)),
    },
    landmarks: {
      id: C.LANDMARKS.map((l) => l.id), kind: C.LANDMARKS.map((l) => id('landmarkKind', l.kind)), name: C.LANDMARKS.map((l) => l.name),
      xz: C.LANDMARKS.flatMap((l) => [q10(l.x), q10(l.z)]), radius: C.LANDMARKS.map((l) => l.radius),
    },
    facilities: { kind: fac.map((f) => f.kind), xz: fac.flatMap((f) => f.p), heading: fac.map((f) => f.heading) },
    anchors: {
      id: A.map((a) => a.id), kind: A.map((a) => id('anchorKind', a.id.split('.')[0])), type: A.map((a) => id('meetType', a.type)),
      xz: A.flatMap((a) => [q10(a.x), q10(a.z)]), heading: A.map((a) => a.heading), zone: A.map((a) => a.zone),
      y: A.flatMap((a, i) => (a.y === undefined ? [] : [i, q10(a.y)])),
    },
  };
}

function chartJson() {
  const tol = 20;                                   // 2 m
  const shore = [];
  for (let x = xMin; x < 92.5; x += 2.5) shore.push([x, C.shoreZ(x)]);
  shore.push([92.5, C.shoreZ(92.5)]);
  const land = canonicalRing([
    ...dm([[xMin, zMin]]), ...simplify(dm(shore), tol), ...dm([[92.5, -107.5], [xMax, -107.5], [xMax, zMin]]),
  ]);
  const top = shore.filter(([x]) => x <= C.BEACH.x1);
  const beach = canonicalRing([
    ...simplify(dm(top.map(([x, z]) => [x, z - C.BEACH.depth])), tol), ...simplify(dm(top), tol).reverse(),
  ]);
  const depth = [];
  for (const level of [-20, -50, -100]) {
    const lines = contours((i, j) => heightGrid[i + j * GRID_W] * SCALE + OFFSET, GRID_W, GRID_H, level / 10)
      .map((l) => dm(l.map(([i, j]) => [xMin + i * STEP, zMin + j * STEP])).filter((p, i, a) => !i || !same(p, a[i - 1])))
      .filter((l) => l.length > 1).map((l) => {
        const closed = same(l[0], l[l.length - 1]);
        if (closed) {
          const r = canonicalRing(l.slice(0, -1));
          return simplify([...r, r[0]], tol);
        }
        return simplify(byZX(l[0], l[l.length - 1]) <= 0 ? l : l.slice().reverse(), tol);
      });
    lines.sort((a, b) => cmp([a[0][1], a[0][0], a.length, ...deltas(a)], [b[0][1], b[0][0], b.length, ...deltas(b)]));
    for (const l of lines) depth.push({ level, line: l });
  }
  return {
    v: 1,
    land: { n: [land.length], xz: deltas(land) },
    beach: { n: [beach.length], xz: deltas(beach) },
    depth: { level: depth.map((d) => d.level), n: depth.map((d) => d.line.length), xz: depth.flatMap((d) => deltas(d.line)) },
  };
}

// ---- manifest -----------------------------------------------------------------------------

const rings = (n) => n.filter((c) => c > 0).length;
const verts = (n) => n.reduce((s, c) => s + Math.abs(c), 0);

/** Record, ring and vertex counts of one section slice. */
function sectionSizes(name, s, q) {
  const from = q === undefined ? 0 : s.q.slice(0, q).reduce((a, b) => a + b, 0);
  const count = q === undefined ? (s.q ? s.q.reduce((a, b) => a + b, 0) : rings(s.n)) : s.q[q];
  if (name === 'surf' || name === 'bld') {
    const starts = [];
    s.n.forEach((c, i) => { if (c > 0) starts.push(i); });
    starts.push(s.n.length);
    const n = s.n.slice(starts[from], starts[from + count]);
    return { [name]: count, [name + 'Rings']: n.length, [name + 'Verts']: verts(n) };
  }
  if (!s.n) return { [name]: count };
  const vertsKey = { kerbs: 'kerbVerts', barriers: 'barrierVerts', decks: 'deckVerts', rail: 'railVerts' }[name];
  return { [name]: count, [vertsKey]: verts(s.n.slice(from, from + count)) };
}

const SECTIONS = ['surf', 'kerbs', 'marks', 'bld', 'trees', 'props', 'barriers', 'parking', 'decks', 'rail'];

function manifestJson(tileFiles, far, roads, paths, places, build) {
  const larger = (into, from) => { for (const [k, v] of Object.entries(from)) into[k] = Math.max(into[k] || 0, v); };
  const max = { tile: {}, quad: {}, quadProps: classes.propType.map(() => 0), quadTrees: classes.treeSpecies.map(() => 0), chunk: {} };
  const total = Object.fromEntries(SECTIONS.map((s) => [s, 0]));
  for (const t of tileFiles) {
    for (const s of SECTIONS) {
      const size = sectionSizes(s, t[s]);
      total[s] += size[s];
      larger(max.tile, size);
      if (s !== 'surf') for (let q = 0; q < 4; q++) larger(max.quad, sectionSizes(s, t[s], q));
    }
    for (const [section, column, out] of [['props', 'type', max.quadProps], ['trees', 'species', max.quadTrees]]) {
      let i = 0;
      for (const n of t[section].q) {
        const tally = {};
        for (const c of t[section][column].slice(i, i + n)) tally[c] = (tally[c] || 0) + 1;
        larger(out, tally);
        i += n;
      }
    }
  }
  max.chunk = { far: far.n.length, farVerts: verts(far.n) };
  const { surf, kerbs, marks, bld, trees, props, barriers, parking, decks, rail } = total;
  return {
    format: 1, name: 'fixture', build, attribution: ATTRIBUTION, source: { overture: 'none', dem: 'none' },
    projection: { lat0: 38.7, lon0: -9.42, kx: 86991, kz: 111010 }, world: C.BOUNDS,
    tileSize: TILE, tilesX: TILES_X, tilesZ: TILES_Z, chunkTiles: CHUNK_TILES,
    chunksX: Math.ceil(TILES_X / CHUNK_TILES), chunksZ: Math.ceil(TILES_Z / CHUNK_TILES), grid,
    terrain: {
      height: { file: 'terrain/height.png' }, overview: { file: 'terrain/overview.png', w: GRID_W - 1, h: GRID_H - 1 }, backdrop: BACKDROP,
    },
    constants: C.CONSTANTS, tiles: tileFiles.flatMap((t) => [t.ix, t.iz]), far: [0, 0],
    counts: {
      tiles: tileFiles.length, farChunks: 1, masses: masses.length, surf, kerbs, marks, bld, trees, props, barriers, parking, decks, rail,
      farBuildings: far.n.length, roadNodes: roads.nodes.flags.length, roadEdges: roads.edges.a.length,
      pathNodes: paths.nodes.xz.length / 2, pathEdges: paths.edges.a.length, zones: places.zones.name.length,
      landmarks: places.landmarks.id.length, facilities: places.facilities.kind.length, anchors: places.anchors.id.length,
    },
    max, classes,
  };
}

// ---- output -------------------------------------------------------------------------------

/** All files of the fixture: relative path → Buffer. */
export function buildFixture() {
  tiles.clear();
  addSurfaces();
  addLines();
  addMarks();
  addBuildings();
  addPoints();
  const tileFiles = [...tiles.values()].sort((a, b) => a.iz - b.iz || a.ix - b.ix).map(tileJson);
  const far = farChunk();
  const roads = roadsJson();
  const paths = pathsJson();
  const places = placesJson();
  const files = new Map();
  const json = (path, data) => files.set(path, Buffer.from(JSON.stringify(data), 'utf8'));
  files.set('terrain/height.png', heightPng());
  files.set('terrain/overview.png', overviewPng());
  files.set('terrain/backdrop.png', backdropPng());
  json('roads.json', roads);
  json('paths.json', paths);
  json('places.json', places);
  json('chart.json', chartJson());
  json('far/f_0_0.json', far);
  for (const t of tileFiles) json(`tiles/t_${t.ix}_${t.iz}.json`, t);
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const list = [...files.keys()].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  const build = sha(list.map((p) => `${p}\n${sha(files.get(p))}\n`).join('')).slice(0, 16);
  json('manifest.json', manifestJson(tileFiles, far, roads, paths, places, build));
  return files;
}

/** Write the fixture to `root`, replacing an earlier fixture there and nothing else. */
export function writeFixture(root) {
  if (existsSync(root) && readdirSync(root).length) {
    const manifest = join(root, 'manifest.json');
    if (!existsSync(manifest) || JSON.parse(readFileSync(manifest, 'utf8')).name !== 'fixture') {
      throw new Error(root + ' is not empty and holds no fixture world');
    }
    rmSync(root, { recursive: true });
  }
  const files = buildFixture();
  for (const [path, data] of files) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), data);
  }
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] || DEFAULT_OUT);
  const files = writeFixture(root);
  const bytes = [...files.values()].reduce((s, b) => s + b.length, 0);
  console.log(`${files.size} files, ${bytes} bytes, build ${JSON.parse(files.get('manifest.json')).build} -> ${root}`);
}
