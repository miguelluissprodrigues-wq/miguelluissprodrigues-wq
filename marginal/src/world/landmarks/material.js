/**
 * The one material of all landmarks and venues, and the additive one of beams and glows.
 * Opaque: `ctx.gfx.litMaterial` extended; the look of every vertex is in `aLook` and `aTint` (`looks.js`).
 */
import { AdditiveBlending, DoubleSide, ShaderMaterial, Vector4 } from 'three';
import { KIND, WINDOW } from './looks.js';

const NOISE = `
float lHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float lNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lHash(i), lHash(i + vec2(1.0, 0.0)), f.x), mix(lHash(i + vec2(0.0, 1.0)), lHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Share of a pixel of width w at distance x from the middle that lies in a band of half width h.
float lBand(float x, float h, float w) { return clamp((h - abs(x)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w); }`;

const is = (k) => `lKind == ${KIND[k]}`;

/** @param {object} ctx @param {import('three').Texture} atlas lettering @param {boolean} fine relief and small detail (not on Low) */
export function surfaceMaterial(ctx, atlas, fine) {
  const { gfx } = ctx;
  const u = gfx.uniforms;
  const m = gfx.registerMaterial(gfx.litMaterial({ roughness: 0.9 }));
  m.name = 'landmarks';
  return gfx.extendMaterial(m, {
    key: 'landmarks.' + (fine ? 'fine' : 'plain'),
    uniforms: {
      uNight: u.uNight, uEnvMap: u.uEnvMap, uTime: u.uTime, uSigns: { value: atlas },
      uWinA: { value: WINDOW.map((w) => new Vector4(...w.size)) }, uWinB: { value: WINDOW.map((w) => new Vector4(...w.more)) },
    },
    vertexHead: `
attribute vec2 aUv; attribute vec4 aLook; attribute vec4 aTint;
varying vec2 vU; varying vec3 vN; flat varying vec4 vLook; flat varying vec4 vPaint;`,
    vertexTransform: 'vU = aUv * 0.01; vN = mat3(modelMatrix) * normal; vLook = aLook; vPaint = vec4(pow(aTint.rgb / 255.0, vec3(2.2)), aTint.a);',
    fragmentHead: `
${fine ? '#define FINE' : ''}
varying vec2 vU; varying vec3 vN; flat varying vec4 vLook; flat varying vec4 vPaint;
uniform float uNight; uniform float uTime; uniform samplerCube uEnvMap; uniform sampler2D uSigns;
uniform vec4 uWinA[${WINDOW.length}]; uniform vec4 uWinB[${WINDOW.length}];
${NOISE}`,
    fragmentColor: `
  int lKind = int(vLook.x + 0.5);
  float lSeed = vLook.y, lA = vLook.z, lB = vLook.w, lRough = 0.92, lMetal = 0.0, lShine = 0.0;
  vec3 lN = normalize(vN), lBend = vec3(0.0), lGlow = vec3(0.0);
  vec3 lT = normalize(vec3(lN.z, 0.0, -lN.x) + vec3(1e-5, 0.0, 0.0));
  vec2 lPx = max(fwidth(vU), vec2(0.0015));
  float lWide = max(lPx.x, lPx.y);
  vec3 c = vPaint.rgb;
  vec3 lP = vGfxWorldPos;
  float lUpright = 1.0 - abs(lN.y);
  if (${is('PLAIN')} || ${is('WINDOWS')} || ${is('AZULEJO')}) {        // render: uneven paint, rain streaks
    vec2 q = vec2(dot(lP, lT), lP.y);
    float n = lNoise(q * vec2(0.9, 0.35) + lSeed) * 0.6 + lNoise(q * vec2(4.0, 0.8)) * 0.4;
    c *= 1.0 - 0.13 * lUpright * smoothstep(0.35, 0.95, n) - 0.05 * lNoise(lP.xz * 1.7);
  }
  if (${is('ASHLAR')}) {                             // dressed limestone in courses
    vec2 s = vec2(0.95, 0.42);
    float row = floor(vU.y / s.y);
    vec2 q = vec2(vU.x / s.x + 0.5 * mod(row, 2.0), vU.y / s.y);
    vec2 f = min(fract(q), 1.0 - fract(q)) * s;
    c *= 0.88 + 0.2 * lHash(floor(q) + lSeed);
    c *= 1.0 - 0.32 * (1.0 - smoothstep(0.008, 0.02 + lWide, min(f.x, f.y))) * smoothstep(0.16, 0.03, lWide);
    c *= 0.92 + 0.12 * lNoise(vU * 3.0);
  } else if (${is('RUBBLE')}) {                      // weathered fortress masonry, patches of old render
    vec2 s = vec2(0.62, 0.36);
    float row = floor(vU.y / s.y);
    vec2 q = vec2(vU.x / s.x + 0.63 * lHash(vec2(row, lSeed)), vU.y / s.y);
    vec2 id = floor(q);
    vec2 f = fract(q) - 0.5 - 0.16 * (vec2(lHash(id), lHash(id + 7.0)) - 0.5);
    float near = smoothstep(0.2, 0.05, lWide);
    float joint = smoothstep(0.36, 0.47, max(abs(f.x), abs(f.y)));
    float big = lNoise(vU * vec2(0.22, 0.3) + lSeed) * 0.6 + lNoise(vU * vec2(0.9, 0.7)) * 0.4;
    float old = smoothstep(0.52, 0.66, big);
    vec3 stone = c * mix(1.0, 0.74 + 0.46 * lHash(id + 3.0), 0.35 + 0.65 * near) * (1.0 - 0.3 * joint * near);
    c = mix(stone, c * vec3(1.16, 1.14, 1.08), old * 0.75);
    c *= 1.0 - 0.28 * smoothstep(0.45, 0.8, lNoise(vec2(vU.x * 1.4, vU.y * 0.16) + 9.0)) * lUpright;   // dark runs of water
    #ifdef FINE
      lBend = (lT * f.x + vec3(0.0, f.y, 0.0)) * 0.5 * near * (1.0 - old) * smoothstep(0.3, 0.5, max(abs(f.x), abs(f.y)));
    #endif
  } else if (${is('TILE')}) {                        // barrel tiles
    vec2 q = vU / vec2(0.24, 0.4);
    vec2 id = floor(q);
    vec2 f = q - id;
    float near = smoothstep(0.5, 0.18, max(lPx.x / 0.24, lPx.y / 0.55));
    float s = (f.x - 0.5) * 2.0;
    c *= 1.0 - 0.3 * smoothstep(0.86, 1.0, f.y) * smoothstep(1.2, 0.35, lPx.y / 0.4);
    c *= mix(1.0, (0.62 + 0.42 * (1.0 - s * s * s * s)) * (0.84 + 0.32 * lHash(id + lSeed)), near);
    float patchy = lNoise(lP.xz * 0.45 + lSeed) * 0.6 + lNoise(lP.xz * 1.9) * 0.4;
    c = mix(c, c * vec3(0.72, 0.74, 0.70), smoothstep(0.45, 0.85, patchy) * 0.75);
    lBend = lT * s * 0.5 * near;
  } else if (${is('RIBBED')}) {                      // corrugated sheet
    float s = sin(vU.x * 6.2832 / 0.2);
    float near = smoothstep(0.1, 0.03, lWide);
    c *= 1.0 - 0.16 * near * (0.5 - 0.5 * s);
    float rust = smoothstep(0.62, 0.86, lNoise(vU * vec2(1.6, 0.5) + lSeed) * 0.7 + lNoise(vU * 5.0) * 0.3);
    c = mix(c, vec3(0.22, 0.10, 0.045), rust * lA / 255.0);
    c *= 1.0 - 0.25 * near * lBand(fract(vU.y / 2.4) * 2.4 - 0.03, 0.03, lPx.y);
    lBend = lT * cos(vU.x * 6.2832 / 0.2) * 0.35 * near;
    lRough = 0.55; lMetal = 0.2;
  } else if (${is('PAINT')}) {
    c *= 0.95 + 0.08 * lNoise(vU * 2.0 + lSeed);
    lRough = 0.42; lShine = 0.10;
  } else if (${is('WOOD')}) {                        // boards along v
    float n = floor(vU.x / 0.14);
    float edge = min(fract(vU.x / 0.14), 1.0 - fract(vU.x / 0.14)) * 0.14;
    c *= 0.82 + 0.3 * lHash(vec2(n, lSeed)) + 0.1 * lNoise(vec2(vU.x * 40.0, vU.y * 2.0)) * smoothstep(0.03, 0.01, lWide);
    c *= 1.0 - 0.45 * (1.0 - smoothstep(0.003, 0.012 + lWide, edge)) * smoothstep(0.08, 0.02, lWide);
    lRough = 0.75;
  } else if (${is('GLASS')}) {
    c *= 0.22; lRough = 0.12; lShine = 0.85;
    // A lit room: warm, brighter towards the ceiling, never white in an exposure made for the night.
    lGlow = vec3(1.0, 0.62, 0.30) * uNight * lA / 64.0 * (0.24 + 0.14 * lNoise(vU * 1.7));
  } else if (${is('AWNING')}) {
    float w = max(lA * 0.01, 0.1);
    float s = smoothstep(-0.5, 0.5, (abs(fract(vU.x / (2.0 * w)) - 0.5) - 0.25) / max(lPx.x / (2.0 * w), 0.02));
    c = mix(vec3(0.80, 0.78, 0.72), c, s);
    lGlow = c * uNight * lB / 128.0;
  } else if (${is('GLOW')}) {
    lGlow = c * lA / 32.0 * (lB > 0.5 ? 1.0 : smoothstep(0.05, 0.5, uNight));
    c = mix(c, vec3(0.75), 0.4);
  } else if (${is('MESH')}) {                        // wire mesh (rhombs), or a fishing net
    float s = lB > 0.5 ? 0.09 : 0.07, t = lB > 0.5 ? 0.012 : 0.006;
    vec2 q = vec2(vU.x + vU.y, vU.x - vU.y);
    if (lB > 0.5) q += 0.03 * vec2(sin(vU.y * 5.0), sin(vU.x * 7.0));
    vec2 f = abs(fract(q / s) - 0.5) * s;
    if (lWide > s * 0.7) { if (lHash(floor(gl_FragCoord.xy)) > 0.32) discard; }
    else if (max(f.x, f.y) < s * 0.5 - max(t, 0.6 * lWide)) discard;
  } else if (${is('BARS')}) {                        // railing: u along, v up from the foot
    float top = lA * 0.05, pitch = lB * 0.01 * exp2(max(0.0, ceil(log2(3.0 * lPx.x / max(lB * 0.01, 0.02)))));
    if (lWide > 0.3) discard;
    bool bar = pitch < 0.8 && abs(fract(vU.x / pitch) - 0.5) * pitch < max(0.011, 0.5 * lPx.x);
    bool rail = abs(vU.y - top + 0.03) < max(0.03, 0.5 * lPx.y) || (lWide < 0.1 && abs(vU.y - 0.09) < max(0.018, 0.5 * lPx.y));
    if (!bar && !rail) discard;
  } else if (${is('AZULEJO')}) {                     // tiles of 14 cm, four to a motif
    vec2 q = abs(fract(vU / 0.56) - 0.5);
    float d = length(q - 0.5) * 1.4142;
    float m = clamp(smoothstep(0.08, 0.0, abs(d - 0.62)) + smoothstep(0.16, 0.1, length(q)) + smoothstep(0.06, 0.0, abs(q.x + q.y - 0.4)), 0.0, 1.0);
    float keep = smoothstep(0.3, 0.06, lWide);
    vec3 ink = lA > 0.5 ? vec3(0.05, 0.2, 0.12) : vec3(0.03, 0.10, 0.34);
    c = mix(c, ink, mix(0.4, m, keep) * 0.8);
    c *= 1.0 - 0.2 * keep * step(0.47, max(abs(fract(vU.x / 0.14) - 0.5), abs(fract(vU.y / 0.14) - 0.5)));
    lRough = 0.3; lShine = 0.08;
  } else if (${is('GRAVEL')}) {
    c *= 0.78 + 0.26 * lNoise(lP.xz * 0.5 + lSeed) + 0.18 * lNoise(lP.xz * 13.0) * smoothstep(0.12, 0.02, lWide);
  } else if (${is('SEATS')}) {                       // rows of shells on concrete steps: u along, v up in rows
    vec2 f = vec2(fract(vU.x / 0.5), fract(vU.y));
    float near = smoothstep(0.35, 0.1, lPx.x);
    float block = floor(vU.x / 12.0);
    float aisle = step(0.92, fract(vU.x / 12.0));
    vec3 seat = mix(c, vec3(0.62, 0.62, 0.60), step(0.72, lHash(vec2(block, lSeed))));
    float on = step(0.12, f.x) * step(f.x, 0.88) * step(0.3, f.y) * (1.0 - aisle);
    c = mix(vec3(0.33, 0.32, 0.30), seat, mix(0.62 * (1.0 - aisle), on, near));
    lRough = 0.6;
  } else if (${is('LEAVES')}) {
    float n = lNoise(lP.xz * 7.0 + lP.y * 5.0) * 0.6 + lNoise(vec2(lP.x + lP.z, lP.y) * 19.0) * 0.4;
    c *= 0.55 + 0.95 * n;
    lBend = (vec3(lNoise(lP.yz * 11.0), lNoise(lP.xz * 11.0), lNoise(lP.xy * 11.0)) - 0.5) * 0.9 * smoothstep(0.2, 0.04, lWide);
  } else if (${is('POOL')}) {
    float w1 = lNoise(lP.xz * 1.6 + uTime * vec2(0.22, 0.13)), w2 = lNoise(lP.xz * 3.7 - uTime * vec2(0.17, 0.26));
    float net = 1.0 - smoothstep(0.0, 0.12, abs(w1 - w2));
    c *= 0.85 + 0.55 * net * smoothstep(0.25, 0.05, lWide);
    lBend = vec3(w1 - 0.5, 0.0, w2 - 0.5) * 0.12;
    lRough = 0.08; lShine = 0.9;
    lGlow = c * uNight * 0.45;
  } else if (${is('PAVE')}) {
    vec2 f = abs(fract(vU / 0.5) - 0.5) * 2.0;
    c *= (1.0 - 0.2 * smoothstep(0.93, 0.98, max(f.x, f.y)) * smoothstep(0.08, 0.02, lWide)) * (0.86 + 0.24 * lNoise(lP.xz * 0.7 + lSeed));
    lRough = 0.8;
  } else if (${is('SIGN')}) {
    vec4 s = texture2D(uSigns, vU * 0.01);
    if (s.a < 0.4) discard;
    c = s.rgb;
    lGlow = c * uNight * lA / 170.0;
    lRough = 0.6;
  }
  float lPane = 0.0, lLit = 0.0;                      // window glass: share of the pixel, lamp behind it
  vec3 lInk = vec3(0.0);
  if (${is('WINDOWS')}) {
    vec4 wa = uWinA[int(lA + 0.5)], wb = uWinB[int(lA + 0.5)];
    vec2 cell = vec2(max(vPaint.a * 0.05, 0.5), max(lB * 0.05, 0.5));
    vec2 id = floor(vU + vec2(0.0, 1e-3));
    vec2 q = (vU - id) * cell;
    vec2 px = lPx * cell;
    vec2 size = min(wa.xy, vec2(cell.x - (wa.x > 8.0 ? 0.12 : 0.4), cell.y - wa.z - (wa.y > 8.0 ? 0.35 : 0.25)));
    vec2 h = size * 0.5;
    vec2 g = vec2(q.x - cell.x * 0.5, q.y - wa.z - h.y);
    float seed = lHash(id + lSeed * 1.7), seed2 = lHash(id * 1.7 + 11.0 + lSeed);
    vec3 view = normalize(lP - cameraPosition);
    #ifdef FINE
      float bite = 0.24 / max(-dot(view, lN), 0.14) * smoothstep(0.3, 0.08, max(px.x, px.y));
      vec2 b = g + vec2(dot(view, lT), view.y) * bite;
    #else
      vec2 b = g;
    #endif
    #define ARCH(p, r) (wb.x > 0.5 && p.y > h.y - h.x ? length(vec2(p.x, p.y - h.y + h.x)) - h.x - r : max(abs(p.x) - h.x, abs(p.y) - h.y) - r)
    float edge = max(px.x, px.y);
    float open = clamp(0.5 - (ARCH(g, 0.0)) / edge, 0.0, 1.0);
    float frame = clamp(0.5 - (ARCH(g, wa.w)) / edge, 0.0, 1.0);
    float back = clamp(0.5 - (ARCH(b, 0.0)) / edge, 0.0, 1.0);
    float far = smoothstep(0.35, 0.9, max(px.x / cell.x, px.y / cell.y));
    open = mix(open, size.x * size.y / (cell.x * cell.y), far);
    back = mix(back, 1.0, far);
    frame = mix(frame, open, far);
    vec3 stone = wa.w > 0.09 ? vec3(0.66, 0.60, 0.48) : vec3(0.16, 0.17, 0.18);
    if (wa.w > 0.09 && wa.z > 0.3) c = mix(c, stone, lBand(g.y + h.y + 0.07, 0.07, px.y) * lBand(g.x, h.x + wa.w + 0.06, px.x));
    c = mix(c, stone, frame);
    vec2 panes = max(wb.yz, vec2(1.0));
    vec2 k = abs(fract((b / size + 0.5) * panes) - 0.5) / panes * size;       // distance from the middle of a pane
    vec2 half_ = size / panes * 0.5;
    float bar = max(lBand(half_.x - k.x, 0.03, px.x), lBand(half_.y - k.y, 0.03, px.y)) * (1.0 - far);
    vec3 sash = wa.w > 0.09 ? vec3(0.62, 0.60, 0.54) : vec3(0.10, 0.11, 0.12);
    if (wa.x > 4.0 && wa.x < 5.0) {                  // roller door
      c = mix(c, mix(stone * 0.55, vec3(0.42, 0.45, 0.47) * (0.82 + 0.25 * step(0.5, fract(b.y / 0.24))), back), open);
    } else {
      c = mix(c, mix(stone * 0.62, sash, back), open);
      lPane = open * back * (1.0 - bar);
    }
    float curtain = wa.w > 0.045 && wa.x < 8.0 ? step(0.5, seed2) * smoothstep(h.x * 0.3, h.x * 0.6, abs(b.x)) : 0.0;
    lInk = mix(vec3(0.026, 0.032, 0.038), vec3(0.32, 0.30, 0.26), curtain * 0.7);
    float lamp = step(seed, wb.w) * (0.55 + 0.6 * seed2) * mix(1.0, 0.6, curtain);
    lLit = mix(lamp, wb.w * 0.8, far) * uNight * (0.8 + 0.3 * b.y / max(h.y, 0.1));
    c = mix(c, lInk, lPane);
    lRough = mix(lRough, 0.12, lPane);
  }
  diffuseColor.rgb = c;
  #ifdef STANDARD
    roughnessFactor = lRough;
    metalnessFactor = lMetal;
  #endif`,
    fragmentEmissive: `
  if (dot(lBend, lBend) > 0.0) normal = normalize((viewMatrix * vec4(normalize(lN + lBend), 0.0)).xyz);
  float lMirror = max(lShine, lPane);
  if (lMirror > 0.001) {
    vec3 v = normalize(lP - cameraPosition);
    vec3 n = normalize(lN + lBend + lPane * (vec3(lHash(floor(vU)), lHash(floor(vU) + 3.0), lHash(floor(vU) + 5.0)) - 0.5) * 0.04);
    vec3 r = reflect(v, n);
    float f = lMirror * (0.10 + 0.8 * pow(1.0 - clamp(-dot(v, n), 0.0, 1.0), 4.0));
    float down = smoothstep(0.02, -0.12, r.y);
    vec3 sky = textureCube(uEnvMap, vec3(r.x, abs(r.y) * 0.5 + 0.02, r.z)).rgb * mix(vec3(1.0), vec3(0.52, 0.48, 0.42), down);
    diffuseColor.rgb *= 1.0 - f;
    totalEmissiveRadiance += sky * f * 0.85;
  }
  totalEmissiveRadiance += lGlow + mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.86, 0.66), lHash(floor(vU) + 21.0)) * lLit * lPane * 0.42;`,
  });
}


/**
 * Additive light: instanced quads, either a glow facing the camera or a beam from a lamp.
 * Instance attributes: `aPos` (xyz, size or length), `aCol` (rgb, day), `aDir` (heading of the beam at time 0 or, for a glow, of
 * the lamp's beams; `day` < 0: −1 − number of the lighthouse, whose heading of now is in `uTurn`; kind 0 glow, 1 beam, 2 glow of a turning lamp; number of beams; half angle).
 */
export function lightMaterial(ctx) {
  const { glsl, uniforms: u } = ctx.gfx;
  return new ShaderMaterial({
    name: 'landmarks.light', transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    uniforms: { uCamPos: u.uCamPos, uFogDensity: u.uFogDensity, uFogColor: u.uFogColor, uNight: u.uNight, uHaze: { value: 0 }, uTurn: { value: new Vector4() } },
    vertexShader: `
attribute vec4 aPos; attribute vec4 aCol; attribute vec4 aDir;
uniform vec3 uCamPos; uniform float uNight; uniform float uHaze; uniform vec4 uTurn;
varying vec2 vP; varying vec4 vC; varying float vKind; varying vec3 worldPos; varying float vNear;
void main() {
  vKind = aDir.y; vP = position.xy; vNear = 1.0;
  vec3 at = aPos.xyz;
  int tower = int(-aCol.a - 0.5);                    // lighthouses: which of the headings turns this one
  float heading = aDir.x + (tower == 0 ? uTurn.x : tower == 1 ? uTurn.y : tower == 2 ? uTurn.z : uTurn.w);
  vec3 look = at - uCamPos;
  float dist = length(look);
  float power = mix(smoothstep(0.05, 0.6, uNight), 1.0, max(aCol.a, 0.0));
  if (aDir.y > 0.5 && aDir.y < 1.5) {                 // beam: a long blade turned towards the camera round its axis
    vec3 axis = vec3(sin(heading), -0.006, -cos(heading));
    float s = position.x * 0.5 + 0.5;
    vec3 p = at + axis * s * aPos.w;
    vec3 side = normalize(cross(axis, p - uCamPos) + vec3(0.0, 1e-4, 0.0));
    worldPos = p + side * position.y * (0.45 + s * aPos.w * aDir.w);
    float along = abs(dot(normalize(p - uCamPos), axis));
    vNear = (1.0 - 0.75 * along * along) * smoothstep(1.0, 12.0, distance(p, uCamPos));
    power *= 0.55 + 2.2 * uHaze;
  } else {
    if (aDir.y > 1.5) {                              // flares while a beam sweeps over the camera
      float bearing = atan(-look.x, look.z);
      float turn = abs(fract((bearing - heading) / 6.2831853 * aDir.z + 0.5) - 0.5) / aDir.z * 6.2831853;
      power *= 0.12 + 2.4 * exp(-turn * turn / 0.006);
    }
    float size = max(aPos.w, dist * (aDir.y > 1.5 ? 0.012 : 0.0035));
    vec3 f = look / max(dist, 0.01);
    vec3 right = normalize(vec3(-f.z, 0.0, f.x) + vec3(1e-5, 0.0, 0.0));
    vec3 up = cross(right, f);
    worldPos = at + (right * position.x + up * position.y) * size - f * min(0.5, dist * 0.3);
    // The eye is used to the night: from near a wide glow would burn out half the picture.
    power *= smoothstep(0.4, 3.0, dist) * (aDir.y > 1.5 ? 1.0 : mix(0.05, 0.30, smoothstep(aPos.w * 2.0, aPos.w * 16.0, dist)));
  }
  vC = vec4(aCol.rgb * power, 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}`,
    fragmentShader: `
${glsl.fogPars}
varying vec2 vP; varying vec4 vC; varying float vKind; varying vec3 worldPos; varying float vNear;
void main() {
  float a;
  if (vKind > 0.5 && vKind < 1.5) {
    float s = vP.x * 0.5 + 0.5;
    a = pow(max(0.0, 1.0 - abs(vP.y)), 1.6) * (1.0 - s) * (1.0 - s) * vNear * smoothstep(0.0, 0.01, s);
  } else {
    float r = length(vP);
    a = r < 1.0 ? pow(1.0 - r, 2.6) + 1.5 * smoothstep(0.16, 0.05, r) : 0.0;
  }
  float d = uFogDensity * distance(worldPos, uCamPos);
  vec3 color = vC.rgb * a * exp(-d * d);
  if (max(color.r, max(color.g, color.b)) < 0.0005) discard;
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}
