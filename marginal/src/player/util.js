/** Small numbers shared by the player modules. Three-free. */
export const TAU = 2 * Math.PI;
export const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
export const lerp = (a, b, k) => a + (b - a) * k;
/** 0 at a, 1 at b, smooth at both ends. */
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Share of the way that an exponential approach of `rate` 1/s covers in `dt`: the same result at any frame rate. */
export const share = (rate, dt) => 1 - Math.exp(-rate * dt);
/**
 * A value on a spring that does not swing over: it sets off gently and arrives gently, at any frame rate. Writes `o.x` and its speed `o.v`.
 * @param {{ x: number, v: number }} o @param {number} rate 1/s: after 4 / rate it is nine tenths there
 */
export function follow(o, goal, rate, dt) {
  const m = Math.exp(-rate * dt); const d = o.x - goal; const j = (o.v + rate * d) * dt;
  o.v = (o.v - rate * j) * m; o.x = goal + (d + j) * m;
  if (Math.abs(o.x - goal) < 1e-5 && Math.abs(o.v) < 1e-4) { o.x = goal; o.v = 0; }
  return o.x;
}
/** Move `from` towards `to` by at most `step`. */
export const toward = (from, to, step) => (Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step);
/** Shortest signed angle from a to b. */
export function angleTo(a, b) {
  const d = (b - a) % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
}
/** Compass heading of a direction (DESIGN 3). */
export const headingOf = (dx, dz) => Math.atan2(dx, -dz);
/** Heading of a body rotation; NaN for one that stands on end. */
export function headingOfQuat(q) {
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  return Math.hypot(fx, fz) < 0.05 ? NaN : Math.atan2(fx, -fz);
}
/** y of the up axis of a rotation: 1 upright, 0 on its side. */
export const upOf = (q) => 1 - 2 * (q.x * q.x + q.z * q.z);

/** Point of a vehicle's frame in the world. @returns {{ x, y, z }} out */
export function toWorld(p, q, x, y, z, out = {}) {
  const tx = 2 * (q.y * z - q.z * y); const ty = 2 * (q.z * x - q.x * z); const tz = 2 * (q.x * y - q.y * x);
  out.x = p.x + x + q.w * tx + q.y * tz - q.z * ty;
  out.y = p.y + y + q.w * ty + q.z * tx - q.x * tz;
  out.z = p.z + z + q.w * tz + q.x * ty - q.y * tx;
  return out;
}
/** A world point in a vehicle's frame. */
export function toLocal(p, q, x, y, z, out = {}) {
  return toWorld(ZERO, { x: -q.x, y: -q.y, z: -q.z, w: q.w }, x - p.x, y - p.y, z - p.z, out);
}
const ZERO = Object.freeze({ x: 0, y: 0, z: 0 });

/** Box of a vehicle in its own frame: half width, and the z of nose and tail. */
export function boxOf({ length, width, wheelbase, overhangF }) {
  const nose = -(wheelbase / 2 + overhangF);
  return { w: width / 2, nose, tail: nose + length };
}
/** Distance from a point of the vehicle's frame to its box, 0 inside. */
export function boxDistance(b, x, z) {
  return Math.hypot(Math.max(Math.abs(x) - b.w, 0), Math.max(b.nose - z, z - b.tail, 0));
}
