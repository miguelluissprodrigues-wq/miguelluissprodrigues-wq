/**
 * Materials of the buildings: one façade shader for all walls, one for everything else (roofs,
 * trim, balconies, clutter), one for the far field. All on `ctx.gfx.litMaterial` extended through
 * `ctx.gfx.extendMaterial`.
 *
 * `detail`: 0 distant (LOD1), 1 near on Low, 2 near elsewhere (recessed windows, weathering).
 */
import { Color, Vector4 } from 'three';
import { ACCENTS } from './palette.js';

/** Bits of `aLook.z` of a wall. */
export const WALL = { SHOP: 1, GEOMETRY: 2, BLANK: 4, CLOSED: 8, NOCROWN: 16 };
/** `aLook.x` of a solid. */
export const SOLID = { PLAIN: 0, TILE: 1, GRAVEL: 2, PAVE: 3, METAL: 4, BARS: 5, GLASS: 6, AWNING: 7, RIDGE: 8, SOLAR: 9 };

/** Window width, height, sill height and stone frame width (metres) by style name. */
const WINDOWS = {
  plain: [1.25, 1.25, 1.0, 0.1], traditional: [1.0, 1.65, 0.75, 0.17], azulejo: [1.0, 1.75, 0.7, 0.2],
  villa: [1.6, 1.45, 0.85, 0.14], balconies: [1.9, 1.35, 0.95, 0.05], modern: [2.5, 1.9, 0.45, 0.04],
  glass: [1.44, 2.9, 0.1, 0], industrial: [3.4, 0.9, 3.4, 0.06], stone: [1.0, 1.9, 0.9, 0.24], blank: [0, 0, 0, 0],
};

const linear = (hex) => {
  const c = new Color(hex);                         // converted to linear by three
  return new Vector4(c.r, c.g, c.b, 1);
};

/** Uniform tables indexed by the bytes in the vertices. */
export function tables(world) {
  return {
    uWindow: { value: world.classes.style.map((s) => new Vector4(...(WINDOWS[s.name] || WINDOWS.plain))) },
    uTrim: { value: world.classes.palette.map((p) => linear(p.trim)) },
    uAccent: { value: ACCENTS.map(linear) },
  };
}

const HASH = `
float bHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float bNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bHash(i), bHash(i + vec2(1.0, 0.0)), f.x), mix(bHash(i + vec2(0.0, 1.0)), bHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Share of a pixel of width w at distance x from the middle that lies in a band of the given half width.
float bBand(float x, float h, float w) { return clamp((h - abs(x)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w); }
float bRect(vec2 p, vec2 h, vec2 w) { return bBand(p.x, h.x, w.x) * bBand(p.y, h.y, w.y); }
`;

/** Façades. */
export function wallMaterial(ctx, tab, detail) {
  const { gfx, world } = ctx;
  const style = world.ids.style;
  return gfx.extendMaterial(gfx.registerMaterial(gfx.litMaterial({ roughness: 0.92 })), {
    key: 'buildings.wall' + detail,
    uniforms: { ...tab, uNight: gfx.uniforms.uNight, uEnvMap: gfx.uniforms.uEnvMap, uSunDir: gfx.uniforms.uSunDir },
    vertexHead: `
attribute vec2 aUv; attribute vec4 aBay; attribute vec4 aLook; attribute vec4 aMore; attribute vec4 aTint;
varying vec2 vB; varying vec3 vWallN; flat varying vec4 vBay; flat varying vec4 vLook; flat varying vec4 vMore; flat varying vec3 vTint;`,
    vertexTransform: `
  vB = aUv * 0.01; vWallN = normal; vBay = aBay; vLook = aLook; vMore = aMore; vTint = pow(aTint.rgb, vec3(2.2));`,
    fragmentHead: `
#define DETAIL ${detail}
varying vec2 vB; varying vec3 vWallN; flat varying vec4 vBay; flat varying vec4 vLook; flat varying vec4 vMore; flat varying vec3 vTint;
uniform vec4 uWindow[${world.classes.style.length}]; uniform vec4 uTrim[${world.classes.palette.length}]; uniform vec4 uAccent[${ACCENTS.length}];
uniform float uNight; uniform samplerCube uEnvMap; uniform vec3 uSunDir;
${HASH}
vec3 bAzulejo(vec2 p, float seed, vec2 w) {
  float s = 0.29;                                   // a motif of four tiles
  vec2 q = abs(fract(p / s) - 0.5);
  float d = length(q - 0.5) * 1.4142;
  float m = seed < 0.5 ? smoothstep(0.08, 0.0, abs(d - 0.62)) + smoothstep(0.16, 0.10, length(q))
                       : smoothstep(0.10, 0.0, abs(q.x + q.y - 0.34)) + smoothstep(0.2, 0.12, length(q - 0.5));
  float keep = smoothstep(0.6, 0.15, max(w.x, w.y) / s);
  return vec3(mix(0.36, clamp(m, 0.0, 1.0), keep), 0.0, keep * smoothstep(0.47, 0.5, max(q.x, q.y)));
}`,
    fragmentColor: `
  float bN = vBay.x, bW = max(vBay.y * 0.05, 0.1), bF = vBay.z, bFh = max(vBay.w * 0.05, 0.1), bGh = vMore.x * 0.05;
  float bStyle = mod(vLook.x, 16.0), bSeed = vLook.y, bBits = vLook.z;
  bool bShop = mod(bBits, 2.0) > 0.5, bGeo = mod(floor(bBits / 2.0), 2.0) > 0.5, bBlank = mod(floor(bBits / 4.0), 2.0) > 0.5;
  bool bShut = mod(floor(bBits / 8.0), 2.0) > 0.5, bCrown = mod(floor(bBits / 16.0), 2.0) < 0.5;
  vec3 bTrim = uTrim[int(floor(vLook.x / 16.0) + 0.5)].rgb;
  vec3 bAccent = uAccent[int(mod(vMore.z, 16.0) + 0.5)].rgb;
  float bLow = floor(vMore.z / 16.0);
  vec2 bPx = max(fwidth(vB), vec2(0.002));
  float bFine = smoothstep(0.35, 0.08, max(bPx.x, bPx.y));        // 1 near, 0 where centimetres are lost
  float bUp = (bF - 1.0) * bFh;
  float bK, bY;                                      // storey, height above its floor
  float bH = bFh;                                    // height of the storey
  if (vB.y < bUp) { float i = floor(vB.y / bFh); bK = bF - 1.0 - i; bY = (i + 1.0) * bFh - vB.y; }
  else { bK = 0.0; bH = bGh; bY = bUp + bGh - vB.y; }
  float bLevel = bUp + bGh - vB.y;                    // height above the ground floor
  float bCol = floor(vB.x / bW);
  float bX = vB.x - (bCol + 0.5) * bW;
  vec3 bN3 = normalize(vWallN);
  vec3 bT = vec3(bN3.z, 0.0, -bN3.x);
  vec3 bView = normalize(vGfxWorldPos - cameraPosition);
  vec3 wall = vTint;
  float bRough = 0.92, bMetal = 0.0;
  float glass = 0.0;                                  // share of the pixel that is window glass
  vec3 glassColour = vec3(0.0);
  vec3 bGlow = vec3(0.0);
  float bCell = bHash(vec2(bCol + bSeed * 1.7, bK + bSeed * 3.1));
  float bCell2 = bHash(vec2(bCol * 3.1 + bSeed, bK * 2.3 - bSeed));

  // --- the wall itself
  #if DETAIL > 0
    if (bStyle == ${style.azulejo}.0 && bLevel > 0.9 && vB.y > 0.0) {
      vec3 az = bAzulejo(vec2(vB.x, bLevel), mod(bSeed, 2.0), bPx);
      vec3 ink = mod(bSeed, 5.0) < 3.0 ? vec3(0.035, 0.11, 0.33) : mod(bSeed, 5.0) < 4.0 ? vec3(0.05, 0.2, 0.13) : vec3(0.42, 0.24, 0.05);
      wall = mix(vec3(0.72, 0.76, 0.76), ink, az.x * 0.72) * (1.0 - 0.25 * az.z);
      bRough = 0.35;
    }
  #else
    if (bStyle == ${style.azulejo}.0 && bLevel > 0.9 && vB.y > 0.0) {
      vec3 ink = mod(bSeed, 5.0) < 3.0 ? vec3(0.035, 0.11, 0.33) : mod(bSeed, 5.0) < 4.0 ? vec3(0.05, 0.2, 0.13) : vec3(0.42, 0.24, 0.05);
      wall = mix(vec3(0.72, 0.76, 0.76), ink, 0.26);
    }
  #endif
  if (bStyle == ${style.industrial}.0) {              // trapezoidal sheet above a concrete base
    float rib = abs(fract(vB.x / 0.3) - 0.5) * 2.0;
    if (bLevel > 0.9) { wall *= 1.0 - 0.22 * mix(0.5, smoothstep(0.35, 0.65, rib), smoothstep(0.25, 0.06, bPx.x)); bRough = 0.55; bMetal = 0.25; }
    else wall = vec3(0.42, 0.41, 0.39);
  }
  if (bStyle == ${style.stone}.0) {                   // coursed ashlar
    float row = floor(bLevel / 0.45);
    vec2 q = vec2(vB.x / 0.9 + mod(row, 2.0) * 0.5, bLevel / 0.45);
    float joint = max(bBand(fract(q.x) - 0.5 + 0.5 * sign(0.5 - fract(q.x)), 0.012, bPx.x / 0.9), bBand(fract(q.y) - 0.5 + 0.5 * sign(0.5 - fract(q.y)), 0.02, bPx.y / 0.45));
    wall *= (0.92 + 0.14 * bHash(floor(q) + bSeed)) * (1.0 - 0.35 * joint);
  }
  if (bLevel < 0.0 && bStyle != ${style.glass}.0) {    // the closed base on the downhill side
    float row = floor(bLevel / 0.4);
    vec2 q = vec2(vB.x / 0.7 + mod(row, 2.0) * 0.5, bLevel / 0.4);
    vec2 r = abs(fract(q) - 0.5) * 2.0;
    vec3 stone = vec3(0.45, 0.41, 0.34) * (0.8 + 0.35 * bHash(floor(q) + bSeed)) * (1.0 - 0.3 * bFine * smoothstep(0.9, 1.0, max(r.x, r.y)));
    wall = mod(bSeed, 3.0) < 1.0 ? stone : wall * 0.93;
  }
  // Painted or stone plinth.
  if (!bBlank && bStyle < ${style.modern}.0 && bLevel < 0.62 && bLevel > -0.6) {
    float t = clamp((0.62 - bLevel) / bPx.y + 0.5, 0.0, 1.0);
    vec3 band = mod(bSeed, 4.0) < 1.0 && (bStyle == ${style.traditional}.0) ? bAccent * 0.5 + vec3(0.06, 0.09, 0.14) : bTrim * vec3(0.62, 0.6, 0.55);
    if (mod(floor(bSeed / 4.0), 3.0) > 0.5) wall = mix(wall, band, t);
  }
  // Mouldings: cornice under the eave, a string course above the ground floor.
  bool bCornice = bStyle == ${style.traditional}.0 || bStyle == ${style.azulejo}.0 || bStyle == ${style.stone}.0 || bStyle == ${style.villa}.0;
  if (bCornice && !bBlank) {
    float crown = bCrown ? bBand(vB.y - 0.13, 0.13, bPx.y) : 0.0;
    float course = bF > 1.5 && mod(bSeed, 2.0) < 1.0 ? bBand(vB.y - bUp, 0.09, bPx.y) : 0.0;
    float under = bCrown ? smoothstep(0.55, 0.27, vB.y) * step(0.26, vB.y) * bFine : 0.0;
    wall = mix(wall, bTrim * 0.95, max(crown, course)) * (1.0 - 0.28 * under);
  }

  // --- openings
  float bLit = 0.0;
  if (bStyle == ${style.glass}.0 && !bBlank && vB.y > 0.0 && bLevel > 0.0) {         // curtain wall
    float slab = bBand(bY - 0.2, 0.32, bPx.y) + bBand(bY - bH, 0.12, bPx.y);
    float post = bBand(abs(bX) - bW * 0.5, 0.045, bPx.x);
    float frame = clamp(max(slab, post), 0.0, 1.0);
    glass = 1.0 - frame;
    wall = mix(mix(vTint, vec3(0.5), 0.35) * 0.75, bTrim * 0.8, post);
    glassColour = vTint * mix(0.10, 0.24, bCell);
    bRough = 0.4;
    float room = bHash(vec2(floor(bCol / 4.0) + bSeed, bK * 1.7 + bSeed));                 // offices of four bays
    bLit = step(room, 0.3 * uNight) * (0.3 + 0.35 * bCell);
  } else if (!bBlank && bN > 0.5 && bCol >= 0.0 && bCol < bN && vB.y > 0.0 && bLevel > 0.0 && bK >= bLow) {
    vec4 win = uWindow[int(bStyle + 0.5)];
    float jitter = 0.92 + 0.16 * fract(bSeed * 0.37);
    vec2 size = vec2(min(win.x * jitter, bW - 0.5), min(win.y, bH - win.z - 0.4));
    float sill = win.z;
    float frame = win.w;
    float period = floor(vMore.y / 16.0), phase = mod(floor(vMore.y / 4.0), 4.0), run = mod(vMore.y, 4.0);
    bool door = bK == bLow && bCol == vLook.w;        // in the first storey above the ground
    bool balcony = period > 0.5 && bK > 0.5 && mod(bCol + phase, period) < run && !door;
    bool garage = bK < 0.5 && bCol + 1.0 == vMore.w;
    bool shop = bShop && bK < 0.5 && !door;
    if (balcony) { sill = 0.06; size = vec2(min(max(size.x, 1.5), bW - 0.4), min(2.2, bH - 0.45)); }
    if (door) { sill = 0.0; size = vec2(bF > 2.5 ? 1.7 : 1.05, min(2.2, bH - 0.4)); frame = max(frame, 0.1); }
    if (garage) { sill = 0.0; size = vec2(min(2.6, bW - 0.25), min(2.2, bH - 0.4)); frame = 0.05; }
    if (shop) { sill = 0.3; size = vec2(bW - 0.45, bH - 1.15); frame = 0.08; }
    size = max(size, vec2(0.3));
    vec2 q = vec2(bX, bY - sill - size.y * 0.5);
    vec2 h = size * 0.5;
    float open = bRect(q, h, bPx);
    // Far away the window is less than a pixel: its share of the bay.
    open = mix(open, size.x * size.y / (bW * bH), smoothstep(0.35, 0.9, max(bPx.x / bW, bPx.y / bH)));

    if (balcony && !bGeo) {                          // painted-on balcony: slab, rail and the shade under the slab
      float rail = bBand(bY - 0.5, 0.5, bPx.y) * bBand(bX, bW * 0.5 - 0.12, bPx.x);
      bool solid = mod(bSeed, 3.0) < 1.0;
      open *= 1.0 - rail * (solid ? 1.0 : 0.35);
      wall = mix(wall, solid ? bTrim * 0.85 : wall * 0.7, rail * (solid ? 1.0 : 0.5));
      wall = mix(wall, bTrim * 0.75, bBand(bY - 0.06, 0.1, bPx.y));
    }
    if (period > 0.5 && !bGeo && bK + 0.5 < bF - 1.0 && mod(bCol + phase, period) < run) wall *= 1.0 - 0.3 * smoothstep(bH - 0.7, bH - 0.05, bY);

    #if DETAIL > 0
      float outer = bRect(q, h + frame, bPx);
      vec3 stone = bStyle == ${style.traditional}.0 || bStyle == ${style.azulejo}.0 || bStyle == ${style.stone}.0 ? mix(bTrim, vec3(0.66, 0.62, 0.54), 0.75) : mix(bTrim, vec3(0.8), 0.4);
      if (!balcony && !door && !garage && !shop) {
        vec2 s = vec2(q.x, q.y + h.y + 0.05);
        float ledge = bRect(s, vec2(h.x + frame + 0.05, 0.05), bPx);
        float shade = bRect(s + vec2(0.0, 0.12), vec2(h.x + frame + 0.03, 0.07), bPx + 0.05);
        #if DETAIL > 1
          float drip = bNoise(vec2(vB.x * 7.0, bSeed)) * smoothstep(-1.5, -0.1, s.y) * step(s.y, 0.0) * step(abs(s.x), h.x + frame + 0.1);
          wall *= 1.0 - 0.13 * drip * bFine;
        #endif
        wall = mix(wall * (1.0 - 0.4 * shade), stone, ledge);
      }
      wall = mix(wall, stone, outer);
      // Shutters folded back beside the window.
      if ((bStyle == ${style.traditional}.0 || bStyle == ${style.villa}.0) && !balcony && !door && !garage && !shop && mod(bSeed, 10.0) < 6.0) {
        float sw = min(h.x * 0.95, (bW * 0.5 - h.x - frame) * 0.92);
        if (sw > 0.18) {
          float side = bRect(vec2(abs(q.x) - h.x - frame * 0.5 - sw * 0.5, q.y), vec2(sw * 0.5, h.y + 0.03), bPx);
          float slat = abs(fract(bY / 0.07) - 0.5) * 2.0;
          wall = mix(wall, bAccent * (0.8 + 0.3 * mix(0.5, slat, smoothstep(0.05, 0.015, bPx.y))), side);
        }
      }
    #endif

    vec2 g = q;                                      // point on the plane of the glass
    vec3 inner = vec3(0.0);
    float reveal = 0.0;
    float sunlit = 1.0;
    #if DETAIL > 1
      float depth = shop ? 0.3 : 0.18;
      float into = max(-dot(bView, bN3), 0.12);
      g += vec2(dot(bView, bT), bView.y) * depth / into * bFine;
      vec2 past = abs(g) - h;
      reveal = open * step(0.0, max(past.x, past.y));
      inner = wall * (past.x > past.y ? 0.72 : g.y < 0.0 ? 1.0 : 0.42);
      float sn = dot(uSunDir, bN3);
      if (sn > 0.05) {
        vec2 s = abs(g + vec2(dot(uSunDir, bT), uSunDir.y) * depth / sn) - h;
        sunlit = 1.0 - 0.6 * bFine * smoothstep(-0.02, 0.02, max(s.x, s.y));
      }
    #endif
    if (door && bF < 2.5 || garage) {                // leaf of a door
      vec3 leaf = garage ? mix(vec3(0.75), bAccent, step(0.5, fract(bSeed * 0.23))) : bAccent;
      float line = garage ? abs(fract((g.y + h.y) / 0.42) - 0.5) * 2.0 : max(abs(fract(g.x / (h.x * 0.98) + 0.5) - 0.5), abs(fract(g.y / 0.75) - 0.5)) * 2.0;
      leaf *= 1.0 - 0.35 * bFine * smoothstep(0.86, 0.94, line);
      wall = mix(wall, mix(leaf * sunlit, inner, reveal), open);
    } else {
      // Blinds: most openings have an outside roller blind, let down by a different length.
      float blind = shop || door ? 0.0 : bShut ? 1.0 : max(0.0, bCell * 1.9 - 1.0);
      if (blind > 0.88) blind = 1.0;
      float below = clamp((h.y - g.y - blind * size.y) / bPx.y + 0.5, 0.0, 1.0);
      if (blind <= 0.0) below = 1.0;
      vec3 slats = mix(vec3(0.70, 0.69, 0.64), bAccent, step(0.75, fract(bSeed * 0.61))) * (0.9 + 0.12 * step(0.5, fract(bY / 0.05)) * bFine);
      glass = open * below * (1.0 - step(0.5, reveal));
      #if DETAIL > 0
        // Window frames.
        float bar = 0.045;
        float sash = max(bBand(abs(g.x) - h.x + bar * 0.5, bar, bPx.x), bBand(abs(g.y) - h.y + bar * 0.5, bar, bPx.y));
        if (shop) sash = max(sash, max(bBand(fract(g.x / 1.5 + 0.5) * 1.5 - 0.75, 0.03, bPx.x), bBand(g.y - h.y + 0.6, 0.03, bPx.y)));
        else {
          sash = max(sash, bBand(g.x, bar, bPx.x));
          if (bStyle == ${style.traditional}.0 || bStyle == ${style.azulejo}.0) sash = max(sash, bBand(abs(g.y - 0.1 * h.y) - 0.33 * h.y, 0.018, bPx.y));
        }
        vec3 paint = shop || bStyle == ${style.modern}.0 ? vec3(0.07, 0.075, 0.08) : mod(bSeed, 5.0) < 1.0 ? bAccent * 0.8 : vec3(0.78, 0.77, 0.73);
        slats = mix(paint, slats, 1.0 - sash);
        wall = mix(wall, mix(slats * sunlit, inner, step(0.5, reveal)), open);
        wall = mix(wall, paint * sunlit, glass * sash);
        glass *= 1.0 - sash;
      #else
        wall = mix(wall, slats, open);
      #endif
      // Rooms: dark, with a pale curtain here and there.
      float curtain = shop ? 0.0 : step(0.45, bCell2) * smoothstep(h.x * 0.25, h.x * 0.55, abs(g.x));
      glassColour = mix(vec3(0.028, 0.033, 0.038), vec3(0.30, 0.29, 0.26), curtain * 0.8);
      if (shop) glassColour = vec3(0.09, 0.08, 0.07) * (0.6 + bNoise(g * 2.5 + bSeed));
      bLit = shop ? step(bCell2, 0.75) * smoothstep(0.1, 0.4, uNight) * 1.3 : step(fract(bCell2 * 7.31), 0.42 * uNight) * (0.35 + 0.75 * bCell2);
      bLit *= shop ? 1.0 : mix(1.0, 0.65, curtain) * (0.75 + 0.35 * g.y / h.y);
    }
    #if DETAIL > 0
      if (shop) {                                    // fascia board above the shop front, never lettered
        float board = bRect(vec2(bX, bY - bH + 0.42), vec2(bW * 0.5, 0.24), bPx);
        wall = mix(wall, bAccent * 0.9, board * step(0.35, fract(bSeed * 0.77)));
      }
    #endif
  }

  // Lamps in windows too small to tell apart: their mean.
  bLit = mix(bLit, bStyle == ${style.glass}.0 ? 0.13 * uNight : bShop && bK < 0.5 ? 0.9 * uNight : 0.27 * uNight, smoothstep(0.4, 1.0, max(bPx.x / bW, bPx.y / bFh)));

  #if DETAIL > 1                                       // rain streaks, damp at the foot, uneven paint
    float grime = bNoise(vec2(vB.x * 1.3 + bSeed * 7.0, bLevel * 0.35)) * 0.6 + bNoise(vec2(vB.x * 5.0, bLevel * 0.9 + bSeed)) * 0.4;
    float streak = bNoise(vec2(vB.x * 4.0 + bSeed * 3.0, 1.0)) * smoothstep(1.6, 0.0, vB.y);
    float foot = smoothstep(1.0, 0.0, bLevel + 0.7 * grime) * step(-0.4, bLevel);
    wall *= 1.0 - (0.10 * (grime - 0.4) + 0.05 * streak + 0.16 * foot) * (1.0 - glass);
  #endif
  diffuseColor.rgb = mix(wall, glassColour, glass);
  #ifdef STANDARD
    roughnessFactor = mix(bRough, 0.12, glass);
    metalnessFactor = mix(bMetal, 0.0, glass);
  #endif`,
    fragmentEmissive: `
  if (glass > 0.001) {
    vec3 n = bN3;
    #if DETAIL > 0
      n = normalize(bN3 + (vec3(bCell, bCell2, fract(bCell * 13.0)) - 0.5) * 0.05);     // no two panes hang quite alike
    #endif
    vec3 r = reflect(bView, n);
    float f = 0.10 + 0.75 * pow(1.0 - clamp(-dot(bView, n), 0.0, 1.0), 4.0);
    if (bStyle == ${style.glass}.0) f = 0.28 + 0.6 * f;
    // Below the horizon a pane shows the street and the houses opposite, not the dark half of the sky cube.
    float down = smoothstep(0.02, -0.12, r.y);
    vec3 sky = textureCube(uEnvMap, vec3(r.x, abs(r.y) * 0.5 + 0.02, r.z)).rgb * mix(vec3(1.0), vec3(0.52, 0.48, 0.42), down);
    diffuseColor.rgb *= 1.0 - f;
    totalEmissiveRadiance += sky * f * glass * 0.85;
    vec3 lamp = mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.86, 0.66), fract(bCell * 5.7));
    if (bCell > 0.93) lamp = vec3(0.55, 0.72, 1.0);
    totalEmissiveRadiance += lamp * bLit * glass * 0.85;
  }`,
  });
}

/** Roofs, trim, balconies, awnings, clutter. */
export function solidMaterial(ctx, detail) {
  const { gfx } = ctx;
  return gfx.extendMaterial(gfx.registerMaterial(gfx.litMaterial({ roughness: 0.9 })), {
    key: 'buildings.solid' + detail,
    uniforms: { uEnvMap: gfx.uniforms.uEnvMap },
    vertexHead: `
attribute vec2 aUv; attribute vec4 aLook; attribute vec4 aTint;
varying vec2 vB; varying vec3 vWallN; flat varying vec4 vLook; flat varying vec3 vTint;`,
    vertexTransform: 'vB = aUv * 0.01; vWallN = normal; vLook = aLook; vTint = pow(aTint.rgb, vec3(2.2));',
    fragmentHead: `
#define DETAIL ${detail}
varying vec2 vB; varying vec3 vWallN; flat varying vec4 vLook; flat varying vec3 vTint;
uniform samplerCube uEnvMap;
${HASH}`,
    fragmentColor: `
  vec3 bN3 = normalize(vWallN);
  vec3 bT = normalize(vec3(bN3.z, 0.0, -bN3.x) + vec3(1e-5, 0.0, 0.0));
  vec3 bBend = vec3(0.0);                              // change of the normal, world space
  float bType = vLook.x, bSeed = vLook.y, bRough = 0.9, bMetal = 0.0, bShine = 0.0;
  vec2 bPx = max(fwidth(vB), vec2(0.002));
  vec3 c = vTint;
  if (bType == ${SOLID.TILE}.0 || bType == ${SOLID.RIDGE}.0) {
    // Barrel tiles: rounded across the slope, overlapping down it.
    vec2 pitch = bType == ${SOLID.TILE}.0 ? vec2(0.24, 0.4) : vec2(9.0, 0.4);
    vec2 q = bType == ${SOLID.TILE}.0 ? vB / pitch : vec2(0.5, vB.x / 0.4);
    vec2 id = floor(q);
    vec2 f = q - id;
    float near = smoothstep(0.5, 0.18, max(bPx.x / pitch.x, bPx.y / pitch.y * 0.7));
    float mid = smoothstep(1.2, 0.35, bPx.y / pitch.y);
    float lap = smoothstep(0.86, 1.0, f.y);
    c *= 1.0 - mid * 0.30 * lap;
    #if DETAIL > 0
      float s = (f.x - 0.5) * 2.0;
      c *= mix(1.0, 0.62 + 0.42 * (1.0 - s * s * s * s), near * (bType == ${SOLID.TILE}.0 ? 1.0 : 0.0));
      c *= mix(1.0, 0.84 + 0.32 * bHash(id + bSeed), near);
      bBend = bT * s * 0.55 * near * (bType == ${SOLID.TILE}.0 ? 1.0 : 0.0);
    #endif
    float patchy = bNoise(vGfxWorldPos.xz * 0.45 + bSeed) * 0.6 + bNoise(vGfxWorldPos.xz * 1.9) * 0.4;
    c = mix(c, c * vec3(0.72, 0.74, 0.70), smoothstep(0.45, 0.85, patchy) * 0.75);
    c *= 0.95;
  } else if (bType == ${SOLID.GRAVEL}.0) {
    float n = bNoise(vGfxWorldPos.xz * 0.5 + bSeed) * 0.5 + bNoise(vGfxWorldPos.xz * 2.3) * 0.3 + bNoise(vGfxWorldPos.xz * 14.0) * 0.2 * smoothstep(0.1, 0.02, bPx.x);
    c *= 0.78 + 0.42 * n;
  } else if (bType == ${SOLID.PAVE}.0) {
    vec2 f = abs(fract(vGfxWorldPos.xz / 0.4) - 0.5) * 2.0;
    c *= (1.0 - 0.18 * smoothstep(0.9, 0.98, max(f.x, f.y)) * smoothstep(0.07, 0.02, max(bPx.x, bPx.y))) * (0.86 + 0.24 * bNoise(vGfxWorldPos.xz * 0.6 + bSeed));
  } else if (bType == ${SOLID.METAL}.0) {
    float rib = abs(fract(vB.x / 0.33) - 0.5) * 2.0;
    c *= 1.0 - 0.2 * mix(0.5, smoothstep(0.55, 0.8, rib), smoothstep(0.3, 0.06, bPx.x));
    float light = step(0.86, fract(vB.x / 9.0 + 0.3)) * step(0.5, vLook.z);        // translucent sheets
    c = mix(c, vec3(0.62, 0.66, 0.62), light);
    c *= 0.86 + 0.22 * bNoise(vGfxWorldPos.xz * 0.25 + bSeed);
    bRough = 0.5; bMetal = 0.35;
  } else if (bType == ${SOLID.BARS}.0) {
    // Railing between a hand rail and a bottom rail; u along, v up. Uprights every 11 cm, fewer and
    // wider with distance so that each stays about a pixel wide; then the rails alone.
    float top = vLook.z * 0.01;
    float pitch = 0.11 * exp2(max(0.0, ceil(log2(3.0 * bPx.x / 0.11))));
    float px = max(bPx.x, bPx.y);
    if (px > 0.22) discard;                            // thinner than a pixel can show: only the slab is left
    bool bar = pitch < 0.5 && abs(fract(vB.x / pitch) - 0.5) * pitch < max(0.009, 0.5 * bPx.x);
    bool rail = abs(vB.y - top + 0.025) < max(0.025, 0.5 * bPx.y) || (px < 0.08 && abs(vB.y - 0.08) < max(0.015, 0.5 * bPx.y));
    if (!bar && !rail) discard;
  } else if (bType == ${SOLID.GLASS}.0) {
    c = vec3(0.10, 0.15, 0.16);
    bShine = 0.75; bRough = 0.15;
    float edge = bBand(vB.y - vLook.z * 0.01 + 0.03, 0.03, bPx.y);
    c = mix(c, vec3(0.55), edge); bShine *= 1.0 - edge;
  } else if (bType == ${SOLID.AWNING}.0) {
    float s = vLook.z > 0.5 ? smoothstep(-0.5, 0.5, (abs(fract(vB.x / 0.5) - 0.5) - 0.25) / max(bPx.x / 0.5, 0.02)) : 1.0;
    c = mix(vec3(0.80, 0.77, 0.70), c, s);
  } else if (bType == ${SOLID.SOLAR}.0) {
    vec2 f = abs(fract(vB / vec2(1.0, 1.65)) - 0.5) * 2.0;
    c = mix(vec3(0.012, 0.018, 0.04), vec3(0.45), smoothstep(0.94, 0.97, max(f.x, f.y)) * smoothstep(0.3, 0.05, bPx.x));
    bShine = 0.35; bRough = 0.2;
  }
  #if DETAIL > 1
    else c *= 0.92 + 0.12 * bNoise(vB * 2.0 + bSeed);
  #endif
  diffuseColor.rgb = c;
  #ifdef STANDARD
    roughnessFactor = bRough;
    metalnessFactor = bMetal;
  #endif`,
    fragmentEmissive: `
  if (dot(bBend, bBend) > 0.0) normal = normalize((viewMatrix * vec4(normalize(bN3 + bBend), 0.0)).xyz);
  if (bShine > 0.0) {
    vec3 v = normalize(vGfxWorldPos - cameraPosition);
    float f = bShine * (0.12 + 0.88 * pow(max(1.0 - abs(dot(v, bN3)), 0.0), 3.0));
    diffuseColor.rgb *= 1.0 - f;
    totalEmissiveRadiance += textureCube(uEnvMap, abs(reflect(v, bN3)) * vec3(0.0, 1.0, 0.0) + reflect(v, bN3) * vec3(1.0, 0.0, 1.0)).rgb * f * 0.8;
  }`,
  });
}

/** Far prisms: hidden per tile through channel G of the tile mask; lit windows as a sparkle at night. */
export function farMaterial(ctx) {
  const { gfx } = ctx;
  return gfx.extendMaterial(gfx.registerMaterial(gfx.litMaterial({ vertexColors: true, roughness: 0.92 })), {
    key: 'buildings.far',
    uniforms: { uTileMask: gfx.uniforms.uTileMask, uNight: gfx.uniforms.uNight },
    vertexHead: 'uniform sampler2D uTileMask; attribute vec2 aTile; varying float vSide;',
    vertexTransform: `
  vSide = 1.0 - abs(normal.y);
  if (texelFetch(uTileMask, ivec2(aTile + 0.5), 0).g > 0.5) transformed = vec3(0.0);`,
    fragmentHead: `varying float vSide; uniform float uNight;\n${HASH}`,
    fragmentEmissive: `
  if (uNight > 0.01 && vSide > 0.5) {
    vec3 cell = vGfxWorldPos / vec3(3.2, 2.9, 3.2);
    vec2 id = vec2(floor(cell.x) + floor(cell.z) * 1.31, floor(cell.y));
    float w = max(fwidth(cell.y), max(fwidth(cell.x), fwidth(cell.z)));
    vec3 f = abs(fract(cell) - 0.5);
    float lit = step(bHash(id), 0.36 * uNight) * step(f.y, 0.24);
    totalEmissiveRadiance += vec3(1.0, 0.72, 0.40) * mix(lit * 0.5, 0.032 * uNight, smoothstep(0.5, 1.6, w));
  }`,
  });
}
