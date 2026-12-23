/**
 * Tile files → `TileData` (docs/DATA_FORMAT.md 7.12). World metres, metres above sea
 * level, radians. The result is shared and read-only.
 */
import {
  prefix, scaled, sparse, decodePoints, decodeLines, decodeRuns, decodeRings, groundY, ringBounds,
} from './decode.js';

const DEG = Math.PI / 180;
const u8 = (c) => Uint8Array.from(c);

/**
 * Decode one tile file.
 * @param {object} j parsed JSON
 * @param {number} ix
 * @param {number} iz
 * @param {{ bounds: object, tileSize: number, heightAt: Function }} world
 * @returns {object} TileData
 */
export function decodeTile(j, ix, iz, world) {
  const ts = world.tileSize;
  const x0 = world.bounds.xMin + ts * ix;
  const z0 = world.bounds.zMin + ts * iz;
  const lines = (s) => ({ qStart: prefix(s.q), ...decodeLines(s.n, s.xz, x0, z0, 0.1) });
  const points = (s) => {
    const xz = decodePoints(s.xz, x0, z0, 0.1);
    return { count: xz.length / 2, qStart: prefix(s.q), xz, y: groundY(world, xz, s.y || []) };
  };
  const t = { ix, iz, key: ix + '_' + iz, x0, z0, x1: x0 + ts, z1: z0 + ts, empty: false };
  t.surf = { ...decodeRings(j.surf.n, j.surf.xz, x0, z0, 0.1), cls: u8(j.surf.cls) };
  t.surf.bbox = ringBounds(t.surf);
  t.kerbs = { ...lines(j.kerbs), width: scaled(j.kerbs.width, 0.1) };
  const m = j.marks;
  t.marks = {
    count: m.type.length, qStart: prefix(m.q), type: u8(m.type), edge: Uint32Array.from(m.edge),
    s0: scaled(m.s0, 0.1), s1: scaled(m.s1, 0.1), o0: scaled(m.o0, 0.1), o1: scaled(m.o1, 0.1), dir: u8(m.dir),
  };
  t.bld = decodeBuildings(j.bld, x0, z0);
  t.trees = { ...points(j.trees), species: u8(j.trees.species), scale: scaled(j.trees.scale, 0.01) };
  t.props = {
    ...points(j.props), type: u8(j.props.type), heading: scaled(j.props.heading, DEG),
    ref: sparse(j.props.ref, j.props.type.length, -1, Int32Array),
  };
  t.barriers = { ...lines(j.barriers), type: u8(j.barriers.type), height: scaled(j.barriers.height, 0.1) };
  t.parking = { ...points(j.parking), kind: u8(j.parking.kind), heading: scaled(j.parking.heading, DEG) };
  const d = j.decks;
  t.decks = {
    ...lines(d), kind: u8(d.kind), width: scaled(d.width, 0.1),
    endA: u8(d.ends.map((e) => e & 3)), endB: u8(d.ends.map((e) => e >> 2)),
    edge: Int32Array.from(d.edge), y: decodeRuns(d.n, d.y, 0.1),
  };
  const r = j.rail;
  t.rail = { ...lines(r), track: u8(r.track), s0: scaled(r.s0, 0.1), y: decodeRuns(r.n, r.y, 0.1) };
  return t;
}

function decodeBuildings(b, x0, z0) {
  const g = decodeRings(b.n, b.xz, x0, z0, 0.1);
  const n = g.count;
  const party = new Uint8Array(b.xz.length / 2);
  const eave = new Float32Array(n);
  for (let i = 0, w = 0; i < n; i++) {
    const v0 = g.vertStart[g.ringStart[i]];
    const V = g.vertStart[g.ringStart[i + 1]] - v0;
    for (let k = 0; k < V; k++) party[v0 + k] = (b.party[w + (k >>> 5)] >>> (k & 31)) & 1;
    w += Math.ceil(V / 32);
    eave[i] = (b.base[i] + b.height[i]) * 0.1;
  }
  return {
    ...g, qStart: prefix(b.q), party, base: scaled(b.base, 0.1), eave,
    floors: u8(b.floors), kind: u8(b.kind), roof: u8(b.roof), palette: u8(b.palette), style: u8(b.style),
    flags: u8(b.flags), mass: Uint32Array.from(b.mass), ref: sparse(b.ref, n, -1, Int32Array),
  };
}

/** The JSON of a tile without any record. */
function emptyJson() {
  const q = [0, 0, 0, 0];
  const e = [];
  return {
    surf: { cls: e, n: e, xz: e },
    kerbs: { q, width: e, n: e, xz: e },
    marks: { q, type: e, edge: e, s0: e, s1: e, o0: e, o1: e, dir: e },
    bld: {
      q, n: e, xz: e, base: e, height: e, floors: e, kind: e, roof: e, palette: e, style: e, mass: e, flags: e,
      party: e, ref: e,
    },
    trees: { q, xz: e, species: e, scale: e },
    props: { q, type: e, xz: e, heading: e, y: e, ref: e },
    barriers: { q, type: e, height: e, n: e, xz: e },
    parking: { q, kind: e, xz: e, heading: e, y: e },
    decks: { q, kind: e, width: e, ends: e, edge: e, n: e, xz: e, y: e },
    rail: { q, track: e, s0: e, n: e, xz: e, y: e },
  };
}

/** The EMPTY TileData of a tile without a file: every count 0, `empty` true. */
export function emptyTile(ix, iz, world) {
  const t = decodeTile(emptyJson(), ix, iz, world);
  t.empty = true;
  return t;
}
