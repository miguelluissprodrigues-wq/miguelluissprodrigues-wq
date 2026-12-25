/**
 * Surface-map arithmetic (DESIGN 6.4): how many maps fit the rings, the packing of class ids, the
 * spreading of ids under anti-aliased edges, layer pools. Pure, runs in Node.
 *
 * Coverage texture (RGBA8): one channel per family: R road, G hardscape, B water, A sand; what is
 * left is natural ground. The value is the anti-aliased coverage times the `LEVEL` of the class, so
 * that two classes of one family (a cobbled street that meets asphalt) keep a crisp border too.
 *
 * Id texture (RGBA8): R = one class per hard family, packed in 2 + 3 + 1 + 2 bits, G = natural
 * class in the low 5 bits, above it the family the cell itself belongs to (0 natural, 1…4 = R G B A). In every
 * cell each family holds the class of its NEAREST cell, because the edge of a polygon runs through cells
 * whose centre belongs to the other side. B: pattern of the paving (facts.js).
 * A = what lies beside the cell, so that the shader finds both sides of a border in one read: in the low 4 bits, for natural
 * cells the `naturalCodes` number of another natural class next to it (its own: none) and in bits 4…6 on which sides
 * (`packSides`); for roads and hardscape the code of another class of the same family next to it. Bit 7: calm (facts.js).
 */
import { fillFacts } from './facts.js';


/** Classes of each family in the order of their packed code; code 0 is the fallback. */
export const FAMILIES = {
  road: ['asphalt', 'parking', 'track', 'cobble'],
  hardscape: ['pavement', 'plaza', 'concrete', 'ballast', 'pitch', 'gravel'],
  water: ['water', 'pool'],
  sand: ['sand', 'rock', 'dune'],
};
export const FAMILY_ORDER = ['road', 'hardscape', 'water', 'sand'];
const SHIFT = { road: 0, hardscape: 2, water: 5, sand: 6 };
const BITS = { road: 2, hardscape: 3, water: 1, sand: 2 };

/** Value that full coverage of a class is painted with; 0.15 apart where two classes may touch. */
export const LEVEL = {
  asphalt: 1, parking: 0.85, cobble: 0.7, track: 0.7,
  pavement: 1, plaza: 0.85, concrete: 0.7, ballast: 0.85, pitch: 0.55, gravel: 0.55,
  water: 1, pool: 1, sand: 1, rock: 1, dune: 1,
};

/** Metres painted beyond the quadrant or tile, so that filtering does not stop at the seam. */
export const MARGIN0 = 4;
export const MARGIN1 = 8;
/** Id cells a side, of which `ID_GUTTER` on each side lie outside. */
export const ID_SIZE = 256;
export const ID_GUTTER = 3;
/** Cells across the quadrant or tile itself. */
export const ID_SPAN = ID_SIZE - 2 * ID_GUTTER;

/** Per class id: family index (−1 natural), packed code within the family, level. */
export function familyTable(world) {
  return world.classes.surface.map((c) => {
    const f = FAMILY_ORDER.findIndex((name) => FAMILIES[name].includes(c.name));
    return { family: f, code: f < 0 ? 0 : FAMILIES[FAMILY_ORDER[f]].indexOf(c.name), level: LEVEL[c.name] ?? 0, name: c.name };
  });
}

/** The bits a class code of family `f` (0…3) takes in byte R of the id texture. */
export function packCode(f, code) {
  return code << SHIFT[FAMILY_ORDER[f]];
}

/** Source text, valid in GLSL and JavaScript, that takes the code of family `f` out of byte R again. */
export function codeExpression(f, byte) {
  const name = FAMILY_ORDER[f];
  return `(${byte} >> ${SHIFT[name]}) & ${(1 << BITS[name]) - 1}`;
}

/** Byte G of the id texture. @param {number} family −1 natural, 0…3 */
export function packGround(natural, family) {
  return natural | ((family + 1) << 5);
}

/**
 * Numbers 0…15 for the natural classes: the ids below 16 as they are, the others in the gaps.
 * @returns {{ code: Uint8Array, classes: number[] }} code by class id, class id by code (unused codes: `ground`)
 */
export function naturalCodes(world) {
  const { surface } = world.classes;
  const natural = surface.filter((c) => !FAMILY_ORDER.some((f) => FAMILIES[f].includes(c.name))).map((c) => c.id);
  if (natural.length > 16) throw new RangeError('terrain: more than 16 natural classes');
  const classes = new Array(16).fill(world.ids.surface.ground);
  const code = new Uint8Array(surface.length);
  const free = Array.from({ length: 16 }, (_, k) => k).filter((k) => !natural.includes(k));
  for (const id of natural) {
    code[id] = id < 16 ? id : free.shift();
    classes[code[id]] = id;
  }
  return { code, classes };
}

/** Sides on which the other class lies, −1, 0 or 1 along x and z and not both 0, in three bits. */
export function packSides(sx, sz) {
  const k = sx + 1 + 3 * (sz + 1);
  return k > 4 ? k - 1 : k;
}

/** World coordinate → texel coordinate (continuous; texel k covers [k, k + 1]) of a map. */
export function toTexel(x, x0, span, margin, size) {
  return ((x - x0 + margin) / (span + 2 * margin)) * size;
}

/** Metres from the west (north) edge of the quadrant or tile to the centre of column (row) `k` of the id texture. */
export function idCentre(k, span) {
  return ((k - ID_GUTTER + 0.5) * span) / ID_SPAN;
}

/** Map size of an LOD0 quadrant `dist` metres from the focus. */
export function mapSize(dist, radius1024) {
  return dist <= radius1024 ? 1024 : 512;
}

/**
 * Largest number of cells of an endless square grid within `radius` of a point, over all points,
 * and the largest number of those farther than `inner`: capacities of the layer pools.
 * @returns {{ all: number, outer: number }}
 */
export function ringCapacity(cell, radius, inner = 0) {
  const steps = 96;
  const slack = (0.71 * cell) / steps;               // no point is farther than this from a sample
  const reach = Math.ceil(radius / cell) + 1;
  let all = 0;
  let outer = 0;
  for (let a = 0; a <= steps; a++) {
    for (let b = 0; b <= a; b++) {
      const x = (a / steps) * cell;
      const z = (b / steps) * cell;
      let n = 0;
      let far = 0;
      for (let j = -reach; j <= reach; j++) {
        for (let i = -reach; i <= reach; i++) {
          const dx = Math.max(i * cell - x, x - (i + 1) * cell, 0);
          const dz = Math.max(j * cell - z, z - (j + 1) * cell, 0);
          const d = Math.hypot(dx, dz);
          if (d <= radius + slack) {
            n++;
            if (d > inner - slack) far++;
          }
        }
      }
      all = Math.max(all, n);
      outer = Math.max(outer, far);
    }
  }
  return { all, outer };
}

/** Free list of texture layers or mesh slots. */
export class Pool {
  constructor(size) {
    this.size = size;
    this.free = Array.from({ length: size }, (_, i) => size - 1 - i);
  }

  /** @returns {number} −1 when none is left */
  take() {
    return this.free.length ? this.free.pop() : -1;
  }

  give(i) {
    if (i >= 0) this.free.push(i);
  }

  get used() {
    return this.size - this.free.length;
  }
}

const FAR = 255;

/**
 * Spread known values into unknown cells from the nearest known one (chamfer distance).
 * @param {Uint8Array} value cells with `dist` 0 are known @param {Uint8Array} dist 255 = unknown
 * @param {number} n cells a side
 */
export function spread(value, dist, n) {
  spreadOn(value, dist, n);
  spreadBack(value, dist, n);
}

/** The first half of `spread`, from the north-west. */
function spreadOn(value, dist, n) {
  for (let j = 0, p = 0; j < n; j++) {
    for (let i = 0; i < n; i++, p++) {
      if (dist[p] === 0) continue;
      let best = dist[p];
      let from = p;
      if (i > 0 && dist[p - 1] + 2 < best) { best = dist[p - 1] + 2; from = p - 1; }
      if (j > 0) {
        if (dist[p - n] + 2 < best) { best = dist[p - n] + 2; from = p - n; }
        if (i > 0 && dist[p - n - 1] + 3 < best) { best = dist[p - n - 1] + 3; from = p - n - 1; }
        if (i < n - 1 && dist[p - n + 1] + 3 < best) { best = dist[p - n + 1] + 3; from = p - n + 1; }
      }
      dist[p] = best;
      value[p] = value[from];
    }
  }
}

/** The second half, from the south-east. */
function spreadBack(value, dist, n) {
  for (let j = n - 1, p = n * n - 1; j >= 0; j--) {
    for (let i = n - 1; i >= 0; i--, p--) {
      if (dist[p] === 0) continue;
      let best = dist[p];
      let from = p;
      if (i < n - 1 && dist[p + 1] + 2 < best) { best = dist[p + 1] + 2; from = p + 1; }
      if (j < n - 1) {
        if (dist[p + n] + 2 < best) { best = dist[p + n] + 2; from = p + n; }
        if (i < n - 1 && dist[p + n + 1] + 3 < best) { best = dist[p + n + 1] + 3; from = p + n + 1; }
        if (i > 0 && dist[p + n - 1] + 3 < best) { best = dist[p + n - 1] + 3; from = p + n - 1; }
      }
      dist[p] = best;
      value[p] = value[from];
    }
  }
}

const cells = ID_SIZE * ID_SIZE;

/** Classes of the cells from the tile's 1 m class grid at their centres. */
function ownClasses(world, tile, x0, z0, span, own, local, localZ) {
  const n = ID_SIZE;
  const ts = world.tileSize;
  for (let k = 0; k < n; k++) {
    const c = idCentre(k, span);
    local[k] = Math.min(Math.max(Math.floor(x0 - tile.x0 + c), 0), ts - 1);
    localZ[k] = Math.min(Math.max(Math.floor(z0 - tile.z0 + c), 0), ts - 1);
  }
  // The grid is in place already (core queues it before any visual job), except in tests of a lone job.
  const grid = world.surfaceGrid(tile.ix, tile.iz);
  for (let j = 0, p = 0; j < n; j++) {
    for (let i = 0; i < n; i++, p++) own[p] = grid ? grid[local[i] + localZ[j] * ts] : world.coverAt(tile.x0 + local[i] + 0.5, tile.z0 + localZ[j] + 0.5);
  }
}

/** Per class id for the loops over cells: family and code as bytes; family 255 = natural. */
function lists(table) {
  return { family: Uint8Array.from(table, (t) => t.family), code: Uint8Array.from(table, (t) => t.code) };
}

/** Which families there are: 1 by number. */
function familiesIn(own, kind) {
  const classes = new Uint8Array(256);
  for (let p = 0; p < cells; p++) classes[own[p]] = 1;
  const out = new Uint8Array(256);
  for (let c = 0; c < 256; c++) if (classes[c]) out[kind.family[c]] = 1;
  return out;
}

/** Class codes of family `f` in byte R. Generator; `value` and `dist` are buffers of the job. */
function* familyPass(own, kind, f, out, value, dist) {
  const known = knownOf(own, kind, f, value, dist);
  if (known && known < cells) {
    yield;
    spreadOn(value, dist, ID_SIZE);
    yield;
    spreadBack(value, dist, ID_SIZE);
  }
  yield;
  const bits = Uint8Array.from({ length: 8 }, (_, code) => packCode(f, code));
  putBits(out, value, bits, f);
}

function putBits(out, value, bits, f) {
  if (f) for (let p = 0; p < cells; p++) out[4 * p] |= bits[value[p]];
  else for (let p = 0; p < cells; p++) out[4 * p] = bits[value[p]];
}

function knownOf(own, kind, f, value, dist) {
  let known = 0;
  for (let p = 0; p < cells; p++) {
    const c = own[p];
    const mine = kind.family[c] === f;
    value[p] = mine ? kind.code[c] : 0;
    dist[p] = mine ? 0 : FAR;
    if (mine) known++;
  }
  return known;
}

/** Every natural cell with its class, into two buffers of the job. @returns {number} how many */
function naturalCells(own, kind, value, dist) {
  let known = 0;
  for (let p = 0; p < cells; p++) {
    const natural = kind.family[own[p]] === 255;
    value[p] = own[p];
    dist[p] = natural ? 0 : FAR;
    if (natural) known++;
  }
  return known;
}

/** Natural class and family of the cells of rows `from`…`to` − 1 in byte G. */
function naturalPass(world, tile, { own, style: value, wall: dist }, kind, local, localZ, out, from, to) {
  const n = ID_SIZE;
  for (let j = from, p = from * n; j < to; j++) {
    for (let i = 0; i < n; i++, p++) {
      let c = value[p];
      if (dist[p] > 8) {                            // more than about 4 cells from natural ground
        c = world.coverAt(tile.x0 + local[i] + 0.5, tile.z0 + localZ[j] + 0.5);
        if (kind.family[c] !== 255) c = 0;
      }
      const f = kind.family[own[p]];
      out[4 * p + 1] = packGround(c, f === 255 ? -1 : f);
    }
  }
}

/** What lies beside each cell of row `j`, in byte A. */
function besideRow(own, kind, codes, j, out) {
  const n = ID_SIZE;
  const up = j > 0 ? -n : 0;
  const down = j < n - 1 ? n : 0;
  const { family, code } = kind;
  for (let i = 0, p = j * n; i < n; i++, p++) {
    const c = own[p];
    const f = family[c];
    const plain = f === 255 ? codes[c] : f < 2 ? code[c] : 0;
    out[4 * p + 3] = plain;
    if (f > 1 && f !== 255) continue;
    const left = i > 0 ? -1 : 0;
    const right = i < n - 1 ? 1 : 0;
    const e = own[p + right];
    const w = own[p + left];
    const s = own[p + down];
    const t = own[p + up];
    const beside = e === c && w === c && s === c && t === c;
    if (f === 255) {
      if (beside) continue;
      const wild = (o) => o !== c && family[o] === 255;
      const other = wild(e) ? e : wild(w) ? w : wild(s) ? s : wild(t) ? t : -1;
      if (other >= 0) out[4 * p + 3] = codes[other] | (packSides(e === other ? 1 : w === other ? -1 : 0, s === other ? 1 : t === other ? -1 : 0) << 4);
      continue;
    }
    if (beside && own[p + right + down] === c && own[p + left + down] === c && own[p + right + up] === c && own[p + left + up] === c) continue;
    const kin = (o) => o !== c && family[o] === f;
    const other = kin(e) ? e : kin(w) ? w : kin(s) ? s : kin(t) ? t : kin(own[p + right + down]) ? own[p + right + down] : kin(own[p + left + down]) ? own[p + left + down]
      : kin(own[p + right + up]) ? own[p + right + up] : kin(own[p + left + up]) ? own[p + left + up] : -1;
    if (other >= 0) out[4 * p + 3] = code[other];
  }
}

/**
 * Generator that fills one layer of the id texture and of the facts texture; cells outside the tile repeat its border.
 * @param {object} world
 * @param {object} tile stream tile
 * @param {number} x0 @param {number} z0 @param {number} span the quadrant or the whole tile
 * @param {ReturnType<typeof familyTable>} table
 * @param {Uint8Array} out 4 · ID_SIZE² bytes
 * @param {import('./facts.js').Facts} facts buffers of this job
 * @param {ReturnType<typeof import('./facts.js').patternPlaces>} places
 * @param {Uint16Array} [texels] ID_SIZE² texels of the facts texture
 */
export function* fillIds(world, tile, x0, z0, span, table, out, facts, places, texels = new Uint16Array(cells)) {
  const { own } = facts;
  const kind = lists(table);
  const local = new Int32Array(ID_SIZE);
  const localZ = new Int32Array(ID_SIZE);
  ownClasses(world, tile, x0, z0, span, own, local, localZ);
  yield;
  const { style: value, wall: dist } = facts;         // free until the facts are filled
  const there = familiesIn(own, kind);
  for (let f = 0; f < 4; f++) {
    // Most squares have neither water nor sand; code 0 stands for none.
    if (there[f]) yield* familyPass(own, kind, f, out, value, dist);
    else if (!f) for (let p = 0; p < cells; p++) out[4 * p] = 0;
    yield;
  }
  const known = naturalCells(own, kind, value, dist);
  yield;
  if (known && known < cells) {
    spreadOn(value, dist, ID_SIZE);
    yield;
    spreadBack(value, dist, ID_SIZE);
    yield;
  }
  for (let j = 0; j < ID_SIZE; j += 64) {
    naturalPass(world, tile, facts, kind, local, localZ, out, j, Math.min(ID_SIZE, j + 64));
    yield;
  }
  const { code } = naturalCodes(world);
  for (let j = 0; j < ID_SIZE; j++) {
    besideRow(own, kind, code, j, out);
    if (j % 64 === 63) yield;
  }
  const { surface } = world.ids;
  const natural = kind.family.map((f) => (f === 255 || f === 3 ? 1 : 0));
  yield* fillFacts(world, tile, { x0, z0, cell: span / ID_SPAN, gutter: ID_GUTTER }, facts, {
    places, natural, family: kind.family, plaza: surface.plaza, concrete: surface.concrete, sea: surface.sea,
  }, out, texels);
}
