/**
 * What the data does not say about a building and its place suggests: which old fronts are tiled, which ground floors are shops
 * and of what trade, which boxes in gardens are sheds. Only from the record, its mass, the streets and the facilities of
 * `places.json`, so it is the same on every visit, at every level of detail and on every tier. No three, no DOM.
 */
import { hash32 } from '../../core/hash.js';
import { TRADES } from './pictures.js';

const REACH = 130;                                  // metres: facilities that make a place a centre
const SHOP_DOOR = 28;                               // metres: a facility this near is the shop itself
const LIVELY = ['cafe', 'pharmacy', 'supermarket', 'square', 'hotel'];
const OLD = ['plain', 'traditional'];
const ROWS = ['terrace', 'townhouse'];
const TRADING = ['terrace', 'townhouse', 'apartments', 'commercial'];
const FOOD = 9;                                     // first trades of the list: cafés and restaurants
const CHEMIST = TRADES.findIndex((t) => t.word === 'FARMÁCIA');
const GROCERS = ['MERCEARIA', 'MINIMERCADO', 'FRUTARIA'].map((word) => TRADES.findIndex((t) => t.word === word));

/** The facilities that matter here, as `{ x, z, kind }`. */
export function livelyPlaces(world) {
  const f = world.places && world.places.facilities;
  if (!f) return [];
  const names = world.classes.facilityKind;
  const out = [];
  for (let i = 0; i < f.count; i++) {
    const kind = names[f.kind[i]].name;
    if (LIVELY.includes(kind)) out.push({ x: f.xz[2 * i], z: f.xz[2 * i + 1], kind });
  }
  return out;
}

/** `(x, z) → { count, kind }`: facilities within 130 m, and the kind of the one next door or null. */
export function placeFinder(world) {
  const all = livelyPlaces(world);
  const cells = new Map();
  const key = (x, z) => Math.floor(x / REACH) * 65536 + Math.floor(z / REACH);
  for (const p of all) {
    const k = key(p.x, p.z);
    if (cells.has(k)) cells.get(k).push(p);
    else cells.set(k, [p]);
  }
  return (x, z) => {
    let count = 0;
    let kind = null;
    let best = SHOP_DOOR;
    for (let a = -1; a <= 1; a++) {
      for (let c = -1; c <= 1; c++) {
        for (const p of cells.get(key(x + a * REACH, z + c * REACH)) || []) {
          const d = Math.hypot(p.x - x, p.z - z);
          if (d < REACH) count++;
          if (d < best && p.kind !== 'square' && p.kind !== 'hotel') { best = d; kind = p.kind; }
        }
      }
    }
    return { count, kind };
  };
}

/** Trade (index into `TRADES`) of a shop by its seed and the facility next door. */
export function tradeOf(seed, kind) {
  const h = hash32(seed, 101);
  if (kind === 'pharmacy') return CHEMIST;
  if (kind === 'cafe') return h % FOOD;
  if (kind === 'supermarket') return GROCERS[h % GROCERS.length];
  const t = h % TRADES.length;
  return t === CHEMIST ? 1 : t;
}

/**
 * Complete a building from `readBuilding` in place: style, `is.shop`, `is.annex`, `is.dado`, `trade`, `centre`.
 * @param {object} site as `buildRecord`; without `placesNear` nothing is added
 */
export function dress(site, b, classes, ids) {
  b.trade = 0;
  b.centre = 0;
  if (b.is.blank && !b.is.annex && b.floors === 1 && b.eave - b.base < 4.3 && b.roof.name === 'flat' && b.rings.length === 1) b.is.annex = true;     // a shed by any other name
  if (b.style.name === 'glass') b.is.shop = false;                                   // a curtain wall has a door, but no shop fronts
  if (!site.placesNear || b.kind.name === 'canopy') return b;
  const { count, kind } = site.placesNear(b.cx, b.cz);
  b.centre = count;
  const m = hash32(b.mass, 17) % 100;
  if (!b.is.blank && OLD.includes(b.style.name)) {
    if (ROWS.includes(b.kind.name) && b.floors > 1 && count >= 2 && m < 26) {
      b.styleId = ids.style.azulejo;
      b.style = classes.style[b.styleId];
    } else if (count >= 1 && m >= 60 && m < 84) b.is.dado = true;
  }
  const h = hash32(b.seed, 103) % 100;
  if (b.style.name !== 'glass' && !b.is.blank && !b.is.shop && b.floors > 1 && TRADING.includes(b.kind.name) && count >= 2 && h < Math.min(72, 16 * count)) {
    const at = site.street(b.cx, b.cz);
    if (at && Math.hypot(at.x - b.cx, at.z - b.cz) < 24) b.is.shop = true;
  }
  if (b.is.shop) b.trade = tradeOf(b.seed, kind);
  return b;
}
