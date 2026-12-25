/**
 * Hanging wires: spans between power poles, and the overhead line of the railway. Pure functions. Three-free.
 */
export const REACH = 160;                                  // metres between two poles of one line, at most
export const USUAL = 75;                                   // longer spans only straight on, or between poles that have none
const NEAR = 10;
const CLEAR = 4.5;                                  // a long span stays this far above the ground
const ROOF = 4;                                     // and its houses end this far above their eaves
const TURN = Math.cos((105 * Math.PI) / 180);       // two spans at a pole open at least this wide
const STRAIGHT = Math.cos((130 * Math.PI) / 180);

/**
 * Points of a wire that hangs from a to b with the given sag in the middle: a parabola, `n + 1` points `[x, y, z]`.
 */
export function hang(a, b, sag, n) {
  const out = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t), a[2] + (b[2] - a[2]) * t]);
  }
  return out;
}

/**
 * May a long span hang between two points `{ x, y, z }`: clear of the ground and of the houses of the loaded tiles?
 */
export function clearSpan(world, a, b) {
  const points = hang([a.x, a.y, a.z], [b.x, b.y, b.z], sagOf(Math.hypot(a.x - b.x, a.z - b.z)), 24);
  for (const [x, y, z] of points.slice(1, -1)) {
    if (y - world.heightAt(x, z) < CLEAR) return false;
    const { ix, iz } = world.tileAt(x, z);
    const tile = world.getTile(ix, iz);
    if (!tile) continue;
    const { bld } = tile;
    for (let i = 0; i < bld.count; i++) {
      if (bld.eave[i] + ROOF < y) continue;
      const v0 = bld.vertStart[bld.ringStart[i]];
      const v1 = bld.vertStart[bld.ringStart[i] + 1];
      if (Math.abs(bld.xz[2 * v0] - x) > 60 || Math.abs(bld.xz[2 * v0 + 1] - z) > 60) continue;
      let inside = false;
      for (let v = v0, u = v1 - 1; v < v1; u = v++) {
        const [ax, az, bx, bz] = [bld.xz[2 * u], bld.xz[2 * u + 1], bld.xz[2 * v], bld.xz[2 * v + 1]];
        if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
      }
      if (inside) return false;
    }
  }
  return true;
}

/** Sag of a span of the given length, metres: long ones are pulled tighter. */
export const sagOf = (length) => 0.1 + 0.00028 * Math.min(length, USUAL) ** 2 + 0.012 * Math.max(0, length - USUAL);

/**
 * Which poles are joined by wires: the shortest spans first, at most two at a pole, never at a sharp angle; beyond 75 m
 * only straight on.
 * @param {number[]} xz x, z pairs
 * @param {(i: number, j: number) => boolean} [open] may a long span pass here
 * @returns {number[][]} pairs of indices
 */
export function linkPoles(xz, open = null) {
  const n = xz.length / 2;
  const pairs = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(xz[2 * i] - xz[2 * j], xz[2 * i + 1] - xz[2 * j + 1]);
      if (d >= NEAR && d <= REACH) pairs.push([d, i, j]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const at = Array.from({ length: n }, () => []);
  const out = [];
  const fits = (i, dx, dz, limit) => at[i].length === 0 || (at[i].length === 1 && at[i][0][0] * dx + at[i][0][1] * dz < limit);
  for (const [d, i, j] of pairs) {
    const dx = (xz[2 * j] - xz[2 * i]) / d;
    const dz = (xz[2 * j + 1] - xz[2 * i + 1]) / d;
    const limit = d > USUAL ? STRAIGHT : TURN;
    if (!fits(i, dx, dz, limit) || !fits(j, -dx, -dz, limit) || (d > USUAL && open && !open(i, j))) continue;
    at[i].push([dx, dz]);
    at[j].push([-dx, -dz]);
    out.push([i, j]);
  }
  return out;
}

/**
 * How the cross-arms stand: across the line. @returns {(number|null)[]} heading per pole, null where no wire ends
 */
export function armHeadings(xz, spans) {
  const sum = Array.from({ length: xz.length / 2 }, () => [0, 0]);
  for (const [a, b] of spans) {
    const [dx, dz] = [xz[2 * b] - xz[2 * a], xz[2 * b + 1] - xz[2 * a + 1]];
    const l = Math.hypot(dx, dz);
    for (const k of [a, b]) {
      const s = sum[k];
      const sign = s[0] * dx + s[1] * dz < 0 ? -1 : 1;
      s[0] += (sign * dx) / l;
      s[1] += (sign * dz) / l;
    }
  }
  return sum.map(([x, z]) => (x || z ? Math.atan2(x, -z) : null));
}

const RIBBON = { along: [0, 0, 0, 0], look: [0, 0, 0, 0] };

/** Append a wire through `points` to a `wire` writer. `radius` in metres; `tint` 0…255, dark to light. */
export function wire(w, points, radius, tint = 40) {
  const r = Math.max(1, Math.min(255, Math.round(radius * 10000)));
  for (let k = 0; k < points.length - 1; k++) {
    const a = points[k];
    const b = points[k + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (l < 1e-3) continue;
    const { along, look } = RIBBON;
    for (let c = 0; c < 3; c++) along[c] = Math.round(((b[c] - a[c]) / l) * 127);
    look[0] = r;
    look[1] = tint;
    along[3] = 127;
    const i = w.columns(a, along, look);
    along[3] = -127;
    w.columns(a, along, look);
    w.columns(b, along, look);
    along[3] = 127;
    w.columns(b, along, look);
    w.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
}
