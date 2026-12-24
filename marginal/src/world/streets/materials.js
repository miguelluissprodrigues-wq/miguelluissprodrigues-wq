/**
 * Materials of the streets (DESIGN 4.4): one shader for everything solid, one for see-through panels, one for the props,
 * and unlit ones for wires, pools of lamplight and the glow of lamps.
 *
 * `detail`: 0 distant (LOD1), 1 near on Low, 2 near elsewhere (relief in the light).
 */
import {
  AddEquation, Color, CustomBlending, DoubleSide, DstColorFactor, OneFactor, OneMinusDstColorFactor, ShaderMaterial, Vector2, Vector4, ZeroFactor,
} from 'three';
import { SODIUM as SODIUM_HEX, WARM as WARM_HEX } from './lamps.js';
import { CODE } from './writer.js';
import { P } from './modelwriter.js';

/** Metres that a line may be drawn wider on either side, far away. */
const WIDEN = '3.0';
/** Real lights the lamps may ask for: length of `uStrReal`. */
export const REAL = 4;
const WARM = new Color(WARM_HEX);
const SODIUM = new Color(SODIUM_HEX);

/** Uniforms shared by all materials of the system. */
export function sharedUniforms(ctx, detail, atlas) {
  const { uniforms } = ctx.gfx;
  return {
    uNight: uniforms.uNight, uTime: uniforms.uTime, uCamPos: uniforms.uCamPos, uFogColor: uniforms.uFogColor, uFogDensity: uniforms.uFogDensity,
    uStrDetail: { value: detail }, uStrAtlas: { value: atlas },
    uStrWarm: { value: WARM }, uStrSodium: { value: SODIUM },
    /** Lamps that hold a real light: x, z, share taken over by it, radius. */
    uStrReal: { value: Array.from({ length: REAL }, () => new Vector4(1e6, 1e6, 0, 1)) },
    /** Pixel size at 1 m: 2 · tan(fov / 2) / height. */
    uStrPixel: { value: 0.0015 },
    /** Distances: draped pools fade out from x to y, flat ones out from z to w; glow until w. */
    uStrReach: { value: new Vector4(250, 320, 700, 1000) },
    /** Factors on the reach of the near and of the far models of furniture. */
    uStrStand: { value: new Vector2(1, 1) },
    uStrGain: { value: new Vector4(1, 1, 1, 1) },   // pools, glow, walls, heads (debugging and tuning)
  };
}

const LAMP_ON = `
float lampOn(float seed, float night) { float t = 0.1 + 0.5 * seed; return smoothstep(t, t + 0.04, night); }
`;

/** Relief: tilts \`normal\` (view space) by the slope of \`strH\` (metres), measured on the screen. */
const RELIEF = `
  if (strBump > 0.0) {
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec3 g = sign(det) * (dFdx(strH) * r1 + dFdy(strH) * r2);
    normal = normalize(abs(det) * normal - strBump * g);
  }`;

const head = (detail) => `
#define STR_DETAIL ${detail}
uniform sampler2D uStrDetail; uniform float uNight; uniform vec3 uStrWarm; uniform vec3 uStrSodium; uniform vec4 uStrGain;
varying vec3 vStrTint; flat varying vec2 vStrLook; varying vec2 vStrMore; varying vec3 vStrN;
float strH = 0.0; float strBump = 0.0; vec3 strAlbedo;`;

/** Everything solid; expects \`vStr*\`. Codes of \`CODE\`. */
const SOLID = `
{
  vec3 wp = vGfxWorldPos;
  vec3 n = normalize(vStrN);
  int code = int(vStrLook.x + 0.5);
  float seed = vStrLook.y / 255.0;
  float foot = vStrMore.y * 0.02;
  vec3 c = vStrTint;
  float rough = 0.9, metal = 0.0;
  float away = distance(wp, cameraPosition);
  bool level = abs(n.y) > 0.6;
  vec2 t = normalize(vec2(n.z, -n.x) + vec2(1e-5, 0.0));
  vec2 uv = level ? wp.xz : vec2(dot(wp.xz, t), wp.y);
  #if STR_DETAIL > 0
    vec4 big = texture2D(uStrDetail, uv * 0.09 + seed * vec2(3.7, 1.9));
    vec4 fine = texture2D(uStrDetail, uv * 0.75);
    float close = smoothstep(70.0, 25.0, away);
  #else
    vec4 big = texture2D(uStrDetail, uv * 0.045 + seed);
    vec4 fine = vec4(0.5, 0.5, 0.5, 0.8);
    float close = 0.0;
  #endif
  if (code == ${CODE.RENDER}) {
    // Whitewash: soft blotches, rain streaks below the coping, dirt splashed up from the ground.
    float streak = texture2D(uStrDetail, vec2(uv.x * 0.55, uv.y * 0.035 + seed)).r;
    c *= 0.93 + 0.12 * big.g;
    c *= 1.0 - 0.13 * smoothstep(0.52, 0.8, streak) * smoothstep(0.2, 1.4, foot);
    c = mix(c, vec3(0.31, 0.27, 0.2), 0.42 * smoothstep(0.42, 0.0, foot - 0.22 * big.g) * (0.55 + 0.45 * fine.g));
    strH = 0.004 * fine.r; strBump = close * 0.6;
  } else if (code == ${CODE.RUBBLE}) {
    vec4 s = texture2D(uStrDetail, uv * vec2(0.36, 0.42) + seed);
    float joint = 1.0 - s.a;
    c *= mix(vec3(0.72, 0.7, 0.66), vec3(1.16, 1.1, 0.98), s.b) * (0.86 + 0.28 * big.g) * (0.92 + 0.16 * fine.r);
    c = mix(c, c * vec3(0.52, 0.5, 0.47), joint);
    c = mix(c, vec3(0.2, 0.2, 0.12), 0.35 * smoothstep(0.35, 0.0, foot));
    strH = 0.03 * s.a + 0.004 * fine.r; strBump = close;
    rough = 0.95;
  } else if (code == ${CODE.GRANITE}) {
    // Kerb stones of a metre; the seed is their direction, so that joints run over face, edge and top.
    float a = seed * 3.14159265;
    float run = dot(wp.xz, vec2(cos(a), sin(a)));
    float px = fwidth(run);
    float sharp = smoothstep(0.12, 0.02, px);
    float stone = fract(sin(floor(run) * 12.9898 + seed * 37.0) * 43758.5453);
    c *= (0.8 + 0.42 * fine.r) * mix(1.0, 0.86 + 0.26 * stone, sharp);
    c *= 1.0 - 0.42 * smoothstep(0.5 - 0.01 - px, 0.5 - 0.003, abs(fract(run) - 0.5)) * sharp;
    if (abs(n.y) < 0.2) c *= 0.82;
    else if (n.y < 0.98) c *= 1.0 + 0.12 * close;       // the arris is worn bright
    rough = 0.78;
  } else if (code == ${CODE.GUTTER}) {
    // Two rows of setts with dirt in the joints, along the kerb.
    float a = seed * 3.14159265;
    vec2 p = vec2(dot(wp.xz, vec2(cos(a), sin(a))), dot(wp.xz, vec2(-sin(a), cos(a)))) / 0.125;
    p.x += 0.5 * step(1.0, mod(p.y, 2.0));
    vec2 cell = floor(p);
    vec2 px = fwidth(p);
    vec2 f = abs(fract(p) - 0.5);
    float sharp = smoothstep(0.7, 0.2, max(px.x, px.y));
    float joint = max(smoothstep(0.43 - px.x, 0.47, f.x), smoothstep(0.43 - px.y, 0.47, f.y)) * sharp;
    c *= (0.8 + 0.3 * big.g) * mix(1.0, 0.78 + 0.44 * fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453), sharp);
    c = mix(c, vec3(0.045, 0.042, 0.036), 0.75 * joint);
    rough = 0.8;
  } else if (code == ${CODE.CONCRETE}) {
    c *= 0.84 + 0.3 * big.g;
    c *= 0.95 + 0.1 * fine.r;
    if (!level) {
      float px = fwidth(uv.y) + fwidth(uv.x);
      vec2 f = abs(fract(uv / vec2(2.4, 1.2)) - 0.5);
      c *= 1.0 - 0.2 * max(smoothstep(0.494 - px, 0.498, f.x), smoothstep(0.488 - px, 0.496, f.y)) * smoothstep(0.1, 0.02, px);
      float streak = texture2D(uStrDetail, vec2(uv.x * 0.4, uv.y * 0.03)).r;
      c *= 1.0 - 0.22 * smoothstep(0.5, 0.8, streak);
    }
    strH = 0.003 * fine.r; strBump = close * 0.5;
  } else if (code == ${CODE.HEDGE}) {
    vec4 a = texture2D(uStrDetail, uv * 1.15);
    vec4 b = texture2D(uStrDetail, uv.yx * 0.62 + 0.37);
    float leaf = a.b * 0.6 + b.b * 0.4;
    float deep = min(a.a, 0.35 + b.a);
    c *= mix(0.5, 1.5, leaf) * mix(0.42, 1.0, deep) * (0.8 + 0.4 * big.g);
    c = mix(c, c * vec3(1.5, 1.35, 0.9), 0.35 * smoothstep(0.75, 1.0, leaf));
    strH = 0.05 * deep + 0.03 * leaf; strBump = close * 0.9;
    rough = 0.8;
  } else if (code == ${CODE.METAL}) {
    c *= 0.9 + 0.2 * fine.b;
    rough = 0.48; metal = 0.55;
  } else if (code == ${CODE.WOOD}) {
    float a = seed * 3.14159265;
    vec2 along = vec2(cos(a), sin(a));
    float run = level ? dot(wp.xz, along) : uv.x;
    float px = fwidth(run);
    float plank = floor(run / 0.145);
    float edge = abs(fract(run / 0.145) - 0.5);
    c *= 0.72 + 0.5 * fract(sin(plank * 12.9898) * 43758.5453) * smoothstep(0.12, 0.03, px) + 0.25 * smoothstep(0.03, 0.12, px);
    c *= 0.85 + 0.3 * fine.r;
    c *= 1.0 - 0.6 * smoothstep(0.5 - 0.04 - 3.0 * px, 0.5 - 0.02, edge) * smoothstep(0.1, 0.02, px);
    rough = 0.85;
  } else if (code == ${CODE.RAIL}) {
    if (level) { c = vec3(0.5, 0.49, 0.47); rough = 0.3; metal = 0.85; }
    else c *= 0.75 + 0.5 * fine.r;
  } else if (code == ${CODE.MARK}) {
    // Paint worn by wheels: thin where the grain of the asphalt stands out.
    float worn = 0.55 * big.g + 0.45 * fine.g;
    c *= 0.86 + 0.16 * fine.r;
    c = mix(c, vec3(0.15, 0.15, 0.15), smoothstep(0.55, 0.78, worn + 0.18 * (fine.r - 0.5)) * 0.62);
    c *= 1.0 + 0.7 * uNight;                         // glass beads send light back to the driver
    rough = 0.62;
  } else if (code == ${CODE.TACTILE}) {
    vec2 q = fract(wp.xz / 0.1) - 0.5;
    float px = fwidth(wp.x) + fwidth(wp.z);
    c *= 0.9 + 0.25 * smoothstep(0.32, 0.2, length(q)) * smoothstep(0.08, 0.02, px);
    c *= 0.85 + 0.25 * big.g;
  } else if (code == ${CODE.COPING}) {
    c *= 0.84 + 0.26 * big.g + 0.08 * (fine.r - 0.5);
    float run = level ? dot(wp.xz, t) : uv.x;
    if (!level) c *= 1.0 - 0.3 * smoothstep(0.488, 0.497, abs(fract(uv.x / 0.8) - 0.5)) * smoothstep(0.08, 0.02, fwidth(uv.x));
    rough = 0.85;
  } else {
    c *= 0.92 + 0.14 * big.g;
    rough = 0.7;
  }
  strAlbedo = c;
  diffuseColor.rgb = c;
  #ifdef STANDARD
    roughnessFactor = rough; metalnessFactor = metal;
  #endif
}`;

const VERTEX_HEAD = `
attribute vec4 aTint; attribute vec4 aLook;
varying vec3 vStrTint; flat varying vec2 vStrLook; varying vec2 vStrMore; varying vec3 vStrN;`;
const VERTEX = 'vStrTint = pow(aTint.rgb, vec3(2.2)); vStrLook = aLook.xy; vStrMore = aLook.zw; vStrN = normal;';

/** Lamplight stored in the vertices. */
const LAMPLIT = `
  totalEmissiveRadiance += strAlbedo * mix(uStrWarm, uStrSodium, 0.4) * (vStrMore.x / 255.0) * smoothstep(0.15, 0.6, uNight) * 0.5 * uStrGain.z;`;

function solid(ctx, shared, detail, params, extra = {}) {
  const { gfx } = ctx;
  return gfx.extendMaterial(gfx.registerMaterial(gfx.litMaterial({ roughness: 0.9, ...params })), {
    key: `streets.solid.${detail}${extra.key || ''}`,
    uniforms: shared,
    vertexHead: VERTEX_HEAD + (extra.vertexHead || ''),
    vertexTransform: VERTEX + (extra.vertex || ''),
    fragmentHead: head(detail) + (extra.head || ''),
    fragmentColor: SOLID + (extra.color || ''),
    fragmentEmissive: (detail > 1 ? RELIEF : '') + LAMPLIT + (extra.emissive || ''),
  });
}

/** Walls, kerb stones, decks, rails. `far`: sheets seen from both sides. */
export const solidMaterial = (ctx, shared, detail, far = false) => solid(ctx, shared, detail, far ? { side: DoubleSide } : {}, { key: far ? '.sheet' : '' });

/**
 * Paint on the road. Every line, bar and stroke is a box (`aSpan`, `aAxis`) that is drawn at least a pixel wide and long and
 * as much fainter as it was widened, with soft edges: a line stays a line at any distance instead of breaking into dots.
 */
export function markMaterial(ctx, shared, detail) {
  return solid(ctx, shared, Math.min(detail, 1), {
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }, {
    key: detail < 2 ? '.mark.low' : '.mark',
    vertexHead: 'attribute vec4 aSpan; attribute vec4 aAxis; uniform float uStrPixel; varying vec4 vStrSpan;',
    vertex: `
{
  vStrSpan = aSpan * 0.001;
  // Along the box and across it, in the plane of the ground.
  float up = max(normal.y, 0.3);
  vec3 along = vec3(aAxis.x, -(normal.x * aAxis.x + normal.z * aAxis.y) / up, aAxis.y);
  vec3 across = vec3(-aAxis.y, (normal.x * aAxis.y - normal.z * aAxis.x) / up, aAxis.x);
  vec3 q = (viewMatrix * modelMatrix * vec4(transformed, 1.0)).xyz;
  if (q.z < -0.2) {
    vec3 a = mat3(viewMatrix) * along, b = mat3(viewMatrix) * across;
    float k = 1.0 / (q.z * q.z * uStrPixel);
    vec2 pa = (q.xy * a.z - a.xy * q.z) * k, pb = (q.xy * b.z - b.xy * q.z) * k;       // pixels per metre
    float turn = max(abs(pa.x * pb.y - pa.y * pb.x), 1e-9);
    vec2 px = vec2(length(pb), length(pa)) / turn;      // metres along and across that a pixel covers
    vec2 half_ = vec2(0.5 * (vStrSpan.x + vStrSpan.y), vStrSpan.w);
    vec2 more = min(max(half_, 0.5 * px) + 0.5 * px - half_, vec2(${WIDEN}));
    if (vStrSpan.x < 0.003) { transformed -= along * more.x; vStrSpan.x -= more.x; vStrSpan.y += more.x; }
    else if (vStrSpan.y < 0.003) { transformed += along * more.x; vStrSpan.y -= more.x; vStrSpan.x += more.x; }
    if (abs(vStrSpan.z) > vStrSpan.w - 0.003) { float o = sign(vStrSpan.z) * more.y; transformed += across * o; vStrSpan.z += o; }
  }
}`,
    head: `varying vec4 vStrSpan;
float strCover(float at, float half_) {
  float px = max(length(vec2(dFdx(at), dFdy(at))), 1e-5);
  return clamp((max(half_, 0.5 * px) - abs(at)) / px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * half_ / px);
}`,
    // Low blends finished colours, where half a line over asphalt looks fainter than half.
    color: 'diffuseColor.a = strCover(0.5 * (vStrSpan.x - vStrSpan.y), 0.5 * (vStrSpan.x + vStrSpan.y)) * strCover(vStrSpan.z, vStrSpan.w);' + (detail < 2 ? ' diffuseColor.a = pow(diffuseColor.a, 0.65);' : ''),
    // What comes back from the driver's own headlamps.
    emissive: 'totalEmissiveRadiance += strAlbedo * uNight * 0.018 * smoothstep(60.0, 8.0, distance(vGfxWorldPos, cameraPosition));',
  });
}

/** Fences and railings: bars and wires as shares of a pixel, so that they turn into a veil and never shimmer. */
export function panelMaterial(ctx, shared, detail) {
  return solid(ctx, shared, Math.min(detail, 1), { side: DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true }, {
    key: '.panel',
    vertexHead: 'attribute vec2 aUv; varying vec2 vStrUv;',
    vertex: 'vStrUv = aUv * 0.01;',
    head: `varying vec2 vStrUv;
float strBar(float x, float every, float half_, float px) { return clamp((half_ - abs(fract(x / every + 0.5) - 0.5) * every) / px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * half_ / px); }`,
    color: `
{
  vec2 px = max(fwidth(vStrUv), vec2(1e-4));
  float a;
  if (vStrLook.x < 0.5) {
    a = max(strBar(vStrUv.x, 0.05, 0.0024, px.x), strBar(vStrUv.y, 0.2, 0.003, px.y));
    #if STR_DETAIL < 2
      a = max(a, 0.0);
    #endif
  } else {
    a = max(strBar(vStrUv.x, 0.115, 0.009, px.x), clamp((0.022 - abs(vStrUv.y - 0.05)) / px.y + 0.5, 0.0, 1.0));
  }
  // Seen at a slant the bars close up.
  float facing = abs(dot(normalize(cameraPosition - vGfxWorldPos), normalize(vStrN)));
  a = 1.0 - pow(1.0 - min(a, 0.98), 1.0 / max(facing, 0.12) * 0.75 + 0.25);
  diffuseColor.a = a;
}`,
  });
}

/** Street furniture: instanced, colours per vertex, signs from the atlas, lamps and lenses that shine. */
export function propMaterial(ctx, shared, detail, glass = false, standing = false) {
  const { gfx } = ctx;
  // Of the batch of things that stand still (stands.js): what is too near or too far is left out here, by the measure of `PropMeshes`.
  const own = standing ? {
    head: 'attribute vec4 aTint; attribute vec4 aStand; attribute vec4 aFoot; uniform vec2 uStrStand;',
    code: `
  vStrTint = pow(aTint.rgb / 255.0, vec3(2.2));
  vStrCode = vec2(aTint.a, 0.0); vStrUv = uv; vStrProp = aStand;
  float strNear = floor(aFoot.w / 256.0);
  float strAway = distance(position + aFoot.xyz * 0.001, cameraPosition);
  vStrUp = 1.0;
  if (strAway < strNear * uStrStand.x || strAway > (aFoot.w - 256.0 * strNear) * 4.0 * uStrStand.y) transformed = vec3(0.0);`,
  } : {
    head: 'attribute vec4 aTint; attribute vec4 aCode; attribute vec4 aProp; attribute vec3 aHue;',
    code: `
  vStrTint = pow(aTint.rgb, vec3(2.2));
  if (aCode.x > ${P.HUE}.0 - 0.5 && aCode.x < ${P.HUE}.0 + 0.5) vStrTint *= aHue;
  vStrCode = aCode.xy; vStrUv = uv; vStrProp = aProp; vStrUp = position.y;`,
  };
  const params = glass ? { transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.08, metalness: 0 } : { roughness: 0.7 };
  return gfx.extendMaterial(gfx.registerMaterial(gfx.litMaterial(params)), {
    key: `streets.${standing ? 'stand' : 'prop'}.${detail}${glass ? '.glass' : ''}`,
    uniforms: shared,
    vertexHead: `
${own.head}
varying vec3 vStrTint; flat varying vec2 vStrCode; varying vec2 vStrUv; flat varying vec4 vStrProp; varying float vStrUp;`,
    vertexTransform: own.code,
    fragmentHead: `
uniform sampler2D uStrDetail; uniform sampler2D uStrAtlas; uniform float uNight; uniform vec3 uStrWarm; uniform vec3 uStrSodium; uniform vec4 uStrGain;
varying vec3 vStrTint; flat varying vec2 vStrCode; varying vec2 vStrUv; flat varying vec4 vStrProp; varying float vStrUp;
vec3 strGlow;
${LAMP_ON}`,
    fragmentColor: `
{
  int code = int(vStrCode.x + 0.5);
  vec3 c = vStrTint;
  float rough = 0.7, metal = 0.0;
  strGlow = vec3(0.0);
  #define STR_GRAIN texture2D(uStrDetail, vGfxWorldPos.xz * 0.4 + vGfxWorldPos.y * vec2(0.7, 0.45)).rg
  if (code == ${P.METAL}) { rough = 0.45; metal = 0.5; c *= 0.86 + 0.24 * STR_GRAIN.y; }
  else if (code == ${P.ATLAS}) {
    c = texture2D(uStrAtlas, vStrUv).rgb; rough = 0.45;
    strGlow = c * uNight * 0.05;                       // reflecting sheet
  } else if (code == ${P.LAMP}) {
    strGlow = c * mix(uStrWarm, uStrSodium, vStrProp.w) * lampOn(vStrProp.x, uNight) * 7.0 * uStrGain.w;
    c *= 0.85;
  } else if (code == ${P.LENS}) {
    int lens = int(vStrCode.y + 0.5);
    int bit = lens & 127;
    float lit = (int(vStrProp.y + 0.5) & bit) != 0 ? 1.0 : 0.0;
    vec3 shape = lens > 127 ? texture2D(uStrAtlas, vStrUv).rgb : c;
    strGlow = shape * lit * ${detail > 1 ? 'mix(3.2, 1.1, uNight)' : 'mix(1.1, 0.42, uNight)'};
    c = shape * 0.012;
    rough = 0.3;
  } else if (code == ${P.WOOD}) { c *= 0.7 + 0.5 * texture2D(uStrDetail, vec2(vGfxWorldPos.x + vGfxWorldPos.z, vGfxWorldPos.y * 0.2) * 0.8).r; rough = 0.85; }
  else if (code == ${P.CONCRETE}) { c *= 0.8 + 0.35 * STR_GRAIN.x; rough = 0.92; }
  else if (code == ${P.STRIP}) { strGlow = c * smoothstep(0.1, 0.4, uNight) * 1.6; }
  else if (code == ${P.HUE} || code == ${P.CLOTH}) rough = code == ${P.CLOTH} ? 0.95 : 0.6;
  else c *= 0.92 + 0.14 * STR_GRAIN.y;
  ${glass ? '' : 'if (code != ' + P.LENS + ' && code != ' + P.LAMP + ') c *= 1.0 - 0.25 * smoothstep(0.35, 0.0, vStrUp) * STR_GRAIN.y;'}
  // Lamplight on the thing itself.
  strGlow += c * mix(uStrWarm, uStrSodium, 0.4) * vStrProp.z * smoothstep(0.15, 0.6, uNight) * 0.3 * uStrGain.z;
  diffuseColor.rgb = c;
  #ifdef STANDARD
    roughnessFactor = rough; metalnessFactor = metal;
  #endif
}`,
    fragmentEmissive: 'totalEmissiveRadiance += strGlow;',
  });
}

const FOG_FADE = 'float fogged = exp(-pow(uFogDensity * distance(worldPos, uCamPos), 2.0));';

/** Wires as ribbons that are never thinner than a pixel, only fainter. */
export function wireMaterial(ctx, shared) {
  const { glsl } = ctx.gfx;
  return new ShaderMaterial({
    name: 'streets.wire',
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: `
attribute vec4 aDir; attribute vec4 aWire;
uniform vec3 uCamPos; uniform float uStrPixel;
varying vec3 worldPos; varying float vAlpha; varying float vShade;
void main() {
  vec3 eye = uCamPos - position;
  float d = length(eye);
  vec3 side = normalize(cross(aDir.xyz, eye) + vec3(1e-6));
  float r = aWire.x * 0.0001;
  float px = d * uStrPixel;
  float w = max(r, px * 0.6);
  vAlpha = min(1.0, r / (px * 0.6)) * smoothstep(420.0, 200.0, d);
  vShade = aWire.y / 255.0;
  worldPos = position + side * w * sign(aDir.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}`,
    fragmentShader: `
${glsl.fogPars}
varying vec3 worldPos; varying float vAlpha; varying float vShade;
uniform float uNight;
void main() {
  vec3 color = vec3(0.12 + vShade * 0.3) * mix(1.0, 0.03, uNight);
  ${glsl.fog}
  gl_FragColor = vec4(color, vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/**
 * How a pool brightens the ground. In linear light the picture below is multiplied, so asphalt stays asphalt; on Low
 * the canvas holds finished colours and the pool is screened over them.
 */
const poolBlending = (low) => ({
  transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation,
  blendSrc: low ? OneMinusDstColorFactor : DstColorFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
});
const POOL_FRAGMENT = (low) => `
uniform vec3 uCamPos; uniform float uFogDensity; uniform vec3 uStrWarm; uniform vec3 uStrSodium; uniform vec4 uStrGain;
varying vec3 worldPos; varying vec2 vOff; flat varying vec3 vPool; varying float vShare;
void main() {
  float r = length(vOff) / vPool.x;                  // 1 = edge
  float h = 0.55;
  float fall = pow(h * h / (h * h + r * r), 1.5) * pow(max(0.0, 1.0 - r * r), 2.0);
  ${FOG_FADE}
  float light = fall * vPool.y * vShare * fogged * uStrGain.x;
  vec3 colour = mix(uStrWarm, uStrSodium, vPool.z);
  gl_FragColor = vec4(colour * light * ${low ? '0.5' : '11.0'}, 0.0);
}`;

/** Pools draped on the ground of LOD0 quadrants. */
export function poolMaterial(ctx, shared, low) {
  return new ShaderMaterial({
    name: 'streets.pool',
    uniforms: shared,
    ...poolBlending(low),
    vertexShader: `
attribute vec2 aOff; attribute vec4 aLamp;
uniform float uNight; uniform vec3 uCamPos; uniform vec4 uStrReach; uniform vec4 uStrReal[${REAL}];
varying vec3 worldPos; varying vec2 vOff; flat varying vec3 vPool; varying float vShare;
${LAMP_ON}
void main() {
  vOff = aOff * 0.01;
  worldPos = position;
  vec2 lamp = position.xz - vOff;
  vPool = vec3(aLamp.z / 255.0 * 32.0, aLamp.w / 255.0 * 1.5, aLamp.y / 255.0);
  vShare = lampOn(aLamp.x / 255.0, uNight) * (1.0 - smoothstep(uStrReach.x, uStrReach.y, distance(lamp, uCamPos.xz)));
  for (int i = 0; i < ${REAL}; i++) if (distance(lamp, uStrReal[i].xy) < 0.6) vShare *= 1.0 - uStrReal[i].z;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}`,
    fragmentShader: POOL_FRAGMENT(low),
  });
}

/** The same light farther away, as one tilted square per lamp. Instanced: \`iLamp\` (head), \`iMore\` (foot, slopes, look). */
export function farPoolMaterial(ctx, shared, low) {
  return new ShaderMaterial({
    name: 'streets.farPool',
    uniforms: shared,
    ...poolBlending(low),
    vertexShader: `
attribute vec4 iLamp; attribute vec4 iMore;
uniform float uNight; uniform vec3 uCamPos; uniform vec4 uStrReach;
varying vec3 worldPos; varying vec2 vOff; flat varying vec3 vPool; varying float vShare;
${LAMP_ON}
void main() {
  float tint = floor(iMore.w) / 255.0;
  float radius = 16.0;
  float d = distance(iLamp.xz, uCamPos.xz);
  vShare = lampOn(iLamp.w, uNight) * smoothstep(uStrReach.x, uStrReach.y, d) * (1.0 - smoothstep(uStrReach.z, uStrReach.w, d));
  vOff = position.xy * radius;
  vPool = vec3(radius, 1.0, tint);
  worldPos = vec3(iLamp.x + vOff.x, iMore.x + 0.3 + d * 0.003 + dot(iMore.yz, vOff), iLamp.z - vOff.y);
  gl_Position = vShare > 0.0 ? projectionMatrix * viewMatrix * vec4(worldPos, 1.0) : vec4(0.0, 0.0, -2.0, 1.0);
}`,
    fragmentShader: POOL_FRAGMENT(low),
  });
}

/** Glow around the heads of the lamps, instanced like the far pools. */
export function glowMaterial(ctx, shared, low) {
  const { glsl } = ctx.gfx;
  return new ShaderMaterial({
    name: 'streets.glow',
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    vertexShader: `
attribute vec4 iLamp; attribute vec4 iMore;
uniform float uNight; uniform vec3 uCamPos; uniform float uStrPixel; uniform vec4 uStrReach;
varying vec2 vAt; varying vec3 vColour; varying float vCore;
uniform vec3 uStrWarm; uniform vec3 uStrSodium; uniform float uFogDensity; uniform vec4 uStrGain;
${LAMP_ON}
void main() {
  vec3 centre = iLamp.xyz;
  vec3 to = uCamPos - centre;
  float d = length(to);
  centre += to / max(d, 0.1) * 0.45;                 // in front of its housing
  float on = lampOn(iLamp.w, uNight);
  float px = d * uStrPixel;
  float size = max(0.95, 3.2 * px);
  float down = clamp(to.y / -max(d, 0.1) * 1.4 + 0.75, 0.3, 1.0);   // brightest from below
  float thin = min(1.0, 0.95 / size);                // a far lamp is a point: same light on more pixels
  vCore = clamp(0.16 / size, 0.02, 0.5);
  vColour = mix(uStrWarm, uStrSodium, floor(iMore.w) / 255.0) * on * down * uStrGain.y * exp(-pow(uFogDensity * d, 2.0)) * mix(0.35, 1.0, thin);
  vColour *= 1.0 - smoothstep(uStrReach.w * 0.9, uStrReach.w, d);
  vAt = position.xy;
  vec4 view = viewMatrix * vec4(centre, 1.0);
  view.xy += position.xy * size;
  gl_Position = on > 0.0 ? projectionMatrix * view : vec4(0.0, 0.0, -2.0, 1.0);
}`,
    fragmentShader: `
varying vec2 vAt; varying vec3 vColour; varying float vCore;
void main() {
  float r = length(vAt);
  float edge = max(0.0, 1.0 - r);
  float halo = edge * edge * edge * 0.16;
  float core = smoothstep(vCore * 2.2, 0.0, r);
  vec3 color = vColour * (halo + core * 1.6);
  gl_FragColor = vec4(color * ${low ? '1.5' : '1.0'}, 0.0);
  ${low ? '#include <colorspace_fragment>\n  gl_FragColor.rgb *= smoothstep(1.0, 0.6, r);' : ''}
}`,
  });
}

/** Lamps beyond the streamed ring, as points. */
export function farLampMaterial(ctx, shared, mask, low) {
  return new ShaderMaterial({
    name: 'streets.farLamps',
    uniforms: { ...shared, uStrMask: { value: mask } },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    vertexShader: `
attribute vec4 aFar;
uniform sampler2D uStrMask; uniform float uNight; uniform vec3 uCamPos; uniform float uFogDensity; uniform vec4 uStrReach;
uniform vec3 uStrWarm; uniform vec3 uStrSodium; uniform vec4 uStrGain;
varying vec3 vColour;
${LAMP_ON}
void main() {
  float d = distance(position, uCamPos);
  float on = lampOn(aFar.x / 255.0, uNight);
  bool near = texelFetch(uStrMask, ivec2(aFar.zw + 0.5), 0).r > 0.5;
  if (near) on *= smoothstep(uStrReach.w * 0.9, uStrReach.w, d);
  float size = clamp(2600.0 / d, 0.9, 2.2);
  vColour = mix(uStrWarm, uStrSodium, aFar.y / 255.0) * on * uStrGain.y * exp(-pow(uFogDensity * d, 2.0)) * clamp(2200.0 / d, 0.16, 0.8);
  gl_PointSize = ceil(size) ;
  gl_Position = on > 0.0 ? projectionMatrix * viewMatrix * vec4(position, 1.0) : vec4(0.0, 0.0, -2.0, 1.0);
}`,
    fragmentShader: `
varying vec3 vColour;
void main() {
  gl_FragColor = vec4(vColour, 0.0);
  ${low ? '#include <colorspace_fragment>' : ''}
}`,
  });
}

/**
 * The ribbons of `farroads.js`, on a material that already looks like asphalt: they are drawn right after the ground, and lie on it however coarse it
 * is: they win over ground up to a few metres nearer than they are. All other things come later and hide them as they should.
 */
export function roadMaterial(ctx, asphalt) {
  const material = ctx.gfx.extendMaterial(asphalt, {
    key: 'zz.streets.road',
    uniforms: {},
    vertexHead: 'attribute vec4 aRoad; attribute vec4 aLane; varying vec4 vRoad; varying vec4 vLane;',
    vertexTransform: 'vRoad = aRoad * vec4(0.001, 0.001, 0.001, 0.01); vLane = aLane * vec4(1.0, 1.0, 0.04, 1.0);',
    fragmentHead: `varying vec4 vRoad; varying vec4 vLane;
/** Cover of a line of a width at a distance from its middle; far away it gets no thinner than a pixel, only fainter. */
float roadLine(float off, float wide, float pixel) {
  float h = max(wide, pixel) * 0.5;
  return clamp((h - abs(off)) / max(pixel, 1e-4) + 0.5, 0.0, 1.0) * wide / (2.0 * h);
}
float roadDash(float along, float on, float period) {
  float w = max(fwidth(along), 1e-4);
  float a = abs(mod(along, period) - on * 0.5);
  return mix(clamp((on * 0.5 - a) / w + 0.5, 0.0, 1.0), on / period, smoothstep(0.2, 0.6, w / period));
}`,
    fragmentColor: `
{
  float px = max(fwidth(vRoad.x), 1e-4);
  float rank = vLane.w;
  float edgeAt = vRoad.y - (rank < 0.5 ? 0.9 : 0.3);
  float paint = rank < 1.5 ? roadLine(abs(vRoad.x) - edgeAt, 0.12, px) : 0.0;
  if (vRoad.z < 20.0) paint = max(paint, roadLine(vRoad.x - vRoad.z, 0.12, px) * roadDash(vRoad.w, 4.0, 8.0));
  if (vLane.y > 1.5) {                                // lines between lanes of one direction
    float from = vRoad.z < 20.0 ? vRoad.x - vRoad.z : vRoad.x + vRoad.y;
    float k = floor(abs(from) / vLane.z + 0.5);
    if (k > 0.5 && k < vLane.y - 0.5) paint = max(paint, roadLine(abs(from) - k * vLane.z, 0.12, px) * roadDash(vRoad.w, 4.0, 12.0));
  }
  paint *= smoothstep(6.0, 14.0, vLane.x);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.62, 0.58), paint * 0.85);
}`,
    replace: [['project_vertex', `#include <project_vertex>
  {
    // As if it stood nearer by a fifth and at most a few metres: along the line of sight, so that it does not move on the screen.
    float strNear = min(0.2 * -mvPosition.z, ${ctx.config.quality === 'low' ? '7.0' : '3.0'} + 0.02 * -mvPosition.z);
    vec4 strAt = projectionMatrix * vec4(mvPosition.xy, mvPosition.z + strNear, 1.0);
    gl_Position.z = strAt.z / strAt.w * gl_Position.w;
  }`]],
  });
  material.depthWrite = false;
  material.name = 'streets.roads';
  return material;
}
