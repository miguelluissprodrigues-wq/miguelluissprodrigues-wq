/**
 * Checks a data root against docs/DATA_FORMAT.md section 13. Written against the format
 * alone: it decodes the files itself, in integer decimetres, and shares no code with the
 * loader or the generators. All sizes come from the manifest.
 *
 *   node tests/lib/validate-world.mjs <data root> [--all]
 *
 * `validateWorld(root)` returns `{ ok, errors, warnings, skipped, stats }`; an error is
 * `{ rule, file, message }`, rule ids start with the subsection they come from. At most 20
 * errors are listed per rule (`--all`, option `all`: every one); `stats.errorCount` counts them
 * all. Rules that do not apply are listed in `skipped`: those for the real world, which is the one
 * named `costa-do-sol`, and those about roads or anchors in a partial world that has none.
 * Obstacles near an anchor in a tile without a file are not looked for.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, inflateSync } from 'node:zlib';

const PER_RULE = 20;
/** Clear ground around spawn, respawn and meet anchors: 2 m, less 0.1 m for the rounding of both positions; dm. */
const CLEAR_GROUND = 20 - 1;
/** Height above an anchor within which something is in the way, dm. */
const HEADROOM = 20;
const REAL_WORLD = 'costa-do-sol';
const ENUMS = ['surface', 'buildingKind', 'roofType', 'palette', 'style', 'treeSpecies', 'propType', 'barrierType', 'markType',
  'deckKind', 'deckEnd', 'parkingKind', 'roadClass', 'control', 'signalKind', 'pathKind', 'zoneKind', 'landmarkKind',
  'facilityKind', 'anchorKind', 'meetType', 'edgeFlag', 'nodeFlag', 'bldFlag', 'crossingFlag', 'busStopFlag'];
const SURFACES = ['ground', 'sea', 'sand', 'rock', 'lawn', 'meadow', 'scrub', 'forest', 'farmland', 'dirt', 'asphalt', 'pavement',
  'plaza', 'concrete', 'ballast', 'garden', 'golf', 'pitch', 'water', 'dune', 'parking', 'track', 'bare', 'pool', 'gravel', 'cobble'];
const COUNTS = ['tiles', 'farChunks', 'masses', 'surf', 'kerbs', 'marks', 'bld', 'trees', 'props', 'barriers', 'parking', 'decks',
  'rail', 'farBuildings', 'roadNodes', 'roadEdges', 'pathNodes', 'pathEdges', 'zones', 'landmarks', 'facilities', 'anchors'];
const TYPE_RANGE = { u8: [0, 255], u16: [0, 65535], i8: [-128, 127], i16: [-32768, 32767], u32: [0, 4294967295], i32: [-2147483648, 2147483647] };

/** Columns of every tile section in file order: name → type, optionally with the allowed range. */
const TILE_COLUMNS = {
  surf: { cls: 'u8', n: 'i16', xz: 'delta' },
  kerbs: { q: 'q', width: ['u8', 8, 40], n: 'u16', xz: 'delta' },
  marks: { q: 'q', type: 'u8', edge: 'u32', s0: 'u16', s1: 'u16', o0: ['i16', -200, 200], o1: ['i16', -200, 200], dir: ['u8', 0, 1] },
  bld: {
    q: 'q', n: 'i16', xz: 'delta', base: ['i16', -100, 12000], height: ['u16', 20, 1500], floors: ['u8', 0, 40], kind: 'u8', roof: 'u8',
    palette: 'u8', style: 'u8', mass: 'u32', flags: 'u8', party: 'u32', ref: 'sparse',
  },
  trees: { q: 'q', xz: 'u16', species: 'u8', scale: ['u8', 40, 250] },
  props: { q: 'q', type: 'u8', xz: 'u16', heading: ['u16', 0, 359], y: 'sparse', ref: 'sparse' },
  barriers: { q: 'q', type: 'u8', height: ['u8', 3, 120], n: 'u16', xz: 'delta' },
  parking: { q: 'q', kind: 'u8', xz: 'u16', heading: ['u16', 0, 359], y: 'sparse' },
  decks: { q: 'q', kind: 'u8', width: ['u16', 10, 400], ends: ['u8', 0, 15], edge: 'i32', n: 'u16', xz: 'delta', y: 'delta' },
  rail: { q: 'q', track: 'u8', s0: 'u32', n: 'u16', xz: 'delta', y: 'delta' },
};

/** Documented key order of every object that is not a section of columns (2.3, 3.1, 7.1, 8.1, 9–12). */
const ORDER = {
  manifest: ['format', 'name', 'build', 'attribution', 'source', 'projection', 'world', 'tileSize', 'tilesX', 'tilesZ', 'chunkTiles',
    'chunksX', 'chunksZ', 'grid', 'terrain', 'constants', 'tiles', 'far', 'counts', 'max', 'classes'],
  source: ['overture', 'dem'],
  projection: ['lat0', 'lon0', 'kx', 'kz'],
  world: ['xMin', 'xMax', 'zMin', 'zMax'],
  grid: ['step', 'w', 'h', 'scale', 'offset'],
  terrain: ['height', 'overview', 'backdrop'],
  'terrain.overview': ['file', 'w', 'h'],
  'terrain.backdrop': ['file', 'w', 'h', 'xMin', 'zMin', 'size'],
  constants: ['surfMargin', 'kerbHeight', 'deckAbutment', 'pierHeight', 'zonePointRadius', 'farMinArea', 'railGauge'],
  max: ['tile', 'quad', 'quadProps', 'quadTrees', 'chunk'],
  capacities: ['surf', 'surfRings', 'surfVerts', 'kerbs', 'kerbVerts', 'marks', 'bld', 'bldRings', 'bldVerts', 'trees', 'props', 'barriers',
    'barrierVerts', 'parking', 'decks', 'deckVerts', 'rail', 'railVerts'],
  'max.chunk': ['far', 'farVerts'],
  roads: ['v', 'nodes', 'edges', 'names', 'turns', 'controls', 'signals', 'crossings', 'busStops', 'rail'],
  paths: ['v', 'nodes', 'edges'],
  places: ['v', 'zones', 'landmarks', 'facilities', 'anchors'],
  chart: ['v', 'land', 'beach', 'depth'],
  tile: ['v', 'ix', 'iz', ...Object.keys(TILE_COLUMNS)],
  far: ['v', 'cx', 'cz', 'tiles'],                   // its columns follow, checked as a section
};
/** Keys of a class entry: the columns of its table in 3.2; `id name` where there is no table. */
const CLASS_KEYS = {
  surface: 'id name hard family layer mu muWet roll raise color',
  buildingKind: 'id name floorH groundH solid windows roof',
  roofType: 'id name pitch overhang parapet',
  palette: 'id name wall trim roof',
  style: 'id name bay glazing balconies shutters cornice',
  treeSpecies: 'id name trunkR height crownR form evergreen solid',
  propType: 'id name solid shape r h hx hy hz night ref',
  barrierType: 'id name height thickness solid opaque',
  markType: 'id name shape width dash gap double color',
  deckKind: 'id name thickness parapet surface',
  parkingKind: 'id name length width marked fill',
  roadClass: 'id name rank width lanes widthOneWay lanesOneWay speed traffic gradeMax',
  pathKind: 'id name width cost',
  zoneKind: 'id name rank fallback',
  landmarkKind: 'id name generic',
  facilityKind: 'id name map',
};

// ---- integer geometry ---------------------------------------------------------------------

/** Decode one run of `count` delta-coded pairs starting at pair index v. */
function undelta(xz, v, count) {
  const out = new Array(count);
  let x = 0;
  let z = 0;
  for (let i = 0; i < count; i++) {
    x += xz[2 * (v + i)];
    z += xz[2 * (v + i) + 1];
    out[i] = [x, z];
  }
  return out;
}

function lines(n, xz) {
  let v = 0;
  return n.map((c) => {
    const l = undelta(xz, v, c);
    v += c;
    return l;
  });
}

/** Rings grouped per record: [[outer, hole, …], …]. */
function polygons(n, xz) {
  const out = [];
  let v = 0;
  for (const c of n) {
    const r = undelta(xz, v, Math.abs(c));
    v += Math.abs(c);
    if (c > 0 || !out.length) out.push([r]);
    else out[out.length - 1].push(r);
  }
  return out;
}

function runs(n, col) {
  let p = 0;
  return n.map((c) => {
    let y = 0;
    const r = [];
    for (let i = 0; i < c; i++) r.push((y += col[p++]));
    return r;
  });
}

function area2(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return a;
}

function centroid(r) {
  const [ox, oz] = r[0];
  let a = 0;
  let x = 0;
  let z = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const px = r[j][0] - ox;
    const pz = r[j][1] - oz;
    const qx = r[i][0] - ox;
    const qz = r[i][1] - oz;
    const c = px * qz - qx * pz;
    a += c;
    x += (px + qx) * c;
    z += (pz + qz) * c;
  }
  return [ox + x / (3 * a), oz + z / (3 * a)];
}

function inRing(r, x, z) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[i];
    const [bx, bz] = r[j];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
const inPolygon = (rings, x, z) => rings.reduce((s, r) => s !== inRing(r, x, z), false);

function segDist(px, pz, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz;
  const t = l2 ? Math.min(1, Math.max(0, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2)) : 0;
  return { d: Math.hypot(px - a[0] - t * dx, pz - a[1] - t * dz), t };
}

/** Nearest point of a polyline: distance and arc length. */
function project(line, px, pz) {
  let best = { d: Infinity, s: 0 };
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const l = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    const h = segDist(px, pz, line[i - 1], line[i]);
    if (h.d < best.d) best = { d: h.d, s: s + h.t * l };
    s += l;
  }
  return best;
}

const length = (line) => line.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);

/** Point, and direction, at arc length s. */
function at(line, s) {
  for (let i = 1; ; i++) {
    const dx = line[i][0] - line[i - 1][0];
    const dz = line[i][1] - line[i - 1][1];
    const l = Math.hypot(dx, dz);
    if (s <= l || i === line.length - 1) {
      const t = Math.min(1, Math.max(0, s / l));
      return { x: line[i - 1][0] + dx * t, z: line[i - 1][1] + dz * t, dx: dx / l, dz: dz / l };
    }
    s -= l;
  }
}

/** Value of a per-vertex scalar at arc length s. */
function valueAt(line, y, s) {
  for (let i = 1; ; i++) {
    const l = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    if (s <= l || i === line.length - 1) return y[i - 1] + (y[i] - y[i - 1]) * Math.min(1, Math.max(0, s / l));
    s -= l;
  }
}

const orient = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const onSeg = (a, b, p) => Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0])
  && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);

function segsTouch(a, b, c, d) {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && onSeg(a, b, c)) || (o2 === 0 && onSeg(a, b, d)) || (o3 === 0 && onSeg(c, d, a)) || (o4 === 0 && onSeg(c, d, b));
}

/** First crossing pair of non-adjacent edges of a set of rings, or null. Sweep over x. */
function selfTouch(rings) {
  const segs = [];
  rings.forEach((r, ri) => r.forEach((a, i) => {
    const b = r[(i + 1) % r.length];
    segs.push({ a, b, ri, i, n: r.length, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]) });
  }));
  segs.sort((p, q) => p.x0 - q.x0);
  let active = [];
  for (const s of segs) {
    active = active.filter((o) => o.x1 >= s.x0);
    for (const o of active) {
      if (o.z1 < s.z0 || o.z0 > s.z1) continue;
      const next = o.ri === s.ri && ((o.i + 1) % o.n === s.i || (s.i + 1) % o.n === o.i);
      if (next) {                                   // neighbours share one vertex; they must not fold back
        const [p, q] = (o.i + 1) % o.n === s.i ? [o, s] : [s, o];
        if (o.n > 2 && orient(p.a, p.b, q.b) === 0
          && (p.a[0] - p.b[0]) * (q.b[0] - p.b[0]) + (p.a[1] - p.b[1]) * (q.b[1] - p.b[1]) > 0) return p.b;
      } else if (segsTouch(o.a, o.b, s.a, s.b)) {
        return s.a;
      }
    }
    active.push(s);
  }
  return null;
}

/** Whether a polygon shares area with an axis-aligned rectangle. */
function meetsRect(ring, x0, z0, x1, z1) {
  let r = ring;
  for (const [axis, lim, sign] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) {
    const out = [];
    r.forEach((p, i) => {
      const n = r[(i + 1) % r.length];
      const a = (p[axis] - lim) * sign;
      const b = (n[axis] - lim) * sign;
      if (a > 0) out.push(p);
      if ((a > 0 && b < 0) || (a < 0 && b > 0)) {
        const t = a / (a - b);
        out.push([p[0] + (n[0] - p[0]) * t, p[1] + (n[1] - p[1]) * t]);
      } else if (a === 0) out.push(p);
    });
    r = out;
    if (r.length < 3) return false;
  }
  return Math.abs(area2(r)) > 1e-6;
}

const cmp = (a, b) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return a.length - b.length;
};

// ---- PNG ----------------------------------------------------------------------------------

function readPng(buf, fail) {
  if (buf.length < 8 || buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return fail('not a PNG file'), null;
  let head = null;
  const idat = [];
  const order = [];
  let p = 8;
  while (p + 12 <= buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    if (p + 12 + len > buf.length) return fail('truncated chunk ' + type), null;
    if (crc32(buf.subarray(p + 4, p + 8 + len)) !== buf.readUInt32BE(p + 8 + len)) fail('bad CRC in ' + type);
    const body = buf.subarray(p + 8, p + 8 + len);
    order.push(type);
    if (type === 'IHDR') head = body;
    if (type === 'IDAT') idat.push(body);
    p += 12 + len;
  }
  if (p !== buf.length) fail('bytes after the last chunk');
  if (!/^IHDR (IDAT )+IEND$/.test(order.join(' '))) fail('chunks are ' + [...new Set(order)].join(', '));
  if (!head || !idat.length) return null;
  const [w, h] = [head.readUInt32BE(0), head.readUInt32BE(4)];
  const channels = { 2: 3, 6: 4 }[head[9]];
  if (head[8] !== 8 || !channels || head[10] || head[11] || head[12]) return fail('not 8-bit RGB/RGBA, non-interlaced'), null;
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch (e) {
    return fail('IDAT does not inflate: ' + e.message), null;
  }
  const stride = w * channels;
  if (raw.length !== h * (1 + stride)) return fail(`inflated size ${raw.length}, expected ${h * (1 + stride)}`), null;
  const data = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    if (f > 4) return fail('unknown row filter'), null;
    for (let i = 0; i < stride; i++) {
      const o = y * stride + i;
      const a = i >= channels ? data[o - channels] : 0;
      const b = y ? data[o - stride] : 0;
      const c = y && i >= channels ? data[o - stride - channels] : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = b;
      else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) {
        const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      data[o] = raw[y * (stride + 1) + 1 + i] + pred;
    }
  }
  return { w, h, channels, data };
}

/** Pixel size of a WebP, PNG or JPEG header, or null. */
function imageSize(b) {
  if (b.toString('latin1', 1, 4) === 'PNG') return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (kind === 'VP8L') {
      const v = b.readUInt32LE(21);
      return [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1];
    }
    if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let p = 2; p + 9 < b.length;) {
      if (b[p + 1] >= 0xc0 && b[p + 1] <= 0xc3) return [b.readUInt16BE(p + 7), b.readUInt16BE(p + 5)];
      p += 2 + b.readUInt16BE(p + 2);
    }
  }
  return null;
}

// ---- the checks ---------------------------------------------------------------------------

/**
 * @param {string} root data root
 * @param {{ gameDesign?: string, all?: boolean }} [opts] path of GAME_DESIGN.md for the anchor
 *   list; `all`: list every error, not only the first 20 of each rule
 */
export function validateWorld(root, opts = {}) {
  const errors = [];
  const warnings = [];
  const skipped = [];
  const perRule = {};
  let errorCount = 0;
  const fail = (rule, file, message) => {
    errorCount++;
    perRule[rule] = (perRule[rule] || 0) + 1;
    if (opts.all || perRule[rule] <= PER_RULE) errors.push({ rule, file, message });
  };
  const warn = (rule, file, message) => warnings.push({ rule, file, message });
  const stats = {};
  const finish = () => {
    stats.errorCount = errorCount;
    stats.perRule = perRule;
    return { ok: errorCount === 0, errors, warnings, skipped, stats };
  };

  // Files present.
  const files = new Map();
  const walk = (dir, prefix) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(dir, e.name), prefix + e.name + '/');
      else files.set(prefix + e.name, statSync(join(dir, e.name)).size);
    }
  };
  walk(root, '');
  const text = new Map();
  const read = (path) => readFileSync(join(root, path));
  const readJson = (path) => {
    if (!files.has(path)) {
      fail('13.1 files', path, 'missing');
      return null;
    }
    const s = read(path).toString('utf8');
    text.set(path, s);
    let j;
    try {
      j = JSON.parse(s);
    } catch (e) {
      fail('2.3 json', path, e.message);
      return null;
    }
    // Serialising again gives the same bytes: no whitespace, minimal numbers, no escapes.
    if (JSON.stringify(j) !== s) fail('2.3 json', path, 'not in the canonical serialisation (whitespace, number form or escapes)');
    return j;
  };

  /** The keys present stand in the documented order. Missing ones are reported elsewhere, unknown ones are ignored (2.3). */
  const keyOrder = (file, name, object, order) => {
    if (!object || typeof object !== 'object') return;
    const got = Object.keys(object).filter((k) => order.includes(k));
    const want = order.filter((k) => got.includes(k));
    const i = got.findIndex((k, n) => k !== want[n]);
    if (i >= 0) fail('2.3 json', file, `${name}: key "${got[i]}" stands where "${want[i]}" belongs`);
  };

  const m = readJson('manifest.json');
  if (!m) return finish();
  for (const k of ORDER.manifest) {
    if (m[k] === undefined) {
      fail('13.2 manifest', 'manifest.json', 'missing key ' + k);
      return finish();
    }
  }
  const real = m.name === REAL_WORLD;
  /** Run the check of a rule of the real world; `part` = [records it is about, their name]. */
  const realOnly = (rule, check, part = [1]) => {
    if (!real) skipped.push({ rule, reason: `real world only; this data root is named "${m.name}"` });
    else if (!part[0]) skipped.push({ rule, reason: 'this data root holds no ' + part[1] });
    else check();
  };

  checkManifestOrder();
  checkManifest();
  const { classes } = m;
  if (ENUMS.some((e) => !Array.isArray(classes[e]))) return finish();
  const id = (kind, name) => classes[kind].findIndex((c) => c.name === name);
  const bit = (kind, name) => 1 << id(kind, name);
  const W = { x0: m.world.xMin * 10, x1: m.world.xMax * 10, z0: m.world.zMin * 10, z1: m.world.zMax * 10 };
  const T = m.tileSize * 10;
  const inWorld = ([x, z]) => x >= W.x0 && x <= W.x1 && z >= W.z0 && z <= W.z1;

  checkFiles();
  const raster = checkRasters();
  if (!raster) return finish();
  const heightAt = (X, Z) => {                      // world dm → metres
    const { step, w, h, scale, offset } = m.grid;
    const fx = (X / 10 - m.world.xMin) / step;
    const fz = (Z / 10 - m.world.zMin) / step;
    const i = Math.min(Math.max(Math.floor(fx), 0), w - 2);
    const j = Math.min(Math.max(Math.floor(fz), 0), h - 2);
    const u = Math.min(Math.max(fx - i, 0), 1);
    const v = Math.min(Math.max(fz - j, 0), 1);
    const H = (a, b) => raster[a + b * w] * scale + offset;
    return u + v <= 1 ? H(i, j) + u * (H(i + 1, j) - H(i, j)) + v * (H(i, j + 1) - H(i, j))
      : H(i + 1, j + 1) + (1 - u) * (H(i, j + 1) - H(i + 1, j + 1)) + (1 - v) * (H(i + 1, j) - H(i + 1, j + 1));
  };

  const roads = readJson('roads.json');
  const paths = readJson('paths.json');
  const places = readJson('places.json');
  const chart = readJson('chart.json');
  if (!roads || !paths || !places || !chart) return finish();
  for (const [path, j] of [['roads.json', roads], ['paths.json', paths], ['places.json', places], ['chart.json', chart]]) {
    if (j.v !== m.format) fail('2.3 version', path, `v is ${j.v}`);
    keyOrder(path, 'top level', j, ORDER[path.slice(0, -5)]);
  }

  // ---- column checks shared by all files

  /** Checks presence, order (2.3), integer type and range of the columns of one section. */
  function columns(file, name, section, spec) {
    if (!section || typeof section !== 'object') {
      fail('13.4 columns', file, 'missing section ' + name);
      return false;
    }
    const got = Object.keys(section).filter((k) => spec[k]);
    keyOrder(file, name, section, Object.keys(spec));
    if (got.length !== Object.keys(spec).length) {
      fail('13.4 columns', file, `${name}: columns ${got.join()}, expected ${Object.keys(spec).join()}`);
      return false;
    }
    let ok = true;
    for (const [k, s] of Object.entries(spec)) {
      const [type, lo, hi] = Array.isArray(s) ? s : [s];
      const col = section[k];
      if (!Array.isArray(col)) {
        if (type !== 'object') fail('13.4 columns', file, `${name}.${k} is not an array`);
        ok = ok && type === 'object';
        continue;
      }
      const isString = type === 'string';
      const [min, max] = lo !== undefined ? [lo, hi] : type === 'q' ? [0, 65535] : TYPE_RANGE[type] || TYPE_RANGE.i32;
      const bad = col.findIndex((v) => (isString ? typeof v !== 'string' : !Number.isInteger(v) || v < min || v > max));
      if (bad >= 0) {
        fail('13.4 columns', file, `${name}.${k}[${bad}] = ${JSON.stringify(col[bad])} is not ${isString ? 'a string' : `an integer in ${min}…${max}`}`);
        ok = false;
      }
      if (type === 'q' && col.length !== 4) {
        fail('13.4 quadrants', file, `${name}.q has ${col.length} entries`);
        ok = false;
      }
    }
    return ok;
  }
  const lengths = (file, name, section, n, keys) => {
    let ok = true;
    for (const [k, per] of Object.entries(keys)) {
      if (section[k].length !== n * per) {
        fail('13.4 lengths', file, `${name}.${k} has ${section[k].length} values, expected ${n * per}`);
        ok = false;
      }
    }
    return ok;
  };
  const sum = (a) => a.reduce((s, v) => s + Math.abs(v), 0);
  const sparseMap = (file, name, col, n) => {
    const map = new Map();
    if (col.length % 2) fail('13.4 sparse', file, `${name} has odd length`);
    for (let i = 0; i + 1 < col.length; i += 2) {
      if (col[i] < 0 || col[i] >= n || (i && col[i] <= col[i - 2])) fail('13.4 sparse', file, `${name}: index ${col[i]} out of order or range`);
      map.set(col[i], col[i + 1]);
    }
    return map;
  };
  const classIds = (file, name, col, kind) => {
    const bad = col.findIndex((v) => v >= classes[kind].length);
    if (bad >= 0) fail('13.4 classes', file, `${name}[${bad}] = ${col[bad]} is no ${kind}`);
  };
  const flagBits = (file, name, col, kind) => {
    const all = (1 << classes[kind].length) - 1;
    const bad = col.findIndex((v) => v & ~all);
    if (bad >= 0) fail('13.4 classes', file, `${name}[${bad}] = ${col[bad]} uses an undefined ${kind} bit`);
  };
  const sorted = (rule, file, name, keys) => {
    for (let i = 1; i < keys.length; i++) {
      if (cmp(keys[i - 1], keys[i]) > 0) {
        fail(rule, file, `${name}: record ${i} is out of order`);
        return;
      }
    }
  };
  function checkRings(file, name, list, unit = 10) {
    list.forEach((rings, i) => rings.forEach((r, k) => {
      const where = `${name}[${i}] ring ${k}`;
      const zero = r.some((p, j) => { const q = r[(j + 1) % r.length]; return p[0] === q[0] && p[1] === q[1]; });
      if (zero) {
        fail('13.4 rings', file, where + ': zero-length edge');
        return;
      }
      const A = area2(r);
      if (k ? A <= 0 : A >= 0) fail('13.4 rings', file, where + ': wrong orientation');
      if (Math.abs(A) / 2 < 0.05 * unit * unit) fail('13.4 rings', file, where + ': area below 0.05 m²');
      if (r.some((p) => p[1] < r[0][1] || (p[1] === r[0][1] && p[0] < r[0][0]))) fail('13.4 rings', file, where + ': does not start at its canonical vertex');
      if (k && !inRing(rings[0], r[0][0], r[0][1])) fail('13.4 rings', file, where + ': hole outside its outer ring');
      if (k === 0) {
        const x = selfTouch(rings);
        if (x) fail('13.4 rings', file, `${name}[${i}]: rings cross or touch at ${x}`);
      }
    }));
  }
  function ringColumns(file, name, n, xz) {
    if (n.some((c) => Math.abs(c) < 3)) return fail('13.4 rings', file, name + ': ring with fewer than 3 vertices'), false;
    if (n.length && n[0] < 0) return fail('13.4 rings', file, name + ': starts with a hole'), false;
    if (xz.length !== 2 * sum(n)) return fail('13.4 lengths', file, `${name}.xz has ${xz.length} values, expected ${2 * sum(n)}`), false;
    return true;
  }
  function checkLines(file, name, list) {
    list.forEach((l, i) => {
      const seen = new Map();
      l.forEach((p, k) => {
        const key = p[0] + ',' + p[1];
        if (k && p[0] === l[k - 1][0] && p[1] === l[k - 1][1]) fail('13.4 polylines', file, `${name}[${i}]: zero-length segment`);
        else if (seen.has(key) && !(k === l.length - 1 && seen.get(key) === 0)) fail('13.4 polylines', file, `${name}[${i}]: repeated vertex`);
        if (!seen.has(key)) seen.set(key, k);
      });
    });
  }
  function lineColumns(file, name, n, xz) {
    if (n.some((c) => c < 2)) return fail('13.4 polylines', file, name + ': fewer than 2 vertices'), false;
    if (xz.length !== 2 * sum(n)) return fail('13.4 lengths', file, `${name}.xz has ${xz.length} values, expected ${2 * sum(n)}`), false;
    return true;
  }

  // ---- order of work: places and graphs first, tiles refer to them

  const road = checkRoads();
  checkPaths();
  const place = checkPlaces();
  checkChart();
  if (!road || !place) return finish();
  const tiles = checkTiles();
  const farCount = checkFar();
  checkTotals();
  return finish();

  // ---- 13.2

  function checkManifestOrder() {
    const f = 'manifest.json';
    keyOrder(f, 'top level', m, ORDER.manifest);
    for (const k of ['source', 'projection', 'world', 'grid', 'terrain', 'constants', 'max']) keyOrder(f, k, m[k], ORDER[k]);
    for (const k of ['overview', 'backdrop']) keyOrder(f, 'terrain.' + k, m.terrain[k], ORDER['terrain.' + k]);
    keyOrder(f, 'counts', m.counts, COUNTS);
    for (const k of ['tile', 'quad']) keyOrder(f, 'max.' + k, m.max[k], ORDER.capacities);
    keyOrder(f, 'max.chunk', m.max.chunk, ORDER['max.chunk']);
    keyOrder(f, 'classes', m.classes, ENUMS);
    for (const e of ENUMS) {
      if (!Array.isArray(m.classes[e])) continue;
      const order = (CLASS_KEYS[e] || 'id name').split(' ');
      m.classes[e].forEach((c, i) => keyOrder(f, `classes.${e}[${i}]`, c, order));
    }
  }

  function checkManifest() {
    const bad = (msg) => fail('13.2 manifest', 'manifest.json', msg);
    if (m.format !== 1) bad('format is ' + m.format);
    const { xMin, xMax, zMin, zMax } = m.world;
    if (!(xMin < xMax && zMin < zMax)) bad('empty world rectangle');
    // The size, not the bounds: the fixture lies at -400…600.
    if ((xMax - xMin) % m.tileSize || (zMax - zMin) % m.tileSize) bad('width and depth of the world are not multiples of tileSize');
    const expect = {
      tilesX: (xMax - xMin) / m.tileSize, tilesZ: (zMax - zMin) / m.tileSize,
      chunksX: Math.ceil(m.tilesX / m.chunkTiles), chunksZ: Math.ceil(m.tilesZ / m.chunkTiles),
    };
    for (const [k, v] of Object.entries(expect)) if (m[k] !== v) bad(`${k} is ${m[k]}, expected ${v}`);
    if (m.grid.w !== (xMax - xMin) / m.grid.step + 1 || m.grid.h !== (zMax - zMin) / m.grid.step + 1) bad('grid size');
    for (const [k, nx, nz] of [['tiles', m.tilesX, m.tilesZ], ['far', m.chunksX, m.chunksZ]]) {
      const a = m[k];
      for (let i = 0; i < a.length; i += 2) {
        if (!(a[i] >= 0 && a[i] < nx && a[i + 1] >= 0 && a[i + 1] < nz)) bad(`${k}: ${a[i]}_${a[i + 1]} out of range`);
        if (i && !(a[i + 1] > a[i - 1] || (a[i + 1] === a[i - 1] && a[i] > a[i - 2]))) bad(`${k}: not sorted or duplicate at ${a[i]}_${a[i + 1]}`);
      }
    }
    if (Object.keys(m.classes).sort().join() !== ENUMS.slice().sort().join()) bad('classes: enumerations missing or unknown');
    for (const e of ENUMS) {
      const list = m.classes[e];
      if (!Array.isArray(list)) continue;
      if (list.some((c, i) => c.id !== i)) bad(`classes.${e}: id differs from index`);
      if (new Set(list.map((c) => c.name)).size !== list.length) bad(`classes.${e}: duplicate name`);
      if (list.some((c) => !/^[a-z][A-Za-z0-9]*$/.test(c.name))) bad(`classes.${e}: malformed name`);
    }
    const names = (e) => (m.classes[e] || []).map((c) => c.name);
    if (names('surface').join() !== SURFACES.join()) bad('classes.surface: names differ from the format');
    for (const c of m.classes.buildingKind || []) if (!names('roofType').includes(c.roof)) bad(`buildingKind ${c.name}: no roofType ${c.roof}`);
    for (const c of m.classes.deckKind || []) if (!names('surface').includes(c.surface)) bad(`deckKind ${c.name}: no surface ${c.surface}`);
    if (m.constants.kerbHeight !== m.classes.surface?.[SURFACES.indexOf('pavement')]?.raise) bad('kerbHeight differs from the pavement raise');
    const sha = (b) => createHash('sha256').update(b).digest('hex');
    const list = [...files.keys()].filter((p) => p !== 'manifest.json').sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    const build = sha(list.map((p) => `${p}\n${sha(read(p))}\n`).join('')).slice(0, 16);
    if (m.build !== build) fail('13.2 build', 'manifest.json', `build is ${m.build}, the files hash to ${build}`);
  }

  // ---- 13.1

  function checkFiles() {
    const expected = new Set(['manifest.json', m.terrain.height.file, m.terrain.overview.file, m.terrain.backdrop.file, 'roads.json',
      'paths.json', 'places.json', 'chart.json']);
    for (let i = 0; i < m.tiles.length; i += 2) expected.add(`tiles/t_${m.tiles[i]}_${m.tiles[i + 1]}.json`);
    for (let i = 0; i < m.far.length; i += 2) expected.add(`far/f_${m.far[i]}_${m.far[i + 1]}.json`);
    for (const f of expected) if (!files.has(f)) fail('13.1 files', f, 'missing');
    for (const f of files.keys()) {
      if (!expected.has(f)) fail('13.1 files', f, 'unexpected file');
      if (!/\.(json|png|webp|jpg)$/.test(f)) fail('13.1 files', f, 'extension not allowed');
    }
    const size = (test) => [...files].reduce((s, [f, b]) => (test(f) ? s + b : s), 0);
    const total = size(() => true);
    stats.files = files.size;
    stats.bytes = total;
    stats.tileBytes = size((f) => f.startsWith('tiles/'));
    stats.farBytes = size((f) => f.startsWith('far/'));
    const over = (f, value, max, what) => { if (value > max) fail('13.1 budgets', f, `${what}: ${value} > ${max}`); };
    over('.', files.size, 420, 'file count');
    over('.', total, 50331648, 'total bytes');
    for (const [f, b] of files) {
      if (f !== m.terrain.height.file) over(f, b, 4194304, 'bytes');
      if (f.startsWith('tiles/')) over(f, b, 600000, 'tile bytes');
    }
    if (stats.tileBytes > 25e6) warn('13.1 budgets', 'tiles/', `tile files total ${stats.tileBytes} bytes`);
    const h = files.get(m.terrain.height.file) || 0;
    over(m.terrain.height.file, h, 6291456, 'bytes');
    if (h > 4194304) warn('13.1 budgets', m.terrain.height.file, `${h} bytes, above 4 MiB`);
    over(m.terrain.overview.file, files.get(m.terrain.overview.file) || 0, 1.2e6, 'bytes');
    over('chart.json', files.get('chart.json') || 0, 400000, 'bytes');
    over('far/', stats.farBytes, 4e6, 'bytes');
  }

  // ---- 13.3

  function checkRasters() {
    const { height, overview, backdrop } = m.terrain;
    const { scale, offset } = m.grid;
    const v0 = Math.round(-offset / scale);
    const png = (file, w, h, channels) => {
      if (!files.has(file)) return null;
      const p = readPng(read(file), (msg) => fail('13.3 png', file, msg));
      if (!p) return null;
      if (p.w !== w || p.h !== h) return fail('13.3 png', file, `size ${p.w} × ${p.h}, expected ${w} × ${h}`), null;
      if (channels && p.channels !== channels) fail('13.3 png', file, `${p.channels} channels, expected ${channels}`);
      return p;
    };
    const o = files.has(overview.file) ? imageSize(read(overview.file)) : null;
    if (o && (o[0] !== overview.w || o[1] !== overview.h)) fail('13.3 overview', overview.file, `size ${o}, manifest says ${overview.w},${overview.h}`);
    if (files.has(overview.file) && !o) fail('13.3 overview', overview.file, 'unreadable image header');
    if (overview.w !== m.grid.w - 1 || overview.h !== m.grid.h - 1) fail('13.3 overview', 'manifest.json', 'overview is not (gridW - 1) × (gridH - 1)');

    const b = png(backdrop.file, backdrop.w, backdrop.h, 4);
    if (b) {
      const sea = v0 - Math.round(5 / scale);
      for (let p = 0; p < b.w * b.h; p++) {
        const v = b.data[4 * p] * 256 + b.data[4 * p + 1];
        const land = b.data[4 * p + 2];
        const bad = b.data[4 * p + 3] !== 255 ? 'alpha' : land !== 0 && land !== 255 ? 'land mask' : (land === 0) !== (v === sea) ? 'sea level'
          : land && v <= v0 ? 'land height' : '';
        if (bad) {
          fail('13.3 backdrop', backdrop.file, `${bad} at pixel ${p % b.w},${Math.floor(p / b.w)}`);
          break;
        }
      }
    }

    const g = png(height.file, m.grid.w, m.grid.h, 3);
    if (!g) return null;
    const out = new Uint16Array(g.w * g.h);
    const deepest = v0 - Math.round(15 / scale);
    for (let p = 0; p < out.length; p++) {
      const v = g.data[p * g.channels] * 256 + g.data[p * g.channels + 1];
      const cover = g.data[p * g.channels + 2];
      out[p] = v;
      const bad = cover >= classes.surface.length ? `cover class ${cover}` : v === v0 ? 'height exactly 0'
        : (cover === 1) !== (v < v0) ? `cover ${cover} with height ${(v * scale + offset).toFixed(2)}` : v < deepest ? 'below -15 m' : '';
      if (bad) fail('13.3 height', height.file, `${bad} at node ${p % g.w},${Math.floor(p / g.w)}`);
    }
    return out;
  }

  // ---- 13.6 shared by both graphs

  function decodeEdges(file, e, nodes) {
    let p = 0;
    return e.a.map((a, i) => {
      const line = [nodes[a]];
      for (let k = 0; k < e.n[i]; k++, p++) {
        const l = line[line.length - 1];
        line.push([l[0] + e.xz[2 * p], l[1] + e.xz[2 * p + 1]]);
      }
      line.push(nodes[e.b[i]]);
      return line;
    });
  }
  function graphGeometry(file, g) {
    const nodes = [];
    for (let i = 0; i < g.nodes.xz.length; i += 2) nodes.push([g.nodes.xz[i], g.nodes.xz[i + 1]]);
    const e = g.edges;
    const E = e.a.length;
    nodes.forEach((p, i) => {
      if (!inWorld(p)) fail('13.6 nodes', file, `node ${i} outside the world`);
      if (i && cmp([nodes[i - 1][1], nodes[i - 1][0]], [p[1], p[0]]) >= 0) fail('13.6 nodes', file, `node ${i} out of order or coincident`);
    });
    const badEnd = e.a.findIndex((a, i) => a >= nodes.length || e.b[i] >= nodes.length || a === e.b[i]);
    if (badEnd >= 0) return fail('13.6 edges', file, `edge ${badEnd}: invalid end nodes`), null;
    if (!lengths(file, 'edges', e, sum(e.n), { xz: 2 })) return null;
    const edgeLines = decodeEdges(file, e, nodes);
    edgeLines.forEach((l, i) => {
      if (l.some((p, k) => k && p[0] === l[k - 1][0] && p[1] === l[k - 1][1])) fail('13.6 edges', file, `edge ${i}: zero-length segment`);
      if (!l.every(inWorld)) fail('13.6 edges', file, `edge ${i} leaves the world`);
    });
    const yOf = new Map();
    let need = 0;
    e.yEdge.forEach((k, i) => {
      if (k >= E || (i && k <= e.yEdge[i - 1])) fail('13.6 heights', file, `yEdge[${i}] = ${k} out of range or order`);
      else need += e.n[k] + 2;
    });
    if (e.y.length !== need) fail('13.6 heights', file, `y has ${e.y.length} values, expected ${need}`);
    else runs(e.yEdge.map((k) => e.n[k] + 2), e.y).forEach((r, i) => yOf.set(e.yEdge[i], r));
    return { nodes, lines: edgeLines, len: edgeLines.map(length), yOf };
  }

  function checkRoads() {
    const f = 'roads.json';
    const e = roads.edges;
    const ok = [
      columns(f, 'nodes', roads.nodes, { xz: 'i32', flags: 'u8' }),
      columns(f, 'edges', e, {
        a: 'u32', b: 'u32', n: 'u16', xz: 'i32', cls: 'u8', name: 'u16', lanesF: ['u8', 1, 4], lanesB: ['u8', 0, 4], speed: ['u8', 0, 120],
        width: ['u16', 28, 200], flags: 'u16', level: ['i8', -3, 3], ctlF: 'u8', ctlR: 'u8', yEdge: 'u32', y: 'i16',
      }),
      columns(f, 'top level', roads, { names: 'string', turns: 'u32' }),
      columns(f, 'controls', roads.controls, { de: 'u32', s: 'u16', kind: ['u8', 2, 3] }),
      columns(f, 'signals', roads.signals, { kind: 'u8', ref: 'u32', n: 'u8', de: 'u32', group: ['u8', 0, 1] }),
      columns(f, 'crossings', roads.crossings, { edge: 'u32', s: 'u16', flags: 'u8' }),
      columns(f, 'busStops', roads.busStops, { edge: 'u32', s: 'u16', flags: 'u8' }),
      columns(f, 'rail', roads.rail, { n: 'u16', xz: 'i32', y: 'i16', stations: 'object' }),
      columns(f, 'rail.stations', roads.rail.stations, { track: 'u8', s: 'u32', name: 'u16' }),
    ].every(Boolean);
    if (!ok) return null;
    const N = roads.nodes.flags.length;
    const E = e.a.length;
    if (!lengths(f, 'nodes', roads.nodes, N, { xz: 2 })) return null;
    const one = Object.fromEntries(['b', 'n', 'cls', 'name', 'lanesF', 'lanesB', 'speed', 'width', 'flags', 'level', 'ctlF', 'ctlR'].map((k) => [k, 1]));
    if (!lengths(f, 'edges', e, E, one)) return null;
    const { controls: ctl, signals: sig, crossings: cro, busStops: bus, rail } = roads;
    if (![lengths(f, 'controls', ctl, ctl.de.length, { s: 1, kind: 1 }), lengths(f, 'signals', sig, sig.kind.length, { ref: 1, n: 1 }),
      lengths(f, 'signals', sig, sum(sig.n), { de: 1, group: 1 }), lengths(f, 'crossings', cro, cro.edge.length, { s: 1, flags: 1 }),
      lengths(f, 'busStops', bus, bus.edge.length, { s: 1, flags: 1 }), lengths(f, 'rail', rail, sum(rail.n), { xz: 2, y: 1 }),
      lengths(f, 'rail.stations', rail.stations, rail.stations.track.length, { s: 1, name: 1 })].every(Boolean)) return null;
    classIds(f, 'edges.cls', e.cls, 'roadClass');
    classIds(f, 'edges.ctlF', e.ctlF, 'control');
    classIds(f, 'edges.ctlR', e.ctlR, 'control');
    classIds(f, 'signals.kind', sig.kind, 'signalKind');
    flagBits(f, 'nodes.flags', roads.nodes.flags, 'nodeFlag');
    flagBits(f, 'edges.flags', e.flags, 'edgeFlag');
    flagBits(f, 'crossings.flags', cro.flags, 'crossingFlag');
    flagBits(f, 'busStops.flags', bus.flags, 'busStopFlag');
    const g = graphGeometry(f, roads);
    if (!g) return null;

    const F = Object.fromEntries(classes.edgeFlag.map((c) => [c.name, 1 << c.id]));
    const NF = Object.fromEntries(classes.nodeFlag.map((c) => [c.name, 1 << c.id]));
    const K = Object.fromEntries(classes.control.map((c) => [c.name, c.id]));
    const permitted = (de) => de >= 0 && de < 2 * E && !((de & 1) && e.flags[de >> 1] & F.oneway);
    const start = (de) => (de & 1 ? e.b : e.a)[de >> 1];
    const end = (de) => (de & 1 ? e.a : e.b)[de >> 1];
    const maxS = (edge) => Math.ceil(g.len[edge] - 1e-6);

    for (let i = 0; i < E; i++) {
      const fl = e.flags[i];
      if ((e.lanesB[i] === 0) !== !!(fl & F.oneway)) fail('13.6 edges', f, `edge ${i}: lanesB and flag oneway disagree`);
      if (fl & F.roundabout && !(fl & F.oneway)) fail('13.6 edges', f, `edge ${i}: two-way roundabout edge`);
      if (fl & F.narrow && (e.lanesF[i] !== 1 || e.lanesB[i] !== 1)) fail('13.6 edges', f, `edge ${i}: narrow edge without 1 + 1 lanes`);
      if (!!(fl & F.bridge || e.level[i] !== 0) !== g.yOf.has(i)) fail('13.6 heights', f, `edge ${i}: y must exist exactly for bridge or level ≠ 0`);
      if (e.name[i] >= roads.names.length) fail('13.6 names', f, `edge ${i}: no name ${e.name[i]}`);
      if (e.speed[i] === 0 && !(fl & F.circuit)) fail('13.6 edges', f, `edge ${i}: no speed limit outside the circuit`);
    }
    if (roads.names[0] !== '') fail('13.6 names', f, 'names[0] is not ""');
    if (new Set(roads.names).size !== roads.names.length) fail('13.6 names', f, 'duplicate names');

    const incident = Array.from({ length: N }, () => []);
    const arriving = Array.from({ length: N }, () => []);
    for (let i = 0; i < E; i++) {
      incident[e.a[i]].push(i);
      incident[e.b[i]].push(i);
      arriving[e.b[i]].push(2 * i);
      if (permitted(2 * i + 1)) arriving[e.a[i]].push(2 * i + 1);
    }

    // Signals.
    const signalled = new Set();
    const crossingSignals = new Map();
    let at0 = 0;
    sig.kind.forEach((kind, i) => {
      const de = sig.de.slice(at0, at0 + sig.n[i]);
      const group = sig.group.slice(at0, at0 + sig.n[i]);
      at0 += sig.n[i];
      if (de.some((d) => !permitted(d))) fail('13.6 signals', f, `signal ${i}: invalid approach`);
      if (kind === id('signalKind', 'junction')) {
        if (sig.ref[i] >= N) return fail('13.6 signals', f, `signal ${i}: no node ${sig.ref[i]}`);
        if (cmp([...de].sort((a, b) => a - b), arriving[sig.ref[i]].slice().sort((a, b) => a - b)) !== 0) {
          fail('13.6 signals', f, `signal ${i}: approaches differ from the edges arriving at node ${sig.ref[i]}`);
        }
        if (!(roads.nodes.flags[sig.ref[i]] & NF.signal)) fail('13.6 signals', f, `signal ${i}: node ${sig.ref[i]} lacks flag signal`);
        de.forEach((d) => signalled.add(d));
      } else {
        const c = sig.ref[i];
        if (c >= cro.edge.length) return fail('13.6 signals', f, `signal ${i}: no crossing ${c}`);
        if (crossingSignals.has(c)) fail('13.6 signals', f, `crossing ${c} has two signals`);
        crossingSignals.set(c, i);
        if (!(cro.flags[c] & bit('crossingFlag', 'signal'))) fail('13.6 signals', f, `crossing ${c} lacks flag signal`);
        const want = [2 * cro.edge[c], 2 * cro.edge[c] + 1].filter(permitted);
        if (cmp([...de].sort((a, b) => a - b), want) !== 0 || group.some((v) => v)) fail('13.6 signals', f, `signal ${i}: approaches of its crossing`);
      }
      return undefined;
    });
    cro.flags.forEach((v, c) => {
      if (v & bit('crossingFlag', 'signal') && !crossingSignals.has(c)) fail('13.6 signals', f, `crossing ${c}: flag signal without a signal`);
    });

    // Controls.
    const recorded = new Map();
    ctl.de.forEach((de, i) => {
      if (!permitted(de)) return fail('13.6 controls', f, `control ${i}: direction ${de} is not permitted`);
      if (ctl.s[i] > maxS(de >> 1)) fail('13.6 controls', f, `control ${i}: s beyond the edge`);
      recorded.set(de, ctl.kind[i]);
      const v = (de & 1 ? e.ctlR : e.ctlF)[de >> 1];
      if (v !== ctl.kind[i] && !(v === K.roundabout && ctl.kind[i] === K.giveWay)) fail('13.6 controls', f, `control ${i} disagrees with ctl of ${de}`);
      return undefined;
    });
    sorted('13.6 controls', f, 'controls', ctl.de.map((de, i) => [de, ctl.s[i]]));
    const rank = (de) => classes.roadClass[e.cls[de >> 1]].rank;
    for (let de = 0; de < 2 * E; de++) {
      const v = (de & 1 ? e.ctlR : e.ctlF)[de >> 1];
      const n = end(de);
      const deg = incident[n].length;
      const nf = roads.nodes.flags[n];
      const bad = (msg) => fail('13.6 ctl', f, `directed edge ${de}: ${msg} (ctl ${classes.control[v]?.name})`);
      if (!permitted(de)) {
        if (v !== K.noEntry) bad('expected noEntry');
        continue;
      }
      if (v === K.noEntry) bad('noEntry in a permitted direction');
      const isEnd = deg === 1 || !!(nf & (NF.worldEdge | NF.garage));
      if ((v === K.end) !== isEnd) bad(isEnd ? 'expected end' : 'end at a through node');
      if (isEnd) continue;
      if ((v === K.signal) !== signalled.has(de)) bad('signal does not match the junction signals');
      const enters = !!(nf & NF.ring) && !(e.flags[de >> 1] & F.roundabout);
      if ((v === K.roundabout) !== (enters && !signalled.has(de))) bad('roundabout does not match the ring');    // a junction signal there wins
      const others = arriving[n].filter((o) => o >> 1 !== de >> 1);
      const best = Math.min(Infinity, ...others.map(rank));
      if (v === K.free && deg >= 3 && !(e.flags[de >> 1] & F.roundabout) && best < rank(de)) bad('free although a better road arrives');
      if (v === K.yieldRight && best !== rank(de)) bad('yieldRight without an approach of equal best rank');
      const better = incident[n].some((o) => o !== de >> 1 && classes.roadClass[e.cls[o]].rank < rank(de));
      if (v === K.giveWay && !recorded.has(de) && !better) bad('giveWay without a record or a better road');
      if (v === K.stop && !recorded.has(de)) bad('stop without a record');
      if (deg === 2 && (v === K.yieldRight || (v === K.giveWay && !recorded.has(de)))) bad('expected free at a degree-2 node');
    }

    // Turns.
    if (roads.turns.length % 2) fail('13.6 turns', f, 'odd length');
    const turnKeys = [];
    for (let i = 0; i + 1 < roads.turns.length; i += 2) {
      const [p, q] = [roads.turns[i], roads.turns[i + 1]];
      turnKeys.push([p, q]);
      if (!permitted(p) || !permitted(q)) fail('13.6 turns', f, `turn ${p} → ${q}: direction not permitted`);
      else if (end(p) !== start(q)) fail('13.6 turns', f, `turn ${p} → ${q}: edges do not meet`);
    }
    sorted('13.6 turns', f, 'turns', turnKeys);

    for (const [name, c] of [['crossings', cro], ['busStops', bus]]) {
      c.edge.forEach((k, i) => {
        if (k >= E) fail('13.6 records', f, `${name}[${i}]: no edge ${k}`);
        else if (c.s[i] > maxS(k)) fail('13.6 records', f, `${name}[${i}]: s ${c.s[i]} beyond edge ${k}`);
      });
      sorted('13.6 records', f, name, c.edge.map((k, i) => [k, c.s[i]]));
    }

    // Railway.
    if (!lineColumns(f, 'rail', rail.n, rail.xz)) return null;
    const tracks = lines(rail.n, rail.xz);
    checkLines(f, 'rail', tracks);
    if (!tracks.flat().every(inWorld)) fail('13.6 rail', f, 'track leaves the world');
    const trackLen = tracks.map(length);
    rail.stations.track.forEach((t, i) => {
      if (t >= tracks.length || rail.stations.s[i] > Math.ceil(trackLen[t])) fail('13.6 rail', f, `station ${i}: not on a track`);
      if (rail.stations.name[i] >= roads.names.length) fail('13.6 rail', f, `station ${i}: no name`);
    });

    realOnly('13.6 at least 170 roundabout rings', () => {
      const next = new Map();
      for (let i = 0; i < E; i++) if (e.flags[i] & F.roundabout) next.set(e.a[i], [...(next.get(e.a[i]) || []), i]);
      const parent = new Map();
      const root0 = (x) => { while (parent.get(x) !== undefined && parent.get(x) !== x) x = parent.get(x); return x; };
      for (const list of next.values()) for (const i of list) {
        const [a, b] = [root0(e.a[i]), root0(e.b[i])];
        parent.set(a, a);
        parent.set(b, a);
      }
      const rings = new Set([...parent.keys()].map(root0)).size;
      stats.roundaboutRings = rings;
      if (rings < 170) fail('13.6 roundabouts', f, `${rings} roundabout rings`);
    }, [E, 'road edges']);
    return { ...g, E, F, maxS, tracks, trackY: runs(rail.n, rail.y), trackLen };
  }

  function checkPaths() {
    const f = 'paths.json';
    const e = paths.edges;
    if (!columns(f, 'nodes', paths.nodes, { xz: 'i32' }) || !columns(f, 'edges', e, {
      a: 'u32', b: 'u32', n: 'u16', xz: 'i32', kind: 'u8', width: ['u8', 8, 120], ref: 'sparse', yEdge: 'u32', y: 'i16',
    })) return;
    const E = e.a.length;
    if (!lengths(f, 'edges', e, E, { b: 1, n: 1, kind: 1, width: 1 })) return;
    classIds(f, 'edges.kind', e.kind, 'pathKind');
    const g = graphGeometry(f, paths);
    sorted('13.6 edges', f, 'edges', e.a.map((a, i) => [a, e.b[i]]));
    const ref = sparseMap(f, 'edges.ref', e.ref, E);
    e.kind.forEach((k, i) => {
      if (k === id('pathKind', 'crossing') && !ref.has(i)) fail('13.6 paths', f, `crossing edge ${i} has no ref`);
    });
    for (const [i, c] of ref) {
      if (c < 0 || c >= roads.crossings.edge.length) fail('13.8 references', f, `edge ${i}: no crossing ${c}`);
      else if (![id('pathKind', 'crossing'), id('pathKind', 'underpass')].includes(e.kind[i])) fail('13.6 paths', f, `edge ${i}: ref on a ${classes.pathKind[e.kind[i]].name}`);
    }
    stats.pathEdges = g ? E : 0;
  }

  // ---- 13.7

  function checkPlaces() {
    const f = 'places.json';
    const { zones: z, landmarks: l, facilities: fa, anchors: a } = places;
    if (![columns(f, 'zones', z, { name: 'string', kind: 'u8', label: 'i32', area: 'u32', rings: 'u16', n: 'i16', xz: 'i32' }),
      columns(f, 'landmarks', l, { id: 'string', kind: 'u8', name: 'string', xz: 'i32', radius: 'u16' }),
      columns(f, 'facilities', fa, { kind: 'u8', xz: 'i32', heading: ['u16', 0, 359] }),
      columns(f, 'anchors', a, { id: 'string', kind: 'u8', type: 'u8', xz: 'i32', heading: ['u16', 0, 359], zone: 'i16', y: 'sparse' })].every(Boolean)) return null;
    if (![lengths(f, 'zones', z, z.name.length, { kind: 1, label: 2, area: 1, rings: 1 }),
      lengths(f, 'landmarks', l, l.id.length, { kind: 1, name: 1, xz: 2, radius: 1 }),
      lengths(f, 'facilities', fa, fa.kind.length, { xz: 2, heading: 1 }),
      lengths(f, 'anchors', a, a.id.length, { kind: 1, type: 1, xz: 2, heading: 1, zone: 1 })].every(Boolean)) return null;
    classIds(f, 'zones.kind', z.kind, 'zoneKind');
    classIds(f, 'landmarks.kind', l.kind, 'landmarkKind');
    classIds(f, 'facilities.kind', fa.kind, 'facilityKind');
    classIds(f, 'anchors.kind', a.kind, 'anchorKind');
    classIds(f, 'anchors.type', a.type, 'meetType');
    if (z.n.length !== sum(z.rings)) return fail('13.7 zones', f, `rings sum to ${sum(z.rings)}, n has ${z.n.length}`), null;
    if (z.n.length && !ringColumns(f, 'zones', z.n, z.xz)) return null;
    const flat = [];
    let v = 0;
    for (const c of z.n) {
      flat.push(undelta(z.xz, v, Math.abs(c)));
      v += Math.abs(c);
    }
    let r0 = 0;
    const zoneRings = z.rings.map((count, i) => {
      const own = flat.slice(r0, r0 + count);
      const n = z.n.slice(r0, r0 + count);
      r0 += count;
      if (count && n[0] < 0) fail('13.7 zones', f, `zone ${i} starts with a hole`);
      if ((z.area[i] === 0) !== (count === 0)) fail('13.7 zones', f, `zone ${i}: area ${z.area[i]} with ${count} rings`);
      if (!own.flat().every(inWorld)) fail('13.7 zones', f, `zone ${i} leaves the world`);
      const polys = [];
      own.forEach((r, k) => (n[k] > 0 || !polys.length ? polys.push([r]) : polys[polys.length - 1].push(r)));
      checkRings(f, `zones[${i}]`, polys);
      return own;
    });
    sorted('13.7 zones', f, 'zones', z.name.map((n, i) => [z.kind[i], n, z.label[2 * i], z.label[2 * i + 1]]));
    const zoneAt = (X, Z) => {
      const hits = z.name.map((_, i) => i).filter((i) => z.rings[i] && inPolygon(zoneRings[i], X, Z)).sort((p, q) => z.area[p] - z.area[q] || p - q);
      const own = hits.find((i) => !classes.zoneKind[z.kind[i]].fallback);
      if (own !== undefined) return own;
      const dist = (i) => Math.hypot(z.label[2 * i] - X, z.label[2 * i + 1] - Z) / 10;
      const near = z.name.map((_, i) => i).filter((i) => !z.rings[i] && dist(i) <= m.constants.zonePointRadius).sort((p, q) => dist(p) - dist(q) || p - q)[0];
      return near ?? hits[0] ?? -1;
    };

    for (const [name, s] of [['landmarks', l], ['anchors', a]]) {
      if (new Set(s.id).size !== s.id.length) fail('13.7 ids', f, name + ': duplicate id');
      s.id.forEach((x) => { if (!/^[a-z0-9_.]+$/.test(x)) fail('13.7 ids', f, `${name}: malformed id "${x}"`); });
      sorted('13.7 ids', f, name, s.id.map((x) => [x]));
    }
    l.name.forEach((n, i) => {
      if ((n === '') !== classes.landmarkKind[l.kind[i]].generic) fail('13.7 landmarks', f, `landmark ${l.id[i]}: name "${n}"`);
    });
    sorted('13.7 facilities', f, 'facilities', fa.kind.map((k, i) => [k, fa.xz[2 * i + 1], fa.xz[2 * i]]));
    for (const [name, s] of [['landmarks', l], ['facilities', fa], ['anchors', a]]) {
      for (let i = 0; i < s.xz.length; i += 2) if (!inWorld([s.xz[i], s.xz[i + 1]])) fail('13.7 positions', f, `${name}[${i / 2}] outside the world`);
    }
    sparseMap(f, 'anchors.y', a.y, a.id.length);
    a.id.forEach((x, i) => {
      if (!x.startsWith(classes.anchorKind[a.kind[i]].name + '.')) fail('13.7 anchors', f, `${x}: prefix differs from its kind`);
      if ((a.type[i] !== 0) !== (a.kind[i] === id('anchorKind', 'meet'))) fail('13.7 anchors', f, `${x}: type ${a.type[i]}`);
      const want = zoneAt(a.xz[2 * i], a.xz[2 * i + 1]);
      if (a.zone[i] !== want) fail('13.7 anchors', f, `${x}: zone ${a.zone[i]}, zoneAt gives ${want}`);
    });
    realOnly('13.7 every anchor of GAME_DESIGN.md section 9 is present', () => {
      const doc = opts.gameDesign || fileURLToPath(new URL('../../docs/GAME_DESIGN.md', import.meta.url));
      if (!existsSync(doc)) return warn('13.7 anchors', f, 'GAME_DESIGN.md not found: anchor list not checked');
      const section = readFileSync(doc, 'utf8').split(/^## 9\b.*$/m)[1]?.split(/^## /m)[0] || '';
      const wanted = new Set(section.split('\n').filter((s) => s.startsWith('|')).flatMap((s) => s.split('|')[1].match(/`[a-z]+\.[a-z0-9_]+`/g) || []));
      if (!wanted.size) fail('13.7 anchors', f, 'no anchor ids found in GAME_DESIGN.md section 9');
      for (const w of wanted) if (!a.id.includes(w.slice(1, -1))) fail('13.7 anchors', f, `anchor ${w} is missing`);
      return undefined;
    }, [a.id.length, 'anchors']);
    return { anchors: a, landmarks: l };
  }

  function checkChart() {
    const f = 'chart.json';
    for (const name of ['land', 'beach']) {
      const s = chart[name];
      if (!columns(f, name, s, { n: 'i16', xz: 'i32' }) || !ringColumns(f, name, s.n, s.xz)) continue;
      const list = polygons(s.n, s.xz);
      checkRings(f, name, list);
      if (!list.flat(2).every(inWorld)) fail('13.7 chart', f, name + ' leaves the world');
      sorted('13.7 chart', f, name, list.map((r) => [area2(r[0])]));     // outer areas are negative: ascending
    }
    const d = chart.depth;
    if (!columns(f, 'depth', d, { level: 'i16', n: 'u16', xz: 'i32' }) || !lineColumns(f, 'depth', d.n, d.xz)
      || !lengths(f, 'depth', d, d.n.length, { level: 1 })) return;
    const list = lines(d.n, d.xz);
    checkLines(f, 'depth', list);
    if (!list.flat().every(inWorld)) fail('13.7 chart', f, 'depth leaves the world');
    if (d.level.some((v) => ![-20, -50, -100].includes(v))) fail('13.7 chart', f, 'undefined depth level');
    sorted('13.7 chart', f, 'depth', d.level.map((v, i) => [-v, list[i][0][1], list[i][0][0], d.n[i]]));
  }

  // ---- 13.4, 13.5, 13.8

  function checkTiles() {
    const totals = Object.fromEntries(Object.keys(TILE_COLUMNS).map((k) => [k, 0]));
    const max = { tile: {}, quad: {}, quadProps: classes.propType.map(() => 0), quadTrees: classes.treeSpecies.map(() => 0) };
    const larger = (into, k, v) => { into[k] = Math.max(into[k] || 0, v); };
    const masses = new Map();                       // mass → { file, first, main, rings: [] }
    const partyMids = [];
    const cutEnds = new Map();
    const refCheck = (ok, file, msg) => { if (!ok) fail('13.8 references', file, msg); };
    const roadNode = new Set(road.nodes.map((p) => p.join()));
    const decksAll = [];
    const riders = [];                              // props, slots with an explicit y
    let meets = [];
    /** Anchors where someone or something is put down: X, Z, height Y, all dm. */
    const anchorY = new Map();
    for (let i = 0; i + 1 < place.anchors.y.length; i += 2) anchorY.set(place.anchors.y[i], place.anchors.y[i + 1]);
    const arrivals = place.anchors.id.map((name, i) => ({ name, i, X: place.anchors.xz[2 * i], Z: place.anchors.xz[2 * i + 1] }))
      .filter(({ i }) => ['spawn', 'respawn', 'meet'].includes(classes.anchorKind[place.anchors.kind[i]]?.name))
      .map((a) => ({ ...a, Y: anchorY.get(a.i) ?? 10 * heightAt(a.X, a.Z) }));
    if (!road.E) skipped.push({ rule: '13.5, 13.8 edges and nodes of road decks', reason: 'this data root holds no road edges' });
    realOnly('13.7 no meet anchor on a garden', () => {
      meets = place.anchors.id.map((_, i) => i).filter((i) => place.anchors.kind[i] === id('anchorKind', 'meet'));
    });

    for (let k = 0; k < m.tiles.length; k += 2) {
      const [ix, iz] = [m.tiles[k], m.tiles[k + 1]];
      const f = `tiles/t_${ix}_${iz}.json`;
      const t = readJson(f);
      if (t) checkTile(t, ix, iz, f);
    }
    checkMasses();
    checkCutEnds();
    checkRiders();
    return { totals, max, massCount: masses.size };

    function checkTile(t, ix, iz, f) {
      if (t.v !== m.format || t.ix !== ix || t.iz !== iz) fail('13.5 tile', f, 'v, ix or iz do not match');
      if (Object.keys(TILE_COLUMNS).some((k) => !t[k])) {
        fail('13.4 columns', f, 'sections missing');
        return;
      }
      keyOrder(f, 'top level', t, ORDER.tile);
      if (/"[^"]*"/.test(text.get(f).replace(/"[A-Za-z0-9]+":/g, ''))) fail('13.1 strings', f, 'string value in a tile file');
      text.delete(f);
      for (const [name, spec] of Object.entries(TILE_COLUMNS)) if (!columns(f, name, t[name], spec)) return;
      const x0 = W.x0 + T * ix;
      const z0 = W.z0 + T * iz;
      const world = (p) => [x0 + p[0], z0 + p[1]];
      const quadOf = ([x, z]) => (x >= T / 2 ? 1 : 0) + 2 * (z >= T / 2 ? 1 : 0);

      // Decode every section; per record its first vertex, and the integers that order it.
      const shape = {};
      const count = {};
      for (const name of Object.keys(TILE_COLUMNS)) {
        const s = t[name];
        if (name === 'surf' || name === 'bld') {
          if (!ringColumns(f, name, s.n, s.xz)) return;
          shape[name] = polygons(s.n, s.xz);
        } else if (s.n) {
          if (!lineColumns(f, name, s.n, s.xz)) return;
          shape[name] = lines(s.n, s.xz);
        } else if (s.xz) {
          shape[name] = undeltaAbsolute(s.xz);
        } else {
          shape[name] = s.type;
        }
        count[name] = shape[name].length;
        const perRecord = Object.fromEntries(Object.entries(TILE_COLUMNS[name])
          .filter(([c, ty]) => !['q', 'n', 'xz', 'party'].includes(c) && ty !== 'sparse' && ty !== 'delta').map(([c]) => [c, 1]));
        if (!lengths(f, name, s, count[name], perRecord)) return;
        if (s.q && sum(s.q) !== count[name]) {
          fail('13.4 quadrants', f, `${name}: q sums to ${sum(s.q)}, ${count[name]} records`);
          return;
        }
        if ((name === 'decks' || name === 'rail') && !lengths(f, name, s, sum(s.n), { y: 1 })) return;
        totals[name] += count[name];
      }
      if (!Object.values(count).some(Boolean)) fail('13.1 files', f, 'tile without any record');
      const quad = {};
      for (const name of Object.keys(TILE_COLUMNS)) {
        if (name !== 'surf') quad[name] = t[name].q.flatMap((n, q) => new Array(n).fill(q));
      }
      classIds(f, 'surf.cls', t.surf.cls, 'surface');
      classIds(f, 'marks.type', t.marks.type, 'markType');
      classIds(f, 'trees.species', t.trees.species, 'treeSpecies');
      classIds(f, 'props.type', t.props.type, 'propType');
      classIds(f, 'barriers.type', t.barriers.type, 'barrierType');
      classIds(f, 'parking.kind', t.parking.kind, 'parkingKind');
      classIds(f, 'decks.kind', t.decks.kind, 'deckKind');
      for (const [c, kind] of [['kind', 'buildingKind'], ['roof', 'roofType'], ['palette', 'palette'], ['style', 'style']]) classIds(f, 'bld.' + c, t.bld[c], kind);
      flagBits(f, 'bld.flags', t.bld.flags, 'bldFlag');

      // Capacities.
      const verts = { surf: 'surfVerts', kerbs: 'kerbVerts', bld: 'bldVerts', barriers: 'barrierVerts', decks: 'deckVerts', rail: 'railVerts' };
      for (const name of Object.keys(TILE_COLUMNS)) {
        const rings = name === 'surf' || name === 'bld';
        const vertsOf = (r) => (rings ? r.reduce((s, g) => s + g.length, 0) : r.length);
        const tally = (into, list) => {
          larger(into, name, list.length);
          if (rings) larger(into, name + 'Rings', list.reduce((s, r) => s + r.length, 0));
          if (verts[name]) larger(into, verts[name], list.reduce((s, r) => s + vertsOf(r), 0));
        };
        tally(max.tile, shape[name]);
        if (name !== 'surf') for (let q = 0; q < 4; q++) tally(max.quad, shape[name].filter((_, i) => quad[name][i] === q));
      }
      for (const [name, col, into] of [['props', 'type', max.quadProps], ['trees', 'species', max.quadTrees]]) {
        const tally = new Map();
        t[name][col].forEach((c, i) => tally.set(4 * c + quad[name][i], (tally.get(4 * c + quad[name][i]) || 0) + 1));
        for (const [key, n] of tally) into[key >> 2] = Math.max(into[key >> 2], n);
      }

      // Quadrants and coordinate ranges.
      const wrongQuad = (name, i) => fail('13.4 quadrants', f, `${name}[${i}] lies outside quadrant ${quad[name][i]}`);
      for (const name of ['trees', 'props', 'parking']) {
        shape[name].forEach((p, i) => {
          if (Math.max(...p) > T) fail('13.5 range', f, `${name}[${i}] outside the tile`);
          if (quadOf(p) !== quad[name][i]) wrongQuad(name, i);
        });
      }
      for (const name of ['kerbs', 'barriers', 'decks', 'rail']) {
        shape[name].forEach((l, i) => {
          const q = quad[name][i];
          const [qx, qz] = [(q & 1) * (T / 2), (q >> 1) * (T / 2)];
          if (l.some(([x, z]) => x < qx || x > qx + T / 2 || z < qz || z > qz + T / 2)) wrongQuad(name, i);
        });
        checkLines(f, name, shape[name]);
      }
      shape.bld.forEach((r, i) => { if (quadOf(centroid(r[0])) !== quad.bld[i]) wrongQuad('bld', i); });
      const margin = m.constants.surfMargin * 10;
      shape.surf.forEach((r, i) => {
        if (r.flat().some(([x, z]) => Math.min(x, z) < -margin || Math.max(x, z) > T + margin)) fail('13.5 range', f, `surf[${i}] outside the margin`);
        if (t.surf.cls[i] === 1) fail('13.5 surf', f, `surf[${i}] is sea`);
        if (!meetsRect(r[0], 0, 0, T, T)) fail('13.5 surf', f, `surf[${i}] lies only in the margin`);
      });
      checkRings(f, 'surf', shape.surf);
      checkRings(f, 'bld', shape.bld);

      // Orders (section 14 rule 4).
      const first = (p) => [p[1], p[0]];
      sorted('14 order', f, 'surf', shape.surf.map((r, i) => [classes.surface[t.surf.cls[i]]?.layer, t.surf.cls[i], ...first(r[0][0]), r.flat().length]));
      sorted('14 order', f, 'kerbs', shape.kerbs.map((l, i) => [quad.kerbs[i], ...first(l[0]), l.length]));
      sorted('14 order', f, 'barriers', shape.barriers.map((l, i) => [quad.barriers[i], t.barriers.type[i], ...first(l[0]), l.length]));
      sorted('14 order', f, 'decks', shape.decks.map((l, i) => [quad.decks[i], t.decks.kind[i], ...first(l[0]), l.length]));
      sorted('14 order', f, 'marks', t.marks.type.map((c, i) => [quad.marks[i], t.marks.edge[i], t.marks.s0[i], c, t.marks.o0[i]]));
      sorted('14 order', f, 'bld', shape.bld.map((r, i) => [quad.bld[i], t.bld.mass[i], ...first(r[0][0])]));
      for (const [name, c] of [['trees', 'species'], ['props', 'type'], ['parking', 'kind']]) {
        sorted('14 order', f, name, shape[name].map((p, i) => [quad[name][i], t[name][c][i], ...first(p)]));
      }
      sorted('14 order', f, 'rail', shape.rail.map((l, i) => [quad.rail[i], t.rail.track[i], t.rail.s0[i]]));

      // Kerbs: a pavement polygon on the left.
      const pavements = shape.surf.filter((_, i) => t.surf.cls[i] === SURFACES.indexOf('pavement')).map((r) => ({ r, b: bounds(r[0]) }));
      shape.kerbs.forEach((l, i) => {
        let best = 1;
        const seg = (j) => Math.hypot(l[j][0] - l[j - 1][0], l[j][1] - l[j - 1][1]);
        for (let j = 2; j < l.length; j++) if (seg(j) > seg(best)) best = j;
        const [a, b] = [l[best - 1], l[best]];
        const o = Math.min(t.kerbs.width[i] / 2, 4) / seg(best);
        const [x, z] = [(a[0] + b[0]) / 2 + (b[1] - a[1]) * o, (a[1] + b[1]) / 2 - (b[0] - a[0]) * o];
        if (!pavements.some((p) => x >= p.b[0] && x <= p.b[2] && z >= p.b[1] && z <= p.b[3] && inPolygon(p.r, x, z))) {
          fail('13.5 kerbs', f, `kerb ${i}: no pavement on its left`);
        }
      });

      // Marks.
      t.marks.type.forEach((c, i) => {
        const [e, s0, s1, o0, o1, dir] = ['edge', 's0', 's1', 'o0', 'o1', 'dir'].map((k) => t.marks[k][i]);
        const where = `mark ${i}`;
        if (e >= road.E) return refCheck(false, f, `${where}: no edge ${e}`);
        if (s1 < s0 || s1 > road.maxS(e)) fail('13.5 marks', f, `${where}: s ${s0}…${s1} on edge ${e} of ${road.len[e].toFixed(1)} dm`);
        const sh = classes.markType[c]?.shape;
        const ok = sh === 'line' ? s0 < s1 && dir === 0 : sh === 'band' ? s0 < s1 && o0 < o1 : s0 === s1 && o0 === o1;
        if (!ok) fail('13.5 marks', f, `${where}: breaks the rules of shape ${sh}`);
        if (Math.max(Math.abs(o0), Math.abs(o1)) > roads.edges.width[e] / 2 + 10) fail('13.5 marks', f, `${where}: offset beyond the carriageway`);
        const p = at(road.lines[e], (s0 + s1) / 2);
        const q = quad.marks[i];
        const [qx, qz] = [x0 + (q & 1) * (T / 2), z0 + (q >> 1) * (T / 2)];
        const tol = 1;                              // s is rounded to 1 dm
        if (p.x < qx - tol || p.x > qx + T / 2 + tol || p.z < qz - tol || p.z > qz + T / 2 + tol) wrongQuad('marks', i);
        return undefined;
      });

      // Buildings.
      const b = t.bld;
      const ref = sparseMap(f, 'bld.ref', b.ref, count.bld);
      const V = shape.bld.map((r) => r.reduce((s, g) => s + g.length, 0));
      const words = V.reduce((s, n) => s + Math.ceil(n / 32), 0);
      if (b.party.length !== words) {
        fail('13.5 party', f, `party has ${b.party.length} words, expected ${words}`);
      } else {
        let w = 0;
        shape.bld.forEach((rings, i) => {
          let v = 0;
          const isParty = (n) => (b.party[w + (n >>> 5)] >>> (n & 31)) & 1;
          for (const r of rings) {
            r.forEach((p, j) => {
              const n = r[(j + 1) % r.length];
              if (isParty(v++)) partyMids.push({ f, i, mass: b.mass[i], p: world([(p[0] + n[0]) / 2, (p[1] + n[1]) / 2]), own: rings });
            });
          }
          for (; v < 32 * Math.ceil(V[i] / 32); v++) if (isParty(v)) fail('13.5 party', f, `building ${i}: bit ${v} set beyond its ${V[i]} vertices`);
          w += Math.ceil(V[i] / 32);
        });
      }
      const B = Object.fromEntries(classes.bldFlag.map((c) => [c.name, 1 << c.id]));
      shape.bld.forEach((rings, i) => {
        const where = `building ${i}`;
        const fl = b.flags[i];
        const annex = !!(fl & B.annex);
        if (V[i] > 512) fail('13.5 bld', f, `${where}: ${V[i]} vertices`);
        if (rings[0].flat().some((v) => Math.abs(v) > 30000)) fail('13.5 range', f, `${where}: vertex out of range`);
        const [bx0, bz0, bx1, bz1] = bounds(rings[0]);
        if (bx1 - bx0 > 2400 || bz1 - bz0 > 2400) fail('13.5 bld', f, `${where}: bounding box above 240 m`);
        if (b.mass[i] >= m.counts.masses) fail('13.5 bld', f, `${where}: mass ${b.mass[i]}`);
        if (annex && !(b.floors[i] === 1 && b.roof[i] === id('roofType', 'flat') && b.style[i] === id('style', 'blank'))) fail('13.5 bld', f, `${where}: annex is not 1 floor, flat, blank`);
        if ((b.floors[i] === 0) !== (b.kind[i] === id('buildingKind', 'canopy'))) fail('13.5 bld', f, `${where}: floors 0 is for canopies only`);
        const lm = !!(fl & B.landmark);
        const ve = !!(fl & B.venue);
        if (lm && ve) fail('13.5 bld', f, `${where}: both landmark and venue`);
        if (ref.has(i) !== (lm || ve)) fail('13.5 bld', f, `${where}: ref without flag, or flag without ref`);
        else if (lm) refCheck(ref.get(i) >= 0 && ref.get(i) < place.landmarks.id.length, f, `${where}: no landmark ${ref.get(i)}`);
        else if (ve) refCheck(place.anchors.kind[ref.get(i)] === id('anchorKind', 'venue'), f, `${where}: no venue anchor ${ref.get(i)}`);
        const look = [b.kind[i], b.palette[i]].join();
        const main = annex ? null : [b.floors[i], b.roof[i], b.style[i]].join();
        const M = masses.get(b.mass[i]);
        if (!M) masses.set(b.mass[i], { look, main, parts: [{ f, i, r: rings[0].map(world) }] });
        else {
          if (M.look !== look || (main && M.main && M.main !== main)) fail('13.5 bld', f, `${where}: differs from the rest of mass ${b.mass[i]}`);
          M.main ||= main;
          M.parts.push({ f, i, r: rings[0].map(world) });
        }
      });
      checkArrivals(t, shape, x0, z0, f);
      for (const a of meets) {
        const [X, Z] = [place.anchors.xz[2 * a] - x0, place.anchors.xz[2 * a + 1] - z0];
        if (X < 0 || Z < 0 || X >= T || Z >= T) continue;
        // with a metre to spare on every side: the game looks the surface up in cells of 1 m
        const on = [[0, 0], [10, 0], [-10, 0], [0, 10], [0, -10]].map(([dx, dz]) =>
          shape.surf.reduce((c, r, i) => (inPolygon(r, X + dx, Z + dz) ? t.surf.cls[i] : c), -1));
        const garden = SURFACES.indexOf('garden');
        if (on[0] === garden) fail('13.7 anchors', 'places.json', `${place.anchors.id[a]} lies on a garden`);
        else if (on.includes(garden)) fail('13.7 anchors', 'places.json', `${place.anchors.id[a]} lies less than 1 m from a garden`);
      }

      // Props and slots.
      const pref = sparseMap(f, 'props.ref', t.props.ref, count.props);
      for (const [i, v] of pref) {
        const kind = classes.propType[t.props.type[i]]?.ref;
        if (kind === 'none') fail('13.5 props', f, `prop ${i}: ref on a ${classes.propType[t.props.type[i]].name}`);
        else if (kind === 'signal') refCheck(v >= 0 && v >> 2 < roads.signals.kind.length && (v & 3) <= 2, f, `prop ${i}: no signal group ${v}`);
        else refCheck(v >= 0 && v < place.anchors.id.length, f, `prop ${i}: no anchor ${v}`);
      }
      for (const name of ['props', 'parking']) {
        for (const [i, y] of sparseMap(f, name + '.y', t[name].y, count[name])) riders.push({ f, name, i, p: world(shape[name][i]), y });
      }

      // Decks.
      const deckY = runs(t.decks.n, t.decks.y);
      shape.decks.forEach((local, i) => {
        const line = local.map(world);
        const y = deckY[i];
        const kind = classes.deckKind[t.decks.kind[i]]?.name;
        const ends = [t.decks.ends[i] & 3, t.decks.ends[i] >> 2].map((v) => classes.deckEnd[v].name);
        const where = `deck ${i}`;
        const L = length(line);
        /** Whether the first or last `metres10` dm lie on the terrain; ±5 cm, plus the rounding of the height raster. */
        const onTerrain = (side, metres10) => {
          for (let q = 0; q <= Math.min(metres10, L); q += 5) {
            const s = side ? L - q : q;
            const c = at(line, s);
            const gap = valueAt(line, y, s) / 10 - heightAt(c.x, c.z);
            if (Math.abs(gap) > 0.05 + m.grid.scale / 2 + 1e-6) {
              fail('13.5 decks', f, `${where}: ${gap.toFixed(2)} m off the terrain ${q / 10} m into its abutment`);
              return;
            }
          }
        };
        decksAll.push({ line, y, half: t.decks.width[i] / 2 });
        ends.forEach((state, side) => {
          const p = side ? line[line.length - 1] : line[0];
          if (state === 'abutment' && kind !== 'pier') onTerrain(side, m.constants.deckAbutment * 10);
          if (state === 'cut') {
            const [lx, lz] = side ? local[local.length - 1] : local[0];
            if (lx % (T / 2) && lz % (T / 2) && !roadNode.has(p.join()) && road.E) fail('13.5 decks', f, `${where}: cut end at ${p} is on no quadrant line or road node`);
            if (p[0] === W.x0 || p[0] === W.x1 || p[1] === W.z0 || p[1] === W.z1) return;     // the world ends here
            const key = [t.decks.kind[i], ...p, side ? y[y.length - 1] : y[0]].join();
            cutEnds.set(key, [...(cutEnds.get(key) || []), { f, where }]);
          }
        });
        if (kind === 'pier' && y.some((v) => v !== Math.round(m.constants.pierHeight * 10))) fail('13.5 decks', f, `${where}: pier not at pierHeight`);
        const e = t.decks.edge[i];
        if (kind !== 'road') {
          if (e !== -1) fail('13.5 decks', f, `${where}: edge on a ${kind} deck`);
          return;
        }
        if (!road.E) return;
        if (e < 0 || e >= road.E) return void refCheck(false, f, `${where}: no edge ${e}`);
        if (!road.yOf.has(e)) return void fail('13.5 decks', f, `${where}: edge ${e} is no bridge`);
        // On its edge with the edge's heights, apart from the abutment metres beyond the end of the edge.
        // A quadrant line may cut the deck inside those: the piece without the abutment then starts past
        // the end of the edge too, on the terrain.
        const way = road.lines[e];
        const abutment = m.constants.deckAbutment * 10;
        const skip = ends.map((state, side) => {
          if (state === 'abutment') return abutment;
          const p = side ? line[line.length - 1] : line[0];
          const off = project(way, ...p).d;
          if (state !== 'cut' || off <= 3 || off > abutment) return 0;
          const [a, b] = [way[0], way[way.length - 1]];
          const nearEnd = Math.hypot(p[0] - a[0], p[1] - a[1]) < Math.hypot(p[0] - b[0], p[1] - b[1]) ? a : b;
          const hit = project(line, ...nearEnd);
          const past = hit.d > 3 ? L + 1 : side ? L - hit.s : hit.s;        // L + 1: the piece ends before the edge begins
          onTerrain(side, past);
          return past;
        });
        for (let s = skip[0]; s <= L - skip[1]; s += 10) {
          const c = at(line, s);
          const h = project(way, c.x, c.z);
          if (h.d > 3) {
            fail('13.8 geometry', f, `${where}: ${(h.d / 10).toFixed(2)} m off edge ${e}`);
            break;
          }
          if (Math.abs(valueAt(way, road.yOf.get(e), h.s) - valueAt(line, y, s)) > 1.5) {
            fail('13.8 geometry', f, `${where}: height differs from edge ${e}`);
            break;
          }
        }
      });

      // Rail.
      shape.rail.forEach((local, i) => {
        const track = t.rail.track[i];
        if (track >= road.tracks.length) return refCheck(false, f, `rail ${i}: no track ${track}`);
        const line = local.map(world);
        const p = at(road.tracks[track], t.rail.s0[i]);
        if (Math.hypot(p.x - line[0][0], p.z - line[0][1]) > 2) fail('13.5 rail', f, `rail ${i}: s0 is not its first vertex`);
        if (line.some(([x, z]) => project(road.tracks[track], x, z).d > 2)) fail('13.8 geometry', f, `rail ${i}: off track ${track}`);
        return undefined;
      });
    }

    /**
     * Spawn, respawn and meet anchors: outside solid buildings (a canopy is not solid), and 2 m of clear
     * ground: nothing solid whose height range meets the 2 m above the anchor (so not what is on or under a deck).
     */
    function checkArrivals(t, shape, x0, z0, f) {
      // A building belongs to the tile of its centroid and is at most 240 m long.
      const near = arrivals.filter((a) => a.X > x0 - 2500 && a.X < x0 + T + 2500 && a.Z > z0 - 2500 && a.Z < z0 + T + 2500);
      if (!near.length) return;
      const heights = (name) => {
        const own = new Map();
        for (let i = 0; i + 1 < (t[name].y || []).length; i += 2) own.set(t[name].y[i], t[name].y[i + 1]);
        return (i) => own.get(i) ?? 10 * heightAt(x0 + shape[name][i][0], z0 + shape[name][i][1]);
      };
      /** All lengths in dm; `d` = distance of the thing from the anchor. */
      const test = (what, a, bottom, height, d) => {
        if (d < CLEAR_GROUND && bottom < a.Y + HEADROOM && bottom + height > a.Y) {
          fail('13.7 clear ground', f, `${a.name}: ${what} stands ${(d / 10).toFixed(2)} m away, 2 m of clear ground are needed`);
        }
      };
      /** Distance to a rectangle of half extents hx, hz whose z axis points along `heading`. */
      const toBox = ([bx, bz], hx, hz, heading, X, Z) => {
        const [c, s] = [Math.cos((heading * Math.PI) / 180), Math.sin((heading * Math.PI) / 180)];
        const [dx, dz] = [X - bx, Z - bz];
        return Math.hypot(Math.max(0, Math.abs(dx * c + dz * s) - hx), Math.max(0, Math.abs(dx * s - dz * c) - hz));
      };
      const [propY, treeY, slotY] = ['props', 'trees', 'parking'].map(heights);
      for (const a of near) {
        const [X, Z] = [a.X - x0, a.Z - z0];
        const far = (p) => Math.abs(p[0] - X) > 200 || Math.abs(p[1] - Z) > 200;
        shape.bld.forEach((rings, i) => {
          if (!classes.buildingKind[t.bld.kind[i]]?.solid) return;
          const [bx0, bz0, bx1, bz1] = bounds(rings[0]);
          if (X < bx0 - 20 || X > bx1 + 20 || Z < bz0 - 20 || Z > bz1 + 20) return;
          if (inPolygon(rings, X, Z)) fail('13.7 anchors', 'places.json', `${a.name} lies inside a solid building`);
          else {
            const d = Math.min(...rings.flatMap((r) => r.map((p, k) => segDist(X, Z, p, r[(k + 1) % r.length]).d)));
            test(`building ${i}`, a, t.bld.base[i], t.bld.height[i], d);
          }
        });
        shape.props.forEach((p, i) => {
          const k = classes.propType[t.props.type[i]];
          if (!k?.solid || far(p)) return;
          const box = k.shape === 'box';
          const d = box ? toBox(p, 10 * k.hx, 10 * k.hz, t.props.heading[i], X, Z) : Math.hypot(p[0] - X, p[1] - Z) - 10 * k.r;
          test(`prop ${i} (${k.name})`, a, propY(i), 10 * (box ? 2 * k.hy : k.h), Math.max(0, d));
        });
        shape.trees.forEach((p, i) => {
          const k = classes.treeSpecies[t.trees.species[i]];
          if (!k?.solid || far(p)) return;
          const size = t.trees.scale[i] / 100;
          test(`tree ${i} (${k.name})`, a, treeY(i), 10 * k.height * size, Math.max(0, Math.hypot(p[0] - X, p[1] - Z) - 10 * k.trunkR * size));
        });
        shape.parking.forEach((p, i) => {
          const k = classes.parkingKind[t.parking.kind[i]];
          if (!k || far(p)) return;
          test(`parking slot ${i} (${k.name})`, a, slotY(i), HEADROOM, toBox(p, 5 * k.width, 5 * k.length, t.parking.heading[i], X, Z));
        });
        shape.barriers.forEach((line, i) => {
          const k = classes.barrierType[t.barriers.type[i]];
          if (!k?.solid) return;
          const hit = project(line, X, Z);
          if (hit.d > 20 + 5 * k.thickness) return;
          const p = at(line, hit.s);
          test(`barrier ${i} (${k.name})`, a, 10 * heightAt(x0 + p.x, z0 + p.z), t.barriers.height[i], Math.max(0, hit.d - 5 * k.thickness));
        });
      }
    }

    function checkMasses() {
      if (masses.size !== m.counts.masses) fail('13.2 counts', 'manifest.json', `counts.masses is ${m.counts.masses}, tiles hold ${masses.size}`);
      for (const { f, i, mass, p, own } of partyMids) {
        const others = masses.get(mass).parts.filter((o) => o.f !== f || o.i !== i);
        const near = others.some(({ r }) => {
          const [x0, z0, x1, z1] = bounds(r);
          if (p[0] < x0 - 3 || p[0] > x1 + 3 || p[1] < z0 - 3 || p[1] > z1 + 3) return false;
          return inRing(r, p[0], p[1]) || r.some((a, k) => segDist(p[0], p[1], a, r[(k + 1) % r.length]).d <= 3);
        });
        if (!near) fail('13.5 party', f, `building ${i} (${own.length} rings): party edge at ${p} without a neighbour`);
      }
    }
    function checkCutEnds() {
      for (const [key, list] of cutEnds) if (list.length < 2) fail('13.5 decks', list[0].f, `${list[0].where}: cut end ${key} has no matching piece`);
    }
    function checkRiders() {
      const boxes = decksAll.map((d) => ({ ...d, b: bounds(d.line) }));
      for (const r of riders) {
        const [x, z] = r.p;
        const onDeck = boxes.some((d) => x >= d.b[0] - d.half && x <= d.b[2] + d.half && z >= d.b[1] - d.half && z <= d.b[3] + d.half
          && project(d.line, x, z).d <= d.half + 1);
        if (!onDeck && heightAt(x, z) >= 0) fail('13.5 props', r.f, `${r.name}[${r.i}]: y without a deck or water`);
      }
    }
  }

  function undeltaAbsolute(xz) {
    const out = [];
    for (let i = 0; i < xz.length; i += 2) out.push([xz[i], xz[i + 1]]);
    return out;
  }
  function bounds(r) {
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, z] of r) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    return [x0, z0, x1, z1];
  }

  function checkFar() {
    const out = { count: 0, max: { far: 0, farVerts: 0 } };
    for (let k = 0; k < m.far.length; k += 2) {
      const [cx, cz] = [m.far[k], m.far[k + 1]];
      const f = `far/f_${cx}_${cz}.json`;
      const j = readJson(f);
      if (!j) continue;
      if (j.v !== m.format || j.cx !== cx || j.cz !== cz) fail('13.7 far', f, 'v, cx or cz do not match');
      keyOrder(f, 'top level', j, ORDER.far);
      if (/"[^"]*"/.test(text.get(f).replace(/"[A-Za-z0-9]+":/g, ''))) fail('13.1 strings', f, 'string value in a far file');
      if (!columns(f, 'far', j, { tiles: 'u16', n: ['u8', 3, 8], xz: 'i16', base: 'i16', height: ['u8', 2, 255], tone: 'u8', area: ['u16', m.constants.farMinArea, 65535] })) continue;
      const n = j.n.length;
      if (!ringColumns(f, 'far', j.n, j.xz) || !lengths(f, 'far', j, n, { base: 1, height: 1, tone: 1, area: 1 })) continue;
      if (!n) fail('13.1 files', f, 'far chunk without a mass');
      out.count += n;
      out.max.far = Math.max(out.max.far, n);
      out.max.farVerts = Math.max(out.max.farVerts, sum(j.n));
      classIds(f, 'tone', j.tone, 'palette');
      checkRings(f, 'far', polygons(j.n, j.xz), 1);
      let next = 0;
      const keys = [];
      if (j.tiles.length % 4) fail('13.7 far', f, 'tiles is not a multiple of 4 long');
      for (let i = 0; i < j.tiles.length; i += 4) {
        const [ix, iz, start, count] = j.tiles.slice(i, i + 4);
        keys.push([iz, ix]);
        if (Math.floor(ix / m.chunkTiles) !== cx || Math.floor(iz / m.chunkTiles) !== cz || ix >= m.tilesX || iz >= m.tilesZ) fail('13.7 far', f, `tile ${ix}_${iz} is not in this chunk`);
        if (start !== next || !count) fail('13.7 far', f, `tile ${ix}_${iz}: range ${start} + ${count}, expected start ${next}`);
        for (let r = start + 1; r < start + count; r++) if (j.area[r] > j.area[r - 1]) fail('13.7 far', f, `record ${r}: area not descending`);
        next = start + count;
      }
      if (next !== n) fail('13.7 far', f, `tiles cover ${next} of ${n} records`);
      sorted('13.7 far', f, 'tiles', keys);
    }
    return out;
  }

  function checkTotals() {
    const bad = (msg) => fail('13.2 counts', 'manifest.json', msg);
    const want = {
      tiles: m.tiles.length / 2, farChunks: m.far.length / 2, masses: tiles.massCount, ...tiles.totals, farBuildings: farCount.count,
      roadNodes: roads.nodes.flags.length, roadEdges: roads.edges.a.length, pathNodes: paths.nodes.xz.length / 2,
      pathEdges: paths.edges.a.length, zones: places.zones.name.length, landmarks: places.landmarks.id.length,
      facilities: places.facilities.kind.length, anchors: places.anchors.id.length,
    };
    stats.counts = want;
    for (const k of COUNTS) if (m.counts[k] !== want[k]) bad(`counts.${k} is ${m.counts[k]}, the files hold ${want[k]}`);
    const max = { ...tiles.max, chunk: farCount.max };
    for (const g of ['tile', 'quad', 'chunk']) {
      for (const [k, v] of Object.entries(max[g])) if (m.max[g]?.[k] !== v) bad(`max.${g}.${k} is ${m.max[g]?.[k]}, the files need ${v}`);
    }
    for (const g of ['quadProps', 'quadTrees']) if (cmp(m.max[g] || [], max[g]) !== 0) bad(`max.${g} differs from the files`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const all = args.includes('--all');
  const root = args.find((a) => a !== '--all');
  if (!root || !existsSync(root)) {
    console.error('usage: node tests/lib/validate-world.mjs <data root> [--all]');
    process.exit(2);
  }
  const r = validateWorld(resolve(root), { all });
  for (const e of r.errors) console.log(`ERROR   [${e.rule}] ${e.file}: ${e.message}`);
  const hidden = r.stats.errorCount - r.errors.length;
  if (hidden) console.log(`${hidden} more errors: run with --all`);
  for (const w of r.warnings) console.log(`WARNING [${w.rule}] ${w.file}: ${w.message}`);
  for (const s of r.skipped) console.log(`SKIPPED ${s.rule} (${s.reason})`);
  console.log(`${r.ok ? 'OK' : 'FAILED'}: ${r.stats.errorCount} errors, ${r.warnings.length} warnings, ${r.skipped.length} rules skipped, ${r.stats.files} files, ${r.stats.bytes} bytes`);
  process.exit(r.ok ? 0 : 1);
}
