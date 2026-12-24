/**
 * The materials of the characters: near (one skinned mesh a person), and the instanced figures for the
 * middle and the far distance, which take pose, colours and lengths from the pose texture.
 * Events: none. Knobs: `uChFine` 0: no relief of cloth and skin (`ctx.gfx.litMaterial` gives Lambert on Low, which never has it).
 */
import { BIT, CROWD_BONES, CROWD_WOUNDS, LOOK, PARAM, POSE_WIDTH } from './mesh/crowd.js';
import { UV_STEP } from './mesh/builder.js';
import { DETAIL_LAYERS, FACE, PERIOD } from './mesh/detail.js';
import { WOUNDS } from './injury.js';
import { BONE_COUNT } from './skeleton.js';

/** Behind the bones in the bone texture of a person: one texel for each wound, its place in the bind pose; radius in mm + how dry it is, 0…0.99. */
export const BONE_TEXELS = BONE_COUNT * 4 + WOUNDS;

/** Screen-door transparency: `fade` 1 = solid. */
const DITHER = `
  if (vChFade < 0.99) {
    vec2 chCell = mod(gl_FragCoord.xy, 4.0);
    float chT = mod(chCell.x * 5.0 + chCell.y * 11.0 + floor(chCell.y * 0.5) * 2.0 + 0.5, 16.0) / 16.0;
    if (vChFade <= chT + 0.02) discard;
  }`;
const f = (x) => { const t = String(x); return /[.e]/.test(t) ? t : t + '.0'; };
const BLOOD = `
vec3 chBlood(vec3 base, float cover, float dry) { return mix(base, mix(vec3(0.24, 0.006, 0.008), vec3(0.045, 0.009, 0.007), dry), cover); }`;

/**
 * Vertex colours, patterns, relief, skin, hair and wounds. Solid people have no `discard`; `fading` is the same with the screen door.
 * @param {{ detail: { value }, fine: { value: number } }} u @returns {import('three').Material}
 */
export function nearMaterial(ctx, uTint, u, fading = false) {
  const m = ctx.gfx.litMaterial({ color: 0xFFFFFF, roughness: 0.85, metalness: 0 });
  ctx.gfx.extendMaterial(m, {
    key: fading ? 'characters.near.fading' : 'characters.near',
    uniforms: { uChTint: uTint, uChNight: ctx.gfx.uniforms.uNight, uChDetail: u.detail, uChFine: u.fine },
    vertexHead: `
attribute vec2 aUv;
attribute vec4 aColor;
attribute vec4 aTint;
attribute vec4 aMat;
varying vec2 vChUv;
varying vec4 vChColor;
varying vec4 vChTint;
varying vec4 vChMat;
varying vec4 vChRest;
varying vec3 vChDown;
${fading ? 'varying float vChFade;' : ''}`,
    vertexTransform: `
  vChUv = aUv / ${f(UV_STEP)}; vChColor = aColor; vChTint = aTint; vChMat = vec4(aMat.xy * 255.0, aMat.zw);
  vChRest = vec4(position, 0.0); vChDown = vec3(0.0);
  #ifdef USE_SKINNING
    vChRest.w = texelFetch(boneTexture, ivec2(1, 0), 0).w;
    ${fading ? 'vChFade = texelFetch(boneTexture, ivec2(0, 0), 0).w;' : ''}
    #ifdef STANDARD
      vChDown = normalMatrix * (skinMatrix * vec4(vec3(0.0, -1.0, 0.0) + normal * normal.y, 0.0)).xyz;
    #endif
  #endif`,
    fragmentHead: `
uniform vec3 uChTint;
uniform float uChNight;
uniform float uChFine;
uniform highp sampler2D boneTexture;
varying vec2 vChUv;
varying vec4 vChColor;
varying vec4 vChTint;
varying vec4 vChMat;
varying vec4 vChRest;
varying vec3 vChDown;
${fading ? 'varying float vChFade;' : ''}
float chLayer; float chSkin; float chHair; vec2 chSlope;
${BLOOD}
float chHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float chPattern(float id, vec2 uv) {
  vec2 w = max(fwidth(uv), vec2(1e-4));
  float k = 0.0; float mean = 0.0;
  if (id < 1.5) { float d = abs(fract(uv.y) - 0.5); k = smoothstep(0.25 - w.y, 0.25 + w.y, d); mean = 0.5; }
  else if (id < 2.5) { float d = abs(fract(uv.x) - 0.5); k = 1.0 - smoothstep(0.08 - w.x, 0.08 + w.x, d); mean = 0.16; }
  else if (id < 3.5) {
    vec2 d = abs(fract(uv) - 0.5);
    vec2 s = smoothstep(vec2(0.25) - w, vec2(0.25) + w, d);
    k = (s.x + s.y) * 0.5; k = k * 0.85 + 0.15 * step(0.46, max(d.x, d.y)); mean = 0.5;
  } else if (id < 4.5) {
    vec2 q = uv + vec2(0.5 * mod(floor(uv.y), 2.0), 0.0);
    float d = length(fract(q) - 0.5); k = 1.0 - smoothstep(0.2 - w.x, 0.2 + w.x, d); mean = 0.13;
  } else if (id < 5.5) {
    vec2 c = floor(uv * 1.6); vec2 f = fract(uv * 1.6) - 0.5; float h = chHash(c);
    f -= (vec2(h, chHash(c + 7.0)) - 0.5) * 0.35;
    float a = atan(f.y, f.x); float r = length(f); float petal = 0.21 + 0.09 * cos(a * 5.0 + h * 6.28);
    k = (1.0 - smoothstep(petal - w.x * 2.0, petal + w.x * 2.0, r)) * step(0.22, h);
    k *= 0.55 + 0.45 * smoothstep(0.05, 0.09, r); mean = 0.18;
  }
  return mix(k, mean, smoothstep(0.35, 0.9, max(w.x, w.y)));
}
#ifdef STANDARD
uniform mediump sampler2DArray uChDetail;
const float chPeriod[${DETAIL_LAYERS}] = float[${DETAIL_LAYERS}](${PERIOD.map(f).join(', ')});
// Light that has gone through the skin: past the edge of the shadow, red first. Hair: two bands of shine across the strands. Cloth: a little light on the nap.
void RE_Direct_Ch(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  float nl = dot(geometryNormal, directLight.direction);
  if (chSkin > 0.5) {
    vec3 wrap = max(vec3(0.0), (nl + vec3(0.36, 0.14, 0.1)) / vec3(1.36, 1.14, 1.1)) - max(0.0, nl);
    reflectedLight.directDiffuse += max(wrap, vec3(0.0)) * directLight.color * BRDF_Lambert(material.diffuseColor);
  } else if (chHair > 0.5) {
    vec3 t = normalize(vChDown + geometryNormal * chSlope.x * 0.35 + 1e-4); vec3 h = normalize(directLight.direction + geometryViewDir);
    float a = dot(t, h) - 0.06; float b = dot(t, h) + 0.12;
    float shine = 0.045 * pow(max(0.0, 1.0 - a * a), 90.0); float glow = 0.09 * pow(max(0.0, 1.0 - b * b), 22.0);
    reflectedLight.directSpecular += (vec3(shine) + glow * sqrt(material.diffuseColor)) * directLight.color * smoothstep(-0.25, 0.4, nl);
  } else {
    float edge = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
    reflectedLight.directDiffuse += 0.1 * edge * edge * edge * saturate(nl + 0.3) * directLight.color * (0.3 + 0.7 * material.diffuseColor) * step(0.7, material.roughness);
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Ch
#endif`,
    fragmentColor: `
${fading ? DITHER : ''}
  float chId = floor(vChMat.x / 16.0 + 0.01); chLayer = floor(vChMat.x - chId * 16.0 + 0.5); chSkin = 0.0; chHair = 0.0; chSlope = vec2(0.0);
  diffuseColor.rgb *= vChColor.rgb * vChColor.rgb; vec3 chTint2 = vChTint.rgb * vChTint.rgb;
  if (chId > 0.5 && chId < 5.5) diffuseColor.rgb = mix(diffuseColor.rgb, chTint2, chPattern(chId, vChUv * 1000.0 / max(1.0, vChMat.y)));
  #ifdef STANDARD
    float chRough = vChTint.a; vec2 chDx = dFdx(vChUv); vec2 chDy = dFdy(vChUv);
    if (chLayer == 1.0 || chLayer == 9.0) chSkin = 1.0;
    if (chLayer == 10.0) chHair = 1.0;
    if (chLayer == 1.0) {
      vec2 k = vec2(${f(1 / (2 * FACE.u))}, ${f(1 / (FACE.high - FACE.low))}); vec2 at = vec2(vChUv.x * k.x + 0.5, (vChUv.y - ${f(FACE.low)}) * k.y);
      if (abs(at.x - 0.5) < 0.5 && abs(at.y - 0.5) < 0.5) {
        vec4 d = textureGrad(uChDetail, vec3(at, 1.0), chDx * k, chDy * k);
        diffuseColor.rgb *= (1.0 + (d.b * 2.0 - 1.0) * 0.8) * (vec3(1.0) + vec3(0.05, -0.2, -0.17) * d.g);
        diffuseColor.rgb = mix(diffuseColor.rgb, chTint2, max(d.r * vChMat.w * 0.95, d.a * vChMat.z * 0.8));
        chRough = mix(chRough, 0.85, d.a * vChMat.z);
      }
    } else if (chLayer > 1.5 && uChFine > 0.5) {
      int i = int(chLayer); float k = 1.0 / chPeriod[i]; float px = max(dot(chDx, chDx), dot(chDy, chDy)) * k * k;
      if (px < 0.0025) {                                       // coarser than a twentieth of the picture: nothing left to see
        vec4 d = textureGrad(uChDetail, vec3(vChUv * k, chLayer), chDx * k, chDy * k); float on = 1.0 - smoothstep(0.0006, 0.0025, px);
        chSlope = (d.rg * 2.0 - 1.0) * on; diffuseColor.rgb *= 1.0 + (d.b * 2.0 - 1.0) * 0.9 * on; chRough += (d.a - 0.5) * 0.6 * on;
      }
    }
    if (chSkin + chHair < 0.5 && vChMat.z + vChMat.w > 0.01) {
      const float k = ${f(1 / PERIOD[0])}; vec4 d = textureGrad(uChDetail, vec3(vChUv * k, 0.0), chDx * k, chDy * k);
      chSlope += (d.rg * 2.0 - 1.0) * vChMat.w * 1.25 + vec2((d.b * 2.0 - 1.0) * vChMat.z * 1.2, 0.0);
    }
    roughnessFactor = clamp(chRough, 0.05, 1.0);
  #endif
  diffuseColor.rgb *= vChColor.a;
  if (vChRest.w > 0.5) {
    float cover = 0.0; float dry = 0.0; float hole = 0.0;
    for (int i = 0; i < ${WOUNDS}; i++) {
      if (float(i) > vChRest.w - 0.5) break;
      vec4 w = texelFetch(boneTexture, ivec2(${BONE_COUNT * 4} + i, 0), 0); vec3 d = vChRest.xyz - w.xyz; float r = floor(w.w) * 0.001;
      if (d.y < 0.0) d.y *= 0.55;                              // it runs down
      float l = length(d) / r + 0.32 * sin(d.x * 190.0 + d.z * 230.0) * sin(d.y * 130.0 + float(i) * 2.0); float c = 1.0 - smoothstep(0.62, 1.0, l);
      if (c > cover) { cover = c; dry = fract(w.w); } hole = max(hole, 1.0 - smoothstep(0.16, 0.26, length(vChRest.xyz - w.xyz) / r));
    }
    diffuseColor.rgb = chBlood(diffuseColor.rgb, cover * 0.94, max(dry, hole * 0.8));
    #ifdef STANDARD
      roughnessFactor = mix(roughnessFactor, mix(0.18, 0.7, dry), cover);
    #endif
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, uChTint, dot(uChTint, vec3(0.3333)) > 0.0 ? 0.6 : 0.0);`,
    // Here the normal is ready and no light has been added yet.
    fragmentEmissive: `
  #ifdef STANDARD
    if (dot(chSlope, chSlope) > 1e-5) {
      vec3 a = dFdx(-vViewPosition); vec3 b = dFdy(-vViewPosition); vec3 p = cross(b, normal); vec3 q = cross(normal, a);
      vec3 t = p * chDx.x + q * chDy.x; vec3 s = p * chDx.y + q * chDy.y; float l = max(dot(t, t), dot(s, s));
      if (l > 0.0) normal = normalize(normal + (t * chSlope.x + s * chSlope.y) * inversesqrt(l));
    }
  #endif
  if (chId > 5.5) totalEmissiveRadiance += diffuseColor.rgb * 0.12 * uChNight;`,
  });
  return ctx.gfx.registerMaterial(m);
}

/** @param {{ value: import('three').Texture }} uPose @returns {import('three').Material} for an InstancedMesh with `aSlot` */
export function crowdMaterial(ctx, uPose, uTint) {
  const m = ctx.gfx.litMaterial({ color: 0xFFFFFF, roughness: 0.85, metalness: 0 });
  const look = (n) => `chT(${CROWD_BONES * 3 + n})`;
  ctx.gfx.extendMaterial(m, {
    key: 'characters.crowd',
    uniforms: { uPose, uChTint: uTint },
    vertexHead: `
uniform highp sampler2D uPose;
attribute vec4 aSel;
attribute vec3 aBit;
attribute vec2 aBone;
attribute vec2 aWeight;
attribute float aSlot;
varying vec3 vChA;
varying vec3 vChB;
varying vec2 vChV;
varying float vChFade;
varying float vChBlood;
vec4 chT(int x) { return texelFetch(uPose, ivec2(x, int(aSlot + 0.5)), 0); }
vec3 chColor(float i) { return texelFetch(uPose, ivec2(${CROWD_BONES * 3} + int(i + 0.5), int(aSlot + 0.5)), 0).rgb; }`,
    // Pose rows are 3 × 4 matrices from the reference body to the person's present pose.
    vertexTransform: `
  float chFlags = ${look(PARAM.flags)}.w;
  bool chOn = aBit.x < 0.5 || mod(floor(chFlags / exp2(aBit.x)), 2.0) > 0.5;
  vec3 chP = position;
  if (abs(aBit.x - ${BIT.skirt}.0) < 0.5) chP.y = mix(1.05, ${look(PARAM.skirt)}.w, aSel.w);
  chP.xz += normalize(position.xz - vec2(sign(position.x) * (aBit.y < 0.7 ? 0.09 : 0.0), 0.0) + 1e-5) * aBit.y * ${look(PARAM.girth)}.w * smoothstep(0.35, 0.9, position.y);
  ivec2 chB = ivec2(aBone + 0.5) * 3;
  vec4 chR0 = chT(chB.x) * aWeight.x + chT(chB.y) * aWeight.y;
  vec4 chR1 = chT(chB.x + 1) * aWeight.x + chT(chB.y + 1) * aWeight.y;
  vec4 chR2 = chT(chB.x + 2) * aWeight.x + chT(chB.y + 2) * aWeight.y;
  vec4 chH = vec4(chP, 1.0);
  transformed = chOn ? vec3(dot(chR0, chH), dot(chR1, chH), dot(chR2, chH)) : vec3(0.0, -50.0, 0.0);
  #if defined(LAMBERT) || defined(STANDARD)
    vec3 chN = vec3(dot(chR0.xyz, normal), dot(chR1.xyz, normal), dot(chR2.xyz, normal));
    #ifdef USE_INSTANCING
      chN = mat3(instanceMatrix) * chN;
    #endif
    transformedNormal = normalMatrix * normalize(chN);
    #ifndef FLAT_SHADED
      vNormal = normalize(transformedNormal);
    #endif
  #endif
  vChA = chColor(aSel.x) * aBit.z; vChB = chColor(aSel.y) * aBit.z;
  vChV = vec2(aSel.w, aSel.z > 6.5 ? 1000.0 : chT(${CROWD_BONES * 3} + int(aSel.z + 0.5)).w);
  vChFade = ${look(PARAM.fade)}.w; vChBlood = 0.0;
  for (int i = 0; i < ${CROWD_WOUNDS}; i++) { vec4 w = chT(${CROWD_BONES * 3 + 8} + i); if (w.w > 0.0) vChBlood = max(vChBlood, 1.0 - smoothstep(w.w, w.w * 2.2, distance(position, w.xyz))); }`,
    fragmentHead: `
uniform vec3 uChTint;
varying vec3 vChA;
varying vec3 vChB;
varying vec2 vChV;
varying float vChFade;
varying float vChBlood;`,
    fragmentColor: `
${DITHER}
  diffuseColor.rgb = vChV.x < vChV.y ? vChA : vChB;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.007, 0.008), vChBlood * 0.9);
  diffuseColor.rgb = mix(diffuseColor.rgb, uChTint, dot(uChTint, vec3(0.3333)) > 0.0 ? 0.6 : 0.0);`,
  });
  return ctx.gfx.registerMaterial(m);
}

export { LOOK, POSE_WIDTH };
