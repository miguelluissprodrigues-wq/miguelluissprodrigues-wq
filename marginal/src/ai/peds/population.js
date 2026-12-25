/**
 * How many people are where, when and in which clothes: the tables of the living town and pure functions over them.
 * Three-free, no state. `docs/systems/peds.md` explains the units.
 *
 * A context is the kind of place: `centre station promenade beach viewpoint quay park industrial suburb coast rural`.
 */
import { POPULATION } from '../../content/characters.js';

/** Walkers per 100 m of path at the busiest hour of the context, in clear weather. */
export const WALKERS = {
  centre: 5, station: 6, promenade: 4.5, beach: 2.5, viewpoint: 2.5, quay: 2, park: 1.4, industrial: 0.8, suburb: 0.5, coast: 0.6, rural: 0.12,
};

/** Share of the busiest hour, for the hours 0, 1 … 23; linear in between. */
export const HOURS = {
  //          0     1     2     3     4     5     6     7     8     9    10    11    12    13    14    15    16    17    18    19    20    21    22    23
  centre: [0.30, 0.16, 0.08, 0.03, 0.02, 0.04, 0.10, 0.25, 0.45, 0.55, 0.65, 0.75, 0.85, 0.80, 0.70, 0.70, 0.75, 0.80, 0.90, 0.95, 1.00, 1.00, 0.85, 0.55],
  station: [0.08, 0.04, 0.02, 0.01, 0.01, 0.08, 0.30, 0.75, 1.00, 0.85, 0.45, 0.40, 0.45, 0.45, 0.40, 0.45, 0.60, 0.90, 1.00, 0.75, 0.45, 0.30, 0.22, 0.14],
  promenade: [0.08, 0.04, 0.02, 0.01, 0.02, 0.12, 0.55, 0.75, 0.70, 0.65, 0.65, 0.70, 0.65, 0.60, 0.60, 0.65, 0.70, 0.80, 0.90, 1.00, 1.00, 0.70, 0.40, 0.18],
  beach: [0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.03, 0.06, 0.10, 0.25, 0.55, 0.85, 0.95, 0.95, 1.00, 1.00, 1.00, 0.90, 0.60, 0.25, 0.10, 0.03, 0.01, 0.00],
  viewpoint: [0.05, 0.02, 0.01, 0.00, 0.00, 0.01, 0.08, 0.12, 0.20, 0.45, 0.70, 0.80, 0.70, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90, 1.00, 1.00, 0.60, 0.20, 0.10],
  quay: [0.10, 0.05, 0.03, 0.03, 0.05, 0.40, 0.90, 1.00, 0.85, 0.70, 0.65, 0.60, 0.55, 0.50, 0.50, 0.55, 0.65, 0.80, 0.90, 0.90, 0.70, 0.45, 0.30, 0.18],
  park: [0.02, 0.01, 0.00, 0.00, 0.00, 0.02, 0.15, 0.35, 0.45, 0.55, 0.75, 0.85, 0.75, 0.70, 0.80, 0.90, 1.00, 1.00, 0.90, 0.70, 0.35, 0.12, 0.06, 0.03],
  industrial: [0.02, 0.02, 0.02, 0.02, 0.03, 0.10, 0.35, 0.80, 1.00, 0.70, 0.55, 0.55, 0.90, 0.85, 0.60, 0.55, 0.60, 0.90, 0.70, 0.25, 0.10, 0.05, 0.03, 0.02],
  suburb: [0.05, 0.03, 0.01, 0.01, 0.01, 0.05, 0.25, 0.70, 0.90, 0.65, 0.60, 0.60, 0.55, 0.50, 0.50, 0.55, 0.65, 0.90, 1.00, 0.90, 0.60, 0.35, 0.20, 0.10],
  coast: [0.00, 0.00, 0.00, 0.00, 0.00, 0.03, 0.25, 0.45, 0.50, 0.55, 0.65, 0.70, 0.60, 0.55, 0.60, 0.70, 0.80, 0.90, 1.00, 1.00, 0.70, 0.20, 0.05, 0.02],
  rural: [0.02, 0.01, 0.00, 0.00, 0.00, 0.05, 0.30, 0.60, 0.80, 0.80, 0.70, 0.60, 0.50, 0.40, 0.45, 0.55, 0.70, 0.90, 1.00, 0.80, 0.40, 0.15, 0.06, 0.03],
};

/** What is left of the walkers in each weather. Rain counts by its strength. */
export const WEATHER = {
  clear: { default: 1 },
  cloudy: { default: 0.95, beach: 0.7 },
  overcast: { default: 0.85, beach: 0.25, promenade: 0.7, viewpoint: 0.6 },
  fog: { default: 0.75, beach: 0.12, promenade: 0.55, viewpoint: 0.25, coast: 0.4 },
  rain: { default: 0.1, beach: 0, station: 0.25, viewpoint: 0, quay: 0.05, park: 0.02, coast: 0.02, promenade: 0.05 },
};

/** Share of the places of a kind that are taken, at the busiest hour; the hours of which context; what bad weather leaves. */
export const SPOTS = {
  bench: { share: 0.5, hours: 'park', dry: true },
  table: { share: 0.85, hours: 'centre', dry: true },
  serve: { share: 0.8, hours: 'centre', dry: true },
  bus: { share: 0.4, hours: 'station', dry: false },
  shop: { share: 0.22, hours: 'centre', dry: true, from: 9, to: 23 },
  view: { share: 0.7, hours: 'viewpoint', dry: true },
  towel: { share: 0.62, hours: 'beach', dry: true, from: 10, to: 19 },
  shallow: { share: 0.3, hours: 'beach', dry: true, from: 10, to: 19 },
  chat: { share: 0.4, hours: 'centre', dry: true },
  phone: { share: 0.25, hours: 'centre', dry: true },
  fish: { share: 0.7, hours: 'quay', dry: true },
};
export const SPOT_KINDS = Object.keys(SPOTS);

/** Value of a 24-hour curve at `hour`. */
export function curve(list, hour) {
  const h = ((hour % 24) + 24) % 24; const i = Math.floor(h); const f = h - i;
  return list[i] * (1 - f) + list[(i + 1) % 24] * f;
}

/** Factor of the weather `{ kind, rain }` on a context. */
export function weatherFactor(context, weather) {
  const pick = (kind) => { const row = WEATHER[kind] || WEATHER.clear; return row[context] ?? row.default; };
  const rain = Math.min(1, (weather?.rain || 0) / 0.6);
  const dry = pick(weather?.kind === 'rain' ? 'overcast' : weather?.kind || 'clear');
  return dry * (1 - rain) + pick('rain') * rain;
}

/** Walkers per 100 m of path. */
export function walkers(context, hour, weather) {
  return WALKERS[context] * curve(HOURS[context], hour) * weatherFactor(context, weather);
}

/** Share of the places of kind `spot` that are taken, 0…1. */
export function occupancy(spot, hour, weather) {
  const s = SPOTS[spot]; const h = ((hour % 24) + 24) % 24;
  if (s.from !== undefined && (h < s.from || h >= s.to)) return 0;
  const f = weatherFactor(s.hours, weather);
  return s.share * curve(HOURS[s.hours], h) * (s.dry ? f * (1 - Math.min(1, (weather?.rain || 0) / 0.3)) : Math.max(0.35, f));
}

const SOURCE = {
  centre: 'street', station: 'street', promenade: 'promenade', beach: 'beach', viewpoint: 'promenade', quay: 'quay', park: 'street',
  industrial: 'industrial', suburb: 'street', coast: 'promenade', rural: 'street',
};
const between = (h, a, b) => (a <= b ? h >= a && h < b : h >= a || h < b);
/** 1 at dawn and dusk, when people run. */
export const joggerHours = (h) => (between(h, 5.5, 9) || between(h, 18.5, 21.5) ? 1 : between(h, 22, 5.5) ? 0.15 : 0.3);

/**
 * Weights of the character presets in a context at an hour. Starts from `POPULATION` of `src/content/characters.js`.
 * @returns {Record<string, number>}
 */
export function presetWeights(context, hour, weather) {
  const h = ((hour % 24) + 24) % 24;
  const evening = context === 'centre' && between(h, 19, 5);
  const w = { ...POPULATION[evening ? 'oldTownNight' : SOURCE[context]] };
  const scale = (name, k) => { if (w[name] !== undefined) w[name] *= k; };
  if (context === 'station') {
    const rush = between(h, 7, 9.5) || between(h, 17, 19.5);
    w.business = rush ? 60 : 18; w.tourist = 14;
  }
  if (context === 'promenade' || context === 'coast') scale('jogger', 3 * joggerHours(h));
  if (context === 'viewpoint') { w.tourist = 75; w.jogger = 2; }
  if (context === 'suburb' || context === 'rural') { scale('tourist', 0.15); scale('waiter', 0); scale('hivis', 0.5); w.jogger = 6 * joggerHours(h); }
  if (context === 'park') { w.oldMan = 12; w.oldLady = 10; w.jogger = 14 * joggerHours(h); scale('waiter', 0); scale('worker', 0.3); scale('hivis', 0.3); }
  if (context !== 'beach' && !(between(h, 10, 19.5) && (weather?.kind === 'clear' || weather?.kind === 'cloudy' || !weather?.kind))) scale('beach', 0);
  if (between(h, 21.5, 7)) { scale('oldLady', 0.05); scale('oldMan', 0.2); scale('worker', 0.2); scale('hivis', 0.2); }
  if ((weather?.rain || 0) > 0.1) { scale('jogger', 0.3); scale('beach', 0); }
  return w;
}

/** Presets for a kind of place, where they differ from those of the context. */
const SPOT_PRESETS = {
  towel: { beach: 1 }, shallow: { beach: 1 }, view: { tourist: 80, casual: 20 }, fish: { fisherman: 85, oldMan: 15 }, serve: { waiter: 1 },
};
export const spotPresets = (kind, context, hour, weather) => SPOT_PRESETS[kind] || (() => {
  const w = presetWeights(context, hour, weather); delete w.jogger; if (kind !== 'chat') delete w.waiter; delete w.beach; return Object.keys(w).length ? w : { casual: 1 };
})();

/** Key drawn in proportion to its weight; `u` uniform in [0, 1). */
export function draw(weights, u) {
  let sum = 0; for (const k in weights) sum += weights[k];
  let r = u * sum; let last = null;
  for (const k in weights) { if (!(weights[k] > 0)) continue; last = k; r -= weights[k]; if (r < 0) return k; }
  return last;
}

/** How many walk together: 1 to 4. */
export function groupSize(context, preset, hour, u) {
  if (preset === 'jogger') return u < 0.15 ? 2 : 1;
  if (preset === 'business' || preset === 'worker' || preset === 'hivis' || preset === 'mechanic' || preset === 'waiter' || preset === 'fisherman') return u < 0.12 ? 2 : 1;
  const social = context === 'centre' && between(hour, 18, 2) ? 0.62 : context === 'promenade' || context === 'viewpoint' || context === 'beach' ? 0.5 : context === 'suburb' ? 0.22 : 0.36;
  return u < social * 0.75 ? 2 : u < social * 0.93 ? 3 : u < social ? 4 : 1;
}

/** Walking speed in m/s of a preset; `u` uniform in [0, 1); faster in rain and in the rush. */
export function walkSpeed(preset, context, u, rain = 0) {
  if (preset === 'jogger') return 2.7 + 0.8 * u;
  const [a, b] = preset === 'oldLady' || preset === 'oldMan' ? [0.75, 1.05] : preset === 'tourist' ? [1.0, 1.35] : preset === 'business' ? [1.4, 1.75] : [1.15, 1.6];
  const v = a + (b - a) * u;
  return Math.min(2.1, v * (1 + 0.35 * Math.min(1, rain * 2)));
}

/**
 * How many people to have: the expected numbers of walkers and of taken places, reduced to `cap` together.
 * Places take at most `spotShare` of the people. `fair`: the numbers of the same hour in fair weather; rain takes its share of the people
 * one would see then, not of a crowd that is far beyond the cap.
 */
export function targets(walk, spot, cap, scale = 1, spotShare = 0.7, fair = null) {
  const most0 = fair ? (fair.walk + fair.spot) * scale : 0; if (most0 > cap) cap *= Math.min(1, (walk + spot) * scale / most0);
  let w = walk * scale; let s = spot * scale;
  if (w + s > cap) {
    const k = cap / (w + s); w *= k; s *= k;
    const most = cap * spotShare;
    if (s > most) { w = Math.min(walk * scale, cap - most); s = Math.min(spot * scale, cap - w); }
  }
  return { walk: Math.round(w), spot: Math.round(s) };
}
