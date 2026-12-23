/**
 * The one material of all vehicles. What a surface is made of is a vertex attribute, what a
 * vehicle looks like (paint, lamps, dirt, damage, wheel pose, plate) comes in instance
 * attributes, so any number of vehicles of one type and level is one draw call, and a second one for
 * see-through glass.
 *
 * It is blended: lettering and glass come last in every mesh, all other fragments have alpha 1. Works on
 * Lambert (Low) and Standard. The variant for see-through glass writes no depth.
 */
import { DoubleSide } from 'three';
import { ATLAS } from './atlas.js';
import { RAKE } from './machines.js';

/** Floats per vehicle in the instance buffer, and the offset of each attribute. */
export const STRIDE = 24;
export const SLOT = {
  iPaint: 0,    // linear colour, dirt
  iLampA: 4,    // head, tail, brake, reverse
  iLampB: 8,    // indicators (packPair), seats taken (bit mask), siren, damage
  iPose: 12,    // steer of the front wheels (packSteer), spin of wheels 1…3
  iTravel: 16,  // suspension of wheels 1…4
  iMisc: 20,    // plate, seed, contact shadow, spin of wheel 4
};

const STEER_UNIT = 1 / 1700;                                  // radians; 0.2 mm at the tread of a car
const steps = (a) => Math.round(Math.min(Math.max(a / STEER_UNIT, -2047), 2047)) || 0;
/** Steering angles of the left and the right front wheel (within ±1.2 rad) in one float; 0 is straight ahead. */
export const packSteer = (left, right) => steps(left) * 4096 + steps(right);
/** Two values 0..1 in one float, in steps of 1/255. */
export const packPair = (a, b) => Math.round(a * 255) + 256 * Math.round(b * 255);

const vertexHead = /* glsl */`
attribute vec4 aMat;
attribute vec4 aCol;
attribute vec3 aExtra;
attribute vec4 iPaint;
attribute vec4 iLampA;
attribute vec4 iLampB;
attribute vec4 iPose;
attribute vec4 iTravel;
attribute vec4 iMisc;
varying vec3 vVehLocal;
varying vec3 vVehUv;
varying vec3 vVehCol;
flat varying vec4 vVehMat;
flat varying vec4 vVehPaint;
flat varying vec4 vVehInfo;

vec3 vehTurnX(vec3 p, float a) {
  float c = cos(a); float s = sin(a);
  return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
}
float vehSteer() {
  float left = floor(iPose.x / 4096.0 + 0.5);
  return (aMat.z > 1.5 && aMat.z < 2.5 ? iPose.x - left * 4096.0 : left) * ${STEER_UNIT.toFixed(9)};
}
// Index of the wheel a moving part belongs to: wheels 1…4, a fork (7) and its wheel (8) are the first.
int vehWheel() { return aMat.z > 6.5 ? 0 : int(aMat.z + 0.5) - 1; }
// Rotation of a moving part: wheels roll and steer, a fork steers about its raked axis.
vec3 vehTurn(vec3 p) {
  float m = aMat.z;
  if (m < 0.5) return p;
  bool front = aExtra.z < 0.0;
  bool fork = m > 6.5;
  if (!fork || m > 7.5) { int i = vehWheel(); p = vehTurnX(p, i < 3 ? -iPose[i + 1] : -iMisc.w); }
  if (front) {
    float a = -vehSteer();
    float c = cos(a); float s = sin(a);
    vec3 axis = fork ? vec3(0.0, ${Math.cos(RAKE).toFixed(5)}, ${Math.sin(RAKE).toFixed(5)}) : vec3(0.0, 1.0, 0.0);
    p = p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
  }
  return p;
}
vec3 vehPlace(vec3 p) {
  float m = aMat.z;
  if (aMat.w > 0.5 && mod(floor(iLampB.y / exp2(aMat.w - 1.0)), 2.0) < 0.5) return vec3(0.0, 0.5, 0.0);
  if (m < 0.5) return p;
  p = aExtra + vehTurn(p - aExtra);
  if (m < 6.5 || m > 7.5) p.y += iTravel[vehWheel()];
  return p;
}
`;

const vertexTransform = /* glsl */`
  vVehLocal = position;
  vVehUv = aMat.z > 0.5 ? vec3(0.5, 0.5, 1.0) : aExtra;
  vVehCol = pow(aCol.rgb, vec3(2.2));
  if (aMat.x > 11.5 && aMat.x < 12.5 && aCol.a < 0.6) {       // everyone wears something else
    float dye = fract(iMisc.y * 7.13 + aMat.w * 0.37);
    vVehCol = (0.03 + 0.3 * fract(dye * 5.7)) * (0.75 + 0.45 * cos(6.283 * (dye + vec3(0.0, 0.33, 0.67))));
  }
  {
    float lampLevel = 0.0;
    int lamp = int(aMat.y + 0.5);
    if (aMat.x > 14.5) lampLevel = iLampA.y;
    else if (lamp == 1 || lamp == 10) lampLevel = iLampA.x;
    else if (lamp == 2) lampLevel = max(iLampA.y * 0.3, iLampA.z);
    else if (lamp == 3) lampLevel = iLampA.z;
    else if (lamp == 4) lampLevel = iLampA.w;
    else if (lamp == 5) lampLevel = mod(iLampB.x, 256.0) / 255.0;
    else if (lamp == 6) lampLevel = floor(iLampB.x / 256.0) / 255.0;
    else if (lamp == 7 || lamp == 8) lampLevel = iLampB.z;
    vVehMat = vec4(aMat.x, aMat.y, aCol.a, lampLevel);
  }
  vVehPaint = iPaint;
  vVehInfo = vec4(iMisc.xyz, iLampB.w);
  transformed = vehPlace(transformed);
`;

const { width: AW, height: AH, cell, perRow, wordTop, word } = ATLAS;
const f = (v) => v.toFixed(6);

const fragmentHead = /* glsl */`
uniform sampler2D uVehAtlas;
uniform samplerCube uEnvMap;
uniform float uTime;
uniform float uNight;
varying vec3 vVehLocal;
varying vec3 vVehUv;
varying vec3 vVehCol;
flat varying vec4 vVehMat;
flat varying vec4 vVehPaint;
flat varying vec4 vVehInfo;
vec3 vehGlow = vec3(0.0);

float vehHash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vehNoise(vec3 x) {
  vec3 i = floor(x); vec3 w = fract(x); w = w * w * (3.0 - 2.0 * w);
  return mix(mix(mix(vehHash(i), vehHash(i + vec3(1, 0, 0)), w.x), mix(vehHash(i + vec3(0, 1, 0)), vehHash(i + vec3(1, 1, 0)), w.x), w.y),
             mix(mix(vehHash(i + vec3(0, 0, 1)), vehHash(i + vec3(1, 0, 1)), w.x), mix(vehHash(i + vec3(0, 1, 1)), vehHash(i + vec3(1, 1, 1)), w.x), w.y), w.z);
}
// One character of a plate; 'at' is the place in the cell, 0..1, y up.
float vehGlyph(float index, vec2 at, vec2 dx, vec2 dy) {
  if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) return 0.0;
  vec2 cell = vec2(mod(index, ${f(perRow)}), floor(index / ${f(perRow)}));
  vec2 k = vec2(${f(cell[0] / AW)}, ${f(cell[1] / AH)});
  vec2 uv = vec2((cell.x + at.x) * k.x, 1.0 - (cell.y + 1.0 - at.y) * k.y);
  return textureGrad(uVehAtlas, uv, dx * k, dy * k).r;
}
float vehPlate(vec2 uv, float aspect, float code) {
  bool rows = aspect < 2.2;                                // two lines on a two-wheeler
  vec2 grid = rows ? vec2(uv.y > 0.5 ? 2.0 : 4.0, 2.0) : vec2(7.0, 1.0);
  vec2 lo = rows ? vec2(uv.y > 0.5 ? 0.26 : 0.06, 0.07) : vec2(0.09, 0.14);
  vec2 hi = rows ? vec2(uv.y > 0.5 ? 0.74 : 0.94, 0.93) : vec2(0.955, 0.86);
  vec2 p = (uv - lo) / (hi - lo) * grid;
  if (p.x < 0.0 || p.x >= grid.x || p.y < 0.0 || p.y >= grid.y) return 0.0;
  vec2 dx = dFdx(uv) / (hi - lo) * grid; vec2 dy = dFdy(uv) / (hi - lo) * grid;
  float i = floor(p.x);
  if (rows) i = p.y >= 1.0 ? i : i + 3.0;
  float letters = floor(code / 10000.0); float digits = code - letters * 10000.0;
  float g;
  if (i < 0.5) g = floor(letters / 26.0);
  else if (i < 1.5) g = mod(letters, 26.0);
  else if (i < 2.5) g = 36.0;
  else g = 26.0 + mod(floor(digits / pow(10.0, 6.0 - i) + 0.001), 10.0);
  return vehGlyph(g, fract(p), dx, dy);
}
float vehWord(vec2 uv, float index) {
  vec2 k = vec2(${f(word[0] / AW)}, ${f(word[1] / AH)});
  vec2 at = vec2(mod(index, 2.0) + clamp(uv.x, 0.0, 1.0), floor(index / 2.0) + 1.0 - clamp(uv.y, 0.0, 1.0));
  return texture2D(uVehAtlas, vec2(at.x * k.x, 1.0 - ${f(wordTop / AH)} - at.y * k.y)).r;
}
// Straight scratches: one per cell of a row at most, with a hashed place, length and depth.
float vehScratch(vec2 p, float rows, float amount, float px) {
  float row = floor(p.y * rows);
  float x = p.x * 2.2 + vehHash(vec3(row, 3.1, 7.7)) * 9.0;
  float cell = floor(x);
  float h = vehHash(vec3(row, cell, 1.3));
  if (h > amount * 0.75) return 0.0;
  float centre = 0.2 + 0.6 * vehHash(vec3(row, cell, 5.9)) + (vehHash(vec3(cell, row, 2.7)) - 0.5) * 0.5 * (fract(x) - 0.5);
  float d = abs(fract(p.y * rows) - centre) / rows;
  float ends = smoothstep(0.0, 0.2, fract(x)) * smoothstep(1.0, 0.5 + 0.4 * h, fract(x));
  return clamp((0.0022 * ends + px * 0.5 - d) / max(px, 1e-4), 0.0, 1.0) * min(1.0, 0.0045 / px) * ends;
}
// Distance to the nearest edge of a jittered cell pattern: cracks in glass.
float vehCrack(vec2 p) {
  vec2 c = floor(p); vec2 q = fract(p); float a = 8.0; float b = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = vec2(vehHash(vec3(c + g, 1.7)), vehHash(vec3(c + g, 5.3)));
    float d = length(g + o - q);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return b - a;
}
`;

//                      paint fixed trim  glass chrom rubbr rim   inter lens  text  grill under cloth blob  seam  plate
const ROUGH = 'float[16](0.17, 0.2,  0.6,  0.05, 0.08, 0.88, 0.32, 0.86, 0.1,  0.35, 0.5,  0.95, 0.9,  1.0,  0.9,  0.35)';
const METAL = 'float[16](0.12, 0.0,  0.0,  0.0,  1.0,  0.0,  0.75, 0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0)';

const fragmentColor = /* glsl */`
  int vehM = int(vVehMat.x + 0.5);
  int vehLamp = int(vVehMat.y + 0.5);
  float vehRough = ${ROUGH}[vehM];
  float vehMetal = ${METAL}[vehM];
  vec3 vehC = vVehCol;
  float vehA = 1.0;
  float vehDamage = vVehInfo.w;
  float vehOn = vVehMat.w;
  vec3 vehN = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  float vehF = pow(1.0 - clamp(dot(vehN, normalize(vViewPosition)), 0.0, 1.0), 5.0);
  float vehPx = length(fwidth(vVehLocal));                  // metres per pixel
  if (!gl_FrontFacing && vehM != 5 && vehM != 6 && vehM != 12) {
    if (vehM == 3 || vehM == 9 || vehM == 13) discard;
    vehC = vec3(0.022); vehRough = 1.0; vehMetal = 0.0; vehOn = 0.0;
  } else {
    if (vehM == 0) vehC = vVehPaint.rgb;
    else if (vehM == 3) {                                     // glass
      vehC = vec3(0.008, 0.012, 0.013);
      float seen = smoothstep(0.3, 0.8, vVehMat.z);
      vehA = mix(1.0, mix(0.5, 0.95, vehF), seen);
      float broken = smoothstep(0.45, 0.7, vehDamage);
      if (broken > 0.0 && vehPx < 0.03) {
        vec3 q = vVehLocal * 6.5 + 1.3 * vehNoise(vVehLocal * 5.0) + vVehInfo.y * 31.0;
        float line = 1.0 - smoothstep(0.0, 0.014 + vehPx * 6.5, vehCrack(abs(normalize(cross(dFdx(vVehLocal), dFdy(vVehLocal))).x) > 0.6 ? q.zy : q.xy));
        line *= broken * step(0.42, vehNoise(vVehLocal * 1.6 + vVehInfo.y * 17.0) + broken * 0.25);
        vehC = mix(vehC, vec3(0.55, 0.6, 0.6), line * 0.8); vehRough = mix(vehRough, 0.6, line); vehA = max(vehA, line * 0.7);
      }
    } else if (vehM == 8) {                                   // lamps
      vec2 uv = vVehUv.xy;
      if (vehLamp == 1) {
        float cells = clamp(floor(vVehUv.z / 1.25 + 0.4), 1.0, 3.0);
        vec2 q = vec2(fract(uv.x * cells) - 0.5, uv.y - 0.5) * vec2(vVehUv.z / cells, 1.0) * 2.0;
        float r = length(q);
        float bowl = smoothstep(0.86, 0.8, r);
        float bulb = smoothstep(0.36, 0.3, r);
        vehC = mix(vec3(0.05), vehC * (0.35 + 0.5 * abs(fract(r * 3.0) - 0.5)), bowl);
        vehC = mix(vehC, vec3(0.75), bulb);
        vehGlow = vec3(1.0, 0.93, 0.8) * vehOn * (0.6 + 9.0 * exp(-r * r * 3.2));
      } else if (vehLamp == 10) vehGlow = vec3(1.0, 0.97, 0.92) * vehOn * 5.0;
      else if (vehLamp == 9) vehGlow = vehC * (0.12 + 1.1 * uNight);
      else {
        float band = smoothstep(0.32, 0.5, abs(fract(uv.y * 3.0) - 0.5));
        vec3 lit = vehLamp == 4 ? vec3(1.0, 0.95, 0.9) * 3.5
          : vehLamp == 5 || vehLamp == 6 ? vec3(1.0, 0.3, 0.01) * 3.2
          : vehLamp == 7 || vehLamp == 8 ? vec3(0.02, 0.13, 1.0) * 7.0 : vec3(1.0, 0.02, 0.012) * 3.4;
        if (vehLamp == 7 || vehLamp == 8) {                   // double flash, the two sides in turn
          float t = fract(uTime * 1.35 + (vehLamp == 8 ? 0.5 : 0.0) + vVehInfo.y);
          vehOn *= step(t, 0.36) * step(0.35, fract(t * 7.0));
        }
        vehC *= 0.45 + 0.55 * band;
        vehGlow = lit * vehOn * (0.5 + 0.9 * (1.0 - band));
      }
    } else if (vehM == 9) {                                   // lettering
      float ink = vehWord(vVehUv.xy, floor(vVehMat.z * 255.0 + 0.5));
      if (ink < 0.03) discard;
      vehA = ink;
      if (vehLamp == 9) vehGlow = vehC * (0.7 + 1.6 * uNight);
    } else if (vehM == 10) {                                  // openings: slats, bars or a mesh
      vec2 q = vVehLocal.xy;
      float style = vVehMat.z; float bars; float width;
      if (style < 0.25) { bars = abs(fract(q.y / 0.024) - 0.5) * 0.024; width = 0.004; }
      else if (style < 0.75) { bars = abs(fract(q.y / 0.06) - 0.5) * 0.06; width = 0.013; }
      else {
        vec2 h = vec2(q.x + q.y * 0.6, q.x - q.y * 0.6) / 0.036;
        bars = min(abs(fract(h.x) - 0.5), abs(fract(h.y) - 0.5)) * 0.036; width = 0.0035;
      }
      float on = mix(1.0 - smoothstep(width - vehPx * 0.7, width + vehPx * 0.7, bars), 0.3, smoothstep(0.006, 0.02, vehPx));
      vehC = mix(vec3(0.004), vec3(0.055), on);
    } else if (vehM == 14) {                                  // panel gap: a line with soft edges inside its band
      float width = vVehMat.z * 0.0255;
      float side = abs(vVehUv.y - 0.5) * vVehUv.z;
      vehA = clamp((width * 0.5 - side) / max(vehPx, 1e-5) + 0.5, 0.0, 1.0) * min(1.0, width / vehPx * 1.6);
      if (vehA < 0.02) discard;
    } else if (vehM == 13) {                                  // contact shadow on the ground
      vec2 q = abs(vVehUv.xy * 2.0 - 1.0);
      vehA = (1.0 - smoothstep(0.3, 1.0, q.x)) * (1.0 - smoothstep(0.62, 1.0, q.y)) * vVehInfo.z;
      if (vehA < 0.01) discard;
      vehC = vec3(0.0);
    } else if (vehM == 15) {                                  // number plate
      vec2 uv = vVehUv.xy;
      vec2 e = min(uv, 1.0 - uv) * vec2(max(vVehUv.z, 1.0), 1.0);
      vehC = mix(vehC, vec3(0.02, 0.1, 0.42), vVehUv.z > 2.2 ? step(uv.x, 0.055) : 0.0);
      vehC = mix(vehC, vec3(0.02), max(vehPlate(uv, vVehUv.z, vVehInfo.x), 1.0 - smoothstep(0.03, 0.05, min(e.x, e.y))));
      vehGlow = vehC * 0.3 * vehOn;
    }

    bool skin = vehM == 0 || vehM == 1;
    if (vehDamage > 0.02 && skin) {                           // scratches down to the primer, dulled paint
      vec3 q = vVehLocal + vVehInfo.y * 13.0;
      float patchy = vehNoise(q * 2.3);
      float where = smoothstep(0.95 - 0.55 * vehDamage, 1.15 - 0.55 * vehDamage, patchy + 0.25 * vehNoise(q * 9.0));
      float along = q.z + q.x;
      float s = max(vehScratch(vec2(along, q.y + q.z * 0.35), 24.0, vehDamage, vehPx), vehScratch(vec2(along * 1.4 + 7.0, q.y * 1.1 - along * 0.22), 15.0, vehDamage, vehPx));
      s = max(s, 0.4 * smoothstep(0.6, 0.85, vehNoise(q * vec3(9.0, 16.0, 6.0)))) * where;
      vehC = mix(vehC, vec3(0.24, 0.235, 0.23), s * 0.85);
      vehC *= 1.0 - 0.45 * smoothstep(0.7, 1.0, vehDamage) * patchy;
      vehRough = mix(vehRough, 0.62, max(vehDamage * 0.55, s));
    }
    if (vVehPaint.a > 0.0 && vehM != 8 && vehM != 9 && vehM != 10 && vehM < 12 && vehM != 7) {
      float low = 1.0 - smoothstep(0.15, 0.95, vVehLocal.y);
      float dust = vVehPaint.a * (low * 0.6 + 0.12) * (0.55 + 0.75 * vehNoise(vVehLocal * vec3(4.0, 5.0, 3.0) + vVehInfo.y * 9.0));
      dust = clamp(dust, 0.0, 0.85) * (vehM == 3 ? 0.35 : 1.0);
      vehC = mix(vehC, vec3(0.27, 0.24, 0.2), dust);
      vehRough = mix(vehRough, 0.9, dust); vehMetal *= 1.0 - dust;
    }
    // Less sky reaches the parts close to the ground.
    if (vehM != 13 && vehM != 8) vehC *= mix(0.55, 1.0, smoothstep(0.02, 0.5, vVehLocal.y));
  }
  diffuseColor = vec4(vehC, vehA);
  #ifdef STANDARD
    roughnessFactor = vehRough;
    metalnessFactor = vehMetal;
  #else
  {                                                           // Lambert: add the sky's reflection by hand
    float gloss = 1.0 - smoothstep(0.1, 0.7, vehRough);
    if (gloss > 0.0 && gl_FrontFacing) {
      vec3 R = reflect(normalize(vGfxWorldPos - cameraPosition), inverseTransformDirection(vehN, viewMatrix));
      vec3 sky = textureLod(uEnvMap, R, vehRough * 6.0).rgb;
      vehGlow += sky * gloss * mix(vec3(0.04 + 0.7 * vehF), vehC, vehMetal);
      diffuseColor.rgb *= 1.0 - vehMetal * 0.8;
    }
  }
  #endif
`;

/**
 * Make the vehicle material for the current tier.
 * @param {object} ctx @param {import('three').Texture} atlas
 * @param {boolean} [glass] the variant for see-through glass: tested against depth, writes none
 * @returns {import('three').Material}
 */
export function createMaterial(ctx, atlas, glass = false) {
  const { gfx } = ctx;
  const u = gfx.uniforms;
  const material = gfx.litMaterial({ color: 0xffffff, roughness: 1, metalness: 1, transparent: true, depthWrite: !glass, side: DoubleSide });
  material.name = glass ? 'vehicles.glass' : 'vehicles';
  material.forceSinglePass = true;                            // both sides in one draw call
  gfx.extendMaterial(material, {
    key: 'vehicles.body',
    uniforms: { uVehAtlas: { value: atlas }, uEnvMap: u.uEnvMap, uTime: u.uTime, uNight: u.uNight },
    vertexHead, vertexTransform, fragmentHead, fragmentColor,
    fragmentEmissive: 'totalEmissiveRadiance += vehGlow;',
    replace: [['#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = vehTurn(objectNormal);']],
  });
  return gfx.registerMaterial(material);
}
