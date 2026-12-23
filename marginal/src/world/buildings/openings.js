/**
 * The one rule for what fills a window bay: `openingAt` here and `OPENING_GLSL` for the façade shader are the same sum
 * (tests/unit/buildings.openings.test.mjs runs the shader text as JavaScript against it). Everything that is built near the
 * camera, every door other systems ask for, and what the shader paints come from it. No three, no DOM.
 */
import { hash32 } from '../../core/hash.js';
import { accentOf } from './palette.js';
import { hasBalcony, storeyFloor } from './footprint.js';
import { TRADES } from './pictures.js';

/** Window width, height, sill height and stone frame width (metres) by style name. */
export const WINDOWS = {
  plain: [1.25, 1.25, 1.0, 0.1], traditional: [1.0, 1.65, 0.75, 0.17], azulejo: [1.0, 1.75, 0.7, 0.2],
  villa: [1.6, 1.45, 0.85, 0.14], balconies: [1.9, 1.35, 0.95, 0.05], modern: [2.5, 1.9, 0.45, 0.04],
  glass: [1.44, 2.9, 0.1, 0], industrial: [3.4, 0.9, 3.4, 0.06], stone: [1.0, 1.9, 0.9, 0.24], blank: [0, 0, 0, 0],
};

export const OPENING = { WINDOW: 1, BALCONY: 2, DOOR: 3, GARAGE: 4, SHOP: 5 };

/** Styles with a stone surround whatever the trim (façade shader: the same list). */
export const STONE_STYLES = ['traditional', 'azulejo', 'stone'];
const SHUTTERED = ['traditional', 'villa'];
const BOXED = ['plain', 'balconies', 'modern'];

const fract = (v) => v - Math.floor(v);

/**
 * GLSL twin of `openingAt`, scalars only. Sets the globals oKind (0 none, else `OPENING`), oW, oH, oSill, oFrame (metres),
 * oShutter (width of a leaf, 0 none), oShut (1: the leaves are closed), oBox (1: a roller box above the window).
 * @param {object} style `world.ids.style`
 */
export const openingGlsl = (style) => {
  const any = (names) => names.map((n) => `style == ${style[n]}.0`).join(' || ');
  return `
float oKind; float oW; float oH; float oSill; float oFrame; float oShutter; float oShut; float oBox;
void bRule(float ww, float wh, float ws, float wf, float style, float seed, float bw, float bh, float floors, float col, float storey, float low, float doorCol, float garageCol, float shop, float period, float phase, float run) {
  oKind = 1.0; oSill = ws; oFrame = wf; oShutter = 0.0; oShut = 0.0; oBox = 0.0;
  oW = min(ww * (0.92 + 0.16 * fract(seed * 0.37)), bw - 0.5);
  oH = min(wh, bh - ws - 0.4);
  if (storey == low && col == doorCol) {
    oKind = 3.0; oSill = 0.0; oW = floors > 2.5 ? 1.7 : 1.05; oH = min(2.2, bh - 0.4); oFrame = max(wf, 0.1);
  } else if (shop > 0.5 && storey < 0.5) {
    oKind = 5.0; oSill = 0.3; oW = bw - 0.45; oH = bh - 1.15; oFrame = 0.08;
  } else if (storey < 0.5 && col + 1.0 == garageCol) {
    oKind = 4.0; oSill = 0.0; oW = min(2.6, bw - 0.25); oH = min(2.2, bh - 0.4); oFrame = 0.05;
  } else if (period > 0.5 && storey > 0.5 && mod(col + phase, period) < run) {
    oKind = 2.0; oSill = 0.06; oW = min(max(oW, 1.5), bw - 0.4); oH = min(2.2, bh - 0.45);
  } else {
    if ((${any(SHUTTERED)}) && mod(seed, 10.0) < 6.0) {
      float leaf = min(oW * 0.475, (bw * 0.5 - oW * 0.5 - wf) * 0.92);
      if (leaf > 0.18) { oShutter = leaf; oShut = fract(col * 0.7548 + storey * 0.5698 + seed * 0.3247) < 0.14 ? 1.0 : 0.0; }
    }
    if ((${any(BOXED)}) && mod(seed, 7.0) < 3.0) oBox = 1.0;
  }
  oW = max(oW, 0.3); oH = max(oH, 0.3);
}`;
};

/**
 * What fills bay `col` of storey `storey`.
 * @param {string} style name @param {number} seed byte (0…255) of the panel
 * @param {{ bay: number, height: number, floors: number, col: number, storey: number, low: number, door: number,
 *   garage: number, shop: boolean, balcony: object|null }} o `height`: of the storey; door, garage: bays or -1; shop: the bay belongs to a shop (`shopAt`)
 * @returns {{ kind: number, w: number, h: number, sill: number, frame: number, shutter: number, shut: boolean, box: boolean }}
 */
export function openingAt(style, seed, { bay, height, floors, col, storey, low, door, garage, shop, balcony }) {
  const [ww, wh, ws, wf] = WINDOWS[style] || WINDOWS.plain;
  const o = { kind: OPENING.WINDOW, w: Math.min(ww * (0.92 + 0.16 * fract(seed * 0.37)), bay - 0.5), h: Math.min(wh, height - ws - 0.4), sill: ws, frame: wf, shutter: 0, shut: false, box: false };
  if (storey === low && col === door) {
    Object.assign(o, { kind: OPENING.DOOR, sill: 0, w: floors > 2 ? 1.7 : 1.05, h: Math.min(2.2, height - 0.4), frame: Math.max(wf, 0.1) });
  } else if (shop && storey === 0) {
    Object.assign(o, { kind: OPENING.SHOP, sill: 0.3, w: bay - 0.45, h: height - 1.15, frame: 0.08 });
  } else if (storey === 0 && col === garage) {
    Object.assign(o, { kind: OPENING.GARAGE, sill: 0, w: Math.min(2.6, bay - 0.25), h: Math.min(2.2, height - 0.4), frame: 0.05 });
  } else if (storey > 0 && hasBalcony(balcony, col)) {
    Object.assign(o, { kind: OPENING.BALCONY, sill: 0.06, w: Math.min(Math.max(o.w, 1.5), bay - 0.4), h: Math.min(2.2, height - 0.45) });
  } else {
    if (SHUTTERED.includes(style) && seed % 10 < 6) {
      const leaf = Math.min(o.w * 0.475, (bay * 0.5 - o.w * 0.5 - wf) * 0.92);
      if (leaf > 0.18) {
        o.shutter = leaf;
        o.shut = fract(col * 0.7548 + storey * 0.5698 + seed * 0.3247) < 0.14;
      }
    }
    if (BOXED.includes(style) && seed % 7 < 3) o.box = true;
  }
  o.w = Math.max(o.w, 0.3);
  o.h = Math.max(o.h, 0.3);
  return o;
}

/**
 * Every opening of the panels of a building, with its place in the world.
 * @param {object} b `Building` @param {object[]} panels `wallPanels`; which bays are shops: `placeShops`
 * @returns {object[]} `openingAt` plus `{ panel, col, storey, x, y, z (centre on the wall), nx, nz, floor (height of its storey),
 *   seed, accent }`
 */
export function openingsOf(b, panels) {
  const out = [];
  if (b.style.name === 'glass') return out;         // a curtain wall has no openings of its own, but may have a door: `doorsOf`
  for (const w of panels) {
    if (!w.n) continue;
    const seed = w.seed & 255;
    for (let storey = w.low; storey < b.floors; storey++) {
      const height = storey ? b.floorH : b.groundH;
      const floor = storeyFloor(b, storey);
      for (let col = 0; col < w.n; col++) out.push(placed(b, w, seed, col, storey, height, floor, !storey && !!shopAt(w, col)));
    }
  }
  return out;
}

function placed(b, w, seed, col, storey, height, floor, shop) {
  const o = openingAt(b.style.name, seed, { bay: w.bay, height, floors: b.floors, col, storey, low: w.low, door: w.door, garage: w.garage, shop, balcony: w.balcony });
  const a = w.start + (col + 0.5) * w.bay;
  const e = w.edge;
  return Object.assign(o, {
    panel: w, col, storey, floor, seed, accent: accentOf(w.seed),
    x: w.p[0] + e.dx * a, y: floor + o.sill + o.h / 2, z: w.p[1] + e.dz * a, nx: e.nx, nz: e.nz,
  });
}

/**
 * The doors of a building: house doors, garages, one for every shop, and the door of a shed.
 * @returns {object[]} `{ kind: 'door' | 'garage' | 'shop' | 'shed', x, y, z, nx, nz, width, height, storey, ground, leaves }`:
 *   (x, y, z) the middle of the threshold on the face of the wall, (nx, nz) out of the house, `ground` the terrain before it,
 *   `leaves` 1 or 2
 */
export function doorList(b, panels, shops, shed, ground) {
  const out = [];
  const add = (kind, p, y, w, h, storey, e, leaves = w > 1.4 && kind !== 'garage' ? 2 : 1) => out.push({
    kind, x: p[0], y, z: p[1], nx: e.nx, nz: e.nz, width: w, height: h, storey,
    ground: ground(p[0] + e.nx * 0.5, p[1] + e.nz * 0.5), leaves,
  });
  const at = (w, a) => [w.p[0] + w.edge.dx * a, w.p[1] + w.edge.dz * a];
  for (const w of panels) {
    for (const [kind, col, storey] of [['door', w.door, w.low], ['garage', w.garage, 0]]) {
      if (col < 0 || !w.n) continue;
      const o = openingAt(b.style.name, w.seed & 255, {
        bay: w.bay, height: storey ? b.floorH : b.groundH, floors: b.floors, col, storey, low: w.low, door: w.door, garage: w.garage, shop: false, balcony: null,
      });
      add(kind, at(w, w.start + (col + 0.5) * w.bay), storeyFloor(b, storey), o.w, o.h, storey, w.edge);
    }
    if (shops.has(w)) {
      for (const s of w.shops) add('shop', at(w, w.start + (s.door + 0.5) * w.bay), b.floor0, Math.min(1.5, w.bay - 0.45), Math.min(2.4, b.groundH - 0.87), 0, w.edge, 2);
    }
  }
  if (shed) add(shed.garage ? 'garage' : 'shed', shed.at, shed.y, shed.w, shed.h, 0, shed.edge);
  return out;
}

/** Where a panel may have shops: runs of bays on both sides of the house door, `[first bay, bays]`. */
export function shopRuns(w) {
  if (w.door < 0) return [[0, w.n]];
  return [[0, w.door], [w.door + 1, w.n - w.door - 1]].filter(([, n]) => n > 0);
}

const CHEMIST = TRADES.findIndex((t) => t.word === 'FARMÁCIA');
const SECOND = 17;                                  // the second shop of a panel has the trade this many places on
const REACH = 7;                                    // bays between the middle of a run and the door of its shop: four bits
const STEPS = 1.02;                                 // metres of steps before the door of a shop
const LEVEL = [-0.2, 0.2];                          // metres from the ground up to a threshold that needs no step
const SUNK = -0.3;                                  // the ground may stand this much above the floor

/** Trade of the second shop of a panel; a chemist only where the data has one, and that is the first. The façade shader does the same. */
export function secondTrade(trade) {
  const t = (trade + SECOND) % TRADES.length;
  return t === CHEMIST ? t + 1 : t;
}

/** Is this shop still open at night? `seed` of the panel. A sum of whole numbers, so that every GPU agrees with it. */
export const shopOpen = (seed, second) => ((seed & 255) * 37 + (second ? 91 : 0)) % 256 < 210;

/**
 * The shops of a panel. A shop needs a door people can reach: level with the pavement, or up to a metre above it with steps.
 * Its door is in the bay that fits best, nearest to the middle of the run; a run without such a bay has windows like the rest of the house.
 * Sets `w.shops` = `[{ c0, n, door, ground, second, trade, open }]` (first bay, bays, bay of the door, terrain before it) and returns it.
 */
export function placeShops(b, w, ground, taken) {
  const e = w.edge;
  w.shops = [];
  for (const [c0, n] of shopRuns(w)) {
    const mid = c0 + (n >> 1);
    let best = null;
    for (let c = Math.max(c0, mid - REACH); c <= Math.min(c0 + n - 1, mid + REACH); c++) {
      const a = w.start + (c + 0.5) * w.bay;
      const [x, z] = [w.p[0] + e.dx * a, w.p[1] + e.dz * a];
      const y = ground(x + e.nx * 0.5, z + e.nz * 0.5);
      const up = b.floor0 - y;
      if (up < SUNK || up > STEPS || (taken && taken(x + e.nx * 0.6, z + e.nz * 0.6))) continue;
      const cost = (up >= LEVEL[0] && up <= LEVEL[1] ? 0 : 1 + Math.abs(up)) + 0.02 * Math.abs(c - mid);
      if (!best || cost < best.cost) best = { cost, door: c, ground: y };
    }
    if (!best) continue;
    const second = w.shops.length > 0;
    w.shops.push({ c0, n, door: best.door, ground: best.ground, second, trade: second ? secondTrade(b.trade) : b.trade, open: shopOpen(w.seed, second) });
  }
  return w.shops;
}

/** The shop a bay of the ground floor belongs to, or null. */
export const shopAt = (w, col) => (w.shops ? w.shops.find((s) => col >= s.c0 && col < s.c0 + s.n) ?? null : null);

/** The shops of a panel as the byte the façade shader reads: four bits for the run before the house door, four for the one behind it; 0 no shop, else 8 + bays from the middle to its door. */
export function shopByte(w) {
  let byte = 0;
  for (const s of w.shops || []) byte |= (8 + s.door - s.c0 - (s.n >> 1)) << (w.door >= 0 && s.c0 > w.door ? 4 : 0);
  return byte;
}

/** GLSL twin of `shopAt`, scalars only: sets oRun (first bay), oBays (0: no shop), oEntry (bay of its door), oTrade, oOpen (1: lit at night). `door` 255: none. */
export const SHOP_GLSL = `
float oRun; float oBays; float oEntry; float oTrade; float oOpen;
void bShopAt(float code, float door, float bays, float seed, float trade, float col) {
  float right = door < 254.5 && col > door ? 1.0 : 0.0;
  float first = mod(code, 16.0);
  float mine = right > 0.5 ? floor(code / 16.0) : first;
  float second = right > 0.5 && first > 0.5 ? 1.0 : 0.0;
  oRun = right > 0.5 ? door + 1.0 : 0.0;
  oBays = (door < 254.5 && right < 0.5 ? door : bays) - oRun;
  oEntry = oRun + floor(oBays * 0.5) + mine - 8.0;
  oTrade = second > 0.5 ? mod(trade + ${SECOND}.0, ${TRADES.length}.0) : trade;
  if (second > 0.5 && oTrade == ${CHEMIST}.0) oTrade = ${CHEMIST + 1}.0;
  oOpen = mod(seed * 37.0 + second * 91.0, 256.0) < 209.5 ? 1.0 : 0.0;
  if (mine < 0.5 || col == door) oBays = 0.0;
}`;

/**
 * Door, or garage door, of a shed: on the wall that looks at the street, where the ground is level with the floor.
 * @param {object} b @param {object[]} fronts `rankFronts` @returns {object|null} `{ edge, garage, a, w, h, y, at, window }`:
 *   `a` metres along the edge, `window` the same of a small window or null
 */
export function shedDoor(b, fronts, ground, taken) {
  const high = b.eave - b.base;
  if (high < 1.9 || high > 5 || b.floors > 1) return null;
  const h = hash32(b.seed, 91);
  for (const e of fronts) {
    const garage = e.l >= 2.9 && high >= 2.1 && h % 100 < 48;
    const w = garage ? Math.min(2.5, e.l - 0.6) : 0.85;
    const a = garage ? e.l / 2 : e.l < 2.6 ? e.l / 2 : 0.8 + ((h >>> 8) % 100) / 100 * (e.l - 1.6 - (e.l > 3.4 ? 1.2 : 0));
    const at = [e.p[0] + e.dx * a, e.p[1] + e.dz * a];
    const y = ground(at[0] + e.nx * 0.4, at[1] + e.nz * 0.4);
    if (y > b.base + 0.9 || (taken && taken(at[0] + e.nx * 0.6, at[1] + e.nz * 0.6))) continue;
    const tall = Math.min(garage ? 2.15 : 1.98, b.eave - y - 0.18);
    if (tall < 1.7) continue;
    return { edge: e, garage, a, w, h: tall, y, at, window: !garage && e.l > 3.4 ? a + 1.35 : null };
  }
  return null;
}

/** Which room lies behind a window of a home: 0 living room, 1 kitchen, 2 bedroom (`ROOM` in pictures.js). The façade shader does the same sum. */
export function roomAt(seed, storey, col) {
  const t = fract(col * 0.618 + storey * 0.377 + (seed & 255) * 0.173);
  return t < 0.4 ? 0 : t < 0.65 ? 1 : 2;
}
export const ROOM_GLSL = `
float bRoomAt(float seed, float storey, float col) { float t = fract(col * 0.618 + storey * 0.377 + seed * 0.173); return t < 0.4 ? 0.0 : t < 0.65 ? 1.0 : 2.0; }`;
