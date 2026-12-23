/**
 * The three materials of the characters: near (one skinned mesh a person), and the instanced figures for the
 * middle and the far distance, which take pose, colours and lengths from the pose texture.
 * Events: none. Knobs: none (`ctx.gfx.litMaterial` gives Lambert on Low).
 */
import { BIT, CROWD_BONES, LOOK, PARAM, POSE_WIDTH } from './mesh/crowd.js';

/** Screen-door transparency: `fade` 1 = solid. */
const DITHER = `
  if (vChFade < 0.99) {
    vec2 chCell = mod(gl_FragCoord.xy, 4.0);
    float chT = mod(chCell.x * 5.0 + chCell.y * 11.0 + floor(chCell.y * 0.5) * 2.0 + 0.5, 16.0) / 16.0;
    if (vChFade <= chT + 0.02) discard;
  }`;

/** @returns {import('three').Material} vertex colours, patterns, roughness by vertex */
export function nearMaterial(ctx, uTint) {
  const m = ctx.gfx.litMaterial({ color: 0xFFFFFF, vertexColors: true, roughness: 0.85, metalness: 0 });
  ctx.gfx.extendMaterial(m, {
    key: 'characters.near',
    uniforms: { uChTint: uTint, uChNight: ctx.gfx.uniforms.uNight },
    vertexHead: `
attribute vec2 aPatUv;
attribute vec2 aMat;
attribute vec3 aTint;
varying vec2 vChUv;
varying vec2 vChMat;
varying vec3 vChTint;
varying float vChFade;`,
    vertexTransform: `
  vChUv = aPatUv; vChMat = aMat; vChTint = aTint;
  #ifdef USE_SKINNING
    vChFade = texelFetch(boneTexture, ivec2(0, 0), 0).w;
  #else
    vChFade = 1.0;
  #endif`,
    fragmentHead: `
uniform vec3 uChTint;
uniform float uChNight;
varying vec2 vChUv;
varying vec2 vChMat;
varying vec3 vChTint;
varying float vChFade;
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
}`,
    fragmentColor: `
${DITHER}
  float chId = floor(vChMat.y + 0.5);
  if (chId > 0.5 && chId < 5.5) diffuseColor.rgb = mix(diffuseColor.rgb, vChTint, chPattern(chId, vChUv));
  diffuseColor.rgb = mix(diffuseColor.rgb, uChTint, dot(uChTint, vec3(0.3333)) > 0.0 ? 0.6 : 0.0);
  #ifdef STANDARD
    roughnessFactor = vChMat.x;
  #endif`,
    fragmentEmissive: `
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
attribute vec2 aBit;
attribute vec2 aBone;
attribute vec2 aWeight;
attribute float aSlot;
varying vec3 vChA;
varying vec3 vChB;
varying vec2 vChV;
varying float vChFade;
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
  vChA = chColor(aSel.x); vChB = chColor(aSel.y);
  vChV = vec2(aSel.w, aSel.z > 6.5 ? 1000.0 : chT(${CROWD_BONES * 3} + int(aSel.z + 0.5)).w);
  vChFade = ${look(PARAM.fade)}.w;`,
    fragmentHead: `
uniform vec3 uChTint;
varying vec3 vChA;
varying vec3 vChB;
varying vec2 vChV;
varying float vChFade;`,
    fragmentColor: `
${DITHER}
  diffuseColor.rgb = vChV.x < vChV.y ? vChA : vChB;
  diffuseColor.rgb = mix(diffuseColor.rgb, uChTint, dot(uChTint, vec3(0.3333)) > 0.0 ? 0.6 : 0.0);`,
  });
  return ctx.gfx.registerMaterial(m);
}

export { LOOK, POSE_WIDTH };
