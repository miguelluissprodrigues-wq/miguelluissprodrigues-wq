/**
 * Station platforms among the kerbs: which ones they are, the paving they stand on, and the floor between the two ribbons of
 * an island platform. Shared by physics and the street renderer. Three-free.
 */
import { hypot } from './arena.js';
import { mitres } from './meshbuilder.js';

const HARD = ['pavement', 'plaza', 'concrete', 'cobble', 'gravel'];

/** Surface class that the ground under kerb i is painted with; the pavement class when it is none of the paved ones. */
export function pavingUnder(world, kerbs, i) {
  const a = kerbs.vertStart[i];
  const b = kerbs.vertStart[i + 1] - 1;
  const v = a + ((b - a) >> 1);
  const x0 = kerbs.xz[2 * v];
  const z0 = kerbs.xz[2 * v + 1];
  const x1 = kerbs.xz[2 * v + 2];
  const z1 = kerbs.xz[2 * v + 3];
  const l = hypot(x1 - x0, z1 - z0) || 1;
  const o = kerbs.width[i] / 2;
  const id = world.surfaceAt((x0 + x1) / 2 + ((z1 - z0) / l) * o, (z0 + z1) / 2 - ((x1 - x0) / l) * o);
  return HARD.includes(world.classes.surface[id].name) ? id : world.ids.surface.pavement;
}

/** Points of the inner edge of kerb i, at most `step` metres apart, with the direction towards the pavement: `[x, z, nx, nz]`. */
function innerEdge(kerbs, i, step) {
  const pts = kerbs.xz.subarray(2 * kerbs.vertStart[i], 2 * kerbs.vertStart[i + 1]);
  const m = mitres(pts, false);
  const width = kerbs.width[i];
  const out = [];
  for (let v = 0; v < pts.length - 2; v += 2) {
    const [dx, dz] = [pts[v + 2] - pts[v], pts[v + 3] - pts[v + 1]];
    const l = Math.hypot(dx, dz) || 1;
    const n = Math.max(1, Math.ceil(l / step));
    for (let k = v ? 1 : 0; k <= n; k++) {
      const t = k / n;
      const [mx, mz] = [m[v] + (m[v + 2] - m[v]) * t, m[v + 1] + (m[v + 3] - m[v + 1]) * t];
      out.push([pts[v] + dx * t - mx * width, pts[v + 1] + dz * t - mz * width, dz / l, -dx / l]);
    }
  }
  return out;
}

const ISLAND = 7;                                   // metres between the ribbons of an island platform, at most

/**
 * An island platform is stored as two ribbons that leave a trough between them: its paving, from the inner edge of
 * platform kerb i to that of the platform kerbs of the tile that face it. Generator.
 */
export function* buildIsland(w, world, kerbs, i, platform = (k) => isPlatform(world, kerbs, k)) {
  const raise = world.manifest.constants.kerbHeight;
  const id = pavingUnder(world, kerbs, i);
  const mine = innerEdge(kerbs, i, 2);
  for (let j = i + 1; j < kerbs.count; j++) {
    const v = 2 * kerbs.vertStart[j];
    if (Math.abs(kerbs.xz[v] - mine[0][0]) + Math.abs(kerbs.xz[v + 1] - mine[0][1]) > 600 || !platform(j)) continue;
    const other = innerEdge(kerbs, j, 2);
    yield;
    // The two ends of the piece of floor before, on my edge and on the other one.
    let before = false;
    let px = 0;
    let pz = 0;
    let qx = 0;
    let qz = 0;
    for (let k = 0; k < mine.length; k++) {
      if (k % 4 === 1) yield;
      const p = mine[k];
      const now = across(other, p);
      const x = p[0];
      const z = p[1];
      const bx = FAR[0];
      const bz = FAR[1];
      if (now && before) {
        const cells = Math.max(1, Math.ceil(hypot(bx - x, bz - z) / 2.5));
        for (let c = 0; c < cells; c++) {
          const v0 = w.n;
          for (let e = 0; e < 4; e++) {
            const t = (c + (e > 1 ? 1 : 0)) / cells;
            const r = FLOOR[e];
            const old = e === 0 || e === 3;
            r[0] = old ? px + (qx - px) * t : x + (bx - x) * t;
            r[2] = old ? pz + (qz - pz) * t : z + (bz - z) * t;
            r[1] = world.heightAt(r[0], r[2]) + raise;
            w.vertex(r[0], r[1], r[2], 0, 1, 0, id);
          }
          const [a, b, d] = FLOOR;
          if ((b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]) > 0) w.indices.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
          else w.indices.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
        }
      }
      before = now;
      px = x;
      pz = z;
      qx = bx;
      qz = bz;
    }
  }
}
const FLOOR = [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]];
const FAR = [0.5, 0.5];

/** The point of the other edge straight across from p = `[x, z, nx, nz]`, into `FAR`; false when there is none. */
function across(other, p) {
  const x = p[0];
  const z = p[1];
  const nx = p[2];
  const nz = p[3];
  let at = ISLAND;
  for (let k = 1; k < other.length; k++) {
    const a = other[k];
    if (a[2] * nx + a[3] * nz > -0.8) continue;     // it has to look back at us
    const b = other[k - 1];
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const det = nx * ez - nz * ex;
    if (Math.abs(det) < 1e-6) continue;
    const d = ((a[0] - x) * ez - (a[1] - z) * ex) / det;       // along my normal
    const t = ((a[0] - x) * nz - (a[1] - z) * nx) / det;       // along the piece
    if (t < -1e-3 || t > 1.001 || d < 0.02 || d >= at) continue;
    at = d;
  }
  if (at === ISLAND) return false;
  FAR[0] = x + nx * at;
  FAR[1] = z + nz * at;
  return true;
}

const bounds = new WeakMap();

/** Bounding box of track t. */
function boundsOf(rail, t) {
  let all = bounds.get(rail);
  if (!all) {
    all = Array.from({ length: rail.count }, (_, k) => {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (let v = rail.vertStart[k]; v < rail.vertStart[k + 1]; v++) {
        b[0] = Math.min(b[0], rail.xz[2 * v]);
        b[1] = Math.min(b[1], rail.xz[2 * v + 1]);
        b[2] = Math.max(b[2], rail.xz[2 * v]);
        b[3] = Math.max(b[3], rail.xz[2 * v + 1]);
      }
      return b;
    });
    bounds.set(rail, all);
  }
  return all[t];
}

/** Distance from a point to the nearest railway track, up to `limit`. */
export function railDistance(world, x, z, limit = 6) {
  const { rail } = world.roads;
  let best = limit;
  for (let t = 0; t < rail.count; t++) {
    const box = boundsOf(rail, t);
    if (x < box[0] - limit || x > box[2] + limit || z < box[1] - limit || z > box[3] + limit) continue;
    for (let v = rail.vertStart[t]; v < rail.vertStart[t + 1] - 1; v++) {
      const x0 = rail.xz[2 * v];
      const z0 = rail.xz[2 * v + 1];
      const x1 = rail.xz[2 * v + 2];
      const z1 = rail.xz[2 * v + 3];
      if (Math.min(x0, x1) > x + best || Math.max(x0, x1) < x - best || Math.min(z0, z1) > z + best || Math.max(z0, z1) < z - best) continue;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const f = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, hypot(x0 + dx * f - x, z0 + dz * f - z));
    }
  }
  return best;
}

const platforms = new WeakMap();

/** Is kerb i the edge of a station platform? True where a track runs within 3.2 m of the middle of the line. */
export function isPlatform(world, kerbs, i) {
  let known = platforms.get(kerbs);
  if (!known) platforms.set(kerbs, known = new Int8Array(kerbs.count));
  if (!known[i]) known[i] = besideTrack(world, kerbs, i) ? 1 : -1;
  return known[i] > 0;
}

function besideTrack(world, kerbs, i) {
  if (!world.roads.rail.count || kerbs.width[i] < 1.2) return false;
  const v = (kerbs.vertStart[i] + kerbs.vertStart[i + 1] - 1) >> 1;
  const x = (kerbs.xz[2 * v] + kerbs.xz[2 * v + 2]) / 2;
  const z = (kerbs.xz[2 * v + 1] + kerbs.xz[2 * v + 3]) / 2;
  return railDistance(world, x, z, 3.2) < 3.2;
}
