/**
 * What the dressing of walls and hedges has to know about the barriers `streets` draws (three-free): where the gates of
 * a garden wall are, and where the pieces of a hedge lie.
 */
import { hash32 } from '../../core/hash.js';
import { follow, gatesOf } from '../streets/barriers.js';
import { HEDGE_PIECE } from './treegen.js';

const PILLAR = 0.34;                                // metres of wall on either side of a gate

/**
 * Gates of barrier `i` of a tile, `[from, to]` in metres along its line, pillars included. Must agree with `buildBarrier`,
 * which works out the same `sections` and `identity`; `tests/unit/flora.walls.test.mjs` compares the two.
 */
export function gateStretches(world, data, i) {
  const { barriers } = data;
  if (world.classes.barrierType[barriers.type[i]].name !== 'gardenWall') return [];
  const line = barriers.xz.slice(2 * barriers.vertStart[i], 2 * barriers.vertStart[i + 1]);
  const points = follow(world, line);
  const n = points.length / 2;
  if (n < 2) return [];
  const y = new Float64Array(n);
  const u = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    y[k] = world.heightAt(points[2 * k], points[2 * k + 1]);
    if (k) u[k] = u[k - 1] + Math.hypot(points[2 * k] - points[2 * k - 2], points[2 * k + 1] - points[2 * k - 1]);
  }
  const closed = n > 3 && Math.hypot(points[0] - points[2 * n - 2], points[1] - points[2 * n - 1]) < 0.02;
  return gatesOf({ n, closed, line: points, y, u }, identity(data, line)).map(([from, to]) => [from - PILLAR, to + PILLAR]);
}

function identity(data, line) {
  const half = (data.x1 - data.x0) / 2;
  const off = (v) => Math.abs(v - Math.round(v)) * half;
  const cut = (x, z) => off((x - data.x0) / half) < 0.02 || off((z - data.z0) / half) < 0.02;
  const n = line.length;
  const at = !cut(line[0], line[1]) && cut(line[n - 2], line[n - 1]) ? n - 2 : 0;
  return hash32(Math.round(line[at] * 10), Math.round(line[at + 1] * 10));
}

/**
 * Pieces of hedge along the segment k → k + 1 of a line: `put(metres from k, end, long)`, `end` = −1 or 1 where the piece
 * closes the hedge on that side, else 0; `long` = share of its length, less than 1 on short segments. Where the line turns, the outer face is longer than the line: the pieces go on that far.
 * @param {ArrayLike<number>} xz flat x, z list
 * @param {number} first index of the first point of the line
 * @param {number} last index of its last point
 * @param {number} half half the thickness, metres
 */
export function hedgePieces(xz, first, last, k, half, put) {
  const dx = xz[2 * k + 2] - xz[2 * k];
  const dz = xz[2 * k + 3] - xz[2 * k + 1];
  const l = Math.hypot(dx, dz);
  const closed = last - first > 2 && Math.hypot(xz[2 * first] - xz[2 * last], xz[2 * first + 1] - xz[2 * last + 1]) < 0.02;
  /** Metres the outer face reaches beyond the end where the segment p → p + 1 follows or precedes; −1: the line ends. */
  const beyond = (p, end) => {
    if (end && !closed) return -1;
    const ex = xz[2 * p + 2] - xz[2 * p];
    const ez = xz[2 * p + 3] - xz[2 * p + 1];
    const cos = (dx * ex + dz * ez) / (l * (Math.hypot(ex, ez) || 1));
    return half * Math.min(1, Math.sqrt(Math.max(0, 1 - cos) / Math.max(1e-6, 1 + cos)));
  };
  const before = beyond(k === first ? last - 1 : k - 1, k === first);
  const after = beyond(k + 1 === last ? first : k + 1, k + 1 === last);
  const from = -Math.max(0, before);
  const to = l + Math.max(0, after);
  const span = to - from;
  const long = Math.min(1, span / HEDGE_PIECE);
  const reach = (long * HEDGE_PIECE) / 2;
  // Two at least where both ends are bare: a piece has one end.
  const n = Math.max(before < 0 && after < 0 ? 2 : 1, Math.ceil(span / HEDGE_PIECE - 0.05));
  for (let m = 0; m < n; m++) {
    const at = n > 1 ? from + reach + ((span - 2 * reach) * m) / (n - 1) : (from + to) / 2;
    let end = 0;
    if (m === 0 && before < 0) end = -1;
    else if (m === n - 1 && after < 0) end = 1;
    put(at, end, long);
  }
}

/**
 * Tint of an instance of dressing together with its shape: height × `tall` (0.02…2.54), `slope` metres up per metre along x
 * (−1.28…1.27), length along x × `long` (eighths, rounded up).
 * The shader of the meshes takes it apart again (`materials.js`).
 */
export function shaped(tint, tall, slope, long = 1) {
  const a = Math.min(127, Math.max(1, Math.round(tall * 50)));
  const b = Math.min(255, Math.max(0, Math.round(slope * 100) + 128));
  const c = Math.min(8, Math.max(1, Math.ceil(long * 8 - 1e-6))) - 1;
  return 2 + a + 128 * b + 32768 * c + Math.min(0.98, Math.max(0, tint));
}

/** The reverse of `shaped`. Plain tints are 0…1. @returns {{ tint: number, tall: number, slope: number, long: number }} */
export function shapeOf(v) {
  if (v < 2) return { tint: v, tall: 1, slope: 0, long: 1 };
  const code = Math.floor(v) - 2;
  return { tint: v - Math.floor(v), tall: (code % 128) / 50, slope: ((Math.floor(code / 128) % 256) - 128) / 100, long: (Math.floor(code / 32768) + 1) / 8 };
}
