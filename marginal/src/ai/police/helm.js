/**
 * Hands and feet of a police driver in a pursuit: a line to keep to, or a point to steer at, and a speed, turned into wheel and pedals of
 * the real vehicle. Three-free.
 */
const G = 9.81;
/** Length. `Math.hypot` makes an object of every result, sixty times a second for all of them. */
export const hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Front wheel angle → steering input, for four wheels and for two (which lean). */
function wheel(vehicle, angle, v) {
  const { tuning, spec } = vehicle; const wb = spec.dims.wheelbase;
  const a = clamp(angle, -tuning.lock, tuning.lock);
  let s;
  if (tuning.lean) {
    const f = clamp((v - 2) / 4, 0, 1);
    const most = Math.min(Math.tan(tuning.lean), 0.6, (v * v * Math.tan(tuning.lock)) / (wb * G)) || 1;
    s = clamp((v * v * Math.tan(a)) / (wb * G * most), -1, 1) * f + (a / tuning.lock) * (1 - f);
  } else s = a / Math.min(tuning.lock, Math.atan((wb * tuning.steerG * G) / Math.max(v * v, 1)) + tuning.steerExtra);
  s = clamp(s, -0.997, 0.997);                          // ±1 would count as a key
  return Math.abs(s) < 0.0011 ? 0.0011 : s;
}

/** Wanted speed → pedals. */
export function pedals(vehicle, want, out) {
  const v = vehicle.state.speed; const dv = want - v; const bike = Boolean(vehicle.tuning.lean);
  out.handbrake = 0;
  if (want < 0.3) { out.throttle = 0; out.brake = v > 0.3 ? clamp(0.25 + v * 0.12, 0, bike ? 0.7 : 1) : 0.5; } else if (dv > -0.4) { out.throttle = clamp(dv * 0.45 + 0.12 + v * 0.008, 0, 1); out.brake = 0; } else { out.throttle = 0; out.brake = clamp((-dv - 0.4) * 0.28, 0, bike ? 0.75 : 1); }
  return out;
}

/** Steer at a point. @param {{ x, z, heading, v }} me @returns {number} rad between where he looks and the point */
export function aimAt(vehicle, me, x, z, want, out) {
  const off = wrap(Math.atan2(x - me.x, me.z - z) - me.heading);
  const v = Math.max(0, me.v); const l = Math.max(4, hyp(x - me.x, z - me.z));
  // The arc that leads through the point (pure pursuit), a little more than that because the car understeers.
  const angle = Math.abs(off) > 1.4 ? Math.sign(off) : Math.atan((2 * vehicle.spec.dims.wheelbase * Math.sin(off)) / l) * 1.25;
  out.steer = wheel(vehicle, angle, v);
  pedals(vehicle, want, out);
  return off;
}

/**
 * Keep to a line of points. @param {{ x, z }[]} pts @param {number} i index near which the vehicle is @param {number} side m to the right of the line
 * @returns {number} m between the front axle and the line
 */
export function keepTo(vehicle, me, pts, i, side, want, out) {
  const { wheelbase } = vehicle.spec.dims; const v = Math.max(0, me.v);
  const ax = me.x + Math.sin(me.heading) * wheelbase * 0.5; const az = me.z - Math.cos(me.heading) * wheelbase * 0.5;
  let best = Infinity; let k = Math.max(0, Math.min(i, pts.length - 2)); let miss = 0;
  for (let j = Math.max(0, i - 3); j < Math.min(pts.length - 1, i + 6); j++) {
    const a = pts[j]; const b = pts[j + 1]; const dx = b.x - a.x; const dz = b.z - a.z; const l2 = dx * dx + dz * dz || 1e-6;
    const t = clamp(((ax - a.x) * dx + (az - a.z) * dz) / l2, 0, 1); const qx = ax - a.x - dx * t; const qz = az - a.z - dz * t; const d = hyp(qx, qz);
    if (d < best) { best = d; k = j; miss = (qz * dx - qx * dz) / Math.sqrt(l2); }           // + right of the line
  }
  // Direction of the line a little ahead of the axle.
  let ahead = 0.8 + v * 0.18; let j = k;
  while (j < pts.length - 2 && ahead > 0) { ahead -= hyp(pts[j + 1].x - pts[j].x, pts[j + 1].z - pts[j].z); if (ahead > 0) j++; }
  const j0 = Math.max(0, j - 1); const j1 = Math.min(pts.length - 1, j + 2);
  const along = Math.atan2(pts[j1].x - pts[j0].x, pts[j0].z - pts[j1].z);
  const angle = wrap(along - me.heading) - Math.atan2(1.5 * (miss - side), 1.4 + v);
  out.steer = wheel(vehicle, angle, v);
  pedals(vehicle, want, out);
  out.off = miss; out.turn = Math.abs(wrap(along - me.heading));
  return miss;
}
