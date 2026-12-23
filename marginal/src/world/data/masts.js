/**
 * Where the masts of the railway stand. Shared by physics and the street renderer. Three-free.
 */
export const MAST_GAP = 50;                         // metres between two masts
const SIDING_LENGTH = 400;                          // tracks shorter than this have no overhead line
const MAST_OFFSET = 2.75;                           // from the centre of the track
/** The steel post, as a cylinder. */
export const MAST_HEIGHT = 7.2;
export const MAST_RADIUS = 0.11;
const known = new WeakMap();

/** Which side of track t is free of other tracks at arc length s: +1 right, −1 left. */
function freeSide(world, t, s, p) {
  const { rail } = world.roads;
  const count = [0, 0];
  const [rx, rz] = [Math.cos(p[3]), Math.sin(p[3])];
  for (let u = 0; u < rail.count; u++) {
    if (u === t) continue;
    for (let v = rail.vertStart[u]; v < rail.vertStart[u + 1] - 1; v++) {
      const [x0, z0, x1, z1] = [rail.xz[2 * v], rail.xz[2 * v + 1], rail.xz[2 * v + 2], rail.xz[2 * v + 3]];
      if (Math.min(x0, x1) > p[0] + 9 || Math.max(x0, x1) < p[0] - 9 || Math.min(z0, z1) > p[2] + 9 || Math.max(z0, z1) < p[2] - 9) continue;
      const [dx, dz] = [x1 - x0, z1 - z0];
      const f = Math.max(0, Math.min(1, ((p[0] - x0) * dx + (p[2] - z0) * dz) / (dx * dx + dz * dz || 1)));
      const [ox, oz] = [x0 + dx * f - p[0], z0 + dz * f - p[2]];
      if (Math.hypot(ox, oz) < 8) count[ox * rx + oz * rz > 0 ? 1 : 0]++;
    }
  }
  return count[1] > count[0] ? -1 : 1;
}

/**
 * All masts of the railway: `{ x, y, z, heading, track, s, side, arm }`; the arm reaches along the heading over the
 * track. Computed once for a world; the same list every time.
 */
export function mastsOf(world) {
  if (known.has(world)) return known.get(world);
  const { rail } = world.roads;
  const out = [];
  for (let t = 0; t < rail.count; t++) {
    const length = rail.length[t];
    if (length < Math.min(SIDING_LENGTH, MAST_GAP * 4)) continue;
    const n = Math.round(length / MAST_GAP);
    for (let k = 0; k <= n; k++) {
      const s = Math.min(length - 0.5, Math.max(0.5, (length * k) / n));
      const p = world.roads.railAlong(t, s, [0, 0, 0, 0]).slice();
      const side = freeSide(world, t, s, p);
      const [rx, rz] = [Math.cos(p[3]), Math.sin(p[3])];
      const x = p[0] + rx * side * MAST_OFFSET;
      const z = p[2] + rz * side * MAST_OFFSET;
      out.push({ x, y: Math.min(p[1], world.heightAt(x, z) + 0.6), z, base: p[1], heading: p[3] - (side * Math.PI) / 2, track: t, s, side });
    }
  }
  known.set(world, out);
  return out;
}
