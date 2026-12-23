/**
 * Sun, moon and stars over Cascais in late June. Three-free, pure functions.
 * Angles in radians, azimuth clockwise from north, clock in hours of local summer time (UTC+1).
 */
const RAD = Math.PI / 180;
const TAU = 2 * Math.PI;

export const LATITUDE = 38.7 * RAD;
/** Clock time at which the sun is due south: 12 h + 1 h summer time + 9.42° west + equation of time. */
export const SOLAR_NOON = 13 + 9.42 / 15 + 0.03;
/** Days from new moon to new moon. */
export const LUNATION = 29.530589;
/** Age of the moon at midnight before day 1: waxing, nearly full, so the first nights have moonlight. */
const FIRST_AGE = 12.2;
const OBLIQUITY = 23.44 * RAD;
const SUN_LONGITUDE = 92 * RAD;                    // 23 June, the same on every game day
const MOON_TILT = 5.14 * RAD;
const MOON_NODE = 40 * RAD;

const SUN = equatorial(SUN_LONGITUDE, 0);

/** Equatorial unit vector of an ecliptic longitude and latitude. */
function equatorial(lon, lat, out = { x: 0, y: 0, z: 0 }) {
  const x = Math.cos(lat) * Math.cos(lon);
  const y0 = Math.cos(lat) * Math.sin(lon);
  const z0 = Math.sin(lat);
  const c = Math.cos(OBLIQUITY);
  const s = Math.sin(OBLIQUITY);
  out.x = x;
  out.y = c * y0 - s * z0;
  out.z = s * y0 + c * z0;
  return out;
}

/** Local sidereal time as an angle. @param {number} clock hours */
export function siderealAngle(clock) {
  return Math.atan2(SUN.y, SUN.x) + (clock - SOLAR_NOON) * 15 * RAD;
}

/**
 * Row-major 3 × 3 matrix that turns an equatorial unit vector (x to the vernal equinox, z to the
 * celestial north pole) into world axes (x east, y up, z south).
 * @param {number} clock hours @param {number[]} [out] 9 numbers
 */
export function starMatrix(clock, out = new Array(9)) {
  const l = siderealAngle(clock);
  const cl = Math.cos(l);
  const sl = Math.sin(l);
  const cp = Math.cos(LATITUDE);
  const sp = Math.sin(LATITUDE);
  out[0] = -sl; out[1] = cl; out[2] = 0;                       // east
  out[3] = cl * cp; out[4] = sl * cp; out[5] = sp;             // up
  out[6] = cl * sp; out[7] = sl * sp; out[8] = -cp;            // south
  return out;
}

const m = new Array(9).fill(0);
const moon = { x: 0, y: 0, z: 0 };

/** Unit world vector of an equatorial one, with refraction near the horizon. */
function toWorld(v, clock, out) {
  starMatrix(clock, m);
  const x = m[0] * v.x + m[1] * v.y + m[2] * v.z;
  const y = m[3] * v.x + m[4] * v.y + m[5] * v.z;
  const z = m[6] * v.x + m[7] * v.y + m[8] * v.z;
  const e = Math.asin(Math.min(Math.max(y, -1), 1));
  const lifted = e + refraction(e);
  const k = Math.cos(lifted) / Math.max(Math.sqrt(x * x + z * z), 1e-9);
  out.x = x * k;
  out.y = Math.sin(lifted);
  out.z = z * k;
  return out;
}

/** Bending of light near the horizon (Saemundsson), faded out below it. */
function refraction(e) {
  const deg = e / RAD;
  if (deg < -4) return 0;
  const d = Math.max(deg, -1);
  const r = 1.02 / Math.tan((d + 10.3 / (d + 5.11)) * RAD) / 60 * RAD;
  return Math.max(r, 0) * Math.min(1, (deg + 4) / 3);
}

/** Direction to the sun. @param {number} clock hours @param {{x,y,z}} [out] unit vector, world axes */
export function sunDirection(clock, out = { x: 0, y: 0, z: 0 }) {
  return toWorld(SUN, clock, out);
}

/** Age of the moon in days, 0 = new. @param {number} day from 1 @param {number} clock hours */
export function moonAge(day, clock) {
  const age = (FIRST_AGE + (day - 1) + clock / 24) % LUNATION;
  return age < 0 ? age + LUNATION : age;
}

/** Lit part of the disc, 0…1. */
export function moonPhase(day, clock) {
  return (1 - Math.cos((moonAge(day, clock) / LUNATION) * TAU)) / 2;
}

/** Direction to the moon. @param {number} day @param {number} clock @param {{x,y,z}} [out] */
export function moonDirection(day, clock, out = { x: 0, y: 0, z: 0 }) {
  const lon = SUN_LONGITUDE + (moonAge(day, clock) / LUNATION) * TAU;
  return toWorld(equatorial(lon, MOON_TILT * Math.sin(lon - MOON_NODE), moon), clock, out);
}

/** Elevation of a unit direction. */
export const elevation = (d) => Math.asin(Math.min(Math.max(d.y, -1), 1));

/** Compass azimuth 0…2π of a direction. */
export function azimuth(d) {
  const a = Math.atan2(d.x, -d.z);
  return a < 0 ? a + TAU : a;
}
