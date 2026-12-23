/**
 * Which vehicles are about, where and when: hours, districts, colours, plates. Three-free and deterministic.
 */
import { VEHICLES } from '../../content/vehicles.js';
import { hash32 } from '../../core/hash.js';

/** Share of the rush-hour traffic by the hour (GAME_DESIGN 5: peaks 08:00–09:30 and 17:30–19:30, sparse at night). */
const HOURS = [
  [0, 0.16], [2, 0.08], [5, 0.1], [6.5, 0.4], [7.6, 0.8], [8, 1], [9.5, 1], [10.5, 0.66], [12.5, 0.72], [14.5, 0.66], [16.5, 0.8], [17.5, 1],
  [19.5, 1], [20.5, 0.7], [22, 0.4], [24, 0.16],
];

/** 0…1. @param {number} hour 0…24 */
export function rush(hour) {
  for (let i = 1; i < HOURS.length; i++) {
    const [b, v] = HOURS[i];
    if (hour > b) continue;
    const [a, u] = HOURS[i - 1];
    return u + ((v - u) * (hour - a)) / (b - a);
  }
  return HOURS[0][1];
}

const TYPES = Object.keys(VEHICLES).filter((t) => {
  const v = VEHICLES[t];
  return v.service !== 'police' && v.service !== 'ambulance' && v.spawnWeight > 0;
});

const random = (...keys) => hash32(...keys) / 4294967296;

/** The numbers a driver needs of a type. */
const specs = new Map();
export function specOf(type) {
  let s = specs.get(type);
  if (!s) {
    const v = VEHICLES[type];
    if (!v) throw new RangeError(`traffic: no vehicle '${type}'`);
    specs.set(type, (s = { type, cls: v.class, dims: v.dims, topSpeed: v.topSpeed, mass: v.mass, entry: v }));
  }
  return s;
}

/**
 * A type for a driving vehicle.
 * @param {number} key random integer
 * @param {{ hour: number, rank: number, coast?: boolean, industry?: boolean, station?: boolean, bus?: boolean, wide?: boolean,
 *   old?: boolean, only?: string[]|null }} o `rank` of the road class; `bus`: a street with bus stops, `wide` enough for one
 */
export function pickType(key, o) {
  let sum = 0;
  const w = TYPES.map((t) => {
    const v = VEHICLES[t];
    let x = v.spawnWeight;
    if (o.only && !v.service && v.class !== 'bus' && v.class !== 'scooter' && !o.only.includes(t)) return 0;
    switch (v.class) {
      case 'van': case 'pickup': x *= o.industry ? 3 : o.hour > 21 || o.hour < 6 ? 0.3 : 1; break;
      case 'bus': x = o.bus && o.wide && o.hour > 5.5 && o.hour < 24 ? 3.2 : 0; break;
      case 'minibus': if (!o.wide) return 0; break;
      case 'super': x *= o.coast ? 8 : 0.5; break;
      case 'classic': case 'coupe': x *= o.coast ? 2 : 1; break;
      case 'scooter': x *= o.rank < 2 ? 0 : o.old ? 2 : 1; break;
      case 'tuktuk': x *= o.rank < 3 || o.hour < 9 || o.hour > 23 ? 0 : o.old ? 2 : 0.4; break;
      default: break;
    }
    if (v.service === 'taxi') x *= o.station ? 5 : o.hour > 22 || o.hour < 6 ? 3 : 1.2;
    sum += x;
    return x;
  });
  let r = random(key, 31) * sum;
  for (let i = 0; i < TYPES.length; i++) { r -= w[i]; if (r <= 0 && w[i] > 0) return TYPES[i]; }
  return 'hatch_a';
}

/** A type for a parked vehicle that fits its slot. @param {string} kind name of the parking kind */
export function pickParked(key, kind, only) {
  if (kind === 'taxi') return 'taxi_a';
  if (kind === 'moto') return random(key, 41) < 0.7 ? 'scooter_a' : 'moto_a';
  const room = kind === 'kerb' ? 5.35 : 5.3;
  let sum = 0;
  const w = TYPES.map((t) => {
    const v = VEHICLES[t];
    if (v.wheels !== 4 || v.dims.length > room || v.service || (only && !only.includes(t))) return 0;
    sum += v.spawnWeight;
    return v.spawnWeight;
  });
  let r = random(key, 43) * sum;
  for (let i = 0; i < TYPES.length; i++) { r -= w[i]; if (r <= 0 && w[i] > 0) return TYPES[i]; }
  return 'hatch_a';
}

/** Paint and plate of a vehicle, from its number. */
export function look(type, key) {
  const { colors } = VEHICLES[type];
  return { color: colors[hash32(key, 51) % colors.length], plate: 'CS·' + String(hash32(key, 52) % 10000).padStart(4, '0'), seed: key & 0x7fffffff };
}

/**
 * Is a parking slot taken? The same slot answers the same all through a day's part.
 * @param {number} key of the slot @param {number} fill share of its kind @param {string} kind
 * @param {{ day: number, hour: number, town: boolean, beach: boolean, fair: boolean }} o `town`: near shops, `fair`: clear weather
 */
export function taken(key, fill, kind, o) {
  const night = o.hour >= 20 || o.hour < 7;
  let share = fill;
  if (kind === 'kerb' || kind === 'private') share *= night ? 1.25 : o.town ? 1.1 : 0.8;
  else if (kind === 'bay') {
    if (o.beach) share = night ? 0.08 : o.fair && o.hour >= 10 && o.hour < 19 ? 0.92 : 0.25;
    else share *= night ? 0.35 : o.town ? 1.5 : 1;
  } else if (kind === 'taxi') share = night ? 0.6 : 0.85;
  return random(key, o.day, 61) < Math.min(share, 0.96);
}
