/**
 * Road markings from their edge coordinates (DATA_FORMAT 7.4), draped on the road surface:
 * the deck profile where the edge has one, else the terrain. Three-free.
 */

// Arrow outlines for a 5 m symbol: x to the right and y ahead of the driver, metres,
// counter-clockwise from above.
const STRAIGHT = [0.08, -2.5, 0.08, 0.9, 0.3, 0.9, 0, 2.5, -0.3, 0.9, -0.08, 0.9, -0.08, -2.5];
const LEFT = [0.08, -2.5, 0.08, 1.75, -0.4, 1.75, -0.4, 2.5, -0.95, 1.5, -0.4, 0.5, -0.4, 1.25, -0.08, 1.25, -0.08, -2.5];
const STRAIGHT_LEFT = [
  0.08, -2.5, 0.08, 0.9, 0.3, 0.9, 0, 2.5, -0.3, 0.9, -0.08, 0.9, -0.08, -0.1, -0.4, -0.1, -0.4, 0.65,
  -0.95, -0.35, -0.4, -1.35, -0.4, -0.6, -0.08, -0.6, -0.08, -2.5,
];

function mirrored(shape) {
  const out = [];
  for (let i = shape.length - 2; i >= 0; i -= 2) out.push(-shape[i], shape[i + 1]);
  return out;
}

const SYMBOLS = {
  arrowStraight: STRAIGHT,
  arrowLeft: LEFT,
  arrowRight: mirrored(LEFT),
  arrowStraightLeft: STRAIGHT_LEFT,
  arrowStraightRight: mirrored(STRAIGHT_LEFT),
};
const SYMBOL_LENGTH = 5;

/**
 * Outline or centre line of mark i as `x, y, z` triples in world metres, on the surface
 * (no lift). By `markType.shape`:
 * - `line`: the centre line from s0 to s1 (open polyline; width, dashes and the second line
 *   of a double line are the renderer's);
 * - `band`: the closed outline of the area, first point not repeated;
 * - `symbol`: the closed outline of the arrow, pointing in the travel direction `dir`.
 * Outlines run counter-clockwise seen from above.
 * @param {object} tileData TileData
 * @param {number} i index into `tileData.marks`
 * @param {object} world
 * @param {number} [maxStep] longest distance between points along the road, metres
 * @returns {Float32Array}
 */
export function buildMarkOutline(tileData, i, world, maxStep = 4) {
  const m = tileData.marks;
  const { roads } = world;
  const type = world.classes.markType[m.type[i]];
  const edge = m.edge[i];
  const s0 = m.s0[i];
  const s1 = m.s1[i];
  const o0 = m.o0[i];
  const o1 = m.o1[i];
  const out = [];

  if (type.shape === 'line') {
    for (const s of stations(roads, edge, s0, s1, maxStep)) {
      put(out, world, edge, s, o0 + ((o1 - o0) * (s - s0)) / (s1 - s0));
    }
  } else if (type.shape === 'band') {
    const list = stations(roads, edge, s0, s1, maxStep);
    const across = Math.max(1, Math.ceil((o1 - o0) / maxStep - 1e-6));
    for (const s of list) put(out, world, edge, s, o1);
    for (let k = 1; k < across; k++) put(out, world, edge, s1, o1 + ((o0 - o1) * k) / across);
    for (const s of list.reverse()) put(out, world, edge, s, o0);
    for (let k = 1; k < across; k++) put(out, world, edge, s0, o0 + ((o1 - o0) * k) / across);
  } else {
    const shape = SYMBOLS[type.name];
    if (!shape) throw new Error('no outline for mark ' + type.name);
    const k = type.width / SYMBOL_LENGTH;
    const sign = m.dir[i] ? -1 : 1;
    const n = shape.length;
    for (let p = 0; p < n; p += 2) {
      const x = shape[p];
      const y = shape[p + 1];
      const x1 = shape[(p + 2) % n];
      const y1 = shape[(p + 3) % n];
      const parts = Math.max(1, Math.ceil((Math.hypot(x1 - x, y1 - y) * k) / maxStep - 1e-6));
      for (let q = 0; q < parts; q++) {
        const t = q / parts;
        put(out, world, edge, s0 + sign * k * (y + (y1 - y) * t), o0 + sign * k * (x + (x1 - x) * t));
      }
    }
  }
  return Float32Array.from(out);
}

/** s0, s1, every edge vertex between them, and steps of at most maxStep. */
function stations(roads, edge, s0, s1, maxStep) {
  const { vertStart, cum } = roads.edges;
  const knots = [s0];
  for (let v = vertStart[edge] + 1; v < vertStart[edge + 1] - 1; v++) {
    if (cum[v] > s0 + 1e-3 && cum[v] < s1 - 1e-3) knots.push(cum[v]);
  }
  knots.push(s1);
  const list = [s0];
  for (let k = 1; k < knots.length; k++) {
    const a = knots[k - 1];
    const parts = Math.max(1, Math.ceil((knots[k] - a) / maxStep - 1e-6));
    for (let q = 1; q <= parts; q++) list.push(q === parts ? knots[k] : a + ((knots[k] - a) * q) / parts);
  }
  return list;
}

const point = [0, 0, 0];
const before = [0, 0];
const after = [0, 0];

/** Append P(s, o); at an interior vertex the offset is mitred so parallel lines do not break. */
function put(out, world, edge, s, o) {
  const { roads } = world;
  const { vertStart, cum, yStart } = roads.edges;
  const v = roads.segmentAt(edge, s);
  roads.pointAlong(edge, s, point, 0);
  roads.tangentAlong(edge, s, after);
  let kx = -after[1];
  let kz = after[0];
  if (v > vertStart[edge] && cum[v] === s) {
    roads.tangentAlong(edge, (cum[v - 1] + cum[v]) / 2, before);
    const k = 1 / Math.max(0.35, 1 + before[0] * after[0] + before[1] * after[1]);
    kx = -(before[1] + after[1]) * k;
    kz = (before[0] + after[0]) * k;
  }
  const x = point[0] + kx * o;
  const z = point[1] + kz * o;
  out.push(x, yStart[edge] >= 0 ? roads.heightAlong(edge, s) : world.heightAt(x, z), z);
}
