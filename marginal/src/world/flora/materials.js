/**
 * Shaders of the flora: near trees, impostors, ground cover, grass blades and shadow casters, all as extensions
 * of the tier's lit material, so light, shadows, fog and wetness come from core.
 *
 * Instances carry two vec4: iA = x, y, z, scale · iB = turn, row, tint, mode (`scatter.js`); for meshes the last one is
 * the share of their leaf cards that is there, negative without the wood (`index.js` chooses it).
 */
import { DoubleSide, Vector2, Vector4 } from 'three';
import { ATLAS_COLS, ATLAS_ROWS, CELL } from './atlas.js';
import { CARD_RANGE, UV_RANGE } from './pools.js';

/** Elevations (radians) from which impostors are baked. */
export const BAKE_ELEVATIONS = [0.1, 0.82];
/** Views per row: two elevations of two directions; the opposite two are mirrored. */
export const VIEWS = 4;
/** Share of the height of an impostor cell that shows what is below the split of its row: the bare stem gets few pixels. */
export const LOWER = 0.3;

const INSTANCE = 'attribute vec4 iA; attribute vec4 iB;';

/** Vertex data of plants as `plantGeometry` packs it. */
export const PLANT_VERTEX = `
attribute vec4 aMeta; attribute vec4 aC1; attribute vec4 aC2; attribute vec4 aCard;
#define floraUv (uv * ${UV_RANGE}.0)
#define floraCell floor(mod(aMeta.x * 255.0 + 0.5, 32.0))
#define floraLayer floor((aMeta.x * 255.0 + 0.5) / 32.0)
#define floraFlutter aMeta.y
#define floraShade aMeta.z
#define floraTurn aMeta.w
#define floraCentre (position + aCard.xyz * ${CARD_RANGE}.0)
`;

const TINT = `
vec3 floraTint(vec3 c, float t) { return c * mix(vec3(0.84, 0.88, 0.82), vec3(1.16, 1.1, 0.98), t); }
`;
/** Soft noise 0…1 fixed to the plant's own picture: level changes eat it away in clusters instead of a screen pattern. */
const CLUSTERS = `
float floraHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
float floraClusters(vec2 p) {
  vec2 i = floor(p); vec2 f = p - i; f = f * f * (3.0 - 2.0 * f);
  float n = mix(mix(floraHash(i), floraHash(i + vec2(1.0, 0.0)), f.x), mix(floraHash(i + vec2(0.0, 1.0)), floraHash(i + 1.0), f.x), f.y);
  return clamp(0.5 + (n - 0.5) * 1.5, 0.004, 0.996);
}
`;

const WIND = `
uniform float uFloraTime; uniform vec2 uWind;
vec2 floraWind(vec3 at, float h) {
  float gust = 0.6 + 0.4 * sin(uFloraTime * 0.9 + dot(at.xz, vec2(0.035, 0.028))) + 0.25 * sin(uFloraTime * 2.1 + at.x * 0.31 + at.z * 0.17);
  return uWind * gust * h * h * 0.00016;
}`;

const LEAF_SAMPLE = `
vec2 floraAt(vec2 uv, float cell) {
  float id = floor(cell + 0.5);
  vec2 grid = vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
  return (vec2(mod(id, grid.x), floor(id / grid.x)) + fract(uv) * 0.992 + 0.004) / grid;
}
vec4 floraLeaf(vec2 uv, float cell) {
  vec2 grid = vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
  return textureGrad(uLeaf, floraAt(uv, cell), dFdx(uv) / grid, dFdy(uv) / grid);
}`;

/**
 * Direct light on leaves: the usual light on the lit side, and what shines through them, yellower, on the other side and
 * most of all towards the light. three calls it with the colour already dimmed by the shadow, so nothing glows in the shade.
 */
const LEAF_LIGHT = `
float floraLeafy; float floraThin; float floraAo;
#ifdef STANDARD
#define FLORA_MATERIAL PhysicalMaterial
#else
#define FLORA_MATERIAL LambertMaterial
#endif
void floraDirect(const in IncidentLight light, const in vec3 at, const in vec3 n, const in vec3 v, const in vec3 cn, const in FLORA_MATERIAL material, inout ReflectedLight reflectedLight) {
  RE_Direct(light, at, n, v, cn, material, reflectedLight);
  if (floraLeafy <= 0.0) return;
  float back = clamp(0.35 - 0.65 * dot(n, light.direction), 0.0, 1.0);
  float into = max(dot(v, -light.direction), 0.0);
  into *= into; into *= into;
  vec3 c = material.diffuseColor;
  reflectedLight.directDiffuse += light.color * (c * vec3(1.15, 1.12, 0.5) + 0.05 * sqrt(c) * vec3(0.5, 0.6, 0.05)) * (floraLeafy * floraThin * (0.55 * back + 1.25 * into) * RECIPROCAL_PI);
}
`;
/** Our own normal (world space) and the light on leaves. */
const lightWith = (expression) => [
  ['lights_fragment_begin', `
  normal = normalize((viewMatrix * vec4(${expression}, 0.0)).xyz);
#undef RE_Direct
#define RE_Direct floraDirect
#include <lights_fragment_begin>`],
  // Shade among the leaves takes light of the sky, not of the sun: that is the shadow map's part.
  ['#include <aomap_fragment>', `#include <aomap_fragment>
  reflectedLight.indirectDiffuse *= floraAo * (1.0 + 0.3 * clamp(floraLeafy, 0.0, 1.0) * floraThin);      // the sky shines through leaves too
  reflectedLight.indirectSpecular *= floraAo * floraAo * (1.0 - 0.4 * clamp(floraLeafy, 0.0, 1.0));
  reflectedLight.directDiffuse *= mix(1.0, floraAo, 0.3);`],
];

/** Shades a whole plant by the shadow at one place of the world instead of its own surface. */
const SHADE_AT = ['#include <worldpos_vertex>', `#include <worldpos_vertex>
#ifdef USE_SHADOWMAP
  worldPosition.xyz = floraShadeAt;
#endif`];

/**
 * @param {object} ctx system context
 * @param {{ leaf, leafNormal, bark: import('three').Texture, rows: object[], drawn: number, sway: boolean, coverRows: object[],
 *   grassRows: object[], blobs: boolean }} o `rows[i]` = { radius, mid, half, trunkR, height, crownR, bottom, star, split } per
 *   row of the variants, `drawn` = number of rows with impostors; `leafNormal` and `bark` are null on Low
 */
export function createMaterials(ctx, { leaf, leafNormal, bark, rows, drawn, sway, coverRows, grassRows, blobs }) {
  const u = ctx.gfx.uniforms;
  const rich = !!leafNormal;
  const shared = {
    uLeaf: { value: leaf },
    uLeafNormal: { value: leafNormal },
    uBark: { value: bark },
    uFloraTime: { value: 0 },
    uWind: u.uWind,
    /** Near mesh → impostor between x and y metres; wild trees → clumps between z and w. */
    uFade: { value: new Vector4(60, 80, 300, 350) },
    /** Placed trees shrink away between x and y metres from the camera. */
    uRing: { value: new Vector2(900, 1100) },
    uCoverFade: { value: new Vector2(40, 55) },
    uIds: { value: 0 },
    /** Grass: things that press it down (x, z, radius, strength), colours of the ground, its place (x, z, 1 / metres), pixels of the picture's height. */
    uPush: { value: [0, 1, 2, 3].map(() => new Vector4(0, 0, 0, 0)) },
    uGround: { value: null },
    uGroundAt: { value: new Vector4(0, 0, 1, 720) },
    uGrassReach: { value: 18 },
  };
  const { uFade, uFloraTime, uWind, uLeaf, uLeafNormal, uBark, uIds } = shared;
  const lit = (params) => ctx.gfx.litMaterial({ roughness: 0.82, side: DoubleSide, ...params });
  const IDS = 'if (uIds > 0.5) diffuseColor.rgb = 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.33, 0.67) + floraRow * 0.618034));';

  // --- near trees ----------------------------------------------------------------------------
  const mesh = lit(rich ? { roughness: 0.62 } : {});
  ctx.gfx.extendMaterial(mesh, {
    key: 'flora.mesh' + (sway ? '' : '.still') + (rich ? '' : '.plain'),
    uniforms: { uLeaf, uIds, uCamPos: u.uCamPos, ...(rich ? { uLeafNormal, uBark } : {}), ...(sway ? { uFloraTime, uWind } : {}) },
    vertexHead: `${INSTANCE}${PLANT_VERTEX}
uniform vec3 uCamPos;
varying vec4 vFloraN; varying vec4 vFloraUv; varying vec4 vFloraC1; varying vec4 vFloraC2; varying float vFloraRow;
${sway ? WIND : ''}`,
    vertexTransform: `
  {
    float c = cos(iB.x); float s = sin(iB.x);
    vec3 centre = floraCentre;
    float keep = iB.w > 0.0 ? 1.0 : 0.0;
    if (floraFlutter > 0.0) {
      // Cards go one after the other, each shrinking to nothing; so do those right in front of the lens.
      keep = clamp((abs(iB.w) * 1.1 - floraTurn) * 10.0, 0.0, 1.0);
      vec3 q = centre * iA.w;
      keep *= smoothstep(0.45, 1.5, distance(uCamPos, vec3(q.x * c + q.z * s, q.y, q.z * c - q.x * s) + iA.xyz));
    }
    vec3 p = mix(centre, position, keep) * iA.w;
    // The tint of dressing may hold its height, slope and length along x too (see shaped in walls.js).
    float tint = iB.z;
    if (tint >= 2.0) {
      float code = floor(tint) - 2.0;
      p.x *= (floor(code / 32768.0) + 1.0) * 0.125;
      p.y = p.y * mod(code, 128.0) * 0.02 + p.x * (mod(floor(code / 128.0), 256.0) - 128.0) * 0.01;
      tint = fract(tint);
    }
    // Several types in one mesh: a vertex of another one collapses.
    float kind = aC2.w * 255.0;
    if (kind > 0.5 && abs(kind - 1.0 - iB.y) > 0.5) p = vec3(0.0);
    transformed = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s) + iA.xyz;
    ${sway ? `transformed.xz += floraWind(iA.xyz, max(p.y, 0.0));
    float leafy = floraFlutter * min(length(uWind), 14.0) * 0.0075;
    transformed += leafy * vec3(sin(uFloraTime * 3.1 + p.x * 2.3 + p.y * 1.7 + iB.x), 0.6 * sin(uFloraTime * 4.3 + p.z * 2.9 + iB.x), sin(uFloraTime * 2.7 + p.z * 2.1 - p.y * 1.3));` : ''}
    vFloraN = vec4(normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s, floraFlutter > 0.0 ? 1.0 : 0.0);
    vFloraUv = vec4(floraUv, ${rich ? 'floraFlutter > 0.0 ? floraCell : floraLayer' : 'floraCell'}, tint);
    vFloraC1 = vec4(aC1.rgb * aC1.rgb, floraShade); vFloraC2 = vec4(aC2.rgb * aC2.rgb, 0.0); vFloraRow = iB.y;
  }`,
    fragmentHead: `uniform sampler2D uLeaf; uniform float uIds;
${rich ? 'uniform sampler2D uLeafNormal; uniform highp sampler2DArray uBark;' : ''}
varying vec4 vFloraN; varying vec4 vFloraUv; varying vec4 vFloraC1; varying vec4 vFloraC2; varying float vFloraRow;
float floraRow; vec3 floraN;
${TINT}${LEAF_SAMPLE}${LEAF_LIGHT}`,
    fragmentColor: `
  {
    bool wood = vFloraN.w < 0.5;
    vec2 at = vFloraUv.xy;
    vec2 gx = dFdx(at); vec2 gy = dFdy(at);
    vec3 qx = dFdx(vGfxWorldPos); vec3 qy = dFdy(vGfxWorldPos);
    vec4 leaf; vec2 relief = vec2(0.0);
    ${rich ? `if (wood) {
      vec4 b = textureGrad(uBark, vec3(at, floor(vFloraUv.z + 0.5)), gx, gy);
      leaf = vec4(b.rg, 0.0, 1.0);
      relief = b.ba * 2.0 - 1.0;
    } else {
      vec2 grid = vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
      vec2 cell = floraAt(at, vFloraUv.z);
      leaf = textureGrad(uLeaf, cell, gx / grid, gy / grid);
      if (leaf.a < 0.5) discard;
      relief = textureGrad(uLeafNormal, cell, gx / grid, gy / grid).rg * 2.0 - 1.0;
    }` : `leaf = floraLeaf(at, vFloraUv.z);
    if (leaf.a < 0.5 && !wood) discard;`}
    floraLeafy = wood ? 0.0 : 1.0;
    floraThin = leaf.b;
    floraAo = 0.25 + 0.75 * vFloraC1.a;
    diffuseColor.rgb = floraTint(mix(vFloraC1.rgb, vFloraC2.rgb, leaf.g) * (2.0 * leaf.r), wood ? 0.5 : vFloraUv.w);
    floraN = normalize(vFloraN.xyz);
    ${rich ? `// The frame of the texture on the surface, from its derivatives.
    vec3 a = cross(qy, floraN); vec3 b = cross(floraN, qx);
    vec3 t = a * gx.x + b * gy.x; vec3 k = a * gx.y + b * gy.y;
    float size = max(dot(t, t), dot(k, k));
    if (size > 0.0) floraN = normalize(floraN + (t * relief.x + k * relief.y) * inversesqrt(size) * (gl_FrontFacing || wood ? 1.0 : -1.0));
    #ifdef STANDARD
      if (wood) roughnessFactor = 0.9;
    #endif` : ''}
    floraRow = floor(vFloraRow + 0.5);
    ${IDS}
  }`,
    replace: lightWith('floraN'),
  });

  // --- impostors -----------------------------------------------------------------------------
  const impostor = lit();
  const few = rows.slice(0, drawn);
  const [E0, E1] = BAKE_ELEVATIONS;
  const uRows = { value: few.map((r) => new Vector4(r.radius, r.mid, r.half, r.star ? 0.08 : 0.28)) };
  const uSplit = { value: few.map((r) => new Vector2(splitOf(r, E0), splitOf(r, E1))) };
  const atlas = { uImpostorColour: { value: null }, uImpostorNormal: { value: null }, uImpostorGrid: { value: new Vector2(16, 8) } };
  ctx.gfx.extendMaterial(impostor, {
    key: 'flora.impostor' + (sway ? '' : '.still'),
    uniforms: {
      uRows, uSplit, uFade, uIds, uRing: shared.uRing, uCamPos: u.uCamPos, uKeyDir: u.uKeyDir, uTileMask: u.uTileMask, uWorldMin: u.uWorldMin, uTileSize: u.uTileSize, ...atlas,
      ...(sway ? { uFloraTime, uWind } : {}),
    },
    vertexHead: `${INSTANCE}
uniform vec4 uRows[${drawn}]; uniform vec2 uSplit[${drawn}]; uniform vec4 uFade; uniform vec2 uRing; uniform vec3 uCamPos; uniform vec3 uKeyDir;
uniform sampler2D uTileMask; uniform vec2 uWorldMin; uniform float uTileSize; uniform vec2 uImpostorGrid;
varying vec4 vFloraUv; varying vec4 vFloraRight; varying vec4 vFloraUp; varying vec4 vFloraTo;
vec3 floraShadeAt;
${sway ? WIND : ''}`,
    vertexTransform: `
  {
    int row = int(iB.y + 0.5);
    vec4 shape = uRows[row];
    vec3 to = uCamPos - iA.xyz;
    float dist = length(to);
    float size = iA.w;
    float mode = iB.w;
    // Shown where the noise is below x and not below y. The mesh is still whole while its impostor comes.
    vec2 keep = vec2(1.0, 0.0);
    if (mode < 1.5) keep.x = smoothstep(uFade.x, mix(uFade.x, uFade.y, 0.5), dist);
    if (mode > 0.5 && mode < 1.5) keep.y = smoothstep(uFade.z, uFade.w, dist);
    if (mode > 2.5 && mode < 3.5) keep.x = smoothstep(uFade.z, uFade.w, dist);
    if (mode < 0.5) size *= 1.0 - smoothstep(uRing.x, uRing.y, dist);
    if (mode > 3.5 && texelFetch(uTileMask, ivec2((iA.xz - uWorldMin) / uTileSize), 0).b > 0.5) size = 0.0;
    if (keep.x <= 0.0 || keep.y >= 1.0) size = 0.0;
    vec2 flat2 = to.xz / max(length(to.xz), 1e-3);
    float c = cos(iB.x); float s = sin(iB.x);
    vec2 own = vec2(flat2.x * c - flat2.y * s, flat2.x * s + flat2.y * c);
    float side = abs(own.y) >= abs(own.x) ? 0.0 : 1.0;
    float mirror = (side < 0.5 ? own.y : own.x) < 0.0 ? -1.0 : 1.0;
    float high = atan(to.y - shape.y * iA.w, length(to.xz)) > ${(0.46).toFixed(2)} + 0.14 * (iB.z - 0.5) ? 1.0 : 0.0;
    float e = mix(${E0.toFixed(3)}, ${E1.toFixed(3)}, high);
    vec3 facing = vec3(flat2.x * cos(e), sin(e), flat2.y * cos(e));
    vec3 right = vec3(flat2.y, 0.0, -flat2.x);
    vec3 up = cross(facing, right);
    float tall = shape.z * cos(e) + shape.x * sin(e);
    // Three rows of corners: the middle one is where the picture changes its scale.
    float split = high > 0.5 ? uSplit[row].y : uSplit[row].x;
    float lift = position.y < -0.5 ? -1.0 : position.y > 0.5 ? 1.0 : split;
    float v = position.y < -0.5 ? 0.0 : position.y > 0.5 ? 1.0 : ${LOWER.toFixed(2)};
    vec3 middle = iA.xyz + vec3(0.0, size * shape.y, 0.0);
    transformed = middle + size * (right * shape.x * position.x + up * tall * lift);
    floraShadeAt = mix(middle, transformed, 0.7) + uKeyDir * (size * shape.x * 1.15 + 0.8);
    ${sway ? 'transformed.xz += floraWind(iA.xyz, max(transformed.y - iA.y, 0.0));' : ''}
    float cell = floor(iB.y + 0.5) * ${VIEWS}.0 + 2.0 * high + side;
    vec2 corner = vec2(mod(cell, uImpostorGrid.x), floor(cell / uImpostorGrid.x));
    vFloraUv = vec4((corner + vec2(0.5 + 0.5 * position.x * mirror, v)) / uImpostorGrid, keep);
    vFloraRight = vec4(right * mirror, iB.z); vFloraUp = vec4(up, iB.y); vFloraTo = vec4(facing, shape.w);
  }`,
    fragmentHead: `uniform sampler2D uImpostorColour; uniform sampler2D uImpostorNormal; uniform float uIds; uniform vec2 uImpostorGrid;
varying vec4 vFloraUv; varying vec4 vFloraRight; varying vec4 vFloraUp; varying vec4 vFloraTo;
vec3 floraN; float floraRow;
${TINT}${CLUSTERS}${LEAF_LIGHT}`,
    fragmentColor: `
  {
    vec2 texel = vFloraUv.xy * vec2(textureSize(uImpostorColour, 0));
    float lod = clamp(0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))), 0.0, 3.6);
    vec4 leaf = textureLod(uImpostorColour, vFloraUv.xy, lod);
    if (leaf.a * (1.0 + vFloraTo.w * lod) < 0.5) discard;
    if (vFloraUv.z < 1.0 || vFloraUv.w > 0.0) {
      float noise = floraClusters(vFloraUv.xy * uImpostorGrid * 14.0);
      if (noise >= vFloraUv.z || noise < vFloraUv.w) discard;
    }
    vec2 nn = textureLod(uImpostorNormal, vFloraUv.xy, lod).rg * 2.0 - 1.0;
    floraN = vFloraRight.xyz * nn.x + vFloraUp.xyz * nn.y + vFloraTo.xyz * sqrt(max(0.02, 1.0 - dot(nn, nn)));
    floraLeafy = 1.0; floraThin = 0.5; floraAo = 0.72;         // as dark as the mesh is among its own leaves
    diffuseColor.rgb = 0.9 * floraTint(leaf.rgb * leaf.rgb, vFloraRight.w);
    floraRow = floor(vFloraUp.w + 0.5);
    ${IDS}
  }`,
    replace: [...lightWith('floraN'), SHADE_AT],
  });

  // --- ground cover --------------------------------------------------------------------------
  const cover = coverRows ? lit() : null;
  if (cover) {
    ctx.gfx.extendMaterial(cover, {
      key: sway ? 'flora.cover' : 'flora.cover.still',
      uniforms: {
        uLeaf, uCoverFade: shared.uCoverFade, uCamPos: u.uCamPos, ...(sway ? { uFloraTime, uWind } : {}),
        uCoverSize: { value: coverRows.map((r) => new Vector4(r.half, r.height, r.cellId, r.flat)) },
        uCoverC1: { value: coverRows.map((r) => new Vector4(...r.rgb1, 1)) },
        uCoverC2: { value: coverRows.map((r) => new Vector4(...r.rgb2, 1)) },
      },
      vertexHead: `${INSTANCE}
uniform vec4 uCoverSize[${coverRows.length}]; uniform vec4 uCoverC1[${coverRows.length}]; uniform vec4 uCoverC2[${coverRows.length}];
uniform vec2 uCoverFade; uniform vec3 uCamPos;
varying vec4 vFloraN; varying vec4 vFloraUv; varying vec3 vFloraC1; varying vec3 vFloraC2;
${sway ? WIND : ''}`,
      vertexTransform: `
  {
    int kind = int(iB.y + 0.5);
    vec4 shape = uCoverSize[kind];
    float size = iA.w * (1.0 - smoothstep(uCoverFade.x, uCoverFade.y, distance(uCamPos, iA.xyz)));
    float a = iB.x + position.z * 1.0472;
    vec2 along = vec2(cos(a), sin(a));
    vec3 q = shape.w > 0.5
      ? vec3(along * position.x * shape.x, 0.0).xzy + vec3(-along.y, 0.0, along.x) * (2.0 * position.y - 1.0) * shape.x + vec3(0.0, shape.y * (0.4 + position.z * 0.45), 0.0)
      : vec3(along.x * position.x * shape.x, position.y * shape.y, along.y * position.x * shape.x);
    if (shape.w < 0.5) q.xz += vec2(-along.y, along.x) * (position.z - 1.0) * shape.x * 0.35;
    transformed = iA.xyz + size * q;
    ${sway ? `if (shape.w < 0.5) transformed.xz += position.y * position.y * shape.y * size * uWind * 0.03 * (0.8 + 0.5 * sin(uFloraTime * 2.4 + iA.x * 0.5 + iA.z * 0.37) + 0.25 * sin(uFloraTime * 5.3 + iA.x * 2.0));` : ''}
    vFloraN = vec4(normalize(vec3(q.x, 1.1, q.z)), shape.w > 0.5 ? 0.9 : mix(0.55, 1.08, position.y));
    vFloraUv = vec4(position.x * 0.496 + 0.5, position.y * 0.992 + 0.004, shape.z, iB.z);
    vFloraC1 = uCoverC1[kind].rgb; vFloraC2 = uCoverC2[kind].rgb;
  }`,
      fragmentHead: `uniform sampler2D uLeaf;
varying vec4 vFloraN; varying vec4 vFloraUv; varying vec3 vFloraC1; varying vec3 vFloraC2;
${TINT}${LEAF_SAMPLE}${LEAF_LIGHT}`,
      fragmentColor: `
  {
    vec4 leaf = floraLeaf(vFloraUv.xy, vFloraUv.z);
    if (leaf.a < 0.5) discard;
    floraLeafy = 0.8; floraThin = leaf.b; floraAo = min(1.0, vFloraN.w);
    diffuseColor.rgb = floraTint(mix(vFloraC1, vFloraC2, leaf.g) * (0.4 + 1.3 * leaf.r) * mix(0.75, 1.0, vFloraN.w), vFloraUv.w);
  }`,
      replace: lightWith('normalize(vFloraN.xyz)'),
    });
  }

  // --- grass blades: solid, never cut out ---------------------------------------------------
  const grass = grassRows ? lit({ roughness: 0.92 }) : null;
  if (grass) {
    ctx.gfx.extendMaterial(grass, {
      key: sway ? 'flora.grass' : 'flora.grass.still',
      uniforms: {
        uCamPos: u.uCamPos, uPush: shared.uPush, uGround: shared.uGround, uGroundAt: shared.uGroundAt, uGrassReach: shared.uGrassReach, ...(sway ? { uFloraTime, uWind } : {}),
        uGrassKind: { value: grassRows.map((r) => new Vector4(r.height, r.width, r.dry, r.spread)) },
      },
      vertexHead: `${INSTANCE}
attribute vec4 aBlade;
uniform vec4 uGrassKind[${grassRows.length}]; uniform vec3 uCamPos; uniform vec4 uPush[4]; uniform vec4 uGroundAt; uniform float uGrassReach;
varying vec4 vFloraN; varying vec4 vGrassAt; varying vec3 vGrassTint;
${sway ? WIND : ''}`,
      vertexTransform: `
  {
    // position = side -1…1, share of the height, number · aBlade = place in the tuft x, z, compass, height
    int kind = int(iB.y + 0.5);
    vec4 k = uGrassKind[kind];
    float t = position.y;
    float c = cos(iB.x); float s = sin(iB.x);
    vec2 at = vec2(aBlade.x * c + aBlade.y * s, aBlade.y * c - aBlade.x * s) * k.w;
    vec3 foot = iA.xyz + vec3(at.x, 0.0, at.y);
    float dist = distance(uCamPos, foot);
    float gone = 1.0 - smoothstep(0.62, 1.0, dist / uGrassReach);
    float tall = k.x * iA.w * aBlade.w * gone;
    float a = aBlade.z + iB.x;
    vec2 lean = vec2(cos(a), sin(a));
    // Turned half towards the eye and never thinner than a pixel; fewer tufts further off are wider.
    vec2 eye = normalize(foot.xz - uCamPos.xz + 1e-4);
    vec2 across = normalize(vec2(-lean.y, lean.x) * (dot(vec2(-lean.y, lean.x), vec2(-eye.y, eye.x)) < 0.0 ? -1.0 : 1.0) + 0.8 * vec2(-eye.y, eye.x));
    float pixel = 2.0 * dist / (projectionMatrix[1][1] * uGroundAt.w);
    float wide = max(k.y * (1.0 + 1.6 * smoothstep(4.0, uGrassReach, dist)), 0.75 * pixel) * (t < 0.75 ? 1.0 - 0.35 * t : 0.0);
    float bend = 0.28 + 0.5 * fract(aBlade.w * 7.3 + iB.z);
    vec2 flow = vec2(0.0);
    ${sway ? `flow = uWind * 0.05 * (0.55 + 0.45 * sin(uFloraTime * 1.7 + dot(foot.xz, vec2(0.45, 0.33))) + 0.22 * sin(uFloraTime * 5.1 + foot.x * 3.1 + foot.z * 2.3));` : ''}
    float down = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 off = foot.xz - uPush[i].xy;
      float near = length(off);
      float press = uPush[i].w * (1.0 - smoothstep(0.55, 1.0, near / max(uPush[i].z, 1e-3)));
      flow += 1.6 * press * off / max(near, 0.05);
      down = max(down, press);
    }
    vec2 over = lean * bend + flow;
    over /= max(1.0, length(over) / 0.95);
    float rise = sqrt(max(0.08, 1.0 - dot(over, over) * t)) * (1.0 - 0.6 * down);
    transformed = foot + vec3(over.x * t * t * tall, tall * t * rise - 0.01, over.y * t * t * tall) + vec3(across.x, 0.0, across.y) * position.x * wide;
    vec3 face = vec3(across.y, 0.0, -across.x);
    vFloraN = vec4(normalize(vec3(0.0, 1.0, 0.0) + 0.28 * (face * (dot(face.xz, eye) > 0.0 ? -1.0 : 1.0) + 0.5 * position.x * vec3(across.x, 0.0, across.y)) * gone), mix(1.0, mix(0.93, 1.0, t), gone));
    // The colours of the ground lie side by side, three classes in a row.
    vec2 g = clamp(vec2(foot.x - uGroundAt.x, uGroundAt.y - foot.z) * uGroundAt.z + 0.5, 0.01, 0.99);
    vGrassAt = vec4((vec2(float(kind % 3), float(kind / 3)) + g) / vec2(3.0, 2.0), t, gone);
    float own = fract(aBlade.w * 13.7 + iB.z * 3.1);
    vGrassTint = mix(vec3(1.0), mix(vec3(0.8, 0.95, 0.72), vec3(1.22, 1.12, 0.9), own), gone);
    vGrassTint = mix(vGrassTint, vec3(1.55, 1.3, 0.92), k.z * step(0.62, fract(own * 5.7)) * gone);
  }`,
      fragmentHead: `uniform sampler2D uGround;
varying vec4 vFloraN; varying vec4 vGrassAt; varying vec3 vGrassTint;
${LEAF_LIGHT}`,
      fragmentColor: `
  {
    diffuseColor.rgb = textureLod(uGround, vGrassAt.xy, 0.0).rgb * vGrassTint * mix(1.0, mix(1.02, 1.55, vGrassAt.z), vGrassAt.w);
    floraLeafy = vGrassAt.w; floraThin = 0.7 * vGrassAt.z; floraAo = min(1.0, vFloraN.w);
  }`,
      replace: lightWith('normalize(vFloraN.xyz)'),
    });
  }

  // --- shadow proxies: a trunk and four leafy cards (8 triangles) ----------------------------
  const uProxy = { value: rows.map((r) => new Vector4(r.trunkR, r.height, r.crownR, r.bottom)) };
  const caster = lit({ map: leaf, alphaTest: 0.5 });
  ctx.gfx.extendMaterial(caster, {
    key: 'flora.caster',
    uniforms: { uProxy, uStar: { value: rows.map((r) => r.star) }, uFloraTime, uWind },
    vertexHead: `${INSTANCE}
attribute float aPart;
uniform vec4 uProxy[${rows.length}]; uniform float uStar[${rows.length}];
${WIND}`,
    vertexTransform: `
  {
    int row = int(iB.y + 0.5);
    vec4 d = uProxy[row] * vec4(iA.w, iA.w, iA.w, 1.0);
    float low = d.y * d.w;
    vec3 p; float cell = ${CELL.bark}.0;
    if (aPart < 0.5) p = vec3(position.x * d.x, position.y * (low + 0.3 * (d.y - low)) - 0.2, position.z * d.x);
    else {
      p = vec3(position.x * d.z, 0.5 * (low + d.y) + position.y * 0.5 * (d.y - low), position.z * d.z) * vec3(1.04, 1.0, 1.04);
      cell = uStar[row] > 0.5 ? ${CELL.star}.0 : ${CELL.blob}.0;
    }
    float c = cos(iB.x); float s = sin(iB.x);
    transformed = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s) + iA.xyz;
    transformed.xz += floraWind(iA.xyz, max(p.y, 0.0));
    #ifdef USE_MAP
      vMapUv = (vec2(mod(cell, ${ATLAS_COLS}.0), floor(cell / ${ATLAS_COLS}.0)) + uv * 0.98 + 0.01) / vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
    #endif
  }`,
  });

  // --- shadows of near trees: a trunk, limbs and a third of the leaves, larger ---------------
  const leafCaster = sway ? lit({ map: leaf, alphaTest: 0.62 }) : null;
  if (leafCaster) {
    ctx.gfx.extendMaterial(leafCaster, {
      key: 'flora.leafCaster',
      uniforms: { uProxy, uFloraTime, uWind },
      vertexHead: `${INSTANCE}${PLANT_VERTEX}
uniform vec4 uProxy[${rows.length}];
${WIND}`,
      vertexTransform: `
  {
    float c = cos(iB.x); float s = sin(iB.x);
    vec3 p = position * iA.w;
    if (aC2.w > 0.5) p *= uProxy[int(iB.y + 0.5)].zyz;       // the shape that all shrubs share, 1 m high and wide
    transformed = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s) + iA.xyz;
    transformed.xz += floraWind(iA.xyz, max(p.y, 0.0));
    #ifdef USE_MAP
      vec2 at = floraFlutter > 0.0 ? floraUv * 0.98 + 0.01 : vec2(0.5);
      vMapUv = (vec2(mod(floraCell, ${ATLAS_COLS}.0), floor(floraCell / ${ATLAS_COLS}.0)) + at) / vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
    #endif
  }`,
    });
  }

  // --- Low has no shadows: a soft leafy stain where the shade of a tree would lie -------------
  const blob = blobs ? lit({ map: leaf, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }) : null;
  if (blob) {
    ctx.gfx.extendMaterial(blob, {
      key: 'flora.blob',
      uniforms: { uProxy, uStar: { value: rows.map((r) => r.star) }, uKeyDir: u.uKeyDir, uKeyColor: u.uKeyColor, uFade },
      vertexHead: `${INSTANCE}
uniform vec4 uProxy[${rows.length}]; uniform float uStar[${rows.length}]; uniform vec3 uKeyDir; uniform vec3 uKeyColor; uniform vec4 uFade;
varying float vFloraDark; varying vec2 vFloraRim;`,
      vertexTransform: `
  {
    // iB = slope of the ground along x and z, row, turn · iA.w = scale
    vFloraRim = position.xy;
    int row = int(iB.z + 0.5);
    vec4 d = uProxy[row];
    float r = d.z * iA.w * 1.15;
    vec2 away = -uKeyDir.xz / max(uKeyDir.y, 0.25) * 0.5 * d.y * (1.0 + d.w) * iA.w;
    away *= min(1.0, 2.2 * r / max(length(away), 1e-3));
    float c = cos(iB.w); float s = sin(iB.w);
    vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * r + away;
    transformed = iA.xyz + vec3(q.x, q.x * iB.x + q.y * iB.y + 0.04, q.y);
    float cell = uStar[row] > 0.5 ? ${CELL.star}.0 : ${CELL.blob}.0;
    #ifdef USE_MAP
      vMapUv = (vec2(mod(cell, ${ATLAS_COLS}.0), floor(cell / ${ATLAS_COLS}.0)) + uv * 0.98 + 0.01) / vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
    #endif
    vFloraDark = 0.52 * smoothstep(0.15, 1.6, max(uKeyColor.r, uKeyColor.g) * smoothstep(0.02, 0.2, uKeyDir.y)) * (1.0 - smoothstep(0.7 * uFade.y, uFade.y, distance(cameraPosition, iA.xyz)));
  }`,
      fragmentHead: 'varying float vFloraDark; varying vec2 vFloraRim;',
      fragmentColor: 'diffuseColor = vec4(0.0, 0.0, 0.0, textureLod(map, vMapUv, 1.6).a * vFloraDark * (1.0 - smoothstep(0.55, 0.98, length(vFloraRim))));',
    });
  }

  const all = [mesh, impostor, cover, grass, caster, leafCaster, blob].filter(Boolean);
  for (const m of [mesh, impostor, cover, grass]) if (m) ctx.gfx.registerMaterial(m);
  return {
    mesh, impostor, cover, grass, caster, leafCaster, blob, uniforms: { ...shared, ...atlas },
    dispose() {
      for (const m of all) m.dispose();
    },
  };
}

/** Height, -1…1 in the picture of an impostor from elevation `e`, below which it shows the bare stem only. */
export function splitOf({ radius, mid, half, split }, e) {
  const even = 2 * LOWER - 1;
  if (!split) return even;
  const tall = half * Math.cos(e) + radius * Math.sin(e);
  return Math.max(even, ((split - mid) * Math.cos(e) - radius * Math.sin(e)) / tall);
}
