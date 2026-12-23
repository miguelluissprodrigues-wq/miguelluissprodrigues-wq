/**
 * Shaders of the flora: near trees, impostors, ground cover and shadow proxies, all as extensions
 * of the tier's lit material, so light, shadows, fog and wetness come from core.
 *
 * Instances carry two vec4: iA = x, y, z, scale · iB = turn, row, tint, mode (`scatter.js`).
 */
import { DoubleSide, Vector2, Vector4 } from 'three';
import { ATLAS_COLS, ATLAS_ROWS, CELL } from './atlas.js';

/** Elevations (radians) from which impostors are baked. */
export const BAKE_ELEVATIONS = [0.1, 0.82];
/** Views per row: two elevations of two directions; the opposite two are mirrored. */
export const VIEWS = 4;

const INSTANCE = 'attribute vec4 iA; attribute vec4 iB;';

/** Interleaved gradient noise: the same pattern for both sides of a cross-fade. */
const DITHER = `
float floraDither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
vec3 floraTint(vec3 c, float t) { return c * mix(vec3(0.84, 0.88, 0.82), vec3(1.16, 1.1, 0.98), t); }
`;

const WIND = `
uniform float uFloraTime; uniform vec2 uWind;
vec2 floraWind(vec3 at, float h) {
  float gust = 0.6 + 0.4 * sin(uFloraTime * 0.9 + dot(at.xz, vec2(0.035, 0.028))) + 0.25 * sin(uFloraTime * 2.1 + at.x * 0.31 + at.z * 0.17);
  return uWind * gust * h * h * 0.00016;
}`;

const LEAF_SAMPLE = `
vec4 floraLeaf(vec2 uv, float cell) {
  float id = floor(cell + 0.5);
  vec2 grid = vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
  vec2 corner = vec2(mod(id, grid.x), floor(id / grid.x));
  return textureGrad(uLeaf, (corner + fract(uv) * 0.992 + 0.004) / grid, dFdx(uv) / grid, dFdy(uv) / grid);
}`;

/** Our own normal instead of the flat one of the card, leaning to the sun for soft foliage. */
const lightWith = (expression, after = '') => [['lights_fragment_begin', `
  normal = normalize((viewMatrix * vec4(${expression}, 0.0)).xyz);
#include <lights_fragment_begin>
${after}`]];

const GLOW = `
  {
    float floraSee = max(dot(normalize(vGfxWorldPos - cameraPosition), uSunDir), 0.0);
    totalEmissiveRadiance += diffuseColor.rgb * uSunColor * uSunIntensity * floraLeafy * (0.015 + 0.09 * floraSee * floraSee * floraSee) * smoothstep(-0.02, 0.1, uSunDir.y);
  }`;
/** The same light through the blades of the ground cover, which stands in the shade of the trees: only where the sun gets. */
const SHADED_GLOW = `
  {
    float floraSee = max(dot(normalize(vGfxWorldPos - cameraPosition), uSunDir), 0.0);
    reflectedLight.directDiffuse *= 1.0 + floraLeafy * (0.3 + 1.2 * floraSee * floraSee * floraSee);
  }`;
const SUN = 'uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunIntensity;';

/**
 * @param {object} ctx system context
 * @param {{ leaf: import('three').Texture, rows: object[], sway: boolean, coverRows: object[] }} o
 *   `rows[i]` = { radius, mid, half, trunkR, height, crownR, bottom, star } per row of the variants
 */
export function createMaterials(ctx, { leaf, rows, sway, coverRows }) {
  const u = ctx.gfx.uniforms;
  const shared = {
    uLeaf: { value: leaf },
    uFloraTime: { value: 0 },
    uWind: u.uWind,
    /** Near mesh → impostor between x and y metres; wild trees → clumps between z and w. */
    uFade: { value: new Vector4(60, 80, 300, 350) },
    /** Placed trees shrink away between x and y metres from the camera. */
    uRing: { value: new Vector2(900, 1100) },
    uCoverFade: { value: new Vector2(40, 55) },
    uIds: { value: 0 },
  };
  const { uFade, uFloraTime, uWind, uLeaf, uIds } = shared;
  const sun = { uSunDir: u.uSunDir, uSunColor: u.uSunColor, uSunIntensity: u.uSunIntensity };
  const lit = (params) => ctx.gfx.litMaterial({ roughness: 0.82, side: DoubleSide, ...params });
  const IDS = 'if (uIds > 0.5) diffuseColor.rgb = 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.33, 0.67) + floraRow * 0.618034));';

  // --- near trees ----------------------------------------------------------------------------
  const mesh = lit();
  ctx.gfx.extendMaterial(mesh, {
    key: sway ? 'flora.mesh' : 'flora.mesh.still',
    uniforms: { uLeaf, uFade, uIds, uCamPos: u.uCamPos, ...sun, ...(sway ? { uFloraTime, uWind } : {}) },
    vertexHead: `${INSTANCE}
attribute float aCell; attribute vec4 aC1; attribute vec4 aC2;
uniform vec4 uFade; uniform vec3 uCamPos;
varying vec4 vFloraN; varying vec4 vFloraUv; varying vec4 vFloraC1; varying vec4 vFloraC2; varying float vFloraRow;
${sway ? WIND : ''}`,
    vertexTransform: `
  {
    float c = cos(iB.x); float s = sin(iB.x);
    vec3 p = position * iA.w;
    transformed = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s) + iA.xyz;
    ${sway ? `transformed.xz += floraWind(iA.xyz, max(p.y, 0.0));
    float leafy = aC2.w * min(length(uWind), 14.0) * 0.0075;
    transformed += leafy * vec3(sin(uFloraTime * 3.1 + p.x * 2.3 + p.y * 1.7 + iB.x), 0.6 * sin(uFloraTime * 4.3 + p.z * 2.9 + iB.x), sin(uFloraTime * 2.7 + p.z * 2.1 - p.y * 1.3));` : ''}
    vFloraN = vec4(normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s, smoothstep(uFade.x, uFade.y, distance(uCamPos, iA.xyz)));
    vFloraUv = vec4(uv, aCell, iB.z);
    vFloraC1 = aC1; vFloraC2 = aC2; vFloraRow = iB.y;
  }`,
    fragmentHead: `uniform sampler2D uLeaf; uniform float uIds; ${SUN}
varying vec4 vFloraN; varying vec4 vFloraUv; varying vec4 vFloraC1; varying vec4 vFloraC2; varying float vFloraRow;
float floraLeafy; float floraRow;
${DITHER}${LEAF_SAMPLE}`,
    fragmentColor: `
  {
    vec4 leaf = floraLeaf(vFloraUv.xy, vFloraUv.z);
    floraLeafy = clamp(vFloraC2.w * 50.0, 0.0, 1.0);             // 0 on wood, which is never cut out
    float noise = floraDither();
    // Leaves right in front of the lens fade away.
    float lens = 1.0 - smoothstep(0.7, 2.2, distance(vGfxWorldPos, cameraPosition));
    if ((leaf.a < 0.5 && floraLeafy > 0.0) || noise < vFloraN.w || noise < lens * floraLeafy) discard;
    diffuseColor.rgb = floraTint(mix(vFloraC1.rgb, vFloraC2.rgb, leaf.g) * (2.0 * leaf.r) * vFloraC1.a, vFloraUv.w);
    floraRow = floor(vFloraRow + 0.5);
    ${IDS}
  }`,
    fragmentEmissive: GLOW,
    replace: lightWith('normalize(vFloraN.xyz) + 0.35 * floraLeafy * uSunDir'),
  });

  // --- impostors -----------------------------------------------------------------------------
  const impostor = lit();
  const uRows = { value: rows.map((r) => new Vector4(r.radius, r.mid, r.half, 0)) };
  const atlas = { uImpostorColour: { value: null }, uImpostorNormal: { value: null }, uImpostorGrid: { value: new Vector2(16, 8) } };
  const [E0, E1] = BAKE_ELEVATIONS;
  ctx.gfx.extendMaterial(impostor, {
    key: 'flora.impostor',
    uniforms: {
      uRows, uFade, uIds, uRing: shared.uRing, uCamPos: u.uCamPos, uTileMask: u.uTileMask, uWorldMin: u.uWorldMin, uTileSize: u.uTileSize, ...atlas, ...sun,
    },
    vertexHead: `${INSTANCE}
uniform vec4 uRows[${rows.length}]; uniform vec4 uFade; uniform vec2 uRing; uniform vec3 uCamPos;
uniform sampler2D uTileMask; uniform vec2 uWorldMin; uniform float uTileSize; uniform vec2 uImpostorGrid;
varying vec4 vFloraUv; varying vec4 vFloraRight; varying vec4 vFloraUp; varying vec4 vFloraTo;`,
    vertexTransform: `
  {
    vec4 shape = uRows[int(iB.y + 0.5)];
    vec3 to = uCamPos - iA.xyz;
    float dist = length(to);
    float size = iA.w;
    float mode = iB.w;
    // Shown where the noise is below x and not below y.
    vec2 keep = vec2(1.0, 0.0);
    if (mode < 1.5) keep.x = smoothstep(uFade.x, uFade.y, dist);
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
    transformed = iA.xyz + size * (vec3(0.0, shape.y, 0.0) + right * shape.x * position.x + up * tall * position.y);
    float cell = floor(iB.y + 0.5) * ${VIEWS}.0 + 2.0 * high + side;
    vec2 corner = vec2(mod(cell, uImpostorGrid.x), floor(cell / uImpostorGrid.x));
    vFloraUv = vec4((corner + 0.5 + 0.5 * vec2(position.x * mirror, position.y)) / uImpostorGrid, keep);
    vFloraRight = vec4(right * mirror, iB.z); vFloraUp = vec4(up, iB.y); vFloraTo = vec4(facing, 0.0);
  }`,
    fragmentHead: `uniform sampler2D uImpostorColour; uniform sampler2D uImpostorNormal; uniform float uIds; ${SUN}
varying vec4 vFloraUv; varying vec4 vFloraRight; varying vec4 vFloraUp; varying vec4 vFloraTo;
vec3 floraN; float floraLeafy; float floraRow;
${DITHER}`,
    fragmentColor: `
  {
    vec2 texel = vFloraUv.xy * vec2(textureSize(uImpostorColour, 0));
    float lod = clamp(0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))), 0.0, 3.6);
    vec4 leaf = textureLod(uImpostorColour, vFloraUv.xy, lod);
    float noise = floraDither();
    if (leaf.a * (1.0 + 0.28 * lod) < 0.5 || noise >= vFloraUv.z || noise < vFloraUv.w) discard;
    vec4 nn = textureLod(uImpostorNormal, vFloraUv.xy, lod);
    vec3 n = nn.xyz * 2.0 - 1.0;
    floraN = vFloraRight.xyz * n.x + vFloraUp.xyz * n.y + vFloraTo.xyz * n.z;
    floraLeafy = 1.0;
    diffuseColor.rgb = floraTint(leaf.rgb * leaf.rgb, vFloraRight.w);
    floraRow = floor(vFloraUp.w + 0.5);
    ${IDS}
  }`,
    fragmentEmissive: GLOW,
    replace: lightWith('normalize(floraN + vec3(0.0, 1e-4, 0.0)) + 0.35 * uSunDir'),
  });

  // --- ground cover --------------------------------------------------------------------------
  const cover = coverRows ? lit() : null;
  if (cover) {
    ctx.gfx.extendMaterial(cover, {
      key: sway ? 'flora.cover' : 'flora.cover.still',
      uniforms: {
        uLeaf, uCoverFade: shared.uCoverFade, uCamPos: u.uCamPos, ...sun, ...(sway ? { uFloraTime, uWind } : {}),
        uCoverSize: { value: coverRows.map((r) => new Vector4(r.half, r.height, r.cellId, r.flat)) },
        uCoverC1: { value: coverRows.map((r) => new Vector4(...r.rgb1, 1)) },
        uCoverC2: { value: coverRows.map((r) => new Vector4(...r.rgb2, 1)) },
      },
      vertexHead: `${INSTANCE}
uniform vec4 uCoverSize[${coverRows.length}]; uniform vec4 uCoverC1[${coverRows.length}]; uniform vec4 uCoverC2[${coverRows.length}];
uniform vec2 uCoverFade; uniform vec3 uCamPos;
varying vec4 vFloraN; varying vec4 vFloraUv; varying vec3 vFloraC1; varying vec3 vFloraC2; varying float vFloraSoft;
${sway ? WIND : ''}`,
      vertexTransform: `
  {
    int kind = int(iB.y + 0.5);
    vec4 shape = uCoverSize[kind];
    float size = iA.w * (1.0 - smoothstep(uCoverFade.x, uCoverFade.y, distance(uCamPos, iA.xyz)));
    float a = iB.x + position.z * 1.0472;
    vec2 along = vec2(cos(a), sin(a));
    vec3 q = shape.w > 0.5 && shape.w < 1.5
      ? vec3(along * position.x * shape.x, 0.0).xzy + vec3(-along.y, 0.0, along.x) * (2.0 * position.y - 1.0) * shape.x + vec3(0.0, shape.y * (0.4 + position.z * 0.45), 0.0)
      : vec3(along.x * position.x * shape.x, position.y * shape.y, along.y * position.x * shape.x);
    if (shape.w < 0.5) q.xz += vec2(-along.y, along.x) * (position.z - 1.0) * shape.x * 0.35;
    if (shape.w > 1.5) q.xz += vec2(-along.y, along.x) * (position.z - 1.0) * shape.x * 0.2;
    transformed = iA.xyz + size * q;
    ${sway ? `if (shape.w < 0.5) transformed.xz += position.y * position.y * shape.y * size * uWind * 0.03 * (0.8 + 0.5 * sin(uFloraTime * 2.4 + iA.x * 0.5 + iA.z * 0.37) + 0.25 * sin(uFloraTime * 5.3 + iA.x * 2.0));` : ''}
    // Turf takes the light of the ground it stands on; its foot is as dark as the ground between the blades.
    bool turf = shape.w > 1.5;
    vFloraN = vec4(turf ? vec3(0.0, 1.0, 0.0) : normalize(vec3(q.x, 1.1, q.z)), turf ? mix(0.8, 1.12, position.y) : shape.w > 0.5 ? 0.9 : mix(0.6, 1.08, position.y));
    vFloraSoft = turf ? 0.0 : 1.0;
    vFloraUv = vec4(position.x * 0.496 + 0.5, position.y * 0.992 + 0.004, shape.z, iB.z);
    vFloraC1 = uCoverC1[kind].rgb; vFloraC2 = uCoverC2[kind].rgb;
  }`,
      fragmentHead: `uniform sampler2D uLeaf; ${SUN}
varying vec4 vFloraN; varying vec4 vFloraUv; varying vec3 vFloraC1; varying vec3 vFloraC2; varying float vFloraSoft;
float floraLeafy;
${DITHER}${LEAF_SAMPLE}`,
      fragmentColor: `
  {
    vec4 leaf = floraLeaf(vFloraUv.xy, vFloraUv.z);
    if (leaf.a < 0.5) discard;
    floraLeafy = 0.6 * vFloraSoft;
    diffuseColor.rgb = floraTint(mix(vFloraC1, vFloraC2, leaf.g) * (0.35 + 1.3 * leaf.r) * vFloraN.w, mix(0.5, vFloraUv.w, 0.35 + 0.65 * vFloraSoft));
  }`,
      replace: lightWith('normalize(vFloraN.xyz) + 0.2 * vFloraSoft * uSunDir', SHADED_GLOW),
    });
  }

  // --- shadow proxies: a trunk and four leafy cards (8 triangles) ----------------------------
  const caster = lit({ map: leaf, alphaTest: 0.5 });
  ctx.gfx.extendMaterial(caster, {
    key: 'flora.caster',
    uniforms: { uProxy: { value: rows.map((r) => new Vector4(r.trunkR, r.height, r.crownR, r.bottom)) }, uStar: { value: rows.map((r) => r.star) }, uFloraTime, uWind },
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

  const all = [mesh, impostor, cover, caster].filter(Boolean);
  for (const m of [mesh, impostor, cover]) if (m) ctx.gfx.registerMaterial(m);
  return {
    mesh, impostor, cover, caster, uniforms: { ...shared, ...atlas },
    dispose() {
      for (const m of all) m.dispose();
    },
  };
}
