/**
 * Materials of the buildings: façades (wallshader.js), everything else that is solid (roofs, trim, balconies, clutter), thin things
 * with holes (rails, aerials, washing), what is built around the openings near the camera, and the far field. All on
 * `ctx.gfx.litMaterial` extended through `ctx.gfx.extendMaterial`.
 *
 * `detail`: 0 distant (LOD1), 1 near on Low, 2 near on Medium, 3 near on High, 4 near on Ultra (façades only; the rest is as 3).
 * Everything but façades reads one layer, on High a second one near the camera; what has shrunk below a pixel gives way to its mean.
 */
import { Color, MeshLambertMaterial, Vector4 } from 'three';
import { ACCENTS } from './palette.js';
import { WINDOWS } from './openings.js';
import { HASH, MEANS, SIGN_GLSL, wallShader } from './wallshader.js';

export { WALL } from './wallshader.js';
/** `aLook.x` of a solid. BARS, AERIAL and WASHING are drawn by `barsMaterial`: they have holes. */
export const SOLID = {
  PLAIN: 0, TILE: 1, GRAVEL: 2, PAVE: 3, METAL: 4, BARS: 5, GLASS: 6, AWNING: 7, RIDGE: 8, SOLAR: 9, DOOR: 10, SIGN: 11, FAN: 12,
  AERIAL: 13, WASHING: 14, PATH: 15,
};

const linear = (hex) => {
  const c = new Color(hex);                         // converted to linear by three
  return new Vector4(c.r, c.g, c.b, 1);
};

/**
 * Light without a gleam (Lambert): the same sun, shadow and captured sky on a surface, but no lobe of its own, which saves the look-up of
 * three's table, the second read of the sky and most of the arithmetic of every lamp. `bMatte` gives back what the lobe of a
 * dielectric adds to a rough surface on average. Panes, metal and solar panels mirror the sky in the shaders below, not here.
 */
const MATTE = `
#define MATTE
vec3 bMatte(vec3 c, float share) { return c * (1.0 - 0.04 * share) + 0.03 * share; }
`;
/** One comparison of the sun's shadow map instead of four, whatever the cascade (`shadowRadius`: how many of them are read softly). */
const ONE_TAP = {
  fragmentHead: `
#if defined(USE_SHADOWMAP) && NUM_SUN_LIGHT_SHADOWS > 0
  float bSunShadow(sampler2DShadow shadowMap, SunLightShadow light, int i) { light.shadowRadius = 0.0; return getSunShadow(shadowMap, light, i); }
#endif
`,
  replace: [['lights_fragment_begin', `
#define getSunShadow(map, light, i) bSunShadow(map, light, i)
#include <lights_fragment_begin>
#undef getSunShadow
`]],
};

/**
 * A material of the buildings. @param {object} params of the material @param {object} ext as for `extendMaterial`
 * @param {{ matte?: boolean, hard?: boolean }} o `matte`: Lambert whatever the tier; `hard`: `ONE_TAP`
 */
function material({ gfx, config }, params, ext, { matte = false, hard = false } = {}) {
  const low = config.quality === 'low';
  matte &&= !low;                                    // Low is Lambert already, with a light of its own
  const { roughness, ...plain } = params;
  const base = matte ? new MeshLambertMaterial(plain) : gfx.litMaterial(params);
  const shade = hard && !low ? ONE_TAP : null;       // Low has no shadow map
  return gfx.extendMaterial(gfx.registerMaterial(base), {
    ...ext,
    key: ext.key + (matte ? '.matte' : '') + (shade ? '.hard' : ''),
    fragmentHead: (matte ? MATTE : '') + (shade ? shade.fragmentHead : '') + ext.fragmentHead,
    replace: [...(ext.replace || []), ...(shade ? shade.replace : [])],
  });
}
/** How a façade or roof of a detail level is lit: High and Ultra near the camera in full, everything else more cheaply. */
const lightOf = (detail) => ({ matte: detail === 0 || detail === 2, hard: detail === 2 });

/** Uniform tables indexed by the bytes in the vertices. */
export function tables(world) {
  return {
    uWindow: { value: world.classes.style.map((s) => new Vector4(...(WINDOWS[s.name] || WINDOWS.plain))) },
    uTrim: { value: world.classes.palette.map((p) => linear(p.trim)) },
    uAccent: { value: ACCENTS.map(linear) },
  };
}

/**
 * Façades. @param {object} tex `{ lib (acquireMatlib), pictures, signs, kit }`, the last three as uniforms; `kit`: xz = where the
 * surrounds are built around, w = how far
 */
export function wallMaterial(ctx, tab, tex, detail) {
  return material(ctx, { roughness: 0.92 }, wallShader(ctx, tab, tex, detail), lightOf(detail));
}

const SOLID_VERTEX = {
  vertexHead: `
attribute vec2 aUv; attribute vec4 aLook; attribute vec4 aTint;
varying vec2 vB; varying vec3 vWallN; flat varying vec4 vLook; flat varying vec3 vTint;`,
  vertexTransform: 'vB = aUv * 0.01; vWallN = normal; vLook = aLook; vTint = pow(aTint.rgb, vec3(2.2));',
};

/** Roofs, trim, balconies, awnings, clutter. Opaque through and through. */
export function solidMaterial(ctx, tex, detail) {
  const { gfx } = ctx;
  return material(ctx, { roughness: 0.9 }, {
    key: 'buildings.solid' + detail,
    uniforms: { ...tex.lib.uniforms, uEnvMap: gfx.uniforms.uEnvMap, uNight: gfx.uniforms.uNight, uBldSigns: tex.signs },
    ...SOLID_VERTEX,
    fragmentHead: `
#define DETAIL ${detail}
varying vec2 vB; varying vec3 vWallN; flat varying vec4 vLook; flat varying vec3 vTint;
uniform samplerCube uEnvMap; uniform float uNight;
${tex.lib.glsl}${HASH}${SIGN_GLSL}`,
    fragmentColor: `
  vec3 bN3 = normalize(vWallN);
  vec3 bT = normalize(vec3(bN3.z, 0.0, -bN3.x) + vec3(1e-5, 0.0, 0.0));
  vec3 bUp3 = cross(bT, bN3);                          // up the slope, or up the wall
  vec2 bTilt = vec2(0.0);                              // slope of the surface along bT, bUp3
  vec3 bGlow = vec3(0.0);
  float bType = vLook.x, bSeed = vLook.y, bRough = 0.9, bMetal = 0.0, bShine = 0.0;
  vec2 bDx = dFdx(vB), bDy = dFdy(vB);
  vec2 bPx = max(abs(bDx) + abs(bDy), vec2(0.002));
  vec2 bPlace = vGfxWorldPos.xz, bPdx = dFdx(bPlace), bPdy = dFdy(bPlace);
  float bM = max(bPx.x, bPx.y);
  float bClose = smoothstep(0.045, 0.012, bM);
  vec3 c = vTint;
  #if DETAIL > 1
    bLean(bPdx, bPdy, DETAIL > 2 ? 4.0 : 2.0);
    vec2 bGx = bDx, bGy = bDy;
    bLean(bGx, bGy, DETAIL > 2 ? 4.0 : 2.0);
  #else
    #define bGx bDx
    #define bGy bDy
  #endif
  // One read of soft noise for every type: large, large, medium, fine.
  vec4 bMac = vec4(0.546, 0.487, 0.469, 0.5);         // its mean, for glass, signs, solar panels, and where it has shrunk to a few pixels
  float bSee = bType == ${SOLID.GLASS}.0 || bType == ${SOLID.SIGN}.0 || bType == ${SOLID.SOLAR}.0 ? 0.0 : smoothstep(0.9, 0.6, bM);
  if (bSee > 0.0) {
    bool level = bType == ${SOLID.TILE}.0 || bType == ${SOLID.RIDGE}.0 || bType == ${SOLID.GRAVEL}.0 || bType == ${SOLID.PAVE}.0 || bType == ${SOLID.PATH}.0;
    vec2 at = level ? bPlace / 9.0 : (vB + bSeed) / 5.0;
    bMac = mix(bMac, matTexGrad(MAT_NOISE, at, level ? bPdx / 9.0 : bGx / 5.0, level ? bPdy / 9.0 : bGy / 5.0), bSee);
  }
  if (bType == ${SOLID.TILE}.0 || bType == ${SOLID.RIDGE}.0) {
    // Barrel tiles: rounded across the slope, overlapping down it.
    bool field = bType == ${SOLID.TILE}.0;
    vec2 pitch = field ? vec2(0.24, 0.4) : vec2(9.0, 0.4);
    vec2 q = field ? vB / pitch : vec2(0.5, vB.x / 0.4);
    vec2 id = floor(q);
    vec2 f = q - id;
    float near = smoothstep(0.5, 0.18, max(bPx.x / pitch.x, bPx.y / pitch.y * 0.7));
    float mid = smoothstep(1.2, 0.35, bPx.y / pitch.y);
    float lap = smoothstep(0.86, 1.0, f.y);
    c *= 1.0 - mid * 0.30 * lap;
    #if DETAIL > 0
      float s = (f.x - 0.5) * 2.0;
      float one = bHash(id + bSeed);
      if (field) c *= mix(1.0, 0.62 + 0.42 * (1.0 - s * s * s * s), near);
      c *= mix(1.0, 0.80 + 0.40 * one, near);
      if (one > 0.965) c = mix(c, vec3(0.50, 0.23, 0.12), near * 0.7);              // a tile replaced not long ago
      if (field) bTilt = vec2(s * 0.55, -0.25 * lap) * near;
    #endif
    float patchy = bMac.r * 0.55 + bMac.b * 0.45;
    c = mix(c, c * vec3(0.72, 0.74, 0.70), smoothstep(0.42, 0.78, patchy) * 0.75);
    #if DETAIL > 1
      c = mix(c, vec3(0.44, 0.40, 0.24) * (0.6 + 0.6 * bMac.a), smoothstep(0.60, 0.85, bMac.b * 0.6 + bMac.a * 0.5) * 0.35 * (0.4 + 0.6 * step(bN3.z, 0.0)));       // lichen, more on the north side
    #endif
    c *= 0.95;
  } else if (bType == ${SOLID.GRAVEL}.0) {             // felt in strips a metre wide, or gravel; dust that rain has left where it stood
    vec4 m = vec4(${MEANS.concrete[0]}, 0.0, 0.5, 0.5);
    #if DETAIL > 2
      float grain = smoothstep(0.08, 0.05, bM);
      if (grain > 0.0) m = mix(m, matTexGrad(MAT_CONCRETE, bPlace / 4.0, bPdx / 4.0, bPdy / 4.0), grain);
    #endif
    c *= 0.74 + 0.36 * bMac.r + 0.45 * (m.r - 0.5);
    bool felt = mod(bSeed, 5.0) < 3.0;
    if (felt) {
      float along = vB.x + 0.03 * (bMac.b - 0.5);
      float seam = bBand(abs(fract(along) - 0.5) - 0.5, 0.022, bPx.x);
      float lap = bBand(abs(fract(vB.y / 8.0 + 0.37 * floor(along)) - 0.5) * 8.0 - 4.0, 0.022, bPx.y);
      c *= 1.0 - 0.38 * max(seam, lap);
      c = mix(c, vec3(0.085, 0.082, 0.08), 0.8 * smoothstep(0.71, 0.73, bHash(vec2(floor(along / 2.0), floor(vB.y / 3.0) + bSeed)) * 0.9 + 0.2 * bMac.b) * step(0.12, fract(along * 0.5)) * step(0.2, fract(vB.y / 3.0)));       // tar patches
      #if DETAIL > 1
        bTilt = -matSlope(m) * 0.6 * bClose + vec2(0.5 * seam * bClose, 0.0);
      #endif
    }
    float low = bMac.g * 0.85 + bMac.b * 0.15;
    float pond = smoothstep(0.56, 0.66, low);
    c *= mix(vec3(1.0), vec3(0.80, 0.77, 0.70), 0.7 * pond);
    c *= 1.0 - 0.16 * smoothstep(0.035, 0.0, abs(low - 0.61));
    bRough = 0.92 - 0.12 * pond;
  } else if (bType == ${SOLID.PAVE}.0 || bType == ${SOLID.PATH}.0) {
    float side = bType == ${SOLID.PATH}.0 ? 0.5 : 0.4;
    vec2 at = bType == ${SOLID.PATH}.0 ? vB : bPlace;
    vec2 px = bType == ${SOLID.PATH}.0 ? bPx : max(abs(bPdx) + abs(bPdy), vec2(0.002));
    vec2 f = abs(fract(at / side) - 0.5) * 2.0;
    float seen = smoothstep(0.07, 0.02, max(px.x, px.y));
    c *= 1.0 - 0.30 * smoothstep(0.94, 0.98, max(f.x, f.y)) * seen;
    c *= (1.0 + seen * 0.16 * (bHash(floor(at / side) + bSeed) - 0.5)) * (0.80 + 0.34 * bMac.r) * (0.92 + 0.16 * bMac.a);
    c = mix(c, c * vec3(0.60, 0.62, 0.52), 0.5 * smoothstep(0.55, 0.75, bMac.b));
    bRough = 0.8;
  } else if (bType == ${SOLID.METAL}.0) {
    #if DETAIL > 2
      vec4 m = vec4(${MEANS.ribbed.join(', ')}, 0.5, 0.5);
      float ribs = smoothstep(0.17, 0.11, bM);
      if (ribs > 0.0) m = mix(m, matTexGrad(MAT_RIBBED, vB / 1.8, bGx / 1.8, bGy / 1.8), ribs);
      c *= 1.0 + 0.9 * (m.r - 0.55);
      bTilt = -matSlope(m) * 0.9 * smoothstep(0.09, 0.03, max(bPx.x, bPx.y));
    #else
      float rib = abs(fract(vB.x / 0.33) - 0.5) * 2.0;
      c *= 1.0 - 0.2 * mix(0.5, smoothstep(0.55, 0.8, rib), smoothstep(0.3, 0.06, bPx.x));
    #endif
    float light = step(0.86, fract(vB.x / 9.0 + 0.3)) * step(0.5, vLook.z);        // translucent sheets
    c = mix(c, vec3(0.62, 0.66, 0.62), light);
    c *= 0.84 + 0.26 * bMac.r;
    c = mix(c, vec3(0.30, 0.15, 0.08), 0.55 * smoothstep(0.66, 0.85, bMac.b * 0.7 + bMac.r * 0.4) * step(mod(bSeed, 3.0), 0.5));         // rust
    bRough = 0.5; bMetal = 0.35;
  } else if (bType == ${SOLID.GLASS}.0) {
    c = vec3(0.10, 0.15, 0.16);
    bShine = 0.75; bRough = 0.15;
    float edge = bBand(vB.y - vLook.z * 0.01 + 0.03, 0.03, bPx.y);
    c = mix(c, vec3(0.55), edge); bShine *= 1.0 - edge;
  } else if (bType == ${SOLID.AWNING}.0) {
    float s = vLook.z > 0.5 ? smoothstep(-0.5, 0.5, (abs(fract(vB.x / 0.5) - 0.5) - 0.25) / max(bPx.x / 0.5, 0.02)) : 1.0;
    c = mix(vec3(0.80, 0.77, 0.70), c, s) * (0.86 + 0.22 * bMac.r);
    bTilt = vec2(0.10 * sin(vB.x * 5.0 + bMac.b * 4.0), 0.0) * bClose;
  } else if (bType == ${SOLID.SOLAR}.0) {
    vec2 f = abs(fract(vB / vec2(1.0, 1.65)) - 0.5) * 2.0;
    c = mix(vec3(0.012, 0.018, 0.04), vec3(0.45), smoothstep(0.94, 0.97, max(f.x, f.y)) * smoothstep(0.3, 0.05, bPx.x));
    bShine = 0.35; bRough = 0.2;
  } else if (bType == ${SOLID.DOOR}.0) {               // z: 0 planks, 1 up-and-over door of a garage, 2 small barred window
    #if DETAIL > 0
      if (vLook.z < 0.5) {
        float line = fract(vB.x / 0.14);
        float groove = smoothstep(0.08, 0.02, min(line, 1.0 - line)) * bClose;
        c *= (1.0 - 0.5 * groove) * (0.86 + 0.28 * bHash(vec2(floor(vB.x / 0.14), bSeed)));
        float hand = bRect(vB - vec2(0.12, 1.02), vec2(0.018, 0.07), bPx);
        c = mix(c, vec3(0.16), hand);
        bTilt.x = (step(line, 0.5) * 2.0 - 1.0) * groove * 0.6;
      } else if (vLook.z < 1.5) {
        float line = fract(vB.y / 0.30);
        float groove = smoothstep(0.07, 0.02, min(line, 1.0 - line)) * smoothstep(0.08, 0.02, bPx.y);
        c *= 1.0 - 0.4 * groove;
        bTilt.y = (step(line, 0.5) * 2.0 - 1.0) * groove * 0.7;
        c = mix(c, vec3(0.10), bRect(vB - vec2(vLook.w * 0.01, 0.98), vec2(0.06, 0.02), bPx));
      } else {
        float bars = bBand((fract(vB.x / 0.12) - 0.5) * 0.12, 0.007, bPx.x);
        c = mix(vec3(0.03, 0.035, 0.04), vec3(0.35), bars);
        bShine = 0.3 * (1.0 - bars);
      }
      if (vLook.z < 1.5) c *= mix(vec3(1.0), vec3(0.62, 0.52, 0.42), 0.6 * smoothstep(0.5, 0.0, vB.y) * (0.4 + bMac.b));
    #endif
    bRough = 0.6;
  } else if (bType == ${SOLID.SIGN}.0) {               // hanging sign: an icon on a painted plate; w: size in cm
    float size = vLook.w * 0.01;
    #if DETAIL > 0
      float scale = size / 128.0;
      vec2 cell = vec2(128.0 * mod(vLook.z, 8.0), 1280.0 + 128.0 * floor(vLook.z / 8.0));
      float mark = 0.16;                               // share of an icon in its plate
      if (bM < 0.12) mark = bSharp(bSignRead(cell + clamp(vec2(vB.x, size - vB.y) / scale, 2.0, 126.0), vec2(bDx.x, -bDx.y) / scale, vec2(bDy.x, -bDy.y) / scale), bPx.x / scale);
      vec2 e = abs(vB - 0.5 * size) - 0.5 * size + 0.022;
      float rim = step(0.0, max(e.x, e.y));
      vec3 ink = dot(c, vec3(0.33)) > 0.35 ? vec3(0.05, 0.07, 0.10) : vec3(0.88, 0.84, 0.70);
      if (vLook.z == 6.0) ink = vec3(0.10, 0.62, 0.25);
      bGlow = (vLook.z == 6.0 ? vec3(0.1, 1.0, 0.35) * mark * 1.6 : c * 0.35 * (1.0 - mark)) * smoothstep(0.1, 0.4, uNight);
      c = mix(c, ink, max(mark, rim));
    #endif
    bRough = 0.4;
  } else if (bType == ${SOLID.FAN}.0) {                // front of an air conditioner
    #if DETAIL > 0
      vec2 p = vB - vec2(0.28, 0.27);
      float r = length(p);
      float grille = smoothstep(0.24, 0.23, r);
      float rings = smoothstep(0.3, 0.6, abs(fract(r / 0.022) - 0.5) * 2.0);
      c = mix(c, vec3(0.10) + 0.35 * mix(0.5, rings, bClose), grille);
      c *= 1.0 - 0.25 * step(0.58, vB.x) * step(0.5, fract(vB.y / 0.035)) * bClose;
    #endif
    c *= 0.82 + 0.25 * bMac.b;
    bRough = 0.55;
  } else {
    #if DETAIL > 2
      float grain = smoothstep(0.045, 0.030, bM);
      vec4 m = vec4(0.5);
      if (grain > 0.0) m = mix(m, matTexGrad(MAT_PLASTER, (vB + bSeed) / 2.4, bGx / 2.4, bGy / 2.4), grain);
      c *= 1.0 + 0.45 * (m.r - 0.5) - 0.10 * smoothstep(0.5, 0.8, bMac.r);
      bTilt = -matSlope(m) * 0.6 * bClose;
    #else
      c *= 0.94 + 0.10 * bMac.r;
    #endif
  }
  diffuseColor.rgb = c;
  #ifdef STANDARD
    roughnessFactor = bRough;
    metalnessFactor = bMetal;
  #endif
  #ifdef MATTE
    diffuseColor.rgb = bMatte(diffuseColor.rgb, 1.0 - bShine);
  #endif`,
    fragmentEmissive: `
  if (dot(bTilt, bTilt) > 1e-6) normal = normalize(normal + (viewMatrix * vec4(bT * bTilt.x + bUp3 * bTilt.y, 0.0)).xyz);
  totalEmissiveRadiance += bGlow;
  if (bShine > 0.0) {
    vec3 v = normalize(vGfxWorldPos - cameraPosition);
    float f = bShine * (0.12 + 0.88 * pow(max(1.0 - abs(dot(v, bN3)), 0.0), 3.0));
    diffuseColor.rgb *= 1.0 - f;
    vec3 r = reflect(v, bN3);
    totalEmissiveRadiance += min(textureCube(uEnvMap, vec3(r.x, abs(r.y), r.z)).rgb, vec3(2.5)) * f * 0.8;
  }`,
  }, lightOf(detail));
}

/** Rails, aerials and washing lines: sheets with holes. A batch of its own, so that nothing else pays for the \`discard\`. */
export function barsMaterial(ctx) {
  return material(ctx, { roughness: 0.6 }, {
    key: 'buildings.bars',
    ...SOLID_VERTEX,
    fragmentHead: `varying vec2 vB; varying vec3 vWallN; flat varying vec4 vLook; flat varying vec3 vTint;\n${HASH}`,
    fragmentColor: `
  vec2 bPx = max(fwidth(vB), vec2(0.002));
  float px = max(bPx.x, bPx.y);
  float top = vLook.z * 0.01;
  vec3 c = vTint;
  if (vLook.x == ${SOLID.BARS}.0) {
    // Railing between a hand rail and a bottom rail; u along, v up. Uprights every 11 cm, fewer and
    // wider with distance so that each stays about a pixel wide; then the rails alone.
    float pitch = 0.11 * exp2(max(0.0, ceil(log2(3.0 * bPx.x / 0.11))));
    if (px > 0.22) discard;                            // thinner than a pixel can show: only the slab is left
    float off = (fract(vB.x / pitch) - 0.5) * pitch;
    bool bar = pitch < 0.5 && abs(off) < max(0.009, 0.5 * bPx.x);
    bool rail = abs(vB.y - top + 0.025) < max(0.025, 0.5 * bPx.y) || (px < 0.08 && abs(vB.y - 0.08) < max(0.015, 0.5 * bPx.y));
    // Every fourth upright of an old rail carries a ring.
    vec2 ring = vec2((fract(vB.x / 0.44) - 0.5) * 0.44, vB.y - top + 0.17);
    bool curl = vLook.w > 0.5 && px < 0.02 && abs(length(ring) - 0.055) < max(0.008, 0.5 * px);
    if (!bar && !rail && !curl) discard;
    c *= 0.8 + 0.4 * smoothstep(-0.009, 0.009, off);
  } else if (vLook.x == ${SOLID.AERIAL}.0) {           // mast in the middle, boom, elements: 1.4 m by 1.9 m
    if (px > 0.10) discard;
    vec2 p = vec2(vB.x - 0.7, vB.y);
    float t = max(0.012, 0.5 * px);
    bool mast = abs(p.x) < max(0.018, 0.5 * bPx.x);
    bool boom = abs(p.y - 1.78) < t && abs(p.x) < 0.62;
    bool rods = abs(p.y - 1.78) < 0.20 - 0.10 * (p.x + 0.6) && abs(fract((p.x + 0.6) / 0.15) - 0.5) * 0.15 < max(0.006, 0.5 * bPx.x) && abs(p.x) < 0.62;
    if (!mast && !boom && !rods) discard;
  } else {                                             // clothes on a line; z: seed
    if (px > 0.16) discard;
    float k = floor(vB.x / 0.42);
    float h = bHash(vec2(k, vLook.z));
    vec2 p = vec2(vB.x - (k + 0.5) * 0.42, vB.y);
    float len = 0.35 + 0.45 * h;
    bool line = abs(p.y - 0.96) < max(0.006, 0.5 * bPx.y);
    bool cloth = h > 0.18 && abs(p.x) < 0.17 - 0.03 * sin(p.y * 7.0 + h * 9.0) && p.y > 0.95 - len && p.y < 0.96 && !(h > 0.72 && abs(p.x) < 0.015 && p.y < 0.7);
    if (!line && !cloth) discard;
    c = cloth ? mix(vec3(0.72, 0.70, 0.66), fract(h * 7.3) < 0.4 ? vec3(0.12, 0.20, 0.36) : fract(h * 7.3) < 0.6 ? vec3(0.45, 0.10, 0.09) : vec3(0.66, 0.60, 0.45), step(0.35, fract(h * 13.0))) * (0.85 + 0.15 * sin(p.x * 40.0)) : vec3(0.25);
  }
  diffuseColor.rgb = c;
  #ifdef MATTE
    diffuseColor.rgb = bMatte(c, 1.0);
  #endif`,
  }, { matte: true, hard: true });
}

/**
 * What stands around the openings near the camera (kit.js): stone surrounds with sills, shutters, roller boxes. Instances with a
 * turn and a place in `instanceMatrix`; the unit mesh is stretched here so that a frame keeps its width whatever the window's.
 */
export function kitMaterial(ctx, tex) {
  return material(ctx, { roughness: 0.75 }, {
    key: 'buildings.kit',
    uniforms: { ...tex.lib.uniforms },
    vertexHead: `
attribute vec3 aCorner; attribute vec4 iSize; attribute vec4 iTint; attribute vec4 iLook;
varying vec3 vKit; varying vec3 vKitN; flat varying vec4 vKitTint; flat varying vec4 vKitLook;`,
    vertexTransform: `
  // aCorner: which corner of the opening a vertex hangs on (−1 or 1, twice); third: 0 at the opening, 1 at the outer edge of
  // its frame, 2 at the ends of the sill;
  // position: metres on top of that. iSize: half width, half height, frame, sill (1) or none (0).
  float reachX = aCorner.z > 0.5 ? 1.0 : 0.0, reachY = aCorner.z > 0.5 && aCorner.z < 1.5 ? 1.0 : 0.0;
  transformed.x += aCorner.x * (iSize.x + reachX * iSize.z);
  transformed.y += aCorner.y * (iSize.y + reachY * iSize.z);
  if (iLook.x > 0.5 && iLook.x < 1.5) {                 // a leaf hinged at its outer edge, position.x 0 … 1 from the hinge
    float s = aCorner.x;
    float w = iSize.z;
    float along = position.x * w;
    float turn = iLook.y;
    transformed.x = s * (iSize.x + iSize.w + along * cos(turn));
    transformed.z = 0.015 + position.z + along * sin(turn);
    if (iLook.z > 0.5) { transformed.x = s * iSize.x * position.x; transformed.z = position.z; }      // closed over the window
  }
  if (aCorner.z > 1.5 && iSize.w < 0.5) transformed = vec3(0.0);             // no sill here
  vKit = vec3(transformed.xy, position.z); vKitN = normal; vKitTint = vec4(pow(iTint.rgb, vec3(2.2)), iTint.a); vKitLook = iLook;`,
    fragmentHead: `
varying vec3 vKit; varying vec3 vKitN; flat varying vec4 vKitTint; flat varying vec4 vKitLook;
${tex.lib.glsl}${HASH}`,
    fragmentColor: `
  vec3 c = vKitTint.rgb;
  vec2 bUv = abs(vKitN.z) > 0.5 ? vKit.xy : abs(vKitN.x) > 0.5 ? vKit.zy : vKit.xz;
  vec2 bTilt = vec2(0.0);
  float bPx = max(fwidth(vKit.y), 0.002);
  vec2 bKx = dFdx(bUv), bKy = dFdy(bUv);
  bLean(bKx, bKy, 4.0);
  if (vKitLook.x < 0.5) {
    float grain = smoothstep(0.024, 0.016, bPx);        // stone is read within 15 m or so
    c *= ${(1 + 0.7 * (MEANS.concrete[0] - 0.5)).toFixed(3)};
    if (grain > 0.0) {
      vec4 m = matTexGrad(MAT_CONCRETE, bUv / 1.3 + vKitLook.y, bKx / 1.3, bKy / 1.3);
      c *= 1.0 + 0.7 * (m.r - ${MEANS.concrete[0]}) * grain;
      bTilt = -matSlope(m) * 0.5 * smoothstep(0.02, 0.006, bPx);
    }
  } else if (vKitLook.x < 1.5) {
    float slat = fract(vKit.y / 0.062);
    float near = smoothstep(0.04, 0.012, bPx) * step(0.5, abs(vKitN.z));
    c *= mix(0.86, 0.62 + 0.46 * slat, near);
    bTilt.y = 0.55 * near;
  }
  diffuseColor.rgb = c;
  #ifdef MATTE
    diffuseColor.rgb = bMatte(c, 1.0);
  #endif`,
    fragmentEmissive: `
  if (dot(bTilt, bTilt) > 1e-6) {
    vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    normal = normalize(normal + cross(up, normal) * bTilt.x + up * bTilt.y);
  }`,
  }, { matte: true });
}

/** Far prisms: hidden per tile through channel G of the tile mask; rows of windows by day, a sparkle at night. */
export function farMaterial(ctx) {
  const { gfx } = ctx;
  return material(ctx, { vertexColors: true, roughness: 0.92 }, {
    key: 'buildings.far',
    uniforms: { uTileMask: gfx.uniforms.uTileMask, uNight: gfx.uniforms.uNight },
    vertexHead: 'uniform sampler2D uTileMask; attribute vec2 aTile; varying vec3 vFarN; varying float vRise;',
    vertexTransform: `
  vFarN = normal;
  #ifdef USE_COLOR_ALPHA
    vRise = color.a * 63.75;
  #else                                                // a batch that has no colours yet
    vRise = 0.0;
  #endif
  if (texelFetch(uTileMask, ivec2(aTile + 0.5), 0).g > 0.5) transformed = vec3(0.0);`,
    fragmentHead: `varying vec3 vFarN; varying float vRise; uniform float uNight;\n${HASH}`,
    fragmentColor: `
  diffuseColor.a = 1.0;
  float bWin = 0.0;                                    // share of the pixel that is window
  vec2 bCellId = vec2(0.0);
  float bBlur = 1.0;
  if (abs(vFarN.y) < 0.5) {
    vec2 cell = vec2(dot(vGfxWorldPos.xz, vec2(vFarN.z, -vFarN.x)) / 3.1, (vRise - 0.2) / 2.95);
    vec2 w = fwidth(cell);
    bCellId = floor(cell) + floor(vFarN.xz * 7.0) * 13.0;
    bBlur = smoothstep(0.45, 1.3, max(w.x, w.y));
    bWin = mix(bRect(fract(cell) - vec2(0.5, 0.55), vec2(0.21, 0.24), w), 0.20, bBlur) * step(0.0, vRise);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.13, 0.14, 0.16), bWin * 0.9) * (0.74 + 0.26 * smoothstep(0.0, 3.0, vRise));
  } else {                                             // a roof: patches of older and newer tiles, courses while they can be seen
    vec2 id = floor(vGfxWorldPos.xz / 3.7);
    diffuseColor.rgb *= 0.86 + 0.24 * bHash(id);
  }
  #ifdef MATTE
    diffuseColor.rgb = bMatte(diffuseColor.rgb, 1.0 - bWin);
  #endif`,
    fragmentEmissive: `
  if (uNight > 0.01 && bWin > 0.0) {
    float lit = step(bHash(bCellId), 0.34 * uNight);
    vec3 lamp = mix(vec3(1.0, 0.60, 0.28), vec3(1.0, 0.86, 0.64), bHash(bCellId.yx));
    totalEmissiveRadiance += lamp * mix(lit * bWin * 0.75, 0.034 * uNight, bBlur);
  }`,
  }, { matte: true });
}
