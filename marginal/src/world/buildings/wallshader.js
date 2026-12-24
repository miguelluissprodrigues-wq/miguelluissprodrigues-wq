/**
 * The façade shader: one material for all walls. Walls are flat quads; bytes in their vertices say how storeys and bays run.
 *
 * `detail`: 0 distant (LOD1), 1 near on Low, 2 near on Medium, 3 near on High, 4 near on Ultra.
 * From 2: relief in the light, weathering, recessed openings, panes that mirror the houses opposite, shops with rooms.
 * From 3: relief and streaks at once, rooms behind every window, number plates. 4: rooms and relief further away, finer grazing reads.
 *
 * Cost (docs/systems/buildings.md): façades fill the screen in town, so a pixel reads as little as it can. What fills the bay is worked
 * out first; behind a pane or a door leaf the wall is not read, a pane without a room is not either, and a layer that has shrunk below what
 * a pixel shows gives way to its mean (`REACH`, `MEANS`) and is no longer read. tests/e2e/buildings.cost.mjs counts the reads.
 *
 * Texture units of its own: `uMatlib` (surfaces, src/gfx/matlib), `uBldPict` (tile designs and rooms), `uBldSigns`, `uEnvMap`.
 */
import { ACCENTS } from './palette.js';
import { OPENING, ROOM_GLSL, openingGlsl, SHOP_GLSL, STONE_STYLES } from './openings.js';
import { ROOM, ROOM_BACK, SIGNS, TILE_DESIGNS, TILE_MEANS, TRADES } from './pictures.js';

/** Bits of `aLook.z` of a wall. */
export const WALL = { SHOP: 1, GEOMETRY: 2, BLANK: 4, CLOSED: 8, NOCROWN: 16, DADO: 32 };

export const HASH = `
float bHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// Share of a pixel of width w at distance x from the middle that lies in a band of the given half width.
float bBand(float x, float h, float w) { return clamp((h - abs(x)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w); }
float bRect(vec2 p, vec2 h, vec2 w) { return bBand(p.x, h.x, w.x) * bBand(p.y, h.y, w.y); }
// Makes the footprint of a read at most k times longer than wide: on surfaces seen from the side the filter takes that many samples.
void bLean(inout vec2 x, inout vec2 y, float k) {
  float a = dot(x, x) + 1e-12, b = dot(y, y) + 1e-12;
  x *= sqrt(max(1.0, b / (k * k * a)));
  y *= sqrt(max(1.0, a / (k * k * b)));
}
`;

/**
 * Where layers end, in metres of wall across a pixel, [gone, whole]; a phone held level has about 1.1 mm a pixel for every metre of distance.
 * grain: plaster and roughcast; blocks: ashlar, rubble, bricks, ribs; tiles, letters; home, shop: rooms; street: houses mirrored in a pane;
 * front: the furniture in a room; lean: most times a read is longer than wide on a wall seen from the side (samples of the filter);
 * reveal: the depth of an opening. On Medium the streaks of plaster come in over the same distances over which its grain goes, so that a wall is never bare paint.
 */
export const REACH = {
  0: { stains: [0.60, 0.40], letters: [0.16, 0.10], tiles: [0.16, 0.10] },
  1: { stains: [0.60, 0.40], letters: [0.16, 0.10], tiles: [0.16, 0.10] },
  2: { stains: [0.60, 0.40], letters: [0.14, 0.09], tiles: [0.14, 0.09], grain: [0.020, 0.012], blocks: [0.13, 0.08], shop: [0.040, 0.030], street: [0.040, 0.028], reveal: [0.10, 0.05], front: [0.028, 0.020], lean: 2 },
  3: { stains: [0.60, 0.40], letters: [0.16, 0.10], tiles: [0.16, 0.10], grain: [0.070, 0.045], blocks: [0.17, 0.11], home: [0.030, 0.022], shop: [0.052, 0.040], street: [0.08, 0.05], front: [0.026, 0.018], lean: 4 },
  4: { stains: [0.60, 0.40], letters: [0.16, 0.10], tiles: [0.16, 0.10], grain: [0.10, 0.07], blocks: [0.22, 0.15], home: [0.050, 0.040], shop: [0.060, 0.050], street: [0.12, 0.08], front: [0.040, 0.030], lean: 8 },
};
/** Means of the layers a wall reads (R, G; the slopes of a whole layer are level), measured from the drawn library. */
export const MEANS = { plaster: [0.497, 0.015], roughcast: [0.442, 0], flaked: [0.482, 0.181], ashlar: [0.448, 0.108], rubble: [0.491, 0.372], ribbed: [0.525, 0.005], concrete: [0.468, 0.129], stains: [0.196, 0.347, 0.003, 0.506] };

const vec = (values) => values.map((v) => (Number.isInteger(v) ? v + '.0' : String(v))).join(', ');

/** Look-up of the sign atlas: `cell` as in pictures.js, `p` in it 0…1 to the right and upwards. */
export const SIGN_GLSL = `
uniform sampler2D uBldSigns;
float bSignRead(vec2 px, vec2 dx, vec2 dy) {          // px: pixels of the atlas from its top left
  vec2 s = vec2(${vec([1 / SIGNS.width])}, ${vec([-1 / SIGNS.height])});
  return textureGrad(uBldSigns, vec2(0.0, 1.0) + px * s, dx * s, dy * s).r;
}
// Letters keep a sharp edge when they are larger than the atlas; w: atlas pixels a pixel of the picture.
float bSharp(float c, float w) { float e = clamp(0.5 * w, 0.12, 0.5); return smoothstep(0.5 - e, 0.5 + e, c); }`;

export function wallShader(ctx, tab, tex, detail) {
  const { gfx, world } = ctx;
  const style = world.ids.style;
  const u = gfx.uniforms;
  const far = REACH[detail];
  const fade = (name, by = 'bM') => (far[name] ? `smoothstep(${vec(far[name])}, ${by})` : '0.0');
  const mean = (name) => `vec4(${vec(MEANS[name])}${MEANS[name].length < 4 ? ', 0.5, 0.5' : ''})`;
  const is = (...names) => names.map((n) => `bStyle == ${style[n]}.0`).join(' || ');
  return {
    key: 'buildings.wall' + detail,
    uniforms: {
      ...tab, ...tex.lib.uniforms, uNight: u.uNight, uEnvMap: u.uEnvMap, uSunDir: u.uSunDir, uKeyDir: u.uKeyDir, uKeyColor: u.uKeyColor, uSkyColor: u.uSkyColor, uTime: u.uTime,
      uBldPict: tex.pictures, uBldSigns: tex.signs, uKit: tex.kit,
    },
    vertexHead: `
attribute vec2 aUv; attribute vec4 aBay; attribute vec4 aLook; attribute vec4 aMore; attribute vec4 aTint;
varying vec2 vB; varying vec3 vWallN; flat varying vec4 vBay; flat varying vec4 vLook; flat varying vec4 vMore; flat varying vec4 vTint;`,
    vertexTransform: `
  vB = aUv * 0.01; vWallN = normal; vBay = aBay; vLook = aLook; vMore = aMore; vTint = vec4(pow(aTint.rgb, vec3(2.2)), floor(aTint.a * 255.0 + 0.5));`,
    fragmentHead: `
#define DETAIL ${detail}
precision highp sampler2DArray;
varying vec2 vB; varying vec3 vWallN; flat varying vec4 vBay; flat varying vec4 vLook; flat varying vec4 vMore; flat varying vec4 vTint;
uniform vec4 uWindow[${world.classes.style.length}]; uniform vec4 uTrim[${world.classes.palette.length}]; uniform vec4 uAccent[${ACCENTS.length}];
uniform float uNight; uniform samplerCube uEnvMap; uniform vec3 uSunDir; uniform vec3 uKeyDir; uniform vec3 uKeyColor; uniform vec3 uSkyColor; uniform float uTime;
uniform sampler2DArray uBldPict; uniform vec4 uKit;
${tex.lib.glsl}${HASH}${openingGlsl(style)}${SHOP_GLSL}${ROOM_GLSL}${SIGN_GLSL}
vec2 bDx; vec2 bDy;                                     // screen derivatives of vB, taken once, before any branch
vec2 bGx; vec2 bGy;                                     // the same for wall layers and rooms: at most "lean" times longer than wide
float bM;                                               // metres of wall across a pixel, the longer way
const vec2 bTileMean[8] = vec2[8](${TILE_MEANS.map((m) => `vec2(${vec(m)})`).join(', ')});
vec2 bTilt = vec2(0.0);                                 // slope of the wall: along it, upwards
vec3 bInk(float k) { return k < 0.5 ? vec3(0.030, 0.095, 0.33) : k < 1.5 ? vec3(0.05, 0.19, 0.42) : k < 2.5 ? vec3(0.045, 0.19, 0.12) : k < 3.5 ? vec3(0.42, 0.24, 0.05) : vec3(0.17, 0.08, 0.17); }
// Glazed tiles, 14 cm: colour, and in w the share of joint. The design is one read; every tile hangs a little differently.
vec4 bTiles(vec2 p, float design, float inks, float fine) {
  vec2 q = p / 0.28;
  float seen = ${fade('tiles')};
  vec2 t = bTileMean[int(design + 0.5)];
  if (seen > 0.0) t = mix(t, textureGrad(uBldPict, vec3(q, design), bGx / 0.28, bGy / 0.28).rg, seen);
  vec2 id = floor(p / 0.14);
  float h = bHash(id + inks);
  vec3 c = mix(vec3(0.70, 0.74, 0.73), bInk(floor(mod(inks, 5.0))), clamp(t.r, 0.0, 1.0) * 0.86);
  c = mix(c, mod(floor(inks / 5.0), 3.0) < 1.0 ? vec3(0.62, 0.40, 0.09) : bInk(floor(mod(inks, 5.0))) * 1.9 + 0.08, clamp(t.g, 0.0, 1.0) * 0.8);
  vec2 e = 0.07 - abs(fract(p / 0.14) - 0.5) * 0.14;    // metres to the edge of the tile
  float joint = (1.0 - smoothstep(0.0, 0.0035, min(e.x, e.y))) * fine;
  #if DETAIL > 1
    c *= 1.0 + fine * (0.14 * (h - 0.5));
    if (h > 0.996) c = mix(c, vec3(0.46, 0.42, 0.36), fine);                    // a tile lost and filled with mortar
    bTilt += fine * ((vec2(h, fract(h * 17.0)) - 0.5) * 0.035 + (e.x < 0.006 ? vec2(sign(fract(p.x / 0.14) - 0.5), 0.0) * 0.25 : vec2(0.0)) + (e.y < 0.006 ? vec2(0.0, sign(fract(p.y / 0.14) - 0.5)) * 0.25 : vec2(0.0)));
  #endif
  return vec4(mix(c, vec3(0.42, 0.40, 0.36), joint * 0.7), joint);
}
#if DETAIL > 1
// The street in a pane: the houses opposite stand 12 to 20 m away along this wall, with sky above and road below.
vec3 bStreet(vec3 r, vec3 n, vec3 t, float level, float seed, vec3 sky) {
  float away = 12.0 + 8.0 * fract(seed * 0.173);
  float far = away / max(dot(r, n), 0.06);
  float soft = 0.12 + 0.012 * far;
  vec3 hit = r * far;
  float along = dot(vGfxWorldPos + hit, t) / 7.6;
  float high = level + hit.y;
  float id = floor(along);
  float h = bHash(vec2(id, floor(away)));
  float roof = 4.6 + 6.5 * h;
  vec2 f = vec2(fract(along), high);
  vec3 paint = mix(vec3(0.72, 0.66, 0.55), h > 0.7 ? vec3(0.62, 0.38, 0.26) : h > 0.45 ? vec3(0.70, 0.56, 0.28) : vec3(0.78, 0.76, 0.70), 0.8);
  #if DETAIL > 2
    vec2 w = abs(vec2(fract(f.x * 3.0), fract(high / 3.0 + 0.1)) - 0.5);
    float hole = smoothstep(0.24, 0.18, w.x) * smoothstep(0.30, 0.24, w.y) * step(0.4, high);
  #else
    float hole = 0.12 * step(0.4, high);                // on Medium the houses opposite have no windows, only their mean
  #endif
  vec3 light = uSkyColor * 0.75 + uKeyColor * (0.26 * max(dot(uKeyDir, -n), 0.0));
  vec3 house = paint * (1.0 - 0.8 * hole) * light;
  #if DETAIL > 2
  house += vec3(1.0, 0.62, 0.28) * hole * step(bHash(vec2(id + floor(f.x * 3.0) * 7.0, floor(high / 3.0 + 0.1))), 0.35 * uNight) * 0.4;
  #endif
  vec3 tiles = vec3(0.40, 0.15, 0.07) * (uSkyColor * 0.8 + uKeyColor * 0.12);
  house = mix(house, tiles, smoothstep(-soft, soft, high - roof));
  float down = max(-r.y, 0.0) * far / max(level + 0.01, 0.4);                       // 1 where the ray meets the road before the houses
  vec3 road = vec3(0.20, 0.19, 0.18) * (uSkyColor + uKeyColor * 0.2 * max(uKeyDir.y, 0.0));
  house = mix(house, road, smoothstep(0.92, 1.05, down));
  float gap = smoothstep(0.02, 0.0, min(f.x, 1.0 - f.x)) * 0.5 + step(0.84, fract(h * 9.7));
  return mix(house, sky, clamp(smoothstep(-soft, soft, high - roof - 1.3) + gap * smoothstep(0.5, 1.5, high), 0.0, 1.0));
}
// A room seen from a pane. at: x from the middle of the room, y above its floor; rd: along the wall, up, inwards.
// The back wall is a picture, so is what stands before it; side walls, floor and ceiling are plain. lamp: light of the room.
vec3 bRoom(vec2 at, vec3 rd, vec3 size, float layer, float wide, vec2 dx, vec2 dy, vec3 lamp, vec3 day, float cell, float front) {
  rd.xy = mix(rd.xy, vec2(rd.x < 0.0 ? -1e-3 : 1e-3, rd.y < 0.0 ? -1e-3 : 1e-3), step(abs(rd.xy), vec2(1e-3)));
  vec3 to = vec3((sign(rd.x) * size.x - at.x) / rd.x, ((rd.y > 0.0 ? size.y : 0.0) - at.y) / rd.y, size.z / rd.z);
  float t = min(to.x, min(to.y, to.z));
  vec3 p = vec3(at, 0.0) + rd * t;
  float flip = cell > 0.5 ? -1.0 : 1.0;
  float back = step(to.z, t);
  vec2 uv = vec2(flip * p.x / wide + 0.5, ${vec([1 - ROOM_BACK])} + ${vec([ROOM_BACK - 0.012])} * clamp(p.y / size.y, 0.0, 1.0) + 0.006);
  vec2 k = vec2(flip / wide, ${vec([ROOM_BACK])} / size.y) * 2.0;
  vec4 wall = textureGrad(uBldPict, vec3(uv, layer), dx * k, dy * k);
  vec3 side = to.x <= t ? vec3(0.60, 0.54, 0.45) * (0.72 + 0.28 * smoothstep(0.0, 0.3, p.y)) : rd.y > 0.0 ? vec3(0.76, 0.74, 0.70) : vec3(0.24, 0.145, 0.085);
  vec3 c = mix(side, wall.rgb * wall.rgb, back);
  vec3 shade = lamp / (1.0 + 0.55 * dot(p - vec3(0.0, size.y - 0.4, size.z * 0.5), p - vec3(0.0, size.y - 0.4, size.z * 0.5))) + day * exp(-0.5 * p.z);
  c *= shade;
  // Furniture on a plane in the room.
  float zf = wide < 3.3 && size.z < 4.5 ? size.z * 0.62 : 1.0;
  vec3 q = vec3(at, 0.0) + rd * (zf / rd.z);
  if (front > 0.0 && zf / rd.z < t && q.y < 1.5) {
    vec4 f = textureGrad(uBldPict, vec3(-flip * q.x / wide + 0.5, ${vec([1 - ROOM_BACK - 0.012])} * clamp(q.y / 1.5, 0.0, 1.0) + 0.004, layer), dx * k, dy * k) * front;
    vec3 fl = lamp / (1.0 + 0.55 * dot(q - vec3(0.0, size.y - 0.4, size.z * 0.5), q - vec3(0.0, size.y - 0.4, size.z * 0.5))) + day * exp(-0.5 * zf);
    c = c * (1.0 - f.a) + f.rgb * f.rgb * fl;
  }
  float bulb = smoothstep(0.17, 0.1, length((vec3(at, 0.0) + rd * (size.z * 0.5 / rd.z)).xy - vec2(0.0, size.y - 0.42))) * step(size.z * 0.5 / rd.z, t);
  return c + lamp * bulb * 0.9;
}
#endif`,
    fragmentColor: `
  float bN = vBay.x, bW = max(vBay.y * 0.05, 0.1), bF = vBay.z, bFh = max(vBay.w * 0.05, 0.1), bGh = vMore.x * 0.05;
  float bStyle = mod(vLook.x, 16.0), bSeed = vLook.y, bBits = vLook.z;
  bool bShop = mod(bBits, 2.0) > 0.5, bGeo = mod(floor(bBits / 2.0), 2.0) > 0.5, bBlank = mod(floor(bBits / 4.0), 2.0) > 0.5;
  bool bClosed = mod(floor(bBits / 8.0), 2.0) > 0.5, bCrown = mod(floor(bBits / 16.0), 2.0) < 0.5, bDado = bBits > 31.5;
  float bTrade = mod(vTint.w, 64.0), bRail = floor(vTint.w / 64.0);
  vec3 bTrim = uTrim[int(floor(vLook.x / 16.0) + 0.5)].rgb;
  vec3 bAccent = uAccent[int(mod(vMore.z, 16.0) + 0.5)].rgb;
  float bLow = floor(vMore.z / 16.0);
  bDx = dFdx(vB); bDy = dFdy(vB);
  vec2 bPx = max(abs(bDx) + abs(bDy), vec2(0.002));
  bM = max(bPx.x, bPx.y);
  bGx = bDx; bGy = bDy;
  #if DETAIL > 1
    bLean(bGx, bGy, ${vec([far.lean || 1])});
  #endif
  float bFine = smoothstep(0.24, 0.08, bM);                      // 1 near, 0 where centimetres are lost
  float bClose = smoothstep(0.045, 0.012, bM);                   // 1 where the relief of plaster can be seen
  float bUp = (bF - 1.0) * bFh;
  float bK, bY;                                      // storey, height above its floor
  float bH = bFh;                                    // height of the storey
  if (vB.y < bUp) { float i = floor(vB.y / bFh); bK = bF - 1.0 - i; bY = (i + 1.0) * bFh - vB.y; }
  else { bK = 0.0; bH = bGh; bY = bUp + bGh - vB.y; }
  float bLevel = bUp + bGh - vB.y;                    // height above the ground floor
  float bCol = floor(vB.x / bW);
  float bX = vB.x - (bCol + 0.5) * bW;
  bShopAt(bShop ? vMore.w : 0.0, vLook.w, bN, bSeed, bTrade, bCol);                        // the shop this bay belongs to
  bool bTrading = oBays > 0.5 && bK < 0.5 && bCol >= 0.0 && bCol < bN;
  vec3 bN3 = normalize(vWallN);
  vec3 bT = vec3(bN3.z, 0.0, -bN3.x);
  vec3 bView = normalize(vGfxWorldPos - cameraPosition);
  vec3 wall = vTint.rgb;
  float bRough = 0.92, bMetal = 0.0;
  float glass = 0.0;                                  // share of the pixel that is window glass
  vec3 glassColour = vec3(0.0);
  float bCell = bHash(vec2(bCol + bSeed * 1.7, bK + bSeed * 3.1));
  float bCell2 = bHash(vec2(bCol * 3.1 + bSeed, bK * 2.3 - bSeed));
  float bAge = fract(bSeed * 0.6180 + 0.21);         // 0 painted last year … 1 left alone for decades
  bool bOld = ${is('plain', 'traditional', 'azulejo', 'stone')};
  if (!bOld || bShop) bAge *= 0.7;                    // shops look after their front

  // --- what fills this bay (openings.js), before anything is read: behind a pane or a leaf there is no wall to look at
  bool bCurtain = (${is('glass')}) && !bBlank && vB.y > 0.0 && bLevel > 0.0;
  bool bBay = !bCurtain && !bBlank && bN > 0.5 && bCol >= 0.0 && bCol < bN && vB.y > 0.0 && bLevel > 0.0 && bK >= bLow;
  bool balcony = false, door = false, garage = false, shop = false, entry = false;
  float period = floor(vMore.y / 16.0), phase = mod(floor(vMore.y / 4.0), 4.0), run = mod(vMore.y, 4.0);
  float run0 = oRun, runN = oBays, trade = oTrade, sill = 0.0, frame = 0.0, open = 0.0;
  vec2 size = vec2(1.0), q = vec2(0.0), h = vec2(0.5);
  if (bBay) {
    vec4 win = uWindow[int(bStyle + 0.5)];
    bRule(win.x, win.y, win.z, win.w, bStyle, bSeed, bW, bH, bF, bCol, bK, bLow, vLook.w, bShop ? 0.0 : vMore.w, bTrading ? 1.0 : 0.0, period, phase, run);
    balcony = oKind == ${OPENING.BALCONY}.0; door = oKind == ${OPENING.DOOR}.0; garage = oKind == ${OPENING.GARAGE}.0; shop = oKind == ${OPENING.SHOP}.0;
    entry = shop && bCol == oEntry;
    if (entry) { oH += oSill - 0.02; oSill = 0.02; oW = min(oW, 1.5); }
    size = vec2(oW, oH);
    sill = oSill; frame = oFrame;
    q = vec2(bX, bY - sill - size.y * 0.5);
    h = size * 0.5;
    open = bRect(q, h, bPx);
    // Far away the window is less than a pixel: its share of the bay.
    open = mix(open, size.x * size.y / (bW * bH), smoothstep(0.35, 0.9, max(bPx.x / bW, bPx.y / bH)));
  }
  bool bHid = bCurtain || open > 0.999;               // nothing of the wall in this pixel

  // --- the wall itself
  vec2 bP = vec2(vB.x + bSeed * 0.731, bLevel);
  bool bTiled = (${is('azulejo')}) && bLevel > 0.9 && vB.y > 0.0 && !bBlank;      // tiled fronts; a tiled band around the ground floor of others
  bool bBandOn = bDado && bLevel < 1.26 && bLevel > -0.6;
  bool bRead = !bHid;                                 // are the streaks still to be read?
  float bKeep = 1.0;                                  // share of the paint that is dirty like a wall
  #if DETAIL > 1
    float bLayer = MAT_PLASTER, bSpan = 2.4, bDeep = 0.9;
    if (${is('blank')}) { if (mod(bSeed, 8.0) < 2.0) { bLayer = MAT_ASHLAR; bSpan = 1.6; } else { bLayer = MAT_ROUGHCAST; bSpan = 1.6; } }
    else if (${is('stone')}) { bLayer = MAT_ASHLAR; bSpan = 2.8; }
    else if (${is('industrial')}) { if (bLevel > 0.9) { bLayer = MAT_RIBBED; bSpan = 1.8; } else { bLayer = MAT_CONCRETE; bSpan = 4.0; } }
    else if (${is('traditional', 'plain')}) {
      if (bAge > 0.76) { bLayer = MAT_FLAKED; bSpan = 2.6; }
      else if (bAge > 0.42 && bStyle < 0.5) { bLayer = MAT_ROUGHCAST; bSpan = 1.6; }
    } else if (${is('villa')} && mod(bSeed, 3.0) < 1.0) { bLayer = MAT_ROUGHCAST; bSpan = 1.6; }
    if (bLevel < 0.0 && !(${is('glass')}) && mod(bSeed, 3.0) < 1.0) { bLayer = MAT_RUBBLE; bSpan = 2.4; }
    bool bSmooth = bLayer == MAT_PLASTER || bLayer == MAT_ROUGHCAST;
    vec4 bSurf = bLayer == MAT_FLAKED ? ${mean('flaked')} : bLayer == MAT_ASHLAR ? ${mean('ashlar')} : bLayer == MAT_RUBBLE ? ${mean('rubble')} : bLayer == MAT_ROUGHCAST ? ${mean('roughcast')} : bLayer == MAT_RIBBED ? ${mean('ribbed')} : bLayer == MAT_CONCRETE ? ${mean('concrete')} : ${mean('plaster')};
    float bSee = bHid || bTiled || bBandOn ? 0.0 : bSmooth ? ${fade('grain')} : ${fade('blocks')};
    if (bSee > 0.0) bSurf = mix(bSurf, matTexGrad(bLayer, bP / bSpan, bGx / bSpan, bGy / bSpan), bSee);
    #if DETAIL == 2
      bRead = bRead && !bTiled && !bBandOn && (bSmooth ? bSee < 1.0 && !(bSee > 0.0 && (open > 0.0 || bTrading && bY > bH - 0.75)) : bSee <= 0.0);      // one read a wall: what it is made of near by, its streaks further away; both only where one gives way to the other, not at the edge of a pane or under lettering
    #endif
    bTilt = -matSlope(bSurf) * bDeep * bClose;
    float bGrain = bSurf.r - 0.5;
    if (bLayer == MAT_PLASTER) {                     // cracks come with the years
      float fresh = bSurf.g * smoothstep(0.75, 0.35, bAge);
      bGrain += 0.2 * fresh; bTilt *= 1.0 - fresh;
    }
  #else
    float bGrain = 0.0;
  #endif
  vec4 bSt = ${mean('stains')};                       // streaks, damp, cracks, fine
  {
    float seen = bRead ? ${fade('stains')} : 0.0;
    #if DETAIL == 2
      if (bSmooth) seen *= 1.0 - bSee;
    #endif
    if (seen > 0.0) bSt = mix(bSt, matTexGrad(MAT_STAINS, bP / 11.0, bGx / 11.0, bGy / 11.0), seen);
  }
  vec4 bMac = vec4(0.33 + 0.36 * bSt.g, bSt.a, 0.33 + 0.36 * bSt.g, bSt.a);
  if (${is('stone')}) {
    #if DETAIL > 1
      wall *= 1.0 + 1.0 * bGrain;
    #else
      wall *= 0.92;
    #endif
  } else if (${is('industrial')}) {                  // trapezoidal sheet above a concrete base
    if (bLevel > 0.9) {
      wall *= 1.0 + 0.8 * bGrain;
      bRough = 0.55; bMetal = 0.25;
    } else wall = vec3(0.42, 0.41, 0.39) * (1.0 + bGrain);
  } else {
    wall *= 1.0 + 0.55 * bGrain;
  }
  #if DETAIL > 1
    if (bLayer == MAT_FLAKED) {                      // plaster comes off low down, under the eave, and where the salt air reaches
      float weak = 0.55 * (bAge - 0.76) / 0.24 + 0.5 * smoothstep(1.7, 0.1, bLevel) + 0.25 * smoothstep(0.9, 0.0, vB.y) + 0.14 * smoothstep(26.0, 6.0, vGfxWorldPos.y);
      #if DETAIL > 2
        float patchy = 0.20 + bSt.g;
      #else
        float patchy = 0.55 + 0.24 * sin(0.9 * bP.x + 0.5 * bP.y) * sin(1.3 * bP.y - 0.4 * bP.x);      // no second read for where it comes off
      #endif
      float off = bSurf.g * smoothstep(0.52, 0.58, patchy * 0.75 + weak * 0.34);
      wall = mix(vTint.rgb * (1.0 + 0.55 * max(bGrain, -0.08)), mix(vec3(0.40, 0.37, 0.32), vec3(0.42, 0.21, 0.13), smoothstep(0.36, 0.52, bSurf.r)) * (0.5 + 1.1 * bSurf.r), off);
      bTilt *= mix(0.3, 1.0, off);
      bKeep = 1.0 - 0.6 * off;
    }
    if (bLayer == MAT_RUBBLE) { wall = mix(vec3(0.45, 0.41, 0.34), vec3(0.50, 0.45, 0.36), bSurf.g) * (0.35 + 1.25 * bSurf.r); bKeep = 0.6; }
    else if (bLevel < 0.0) wall *= 0.93;
  #else
    if (bLevel < 0.0 && !(${is('glass')})) wall = mod(bSeed, 3.0) < 1.0 ? vec3(0.42, 0.385, 0.32) : wall * 0.93;
  #endif
  // Tiled fronts, with a border under the cornice; a tiled band around the ground floor of others.
  if ((bTiled || bBandOn) && !bHid) {
    float inks = floor(bSeed / 6.0), design = mod(bSeed, ${TILE_DESIGNS - 2}.0);
    vec2 p = vec2(vB.x, bLevel);
    float away = bTiled ? vB.y - 0.28 : 1.26 - bLevel;                                 // from the lower edge of the cornice, or the top of the band
    if (away < 0.28 && away >= 0.0) { p.y = -away; design = ${TILE_DESIGNS - 2}.0 + mod(bSeed, 2.0); }
    vec4 az = bTiles(p, design, inks, bClose);
    wall = az.rgb;
    bRough = mix(0.16, 0.85, az.w);
    bKeep = 0.45;
  }
  if ((${is('azulejo')}) && bLevel <= 0.9 && !bBlank) wall = mix(bTrim, vec3(0.60, 0.56, 0.48), 0.8) * (1.0 + 0.6 * bGrain) * (1.0 - 0.3 * bBand(bLevel - 0.9, 0.012, bPx.y));      // tiles begin above a course of stone
  // Painted or stone plinth.
  if (!bBlank && !bBandOn && bStyle < ${style.modern}.0 && bLevel < 0.62 && bLevel > -0.6) {
    float t = clamp((0.62 - bLevel) / bPx.y + 0.5, 0.0, 1.0);
    vec3 band = mod(bSeed, 4.0) < 1.0 && (${is('traditional')}) ? bAccent * 0.5 + vec3(0.06, 0.09, 0.14) : bTrim * vec3(0.62, 0.6, 0.55);
    if (mod(floor(bSeed / 4.0), 3.0) > 0.5) wall = mix(wall, band * (1.0 + 0.6 * bGrain), t);
    #if DETAIL > 1
      if (mod(floor(bSeed / 4.0), 3.0) > 0.5) bTilt.y += 0.6 * bBand(bLevel - 0.61, 0.012, bPx.y) * bClose;
    #endif
  }
  // Mouldings: cornice under the eave, a string course above the ground floor.
  bool bCornice = ${is('traditional', 'azulejo', 'stone', 'villa')};
  if (bCornice && !bBlank) {
    float crown = bCrown ? bBand(vB.y - 0.13, 0.13, bPx.y) : 0.0;
    float course = bF > 1.5 && mod(bSeed, 2.0) < 1.0 ? bBand(vB.y - bUp, 0.09, bPx.y) : 0.0;
    float under = bCrown ? smoothstep(0.55, 0.27, vB.y) * step(0.26, vB.y) * bFine : 0.0;
    float mould = max(crown, course);
    wall = mix(wall, bTrim * 0.95 * (1.0 + 0.3 * bGrain), mould) * (1.0 - 0.28 * under);
    #if DETAIL > 1
      bTilt *= 1.0 - 0.7 * mould;
      bTilt.y += bClose * (course * clamp((bUp - vB.y) / 0.09, -1.0, 1.0) * step(0.055, abs(vB.y - bUp)) * 0.7);
      wall *= 1.0 - 0.22 * bFine * smoothstep(0.14, 0.0, vB.y - bUp - 0.09) * step(0.09, vB.y - bUp) * step(0.001, course + step(1.5, bF) * step(mod(bSeed, 2.0), 0.99));
    #endif
  }

  // --- weather: why a wall is dirty where it is
  #if DETAIL > 1
  {
    float drip = bSt.r;
    float old = 0.25 + 0.9 * bAge;
    float shade = smoothstep(0.1, 0.8, -bN3.z);         // walls that look north never dry
    float streak = drip * smoothstep(bCrown ? 2.6 : 1.4, 0.2, vB.y) * step(0.0, vB.y);
    float foot = smoothstep(0.75 + 0.7 * bMac.b, 0.0, bLevel) * step(-0.6, bLevel);
    float dust = (bMac.r - 0.5) * 0.30 + (bMac.b - 0.5) * 0.14;
    vec3 dirt = mix(vec3(0.60, 0.53, 0.43), vec3(0.42, 0.47, 0.33), shade * 0.8);                 // dust and soot; lichen in the shade
    float much = clamp(old * (0.34 * streak + 0.60 * foot * (0.7 + 0.5 * shade) + max(dust, -0.12) + 0.16 * bSt.g * (0.6 + shade) + 0.5 * bSt.b * bClose * smoothstep(0.3, 0.8, bAge)), -0.08, 0.7) * bKeep;
    wall *= mix(vec3(1.0), dirt, much);
    // Rust runs from the foot of the rails of old balconies.
    if (bRail > 1.5 && vMore.y > 15.5 && bK + 0.5 < bF - 1.0) wall = mix(wall, wall * vec3(0.72, 0.42, 0.22), 0.5 * bAge * drip * smoothstep(bH - 1.1, bH - 0.1, bY));
    bRough = matRough(clamp(bRough + 0.05 * foot - 0.12 * bGrain, 0.05, 1.0), bDeep, MAT_SIZE / bSpan * max(bPx.x, bPx.y));
  }
  #else
    wall *= 1.0 - (0.10 * (bSt.g - 0.4) + 0.12 * bSt.r * smoothstep(3.0, 0.0, vB.y) + 0.20 * bAge * smoothstep(1.1, 0.0, bLevel) * step(-0.6, bLevel)) * bKeep;
  #endif

  // --- openings
  float bLit = 0.0;
  float bInside = -1.0;                                // layer of the room behind the pane, -1 none
  vec2 bAt = vec2(0.0);                                // point on the pane: from the middle of the room, above its floor
  vec3 bBox = vec3(1.5, 2.6, 3.6);                     // half width, height and depth of the room
  float bVeil = 0.0;                                   // net curtain
  vec3 bBoard = vec3(0.0);                             // light of a lettered board
  if (bCurtain) {                                      // curtain wall
    float slab = bBand(bY - 0.2, 0.32, bPx.y) + bBand(bY - bH, 0.12, bPx.y);
    float post = bBand(abs(bX) - bW * 0.5, 0.045, bPx.x);
    float frame = clamp(max(slab, post), 0.0, 1.0);
    glass = 1.0 - frame;
    wall = mix(mix(vTint.rgb, vec3(0.5), 0.35) * 0.75, bTrim * 0.8, post);
    bTilt = vec2(0.0);
    glassColour = vTint.rgb * mix(0.10, 0.24, bCell);
    bRough = 0.4;
    // The door: two leaves of glass in a frame of their own, across the posts of the wall, as wide and high as openingAt says.
    if (vLook.w < 254.5 && bK == bLow) {
      vec2 d = vec2(bF > 2.5 ? 0.85 : 0.525, min(2.2, bH - 0.4) * 0.5);
      vec2 p = vec2(vB.x - (vLook.w + 0.5) * bW, bY - d.y);
      float whole = bRect(p - vec2(0.0, 0.05), d + vec2(0.1, 0.05), bPx);
      float leafs = d.x > 0.7 ? 1.0 : 0.0;
      float bars = max(bBand(abs(p.x) - d.x + 0.03, 0.035, bPx.x), max(bBand(p.y - d.y + 0.03, 0.035, bPx.y), bBand(p.y + d.y - 0.06, 0.07, bPx.y)));
      bars = max(bars, leafs * bBand(p.x, 0.035, bPx.x));
      bars = max(bars, 1.0 - bRect(p, d, bPx));
      float pull = bRect(vec2(leafs > 0.5 ? abs(p.x) - 0.10 : p.x - d.x + 0.13, p.y + d.y - 1.05), vec2(0.016, 0.30), bPx);
      wall = mix(wall, mix(vec3(0.055, 0.06, 0.065), vec3(0.62), pull), whole);
      glass = mix(glass, (1.0 - bars) * (1.0 - pull), whole);
      glassColour = mix(glassColour, vec3(0.035, 0.04, 0.045), whole);
      bRough = mix(bRough, 0.32, whole);
      bMetal = pull * whole;
    }
    float group = floor(bCol / 4.0);
    float room = bHash(vec2(group + bSeed, bK * 1.7 + bSeed));                 // offices of four bays
    bLit = step(room, 0.3 * uNight) * (0.45 + 0.4 * room);
    #if DETAIL > 2
      bInside = ${ROOM.OFFICE}.0;                      // on Medium only shops have rooms
    #endif
    bAt = vec2(vB.x - (group + 0.5) * 4.0 * bW, bY);
    bBox = vec3(2.0 * bW, bH - 0.1, 4.2);
  } else if (bBay) {
    #if DETAIL > 1
      vec3 centre = vGfxWorldPos - bT * bX;
      bool built = distance(centre.xz, uKit.xz) < uKit.w;                    // surround, sill and shutters stand there as geometry
    #else
      bool built = false;
    #endif

    if (period > 0.5 && !bGeo) {                     // painted-on balcony: slab, rail and the shade under the slab, as the built one of its house
      if (balcony) {
        float rail = bBand(bY - 0.5, 0.5, bPx.y) * bBand(bX, bW * 0.5 - 0.12, bPx.x);
        float cover = bRail < 0.5 ? 1.0 : bRail < 1.5 ? 0.55 : 0.30;
        vec3 paint = bRail < 0.5 ? vec3(0.76, 0.73, 0.66) : bRail < 1.5 ? vec3(0.16, 0.20, 0.21) : vec3(0.05);
        open *= 1.0 - rail * cover;
        wall = mix(wall, paint, rail * cover);
        wall = mix(wall, vec3(0.76, 0.73, 0.66), bBand(bY - 0.06, 0.1, bPx.y));
      }
      if (bK + 0.5 < bF - 1.0 && mod(bCol + phase, period) < run) wall *= 1.0 - 0.3 * smoothstep(bH - 0.7, bH - 0.05, bY);
    }

    #if DETAIL > 0
      bool plainWindow = oKind == ${OPENING.WINDOW}.0;
      float outer = bRect(q, h + frame, bPx);
      vec3 stone = ${STONE_STYLES.map((n) => is(n)).join(' || ')} ? mix(bTrim, vec3(0.66, 0.62, 0.54), 0.75) : mix(bTrim, vec3(0.8), 0.4);
      stone *= 1.0 + 0.5 * bGrain;
      if (plainWindow) {
        vec2 s = vec2(q.x, q.y + h.y + 0.05);
        float ledge = built ? 0.0 : bRect(s, vec2(h.x + frame + 0.05, 0.05 + 0.5 * bPx.y), bPx);
        float shade = bRect(s + vec2(0.0, 0.12), vec2(h.x + frame + 0.03, 0.07), bPx + 0.05);
        #if DETAIL > 1
          float run = clamp(bSt.r * 1.5 + 0.35 * bCell, 0.0, 1.0) * smoothstep(-1.3, -0.1, s.y) * step(s.y, 0.0);
          wall *= mix(vec3(1.0), vec3(0.66, 0.60, 0.50), 0.42 * run * bBand(s.x, h.x + frame + 0.04, 0.08) * bFine * (0.3 + bAge));
        #endif
        wall = mix(wall * (1.0 - 0.4 * shade), stone, ledge);
      }
      if (!built || shop || garage) wall = mix(wall, stone, outer * (entry || (shop && !entry) ? 0.0 : 1.0));
      #if DETAIL > 1
        bTilt *= 1.0 - outer * 0.8;
        if (!built && frame > 0.06 && !shop) {        // the arris of the surround
          vec2 e = abs(q) - h - frame;
          float rim = bClose * outer * step(-0.02, max(e.x, e.y));
          bTilt += rim * 0.8 * (e.x > e.y ? vec2(sign(q.x), 0.0) : vec2(0.0, sign(q.y)));
        }
      #endif
      if (oBox > 0.5 && !built) wall = mix(wall, vec3(0.70, 0.69, 0.64), bRect(vec2(q.x, q.y - h.y - 0.1), vec2(h.x + 0.06, 0.1), bPx));
      if (oShutter > 0.0 && oShut < 0.5 && !built) {  // shutters folded back beside the window
        float side = bRect(vec2(abs(q.x) - h.x - frame * 0.5 - oShutter * 0.5, q.y), vec2(oShutter * 0.5, h.y + 0.03), bPx);
        float slat = abs(fract(bY / 0.07) - 0.5) * 2.0;
        wall = mix(wall, bAccent * (0.8 + 0.3 * mix(0.5, slat, smoothstep(0.05, 0.015, bPx.y))), side);
      }
    #endif

    vec2 g = q;                                      // point on the plane of the glass
    vec3 inner = vec3(0.0);
    float reveal = 0.0;
    float sunlit = 1.0;
    #if DETAIL > 1
      float depth = entry ? 0.45 : shop ? 0.12 : 0.18;
      #if DETAIL == 2
        float deep = ${fade('reveal')};
      #else
        float deep = bFine;
      #endif
      if (deep > 0.0) {
      float into = max(-dot(bView, bN3), 0.12);
      g += vec2(dot(bView, bT), bView.y) * depth / into * deep;
      vec2 past = abs(g) - h;
      reveal = open * step(0.0, max(past.x, past.y));
      inner = mix(wall, stone, frame > 0.0 ? 0.8 : 0.0) * (past.x > past.y ? 0.72 : g.y < 0.0 ? 0.95 : 0.42);
      float sn = dot(uSunDir, bN3);
      if (sn > 0.05) {
        vec2 s = abs(g + vec2(dot(uSunDir, bT), uSunDir.y) * depth / sn) - h;
        sunlit = 1.0 - 0.6 * deep * smoothstep(-0.02, 0.02, max(s.x, s.y));
      }
      if (reveal < 0.5) {                            // things stand in the corner of a reveal: a little dark along its edge
        vec2 c = h - abs(g);
        sunlit *= 1.0 - 0.22 * deep * smoothstep(0.10, 0.0, min(c.x, c.y));
      }
      }
    #endif
    if (door && bF < 2.5 || garage || oShut > 0.5) { // leaves: of a door, a garage, closed shutters
      vec3 leaf = garage ? mix(vec3(0.75), bAccent, step(0.5, fract(bSeed * 0.23))) : bAccent;
      vec2 lt = vec2(0.0);
      float metal = 0.0;
      if (garage) {
        float line = fract((g.y + h.y) / 0.42);
        float groove = smoothstep(0.05, 0.02, min(line, 1.0 - line));
        leaf *= 1.0 - 0.45 * groove * bFine;
        lt.y = (step(line, 0.5) * 2.0 - 1.0) * smoothstep(0.12, 0.05, min(line, 1.0 - line)) * 0.7;
        metal = bRect(g - vec2(0.0, -h.y + 0.95), vec2(0.07, 0.018), bPx);
      } else if (door) {                             // two columns of sunk panels, a glazed light above
        float leaves = h.x > 0.7 ? 2.0 : 1.0;
        float lx = (fract((g.x / size.x + 0.5) * leaves) - 0.5) * size.x / leaves;
        float ly = g.y + h.y;
        vec2 ph = vec2(size.x / leaves * 0.5 - 0.13, ly < 0.95 ? 0.30 : 0.50);
        vec2 pq = vec2(lx, ly < 0.95 ? ly - 0.50 : ly - 1.50);
        vec2 e = abs(pq) - ph;
        float edge = max(e.x, e.y);
        leaf *= 1.0 - bFine * (0.10 * step(edge, 0.0) + 0.45 * smoothstep(0.012, 0.0, abs(edge)));
        lt = smoothstep(0.03, 0.01, abs(edge + 0.012)) * (e.x > e.y ? vec2(-sign(pq.x), 0.0) : vec2(0.0, -sign(pq.y)));
        leaf *= 1.0 - 0.6 * bBand(g.x, 0.006, bPx.x) * step(1.5, leaves) * bFine;
        float hand = leaves > 1.5 ? 0.09 : h.x - 0.09;
        metal = max(bRect(g - vec2(hand, -h.y + 1.02), vec2(0.022, 0.10), bPx), bRect(g - vec2(hand - 0.05, -h.y + 1.05), vec2(0.06, 0.012), bPx));
        metal = max(metal, bRect(vec2(lx, ly - 1.08), vec2(0.13, 0.028), bPx) * step(0.0, leaves > 1.5 ? -g.x : 1.0));
      } else {
        leaf *= 1.0 - 0.5 * bBand(g.x, 0.008, bPx.x) * bFine;
        float slat = fract(bY / 0.07);
        leaf *= 0.85 + 0.25 * mix(0.5, slat, smoothstep(0.05, 0.015, bPx.y));
        lt.y = 0.5 * (step(abs(abs(g.x) - h.x * 0.5) , h.x * 0.38));
      }
      leaf *= 1.0 + 0.16 * (bMac.a - 0.5);
      leaf = mix(leaf, vec3(0.50, 0.42, 0.26), metal);
      wall = mix(wall, mix(leaf * sunlit, inner, reveal), open);
      bRough = mix(bRough, mix(0.55, 0.3, metal), open);
      bMetal = max(bMetal, metal * open * 0.9);
      bTilt = mix(bTilt, lt * bClose * 0.8 * (1.0 - step(0.5, reveal)), open);
    } else {
      // Blinds: most openings have an outside roller blind, let down by a different length.
      float blind = shop || door || oShutter > 0.0 ? 0.0 : bClosed ? 1.0 : max(0.0, bCell * 1.9 - 1.0);
      if (blind > 0.88) blind = 1.0;
      float below = clamp((h.y - g.y - blind * size.y) / bPx.y + 0.5, 0.0, 1.0);
      if (blind <= 0.0) below = 1.0;
      float slat = fract(bY / 0.05);
      vec3 slats = mix(vec3(0.70, 0.69, 0.64), bAccent, step(0.75, fract(bSeed * 0.61))) * (0.9 + 0.12 * step(0.5, slat) * bFine);
      glass = open * below * (1.0 - step(0.5, reveal));
      #if DETAIL > 0
        // Window frames.
        float bar = shop ? 0.03 : 0.045;
        float sash = max(bBand(abs(g.x) - h.x + bar * 0.5, bar, bPx.x), bBand(abs(g.y) - h.y + bar * 0.5, bar, bPx.y));
        if (shop) sash = max(sash, max(entry ? bBand(g.x, 0.035, bPx.x) : 0.0, bBand(g.y - (entry ? h.y - 0.5 : h.y - 0.55), 0.025, bPx.y)));
        else {
          sash = max(sash, bBand(g.x, bar, bPx.x));
          if (${is('traditional', 'azulejo')}) sash = max(sash, bBand(abs(g.y - 0.1 * h.y) - 0.33 * h.y, 0.018, bPx.y));
        }
        vec3 paint = shop && trade == 16.0 ? vec3(0.75) : shop || ${is('modern')} ? vec3(0.07, 0.075, 0.08) : mod(bSeed, 5.0) < 1.0 ? bAccent * 0.8 : vec3(0.78, 0.77, 0.73);
        #if DETAIL > 1
          if (entry) {                                 // handle, and a plate with the hours
            float pull = bRect(vec2(abs(g.x) - 0.09, g.y + h.y - 1.05), vec2(0.014, 0.22), bPx);
            sash = max(sash, pull);
            paint = mix(paint, vec3(0.55), pull);
            vec2 pl = g - vec2(-0.42, -h.y + 1.45);
            float plate = bRect(pl, vec2(0.11, 0.15), bPx);
            float text = step(0.5, fract(pl.y / 0.032)) * step(abs(pl.x + 0.02 * bHash(vec2(floor(pl.y / 0.032), bSeed))), 0.075) * bClose;
            sash = max(sash, plate);
            paint = mix(paint, vec3(0.80, 0.78, 0.72) * (1.0 - 0.7 * text), plate);
          }
          // A bar is a rounded profile, not a stripe.
          vec2 lean = vec2(sign(g.x) * smoothstep(bar, 0.0, abs(abs(g.x) - h.x + bar)), 0.0);
          bTilt = mix(bTilt, below < 0.5 ? vec2(0.0, (0.5 - slat) * 0.9 * bClose) : lean * 0.5 * bClose, open * (1.0 - step(0.5, reveal)));
        #endif
        slats = mix(paint, slats, 1.0 - sash);
        wall = mix(wall, mix(slats * sunlit, inner, step(0.5, reveal)), open);
        wall = mix(wall, paint * sunlit, glass * sash);
        glass *= 1.0 - sash;
        bRough = mix(bRough, 0.5, open);
      #else
        wall = mix(wall, slats, open);
      #endif
      // Rooms: dark by day, with a pale curtain here and there.
      float curtain = shop ? 0.0 : step(0.45, bCell2) * smoothstep(h.x * 0.25, h.x * 0.55, abs(g.x));
      if (!shop && bCell2 > 0.80) curtain = 1.0;                                    // drawn, or a net over the whole window
      curtain *= 0.86 + 0.14 * sin(g.x * 62.0 + 9.0 * bCell) * bClose;
      glassColour = mix(vec3(0.028, 0.033, 0.038), vec3(0.30, 0.29, 0.26), curtain * 0.8);
      if (shop) glassColour = vec3(0.09, 0.08, 0.07);
      bVeil = curtain;
      // Some floors are asleep, some full of people.
      float awake = bF > 1.5 ? 0.35 + 1.1 * bHash(vec2(bK * 5.3 + 1.0, bSeed)) : 1.0;
      bLit = shop ? oOpen * smoothstep(0.1, 0.4, uNight) : step(fract(bCell2 * 7.31), 0.42 * uNight * awake) * (0.35 + 0.95 * fract(bCell * 3.7) * fract(bCell * 3.7));
      if (door) bLit = 0.5 * uNight;
      #if DETAIL > 2
        bInside = shop ? -2.0 - trade : door ? -1.0 : bRoomAt(bSeed, bK, bCol);
      #elif DETAIL > 1
        bInside = shop ? -2.0 - trade : -1.0;
      #endif
      bAt = vec2(g.x, g.y + h.y + sill);
      bBox = vec3(bW * 0.5, bH - 0.12, 3.6);
      if (shop) { bAt.x = vB.x - (run0 + runN * 0.5) * bW + g.x - q.x; bBox = vec3(max(runN * bW * 0.5, 1.4), bH - 0.25, 5.0); }
    }
    if (shop) {                                      // fascia board above the shop front, with the name of the trade
      float top = bH - 0.42;
      float half0 = min(runN * bW * 0.5 - 0.1, 0.16 + 1.25 * runN);
      vec2 p = vec2(vB.x - (run0 + runN * 0.5) * bW, bY - top);
      float kind = trade == 16.0 ? 1.0 : floor(4.0 * fract(bSeed * 0.77 + trade * 0.31));             // 0 painted on the wall, else a board
      float board = kind < 0.5 ? 0.0 : bRect(p, vec2(half0, 0.26), bPx);
      vec3 ground = trade == 16.0 ? vec3(0.02, 0.24, 0.10) : kind < 1.5 ? bAccent * 0.85 : kind < 2.5 ? vec3(0.055, 0.05, 0.048) : vec3(0.72, 0.68, 0.58);
      vec3 ink = kind < 0.5 ? mix(bAccent * 0.6, vec3(0.03, 0.04, 0.06), 0.3) : dot(ground, vec3(0.33)) > 0.4 ? bAccent * 0.55 : vec3(0.86, 0.80, 0.62);
      float letters = 0.0;
      #if DETAIL > 0
        float scale = min(half0 * 0.94 / 256.0, 0.40 / 64.0);                     // metres a pixel of the atlas
        vec2 a = vec2(p.x, -p.y) / scale;
        float seen = ${fade('letters')};
        if (seen > 0.0 && abs(a.x) < 254.0 && abs(a.y) < 31.0) {
          vec2 cell = vec2(256.0 + 512.0 * mod(trade, 2.0), 32.0 + 64.0 * floor(trade * 0.5));
          letters = bSharp(bSignRead(cell + a, vec2(bDx.x, -bDx.y) / scale, vec2(bDy.x, -bDy.y) / scale), bPx.y / scale) * seen;
        }
      #endif
      wall = mix(wall, ground, board);
      wall = mix(wall, ink, letters);
      bRough = mix(bRough, 0.45, max(board, letters));
      bTilt *= 1.0 - board;
      float on = smoothstep(0.1, 0.4, uNight) * oOpen;
      bBoard = on * (kind > 2.5 ? ground * 0.55 * board * (1.0 - letters) : kind < 0.5 ? wall * vec3(0.075, 0.055, 0.035) * smoothstep(0.55, 0.0, abs(p.y)) * smoothstep(half0 + 0.3, half0 - 0.5, abs(p.x)) : (trade == 16.0 ? vec3(0.45, 1.0, 0.6) : ink) * 0.85 * letters);
    }
    #if DETAIL > 2
      if (door && frame > 0.0) {                     // number of the house on a glazed tile
        vec2 p = vec2(bX - h.x - frame - 0.2, bY - 1.75);
        float plate = h.x + frame + 0.33 < bW * 0.5 ? bRect(p, vec2(0.11, 0.075), bPx) : 0.0;
        if (plate > 0.0 && bClose > 0.0) {
          float number = 1.0 + floor(bSeed * 0.38), tens = floor(number / 10.0);
          float digits = tens > 0.5 ? 2.0 : 1.0;
          float scale = 0.10 / 104.0;
          float at = p.x / scale + digits * 19.2;
          float n = floor(at / 38.4);
          float ink = n >= 0.0 && n < digits ? bSharp(bSignRead(vec2(${SIGNS.digits}.0 + 38.4 * (digits > 1.5 && n < 0.5 ? tens : mod(number, 10.0)) + clamp(mod(at, 38.4), 1.0, 37.4), 1408.0 + 62.0 - p.y / scale), vec2(bDx.x, -bDx.y) / scale, vec2(bDy.x, -bDy.y) / scale), bPx.y / scale) : 0.0;
          wall = mix(wall, mix(vec3(0.75, 0.76, 0.73), vec3(0.03, 0.08, 0.28), max(ink, step(0.092, abs(p.x)) + step(0.060, abs(p.y)))), plate);
          bRough = mix(bRough, 0.2, plate);
          bTilt *= 1.0 - plate;
        }
      }
    #endif
  }

  // Lamps in windows too small to tell apart: their mean.
  float bMean = smoothstep(0.4, 1.0, max(bPx.x / bW, bPx.y / bFh));
  bLit = mix(bLit, ${is('glass')} ? 0.13 * uNight : bTrading ? 0.9 * oOpen * uNight : 0.27 * uNight, bMean);
  #if DETAIL > 1
    // Rooms are drawn where a pane is large on the screen, and not in the pixels it shares with its frame.
    float bSeen = !bHid || glass < 0.001 || (bInside > -1.5 && bInside < -0.5) ? 0.0 : bInside < -1.5 ? ${fade('shop')} : ${fade('home')};
    glassColour *= 1.0 - bSeen;
  #endif
  diffuseColor.rgb = mix(wall, glassColour, glass);
  #ifdef STANDARD
    roughnessFactor = mix(bRough, 0.12, glass);
    metalnessFactor = mix(bMetal, 0.0, glass);
  #endif
  #ifdef MATTE
    diffuseColor.rgb = bMatte(diffuseColor.rgb, 1.0 - glass);
  #endif`,
    fragmentEmissive: `
  #if DETAIL > 1
    bTilt *= 1.0 - glass;
    if (dot(bTilt, bTilt) > 1e-6) normal = normalize(normal + (viewMatrix * vec4(bT * bTilt.x + vec3(0.0, bTilt.y, 0.0), 0.0)).xyz);
  #endif
  totalEmissiveRadiance += bBoard;
  if (glass > 0.001) {
    vec3 n = bN3;
    #if DETAIL > 0
      n = normalize(bN3 + (vec3(bCell, bCell2, fract(bCell * 13.0)) - 0.5) * 0.05);     // no two panes hang quite alike
    #endif
    #if DETAIL > 2
      if (bOld) n = normalize(n + bT * (0.010 * bFine * sin(4.3 * vB.x + 1.7 * vB.y + bSeed)) + vec3(0.0, 0.008 * bFine * sin(3.1 * vB.y - 1.3 * vB.x + bSeed), 0.0));      // old glass is not flat
    #endif
    vec3 r = reflect(bView, n);
    float f = 0.08 + 0.80 * pow(1.0 - clamp(-dot(bView, n), 0.0, 1.0), 4.0);
    if (${is('glass')}) f = 0.28 + 0.6 * f;
    // Below the horizon a pane shows the street and the houses opposite, not the dark half of the sky cube.
    #if DETAIL == 2
      vec3 sky = uSkyColor * mix(1.25, 0.8, clamp(r.y, 0.0, 1.0));                     // before a shop with a room: the houses opposite hide nearly all of it
      if (bSeen < 1.0) sky = mix(min(textureCube(uEnvMap, vec3(r.x, abs(r.y) * 0.5 + 0.02, r.z)).rgb, vec3(2.2)), sky, bSeen);
    #else
      vec3 sky = min(textureCube(uEnvMap, vec3(r.x, abs(r.y) * 0.5 + 0.02, r.z)).rgb, vec3(2.2));       // the sun in a pane dazzles, but does not wipe the window out
    #endif
    vec3 plainSky = sky * mix(vec3(1.0), vec3(0.52, 0.48, 0.42), smoothstep(0.02, -0.12, r.y));
    #if DETAIL > 1
      float street = ${fade('street')};
      sky = street > 0.0 ? mix(plainSky, bStreet(r, bN3, bT, bLevel, bSeed, sky), street) : plainSky;
    #else
      sky = plainSky;
    #endif
    vec3 lamp = mix(vec3(1.0, 0.58, 0.25), vec3(1.0, 0.84, 0.62), fract(bCell * 5.7));
    #if DETAIL > 0
      if (bCell > 0.95 && bInside > -1.5) lamp = vec3(0.35, 0.55, 1.0) * (0.55 + 0.45 * bHash(vec2(floor(uTime * 7.0), bCell * 91.0)));     // a television
    #endif
    vec3 inside = lamp * bLit * mix(0.85, 0.60, bVeil);
    inside *= bInside < -1.5 || bTrading ? 0.26 + 0.50 * smoothstep(0.95, 1.05, bAt.y) * (0.7 + 0.3 * smoothstep(1.2, 2.6, bAt.y)) : 0.55 + 0.45 * clamp(bAt.y / 2.4, 0.0, 1.0);      // a counter; brighter towards the lamp
    #if DETAIL > 1
      if (bSeen > 0.0) {
        vec3 rd = vec3(dot(bView, bT), bView.y, max(-dot(bView, bN3), 0.05));
        vec3 day = uSkyColor * 0.55;
        bool shopRoom = bInside < -1.5;
        float layer = bInside;
        if (shopRoom) {
          float t = -2.0 - bInside;
          layer = t < 8.5 ? ${ROOM.CAFE}.0 : t < 15.5 ? ${ROOM.GROCER}.0 : t < 19.5 ? ${ROOM.PHARMACY}.0 : t < 25.5 ? ${ROOM.BOUTIQUE}.0 : ${TRADES.slice(26).map((d, k) => (k < TRADES.length - 27 ? `t < ${26.5 + k} ? ${d.room}.0 : ` : `${d.room}.0`)).join('')};
          lamp = mix(lamp, vec3(1.0, 0.90, 0.74), 0.7);
          day *= 1.3;
        }
        vec3 room = bRoom(bAt, rd, bBox, ${TILE_DESIGNS}.0 + layer, shopRoom || ${is('glass')} ? 3.2 : 2.0 * bBox.x, bGx, bGy, lamp * bLit * (shopRoom ? 2.6 : 2.3), day, shopRoom ? 0.0 : bCell, ${fade('front')});
        vec3 cloth = vec3(0.62, 0.59, 0.52) * (day * 0.9 + lamp * bLit * 0.8);
        inside = mix(inside, mix(room, cloth, bVeil * 0.85), bSeen);
      }
    #endif
    diffuseColor.rgb *= 1.0 - f;
    totalEmissiveRadiance += (sky * f * 0.9 + inside * (1.0 - f)) * glass;
  }`,
  };
}
