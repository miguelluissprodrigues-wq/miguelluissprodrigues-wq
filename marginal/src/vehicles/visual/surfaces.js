/**
 * What the surfaces of a vehicle look like: the GLSL of the vehicle material (`material.js`). One program for paint, glass,
 * lamps, tyres and everything else; what a fragment belongs to comes in `vVehMat.x` (`MAT` in `mesh.js`).
 *
 * The colour stage (`FRAGMENT_COLOR`) decides colour, roughness and metal of a fragment and leaves what the light stage
 * needs in globals: `vehCoat` (clear lacquer over the surface), `vehBump` (a tilt of the layer below it, in view space),
 * `vehDrop` (a tilt of the lacquer: rain) and `vehMirror` (reflects the street sharply). On Low the light stage is
 * `FRAGMENT_LOW`, a few lines that add the reflection by hand.
 */
import { ATLAS } from './atlas.js';

const { width: AW, height: AH, cell, perRow, wordTop, word, crest } = ATLAS;
const f = (v) => v.toFixed(6);

export const FRAGMENT_HEAD = /* glsl */`
uniform sampler2D uVehAtlas;
uniform samplerCube uEnvMap;
#ifdef VEH_CUBE
  uniform samplerCube uVehCube;                               // the street round the followed car
  uniform float uVehCubeOn;
  uniform vec3 uVehCubeAt[6];                                  // where each face was drawn: they are a few frames apart
  uniform float uVehCubeFar[6];                                // and how far the houses are on that side
#endif
uniform float uVehRich;                                       // 1 on high and ultra: rough metal mirrors a blurred sky of its own
uniform float uVehNear;                                       // metres at which near models end
uniform float uTime;
uniform float uNight;
uniform float uWetness;
uniform float uRain;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
varying vec3 vVehLocal;
varying vec3 vVehUv;
varying vec3 vVehCol;
varying vec4 vVehSky;                                         // light of the sky on this side, from the vertices; its strength straight up
flat varying vec4 vVehMat;
flat varying vec4 vVehPaint;
flat varying vec4 vVehInfo;
vec3 vehGlow = vec3(0.0);
float vehCoat = 0.0;
float vehCoatRough = 0.05;
float vehMirror = 0.0;
vec3 vehBump = vec3(0.0);
vec3 vehDrop = vec3(0.0);
bool vehRim = false;                                          // the thin folded edge of a panel or a strip

float vehHash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec2 vehHash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
// A soft pattern between 0 and 1 without hashing: dirt, which every pixel of a vehicle pays for.
float vehSoft(vec3 x) { return 0.5 + 0.28 * sin(x.x + 1.7 * sin(x.y * 0.83 + x.z)) + 0.22 * sin(x.y * 1.9 + 1.3 * sin(x.z * 1.31 - x.x)); }
float vehNoise(vec3 x) {
  vec3 i = floor(x); vec3 w = fract(x); w = w * w * (3.0 - 2.0 * w);
  return mix(mix(mix(vehHash(i), vehHash(i + vec3(1, 0, 0)), w.x), mix(vehHash(i + vec3(0, 1, 0)), vehHash(i + vec3(1, 1, 0)), w.x), w.y),
             mix(mix(vehHash(i + vec3(0, 0, 1)), vehHash(i + vec3(1, 0, 1)), w.x), mix(vehHash(i + vec3(0, 1, 1)), vehHash(i + vec3(1, 1, 1)), w.x), w.y), w.z);
}
#ifdef VEH_CUBE
  int vehFace(vec3 d) {
    vec3 a = abs(d);
    return a.x >= a.y && a.x >= a.z ? (d.x > 0.0 ? 0 : 1) : a.y >= a.z ? (d.y > 0.0 ? 2 : 3) : (d.z > 0.0 ? 4 : 5);
  }
#endif
/** A surface too rough to mirror shapes: the blurred sky, and the ground below the horizon. One read. */
vec3 vehHaze(vec3 R, float rough) {
  float soft = 0.1 + rough * 0.7;
  float reach = max(vVehLocal.y, 0.0) / max(-R.y, 1e-3);
  vec3 road = (vVehSky.rgb * 0.25 + uSunColor * uSunIntensity * max(uSunDir.y, 0.0) * 0.055) * mix(0.25, 1.0, smoothstep(0.15, 2.4, reach));
  vec3 sky = textureLod(uEnvMap, vec3(R.x, max(R.y, 0.12), R.z), rough * 8.0).rgb;
  return mix(road, sky, smoothstep(-soft, soft, R.y));
}
/**
 * What a smooth surface mirrors in the direction R (world): the sky, and in front of it a street that nobody drew: a skyline of
 * houses and trees on a cylinder of 17 m round the fragment, which slides past as the car drives, and the ground, darker close
 * to the car. The captured sky alone has a bare horizon, and paint that mirrors nothing but a gradient looks like plastic.
 * One read; for the followed car one of its cube instead, and both while the cube fades in.
 */
vec3 vehStreet(vec3 R, float rough) {
  float reach = max(vVehLocal.y, 0.0) / max(-R.y / max(length(R.xz), 1e-3), 1e-3);   // how far away the mirrored ray meets the road
  #ifdef VEH_CUBE
    vec3 seen = vec3(0.0);
    if (uVehCubeOn > 0.0) {
      // The ray starts beside the middle of the cube: follow it to the road, or to the houses on that side. Each face knows where it
      // was drawn, so that none lags behind the others.
      int side = vehFace(R);
      vec3 o = vGfxWorldPos - uVehCubeAt[side]; float far = uVehCubeFar[side];
      float along = R.y < -0.02 ? min((o.y + 0.95) / -R.y, far) : far;
      vec3 to = vGfxWorldPos + R * along;
      seen = min(textureLod(uVehCube, to - uVehCubeAt[vehFace(to - vGfxWorldPos + o)], max(rough - 0.045, 0.0) * 8.0).rgb, vec3(6.0));
      seen *= mix(1.0, mix(0.2, 1.0, smoothstep(0.1, 1.8, reach)), smoothstep(0.02, -0.05, R.y));   // the car's own shadow lies there
      if (uVehCubeOn > 0.99) return seen;
    }
  #endif
  vec3 sky = textureLod(uEnvMap, R, rough * 6.0).rgb;
  float flat_ = max(length(R.xz), 1e-3);
  vec2 d = R.xz / flat_;
  float e = R.y / flat_;                                      // tangent of the elevation
  float soft = 0.03 + rough * 0.7;
  vec3 wide = vVehSky.rgb;
  if (e < 1.0) {
    vec2 q = (vGfxWorldPos.xz + d * 17.0) * 0.13;
    vec2 i = floor(q); vec2 w = smoothstep(0.12, 0.88, fract(q));
    vec2 a = mix(mix(vehHash2(i), vehHash2(i + vec2(1, 0)), w.x), mix(vehHash2(i + vec2(0, 1)), vehHash2(i + vec2(1, 1)), w.x), w.y);
    float top = 0.1 + 0.36 * a.x * a.x;                       // no block stands far above the next: on a flat panel that is a patch
    float sunny = max(-dot(d, uSunDir.xz), 0.0) * uSunIntensity * 0.055 * step(0.0, uSunDir.y);
    vec3 wall = (wide + uSunColor * sunny) * mix(vec3(0.16, 0.2, 0.13), vec3(0.5, 0.45, 0.39), a.y);
    if (uNight > 0.0) {
      float lamps = smoothstep(0.86, 0.97, vehHash2(floor(vec2(dot(q, vec2(1.7, 1.3)), 3.0 + e * 9.0)) + i).x) * uNight * (1.0 - rough);
      wall += vec3(1.0, 0.62, 0.28) * lamps * 0.35;
    }
    sky = mix(wall, sky, smoothstep(top - soft, top + soft, e));
  }
  vec3 road = (wide * 0.25 + uSunColor * uSunIntensity * max(uSunDir.y, 0.0) * 0.055) * mix(0.18, 1.0, smoothstep(0.15, 2.4, reach));
  vec3 made = mix(road, sky, smoothstep(-soft, soft, e));
  #ifdef VEH_CUBE
    return mix(made, seen, uVehCubeOn);
  #else
    return made;
  #endif
}
// Gradient over the surface, in view space, of a number that varies across it.
vec3 vehP1; vec3 vehP2; vec3 vehPn; float vehPi;
vec3 vehGrad(float s) { return (cross(vehP2, vehPn) * dFdx(s) + cross(vehPn, vehP1) * dFdy(s)) * vehPi; }
// Shift of a pattern that lies 'depth' metres under the surface, as a vector in view space.
vec3 vehUnder(float depth) {
  vec3 e = -normalize(vViewPosition);
  return e * (depth / max(abs(dot(e, normalize(vehPn))), 0.35));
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
  if (index > 3.5) return texture2D(uVehAtlas, vec2(${f(crest[0] / AW)}, ${f(1 - (crest[1] + crest[2]) / AH)}) + clamp(uv, 0.0, 1.0) * vec2(${f(crest[2] / AW)}, ${f(crest[2] / AH)})).r;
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
float vehBand(float x, float a, float b, float s) { return smoothstep(a - s, a + s, x) * (1.0 - smoothstep(b - s, b + s, x)); }
/**
 * Light signatures. q: x from the middle of the car outwards, y up, both 0..1; r: distance from the middle of a round lamp.
 */
float vehDaylight(int style, vec2 q, float r, float s) {
  if (style == 1) return max(vehBand(q.y, 0.05, 0.17, s), vehBand(q.x, 0.9, 0.97, s * 0.4) * step(q.y, 0.9));             // an L
  if (style == 2) return vehBand(q.y, 0.8, 0.93, s);                                                                      // a brow
  if (style == 3) return vehBand(r, 0.82, 0.96, s * 2.0);                                                                 // a ring
  if (style == 4) { float x = q.x + q.y * 0.18; return max(vehBand(x, 0.5, 0.58, s * 0.5), vehBand(x, 0.72, 0.8, s * 0.5)); }   // two slashes
  if (style == 5) return vehBand(q.y, 0.06, 0.26, s) * vehBand(fract(q.x * 5.0), 0.14, 0.86, s * 3.0);                    // five blocks
  if (style == 6) return 0.0;                                                                                             // sealed beam
  if (style == 7) return vehBand(q.y, 0.06, 0.2, s) * vehBand(q.x, 0.06, 0.4, s);                                         // a short bar
  return vehBand(q.y, 0.05, 0.16, s);
}
float vehTail(int style, vec2 q, float r, float s) {
  if (style == 1) return vehBand(q.y, 0.42, 0.66, s);                                                                     // a line
  if (style == 2) return max(max(vehBand(q.y, 0.08, 0.24, s), vehBand(q.y, 0.76, 0.92, s)), vehBand(q.x, 0.84, 0.95, s * 0.5) * vehBand(q.y, 0.1, 0.9, s));   // a C
  if (style == 3) return vehBand(r, 0.6, 0.86, s * 2.0);                                                                  // a ring
  if (style == 4) return max(vehBand(q.x, 0.78, 0.94, s) , vehBand(q.y, 0.84, 0.94, s * 0.6)) * vehBand(q.y, 0.05, 0.95, s);    // a hook
  if (style == 5) return max(vehBand(q.y, 0.2, 0.36, s), vehBand(q.y, 0.64, 0.8, s));                                     // two lines
  return vehBand(q.y, 0.5, 0.9, s);
}
`;

//                      paint fixed trim  glass chrom rubbr rim   inter lens  text  grill under cloth blob  seam  plate blur
const ROUGH = 'float[17](0.5,  0.5,  0.55, 0.03, 0.06, 0.88, 0.3,  0.8,  0.2,  0.35, 0.45, 0.95, 0.9,  1.0,  0.9,  0.4,  0.4)';
const METAL = 'float[17](0.0,  0.0,  0.0,  0.0,  1.0,  0.0,  0.9,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.6)';

export const FRAGMENT_COLOR = /* glsl */`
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
  float vehSoil = fract(vVehPaint.a);
  vehP1 = dFdx(-vViewPosition); vehP2 = dFdy(-vViewPosition); vehPn = cross(vehP1, vehP2); vehPi = 1.0 / max(dot(vehPn, vehPn), 1e-20);
  bool vehClear = false;
  float vehBroken = 0.0;
  if (!gl_FrontFacing && vehM != 5 && vehM != 6 && vehM != 12) {
    #ifndef VEH_SOLID
      if (vehM == 3 || vehM == 9 || vehM == 13 || vehM > 15) discard;
    #endif
    vehC = vec3(0.022); vehRough = 1.0; vehMetal = 0.0; vehOn = 0.0;
  } else {
    if (vehM == 0 || vehM == 1) {                             // paint under lacquer
      vehCoat = 1.0;
      if (vehM == 0) {
        float code = floor(vVehPaint.a);
        int finish = int(mod(code, 4.0));                     // paint.js
        int roof = int(code / 4.0);
        vehC = vVehPaint.rgb;
        if (vVehMat.z < 0.7 && roof > 0) { vehC = roof == 1 ? vec3(0.78, 0.78, 0.75) : vec3(0.012, 0.012, 0.014); finish = 0; }
        if (finish == 1) { vehMetal = 0.62; vehRough = 0.36; vehC = vehC * 1.12 + 0.004; }
        else if (finish == 2) { vehMetal = 0.3; vehRough = 0.32; vehC = mix(vehC, vehC.zxy * 0.7 + vehC * 0.5, vehF * 2.0 / (1.0 + vehF)); }
        else if (finish == 3) { vehCoat = 0.0; vehRough = 0.5; vehMetal = 0.25; }
        if (vVehMat.z > 0.7 && vVehMat.z < 0.95) {   // the edge of a panel, in its gap: as dark as the line beside it
          vehC *= 0.2; vehCoat = 0.0; vehMetal = 0.0; vehRough = 1.0; finish = 0; vehRim = true;
        }
        if ((finish == 1 || finish == 2) && vehPx < 0.009) {  // flakes, never smaller than a pixel; a few of them lie flat and flash
          vec3 cell = floor(vVehLocal * 900.0 / exp2(ceil(max(log2(vehPx * 1000.0), 0.0)))) + 7.0;
          vec3 h = vec3(vehHash(cell), vehHash(cell + 19.7), vehHash(cell + 47.3));
          float calm = 1.0 - smoothstep(0.0008, 0.007, vehPx); float flash = step(0.975, h.x);
          vehBump = (h.yzx - 0.5) * (0.075 + 0.3 * flash) * calm;
          vehRough = mix(vehRough, 0.22, flash * calm);
        }
      }
    } else if (vehM == 3) {                                   // glass
      vehMirror = 1.0;
      float seen = smoothstep(0.3, 0.8, vVehMat.z);
      vehClear = seen > 0.5;
      vehC = vec3(0.012, 0.017, 0.017);
      vehA = mix(1.0, vVehMat.z > 0.95 ? 0.52 : 0.3, seen);
      // Coarser models have dark windows: these are as dark when their turn comes. Open vehicles (other shades) stay clear.
      if (vVehMat.z > 0.99 || (vVehMat.z > 0.82 && vVehMat.z < 0.9)) vehA = mix(vehA, 1.0, smoothstep(0.7, 0.94, length(vViewPosition) / uVehNear));
      vec2 g = vVehUv.xy;
      if (vVehUv.z > 0.5) {                                   // screens: a printed black edge; dirt outside the reach of the wipers
        float s = max(vehPx * 1.2, 0.004);
        float edge = max(smoothstep(0.945 - s, 0.945 + s, abs(g.x)), max(1.0 - smoothstep(0.05 - s, 0.05 + s, g.y), smoothstep(0.95 - s, 0.95 + s, g.y)));
        vehC = mix(vehC, vec3(0.008), edge); vehA = max(vehA, edge);
        g.y = min(g.y, 1.0 - smoothstep(0.7, 1.0, abs(g.x)) * 0.9);
      }
      float film = vehSoil * (0.1 + 0.5 * (1.0 - smoothstep(0.02, 0.32, g.y))) * (0.6 + 0.7 * vehSoft(vVehLocal * 9.0)) * (1.0 - 0.8 * uWetness);
      vehC = mix(vehC, vec3(0.3, 0.27, 0.22), film); vehA = max(vehA, film);
      vehRough = mix(vehRough, 0.35, film);
      float broken = smoothstep(0.45, 0.7, vehDamage);
      if (broken > 0.0 && vehPx < 0.03) {
        vec3 q = vVehLocal * 6.5 + 1.3 * vehNoise(vVehLocal * 5.0) + vVehInfo.y * 31.0;
        float line = 1.0 - smoothstep(0.0, 0.006 + vehPx * 5.0, vehCrack(abs(normalize(cross(dFdx(vVehLocal), dFdy(vVehLocal))).x) > 0.6 ? q.zy : q.xy));
        line *= broken * step(0.42, vehNoise(vVehLocal * 1.6 + vVehInfo.y * 17.0) + broken * 0.25);
        vehC = mix(vehC, vec3(0.42, 0.46, 0.46), line * 0.7); vehRough = mix(vehRough, 0.6, line); vehA = max(vehA, line * 0.5);
      }
    } else if (vehM == 11) vehRim = true;
    else if (vehM == 4) vehMirror = 1.0;                    // chrome
    else if (vehM == 5) {                                     // tyres: tread blocks, rings on the side wall
      float R = vVehMat.z * 0.6;
      float r = length(vVehUv.yz);
      float fine = 1.0 - smoothstep(0.004, 0.014, vehPx);
      if (R > 0.1 && fine > 0.0) {
        float x = vVehUv.x;
        float a = atan(vVehUv.z, vVehUv.y) * R;
        float tread = smoothstep(R - 0.012, R - 0.004, r);
        float groove = max(1.0 - smoothstep(0.003, 0.006, abs(fract(abs(x) / 0.034 + 0.5) - 0.5) * 0.034), (1.0 - smoothstep(0.0015, 0.004, abs(fract((a + x * 0.45 * sign(x)) / 0.032) - 0.5) * 0.032)) * step(0.02, abs(x)) * (1.0 - vehOn));
        float ring = (1.0 - smoothstep(0.0012, 0.0035, abs(fract((R - r) / 0.021) - 0.5) * 0.021)) * (1.0 - tread);
        vehC *= 1.0 - fine * (0.75 * groove * tread) + fine * ring * 0.9;
        vehRough -= fine * ring * 0.25;
      }
      vehC = mix(vehC, vec3(0.085, 0.08, 0.072), vehSoil * 0.6);
    } else if (vehM == 6) {                                   // rims
      vehMirror = 0.35;
      if (vVehMat.z < 0.6) {                                  // of coarse models: spokes, and the dark between them
        float code = floor(vVehMat.z * 255.0 + 0.5); float wide = floor(code / 16.0); float n = code - wide * 16.0;
        float r = length(vVehUv.yz);
        float off = abs(fract(atan(vVehUv.z, vVehUv.y) * n / 6.2832 + 0.5) - 0.5) * 6.2832 / n * r;
        float half_ = 0.011 + 0.01 * wide;
        float metal = 1.0 - smoothstep(half_ - vehPx * 0.7, half_ + vehPx * 0.7, off);
        vehC *= mix(0.05, 0.92, metal); vehMetal *= mix(0.3, 1.0, metal); vehMirror *= metal; vehRough = mix(0.7, vehRough, metal);
      }
    }
    #ifndef VEH_SOLID
    else if (vehM == 16) {                                    // rims that turn too fast for the eye
      if (vehOn < 0.02) discard;
      float r = length(vVehUv.yz) / max(vVehMat.z * 0.6, 0.05);
      float rings = 0.62 + 0.3 * smoothstep(0.84, 0.95, r) + 0.25 * (1.0 - smoothstep(0.2, 0.3, r)) - 0.22 * vehBand(r, 0.3, 0.82, 0.08) + 0.05 * sin(r * 61.0);
      float a = atan(vVehUv.z, vVehUv.y);
      rings += 0.05 * sin(a * 2.0 + uTime * 3.0) + 0.04 * sin(a * 3.0 - uTime * 4.3);
      vehC *= rings; vehA = vehOn * 0.93; vehMirror = 0.2;
    }
    #endif
    else if (vehM == 8) {                                   // lamps: a clear cover, and what is behind it
      vehCoat = 1.0;
      vec2 uv = vVehUv.xy;
      int style = int(vVehMat.z * 255.0 + 0.5);
      bool rear = vehLamp == 2 || vehLamp == 3;
      if (vehDamage > 0.3 && vehLamp > 0 && vehLamp != 11) {   // the four corners fail one after the other: dark, with a cracked cover
        float dead = step(0.35 + 0.6 * fract(vVehInfo.y * 37.0 + ((vVehLocal.x > 0.0 ? 1.0 : 0.0) + (vVehLocal.z > 0.0 ? 2.0 : 0.0)) * 0.618), vehDamage);   // lampFails in damage.js
        vehOn *= 1.0 - dead;
        vehBroken = dead * (1.0 - smoothstep(0.02, 0.07 + vehPx * 9.0, vehCrack(uv * vec2(clamp(vVehUv.z, 1.0, 6.0), 1.0) * 3.0 + vVehInfo.y * 17.0)));
      }
      if (style == 255) style = 0;
      vec3 gu = vehGrad(uv.x); vec3 gv = vehGrad(uv.y);
      vec3 under = vehUnder(vehLamp == 1 ? 0.035 : 0.016);
      vec2 slip = vec2(dot(gu, under), dot(gv, under));
      if (vehLamp == 1 || vehLamp == 12) {                    // round lenses: from the smooth normal and the height of the lamp (in its colour), the same on every triangle
        gu = normalize(cross((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, vehN)); gv = cross(vehN, gu);
        vec3 e = -normalize(vViewPosition);
        under = e * (min(0.035 / max(pow(vVehCol.r, 0.4545) * 0.5, 0.05), 0.32) / max(abs(dot(e, vehN)), 0.35));   // in heights of the lamp
        slip = vec2(dot(gu, under) / max(vVehUv.z, 0.2), dot(gv, under));
      }
      vec2 deep = uv + clamp(slip, -0.4, 0.4) * (1.0 - smoothstep(0.01, 0.02, vehPx));
      vec2 q = vec2((vVehLocal.x > 0.0) == rear ? uv.x : 1.0 - uv.x, uv.y);
      float s = clamp(length(fwidth(uv)) * 0.7, 0.012, 0.3);
      vec2 mid2 = uv * 2.0 - 1.0;
      if (vehLamp == 1 || vehLamp == 12) {
        float low = vehLamp == 12 ? vehOn : fract(vehOn); float day = vehLamp == 12 ? 0.0 : floor(vehOn) / 20.0;
        bool one = style == 3 || style == 6;
        float cells = one ? 1.0 : clamp(floor(vVehUv.z / 1.25 + 0.4), 1.0, 3.0);
        vec2 p = vec2(fract(clamp(deep.x, 0.001, 0.999) * cells) - 0.5, deep.y - 0.5 - (one ? 0.0 : 0.05)) * vec2(vVehUv.z / cells, 1.0) * 2.0;
        float r = length(p); float t = max(s * 2.0, 0.03);
        float wide = one ? 0.96 : 0.74;
        float bowl = 1.0 - smoothstep(wide - t, wide + t, r);
        float rim = vehBand(r, wide, wide + 0.12, t);
        float eye = 1.0 - smoothstep(0.42 - t, 0.42 + t, r);
        vehC = vec3(0.03);
        vehC = mix(vehC, vec3(0.7), max(bowl, rim * 0.9)); vehMetal = max(bowl, rim) * 0.95; vehRough = mix(0.4, 0.16, bowl);
        float flutes = style == 6 || style == 7 ? sin(p.x * 26.0) * (1.0 - smoothstep(0.02, 0.1, s)) : 0.0;
        vehBump = -(normalize(gu + 1e-5) * (p.x * 0.75 + flutes * 0.25) + normalize(gv + 1e-5) * p.y * 0.75) * bowl;
        if (style != 6 && style != 7) { vehC = mix(vehC, vec3(0.05, 0.06, 0.075), eye); vehMetal *= 1.0 - eye; vehRough = mix(vehRough, 0.05, eye); vehBump *= 1.0 - 1.6 * eye; }
        float strip = vehDaylight(style, q, length(mid2), s);
        vehC = mix(vehC, vec3(0.82, 0.85, 0.88), strip); vehMetal *= 1.0 - strip;
        vehGlow = vec3(1.0, 0.95, 0.86) * low * (0.25 + 9.0 * exp(-r * r * 4.5)) + vec3(0.92, 0.97, 1.0) * strip * day * mix(5.5, 2.6, uNight);
      } else if (vehLamp == 10) { vehGlow = vec3(0.92, 0.97, 1.0) * floor(vehOn) / 20.0 * mix(5.5, 2.6, uNight); }
      else if (vehLamp == 11) {                               // instruments
        vec2 p = vec2(abs(uv.x - 0.5) - 0.24, uv.y - 0.5) * vec2(vVehUv.z, 1.0) * 2.0;
        float r = length(p); float a = atan(p.x, p.y);
        float dial = vehBand(r, 0.66, 0.74, 0.03) * step(abs(a), 2.3) + vehBand(r, 0.5, 0.62, 0.02) * step(0.7, fract(a * 3.8)) * step(abs(a), 2.3);
        float hand = vehBand(p.x + p.y * 0.8, -0.03, 0.03, 0.02) * step(r, 0.6) * step(p.x, 0.0);
        vehC = vec3(0.012);
        vehCoat = 0.5;
        vec3 shown = vec3(0.75, 0.92, 1.0) * dial + vec3(1.0, 0.2, 0.05) * hand + vec3(0.02, 0.05, 0.07);
        if (vVehUv.z < 2.5) {                                 // the screen in the middle: a map with the way ahead, and a row of keys
          vec2 m = vec2(uv.x * 2.0, uv.y);
          float px = max(fwidth(m.y), 0.004);
          vec2 g = abs(fract(vec2(m.x + m.y * 0.22, m.y - m.x * 0.18) * vec2(3.2, 4.1)) - 0.5) / vec2(3.2, 4.1);
          float streets = 1.0 - smoothstep(0.012 - px, 0.012 + px, min(g.x, g.y));
          float way = 1.0 - smoothstep(0.022 - px, 0.022 + px, abs(m.x - 0.95 - 0.16 * smoothstep(0.35, 0.75, m.y)));
          shown = mix(mix(vec3(0.035, 0.05, 0.06), vec3(0.16, 0.19, 0.21), streets), vec3(0.08, 0.42, 1.0), way * step(0.12, m.y));
          shown = mix(shown, vec3(0.02, 0.07, 0.1), step(m.y, m.x * 0.35 - 0.38));   // the sea
          vec2 k = vec2(fract(uv.x * 6.0) - 0.5, (uv.y - 0.07) * 6.0);
          shown = mix(shown, vec3(0.012) + 0.3 * step(length(k), 0.22), step(uv.y, 0.14));
        }
        vehGlow = shown * vehOn * mix(0.9, 1.1, uNight);
      } else if (vehLamp == 9) vehGlow = vehC * (0.12 + 1.1 * uNight);
      else {
        // Prisms behind the cover: they catch the light one by one as the eye moves.
        vec2 g = vec2(deep.x * vVehUv.z, deep.y) * 9.0;
        vec2 c = fract(g) - 0.5; float fine = 1.0 - smoothstep(0.05, 0.4, length(fwidth(g)));
        vehBump = (normalize(gu + 1e-5) * c.x + normalize(gv + 1e-5) * c.y) * fine * 0.9;
        vehMetal = 0.35; vehRough = 0.22;
        if (vehLamp == 2 || vehLamp == 3) {
          float tail = fract(vehOn); float stop = floor(vehOn) / 20.0;
          float r = length(mid2);
          float line = vehLamp == 2 ? vehTail(style, q, r, s) : 1.0;
          vehC = mix(vec3(0.16, 0.004, 0.005), vec3(0.5, 0.02, 0.018), line);
          float cellar = 1.0 - fine * 0.5 * smoothstep(0.2, 0.7, length(c));
          vehGlow = vec3(1.0, 0.025, 0.014) * (tail * (line * 2.6 + 0.12) + stop * mix(5.6, 3.8, uNight) * (0.35 + 0.65 * line) * cellar);
        } else {
          vec3 lit = vehLamp == 4 ? vec3(1.0, 0.96, 0.9) * mix(4.5, 3.0, uNight)
            : vehLamp == 5 || vehLamp == 6 ? vec3(1.0, 0.33, 0.012) * mix(6.5, 3.8, uNight)
            : vehLamp == 13 ? vec3(1.0, 0.03, 0.016) * mix(8.0, 6.0, uNight)
            : vehLamp == 7 || vehLamp == 8 ? vec3(0.02, 0.13, 1.0) * 7.0 : vec3(0.0);
          if ((vehLamp == 7 || vehLamp == 8) && vehOn > 1.0) {   // the alarm: double flash, the two sides in turn; up to 1 they burn steadily
            float t = fract(uTime * 1.35 + (vehLamp == 8 ? 0.5 : 0.0) + vVehInfo.y);
            vehOn = (vehOn - 1.0) * step(t, 0.36) * step(0.35, fract(t * 7.0)) + 0.06;
          }
          vehC *= 0.7;
          vehGlow = lit * vehOn * (1.0 - fine * 0.4 * smoothstep(0.2, 0.7, length(c)));
        }
      }
    }
    #ifndef VEH_SOLID
    else if (vehM == 9) {                                     // lettering
      float ink = vehWord(vVehUv.xy, floor(vVehMat.z * 255.0 + 0.5));
      if (ink < 0.03) discard;
      vehA = ink; vehCoat = 0.8;
      if (vehLamp == 9) vehGlow = vehC * (0.7 + 1.6 * uNight);
    }
    #endif
    else if (vehM == 10) {                                  // openings: slats, bars or a mesh, and the dark behind them
      vec3 under = vehUnder(0.03);
      vec2 q = vec2(abs(vVehLocal.x) + vVehLocal.z, vVehLocal.y);   // round a corner, too
      vec2 back = q + vec2(dot(vehGrad(q.x), under), dot(vehGrad(q.y), under));
      float style = vVehMat.z; float bars; float bars2; float width;
      if (style < 0.25) { bars = abs(fract(q.y / 0.026) - 0.5) * 0.026; bars2 = abs(fract(back.y / 0.026) - 0.5) * 0.026; width = 0.0045; }
      else if (style < 0.75) { bars = abs(fract(q.y / 0.06) - 0.5) * 0.06; bars2 = abs(fract(back.y / 0.06) - 0.5) * 0.06; width = 0.014; }
      else {
        vec2 h = vec2(q.x + q.y * 0.6, q.x - q.y * 0.6) / 0.036; vec2 k = vec2(back.x + back.y * 0.6, back.x - back.y * 0.6) / 0.036;
        bars = min(abs(fract(h.x) - 0.5), abs(fract(h.y) - 0.5)) * 0.036; bars2 = min(abs(fract(k.x) - 0.5), abs(fract(k.y) - 0.5)) * 0.036; width = 0.0035;
      }
      float blur = smoothstep(0.006, 0.02, vehPx);
      float on = mix(1.0 - smoothstep(width - vehPx * 0.7, width + vehPx * 0.7, bars), 0.3, blur);
      float deep = mix(1.0 - smoothstep(width - vehPx * 0.7, width + vehPx * 0.7, bars2), 0.3, blur);
      vehC = mix(vec3(0.003) + 0.012 * deep, vec3(0.05), on);
      vehRough = mix(0.9, 0.3, on); vehCoat = on * 0.5;
    }
    #ifndef VEH_SOLID
    else if (vehM == 14) {                                    // panel gap: a line with soft edges inside its band
      float width = vVehMat.z * 0.0255;
      float side = abs(vVehUv.y - 0.5) * vVehUv.z;
      float px = max(length(vec2(dFdx(vVehUv.y), dFdy(vVehUv.y))) * vVehUv.z, 1e-5);   // across it: along it a pixel may cover much more
      vehA = min(clamp((width * 0.5 - side) / px + 0.5, 0.0, 1.0), width / px * 1.25);
      if (vehPx < 0.003) {                                    // it has depth: the eye sees the lit edge of the panel beyond before it sees the dark
        vec3 e = normalize(vViewPosition); vec3 over = normalize(vehGrad(vVehUv.y) + 1e-9);
        float lean = -dot(e, over) / max(abs(dot(e, vehN)), 0.15);
        float deep = (width * 0.5 - (vVehUv.y - 0.5) * vVehUv.z * sign(lean)) / max(abs(lean), 1e-3);
        vehC = mix(vehC, vVehPaint.rgb * 0.5, (1.0 - smoothstep(0.0, 0.009, deep)) * (1.0 - smoothstep(0.0015, 0.003, vehPx)));
      }
      if (vehPx < 0.006) {                                    // the edges of the panels: folded inwards, dark on one side and bright on the other
        float fold = (1.0 - smoothstep(width * 0.5, width * 1.45, side)) * (1.0 - smoothstep(0.002, 0.006, vehPx)) * (1.0 - vehA);
        float up = step(0.5, vVehUv.y);
        vehC = mix(vehC, vec3(0.55), up * fold); vehA = max(vehA, fold * mix(0.3, 0.16, up));
      }
      if (vehA < 0.02) discard;
    } else if (vehM == 13) {                                  // contact shadow: a soft field, darker under the sills and wheels
      vec2 q = abs(vVehUv.xy * 2.0 - 1.0);
      vec2 d = max(q - vec2(0.62, 0.8), 0.0) / vec2(0.38, 0.2);
      float field = 1.0 - smoothstep(0.0, 1.0, length(d));
      vehA = field * (0.55 + 0.45 * smoothstep(1.0, 0.55, q.x) * smoothstep(1.0, 0.8, q.y)) * vVehInfo.z;
      if (vehA < 0.01) discard;
      vehC = vec3(0.0);
    }
    #endif
    else if (vehM == 15) {                                    // number plate
      vec2 uv = vVehUv.xy;
      vec2 e = min(uv, 1.0 - uv) * vec2(max(vVehUv.z, 1.0), 1.0);
      vehC = mix(vehC, vec3(0.02, 0.1, 0.42), vVehUv.z > 2.2 ? step(uv.x, 0.055) : 0.0);
      vehC = mix(vehC, vec3(0.02), max(vehPlate(uv, vVehUv.z, vVehInfo.x), clamp((0.04 - min(e.x, e.y)) / max(length(fwidth(uv)), 0.01) + 0.5, 0.0, 1.0) * min(1.0, 0.05 / max(fwidth(uv.y), 0.001))));
      vehGlow = vehC * 0.3 * vehOn; vehCoat = 0.6; vehCoatRough = 0.2;
    }

    if (vehBroken > 0.0) { vehC = mix(vehC, vec3(0.62), vehBroken * 0.7); vehRough = mix(vehRough, 0.7, vehBroken); vehMetal *= 1.0 - vehBroken; }
    bool skin = vehM == 0 || vehM == 1;
    float vehHurt = skin && vVehMat.y < 0.5 ? clamp(vVehUv.z, 0.0, 1.0) : 0.0;   // how hard this spot was hit (damage.js)
    if (skin && max(vehDamage, vehHurt) > 0.02) {                           // scratches down to the primer, dulled paint
      vec3 q = vVehLocal + vVehInfo.y * 13.0;
      float patchy = vehNoise(q * 2.3);
      float worn = max(vehDamage * 0.75, vehHurt);
      float where = smoothstep(0.95 - 0.5 * vehDamage, 1.15 - 0.5 * vehDamage, patchy + 0.25 * vehNoise(q * 9.0) + vehHurt * 0.9);
      float along = q.z + q.x;
      float s = max(vehScratch(vec2(along, q.y + q.z * 0.35), 24.0, worn, vehPx), vehScratch(vec2(along * 1.4 + 7.0, q.y * 1.1 - along * 0.22), 15.0, worn, vehPx));
      s = max(s, 0.4 * smoothstep(0.6, 0.85, vehNoise(q * vec3(9.0, 16.0, 6.0)))) * where;
      vehC = mix(vehC, vec3(0.24, 0.235, 0.23), s * 0.85);
      vehC *= 1.0 - 0.45 * smoothstep(0.7, 1.0, vehDamage) * patchy;
      vehRough = mix(vehRough, 0.62, s); vehMetal *= 1.0 - s;
      vehC *= 1.0 - 0.35 * vehHurt * patchy;
      vehCoat *= 1.0 - max(s, 0.55 * worn * patchy); vehCoatRough += worn * 0.2 * patchy;
    }
    if (vehSoil > 0.0 && vehM < 12 && vehM != 3 && vehM != 5 && vehM != 7 && vehM != 8 && vehM != 9 && vehM != 10) {
      float low = 1.0 - smoothstep(0.15, 0.95, vVehLocal.y);
      float dust = vehSoil * (low * 0.6 + 0.08) * (0.55 + 0.75 * vehSoft(vVehLocal * vec3(6.0, 8.0, 5.0) + vVehInfo.y * 9.0));
      dust = clamp(dust, 0.0, 0.85) * (1.0 - 0.55 * uWetness);
      vehC = mix(vehC, vec3(0.27, 0.24, 0.2), dust);
      vehRough = mix(vehRough, 0.9, dust); vehMetal *= 1.0 - dust;
      vehCoat *= 1.0 - dust; vehCoatRough += dust * 0.5; vehMirror *= 1.0 - dust;
    }
    if (uWetness > 0.0 && vehM < 12 && vehM != 7) {           // water: a film on what is matt, drops on what is glossy
      float open = smoothstep(0.25, 0.6, vVehLocal.y);
      if (vehM == 2 || vehM == 5 || vehM == 11 || vehM == 10) { vehC *= 1.0 - 0.35 * uWetness; vehRough = mix(vehRough, 0.25, 0.7 * uWetness); }
      else if ((skin || vehM == 3) && vehPx < 0.012) {
        vec3 a = abs(normalize(cross(dFdx(vVehLocal), dFdy(vVehLocal))));
        vec2 q = a.y > 0.6 ? vVehLocal.xz : a.x > a.z ? vVehLocal.zy : vVehLocal.xy;
        float slide = a.y > 0.6 ? 0.0 : 1.0;                  // on steep panels they run down
        for (int k = 0; k < 2; k++) {
          float size = k == 0 ? 62.0 : 117.0;
          vec2 g = q * size * vec2(1.0, mix(1.0, 0.55, slide));
          vec2 i = floor(g); vec2 h = vehHash2(i + float(k) * 7.0);
          vec2 o = fract(g) - 0.5 - (h - 0.5) * 0.5;
          float r = 0.16 + 0.24 * h.x * h.y;
          float inside = (1.0 - smoothstep(r * 0.7, r, length(o))) * step(h.y, 0.75 * uWetness) * (1.0 - smoothstep(0.003, 0.012, vehPx));
          vec3 e1 = a.y > 0.6 ? vec3(1, 0, 0) : a.x > a.z ? vec3(0, 0, 1) : vec3(1, 0, 0); vec3 e2 = a.y > 0.6 ? vec3(0, 0, 1) : vec3(0, 1, 0);
          vehDrop += (vehGrad(dot(vVehLocal, e1)) * o.x + vehGrad(dot(vVehLocal, e2)) * o.y) * (inside * 2.2 / r * 0.5) * open;
        }
      }
    }
    // Less sky reaches the parts close to the ground.
    if (vehM != 13 && vehM != 8) vehC *= mix(0.5, 1.0, smoothstep(0.02, 0.5, vVehLocal.y));
  }
  #ifdef VEH_SOLID
    vehA = 1.0;
  #endif
  diffuseColor = vec4(vehC, vehA);
  #ifdef STANDARD
    roughnessFactor = vehRough;
    metalnessFactor = vehMetal;
  #endif
`;

/** Medium and up: before the lights are summed, the layers get their own roughness and normals. */
export const PHYSICAL = /* glsl */`
  // At an outline a smooth normal can look away from the eye: what it mirrors would be the ground under the car, a black line.
  vec3 vehEye = normalize(vViewPosition);
  normal = normalize(normal + vehEye * max(0.04 - dot(normal, vehEye), 0.0));
  clearcoatNormal = normalize(clearcoatNormal + vehEye * max(0.04 - dot(clearcoatNormal, vehEye), 0.0));
  normal = normalize(normal + vehBump);
  clearcoatNormal = normalize(clearcoatNormal + vehDrop);
  if (vehM == 3) normal = normalize(normal + vehDrop);
  #include <lights_physical_fragment>
  // Highlights must not be sharper than the normals of a pixel: a wider lobe where they vary keeps edges from sparkling.
  vec3 vehNx = dFdx(nonPerturbedNormal); vec3 vehNy = dFdy(nonPerturbedNormal);
  float vehWide = min(0.5 * (dot(vehNx, vehNx) + dot(vehNy, vehNy)), 0.18);
  material.roughness = pow(pow(clamp(vehRough, 0.045, 1.0), 4.0) + vehWide, 0.25);
  material.clearcoat = vehCoat;
  material.clearcoatRoughness = pow(pow(clamp(vehCoatRough, 0.045, 1.0), 4.0) + vehWide, 0.25);
  material.clearcoatF0 = vec3(vehM < 2 ? 0.095 : 0.05);       // a little more than lacquer has: the picture has no polariser and less contrast than the eye
  if (vehM == 3) material.specularColorBlended = vec3(0.11);
  if (vehRim) { material.specularColorBlended = vec3(0.0); material.specularF90 = 0.0; }   // in the sun it would stand out from the black beside it
`;

/**
 * Medium and up, instead of three's `lights_fragment_maps`: the light of the sky on matt parts comes from the vertices, the lacquer
 * mirrors the street, what lies below it only a blur, and nothing is read that would be thrown away. `after`: what core does
 * with the light of the sky.
 */
export const reflection = (diffuse, after) => /* glsl */`
  iblIrradiance += PI * ${f(diffuse)} * vVehSky.rgb;
  if (vehCoat > 0.01) clearcoatRadiance = vehStreet(inverseTransformDirection(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix), material.clearcoatRoughness);
  if (vehMirror > 0.15) radiance = vehStreet(inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix), material.roughness);
  else if (uVehRich > 0.5 && vehMetal > 0.05) radiance = vehHaze(inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix), material.roughness);
  else radiance = vVehSky.rgb * mix(0.35, 1.0, smoothstep(-0.4, 0.5, inverseTransformDirection(geometryNormal, viewMatrix).y));
${after}`;

/** Medium and up: what a pane mirrors does not get weaker because one can see through it. */
export const OPAQUE = /* glsl */`
  #ifdef STANDARD
    if (vehM == 13) outgoingLight = vehGlow;
    else if (vehClear) {
      float shine = max(max(outgoingLight.r - totalDiffuse.r, outgoingLight.g - totalDiffuse.g), outgoingLight.b - totalDiffuse.b);
      float a = clamp(max(diffuseColor.a, vehF), 0.02, 1.0);
      outgoingLight = totalDiffuse + (outgoingLight - totalDiffuse) / a;
      diffuseColor.a = a;
    }
  #endif
  #include <opaque_fragment>
`;

/** Low: a mirror image of sky and street, and the sun, added to Lambert's light. */
export const FRAGMENT_LOW = /* glsl */`
  #ifndef STANDARD
  if (vehM != 13) {
    float gloss = max(vehCoat, max(vehMirror, vehMetal));
    if (gloss > 0.02 && gl_FrontFacing) {
      vec3 R = reflect(normalize(vGfxWorldPos - cameraPosition), inverseTransformDirection(vehN, viewMatrix));
      float rough = vehCoat > 0.0 ? vehCoatRough : vehRough;
      vec3 seen = vehStreet(R, rough);
      // Lambert alone leaves a panel in one tone. A lacquered body is dark towards the ground and mirrors more and more of its
      // surroundings the further a panel turns away from the eye; that, and a broad sheen of the sun, is what reads as paint.
      vec3 share = vec3(0.08 + 0.75 * vehF) * max(vehCoat, vehM == 3 ? 1.0 : 0.0);
      if (vehCoat > 0.0 && vehM < 2) {
        vec3 world = inverseTransformDirection(vehN, viewMatrix);
        float away = 1.0 - clamp(dot(vehN, normalize(vViewPosition)), 0.0, 1.0);
        share = vec3(0.07 + 0.62 * pow(away, 2.4)) * vehCoat;
        // The mirror image also lightens and darkens the paint itself: contrast without the haze that adding light would bring.
        const vec3 grey = vec3(0.3, 0.5, 0.2);
        float tone = dot(seen, grey) / max(vVehSky.w, 1e-3);
        diffuseColor.rgb *= mix(0.55, 1.45, smoothstep(0.1, 1.5, tone)) * mix(0.7, 1.05, smoothstep(-0.5, 0.7, world.y)) * mix(0.75, 1.0, smoothstep(0.15, 0.7, vVehLocal.y));
        vehGlow += uSunColor * uSunIntensity * pow(max(dot(R, uSunDir), 0.0), 18.0) * step(0.0, uSunDir.y) * 0.035 * vehCoat;
      }
      if (vehMetal > 0.05) share += diffuseColor.rgb * vehMetal * (vehCoat > 0.0 ? 0.75 : 1.0);
      float glint = pow(max(dot(R, uSunDir), 0.0), vehCoat > 0.0 || vehM == 3 ? 700.0 : 60.0) * step(0.0, uSunDir.y);
      vehGlow += (seen * share + uSunColor * uSunIntensity * glint * (0.6 * max(vehCoat, vehMirror) + diffuseColor.rgb * vehMetal)) / (vehM == 3 ? diffuseColor.a : 1.0);
      // Lit by nothing but a dark sky a car would be a black shape: the light of the town that hangs in the air.
      vehGlow += (vehC * 0.075 + 0.006 * share) * uNight * mix(vec3(0.75, 0.72, 0.8), vec3(1.0, 0.78, 0.52), smoothstep(0.4, -0.6, R.y)) * (0.6 + 0.4 * vehN.y);
      diffuseColor.rgb *= 1.0 - vehMetal * 0.75;
    }
  }
  #endif
`;
