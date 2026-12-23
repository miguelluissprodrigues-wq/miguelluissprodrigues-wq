/**
 * GLSL of the ground. `library` paints any surface class at a world position from the class table and the
 * detail textures; the terrain's own materials and `terrain.surfaceLook` share it, so that a raised
 * pavement or a deck looks exactly like the ground beside it.
 */
import { DETAIL } from './looks.js';
import { FAMILIES, FAMILY_ORDER, ID_GUTTER, ID_SIZE, ID_SPAN, LEVEL, codeExpression } from './maps.js';

const layer = (name) => DETAIL.indexOf(name).toFixed(1);

/** `#define`s of a tier. */
export function defines(knobs) {
  return [
    knobs.normals && '#define TER_NORMALS', knobs.rich && '#define TER_RICH', knobs.puddles && '#define TER_PUDDLES',
  ].filter(Boolean).join('\n') + '\n';
}

/** Constants with the ids of the classes the code treats by name. */
function idConstants(world) {
  return world.classes.surface.map((c) => `const int C_${c.name.toUpperCase()} = ${c.id};`).join('\n');
}

/** Uniform names the library needs: uTerClass, uTerDetail, uTime, uWetness, uRain. */
export function library(world) {
  return `
${idConstants(world)}
uniform vec4 uTerClass[${world.classes.surface.length * 4}];
uniform highp sampler2DArray uTerDetail;
uniform float uTime;
uniform float uWetness;
uniform float uRain;

#ifdef TER_RICH
#define TER_REPEAT 1.2
#else
#define TER_REPEAT 4.0
#endif

struct Ter { vec3 color; float rough; vec2 slope; float flat_; };

vec4 terTex(float which, vec2 uv, vec2 gx, vec2 gy) {
  return textureGrad(uTerDetail, vec3(uv, which), gx, gy);
}
float terHash(vec2 c) {
  uvec2 v = uvec2(ivec2(c) + 32768);
  uint h = v.x * 1597334677u ^ v.y * 3812015801u;
  h = (h ^ (h >> 15u)) * 2246822519u;
  return float((h ^ (h >> 13u)) >> 8u) / 16777215.0;
}

// Large black and white waves of the squares: 1 = black.
// shown: 0…1, the bands taper off as it falls.
float terWaves(vec2 p, float px, float shown) {
  float phase = p.y / 2.1 + 0.36 * sin(p.x * 1.0472) + 0.05 * sin(p.x * 3.14);
  float w = clamp(px * 0.75, 0.012, 0.5);
  float t = abs(fract(phase) - 0.5) * 2.0;
  float from = mix(1.0 + w, 0.56, shown);
  return mix(smoothstep(from - w, from + w, t), 0.44 * shown, smoothstep(0.3, 0.5, w));
}

// Bedded rock on steep faces; p: metres along the face and up.
Ter terCliff(vec3 wp, vec3 n, vec2 gx, vec2 gy, float gh, vec4 mac) {
  bool alongX = abs(n.z) > abs(n.x);
  vec2 p = vec2(alongX ? wp.x : wp.z, wp.y * 1.4);
  vec2 dx = vec2(alongX ? gx.x : gx.y, gh) / 9.0;
  vec2 dy = vec2(alongX ? gy.x : gy.y, gh) / 9.0;
  vec4 d = terTex(${layer('rock')}, p / 9.0, dx, dy);
  float bed = wp.y * 0.55 + 1.6 * mac.r + 0.5 * mac.b;
  float band = abs(fract(bed) - 0.5) * 2.0;
  float tone = terHash(vec2(floor(bed), 7.0));
  vec3 c = mix(vec3(0.33, 0.275, 0.2), vec3(0.45, 0.4, 0.315), tone);
  c = mix(c, vec3(0.42, 0.3, 0.17), 0.45 * smoothstep(0.5, 0.75, mac.g));
  c *= 1.0 + 0.75 * (d.r * 2.0 - 1.0);
  c *= 0.72 + 0.28 * smoothstep(0.02, 0.22, band);
  Ter t;
  t.color = c;
  t.rough = 0.93;
  t.slope = (d.ba - 0.5) * 2.4;
  t.flat_ = 0.0;
  return t;
}

/**
 * wp: world position; uv: metres on the surface (wp.xz on the ground); gx, gy: screen derivatives of uv; n: world normal;
 * dist: metres from the camera; wear, grime: 0…1; mac: four large noises.
 */
float terWetTop = 0.12;           // metres above the sea that waves keep wet here
Ter terSurface(int cls, vec3 wp, vec2 uv, vec2 gx, vec2 gy, vec3 n, float dist, float wear, float grime, vec4 mac) {
  vec4 a = uTerClass[cls * 4];
  vec4 b = uTerClass[cls * 4 + 1];
  vec4 e = uTerClass[cls * 4 + 2];
  vec4 k = uTerClass[cls * 4 + 3];
  float px = length(gx) + length(gy);
  bool road = cls == C_ASPHALT || cls == C_PARKING || cls == C_TRACK;
  vec2 q = uv * k.x;
  vec4 d = terTex(b.a, q, gx * k.x, gy * k.x);
#ifdef TER_RICH
  // A second, turned and larger copy breaks up the repeat of natural ground.
  if (cls != C_PAVEMENT && cls != C_PLAZA && cls != C_COBBLE && cls != C_CONCRETE) {
    mat2 turn = mat2(0.788, 0.616, -0.616, 0.788) * 0.31;
    vec4 d2 = terTex(b.a, turn * q, turn * gx * k.x, turn * gy * k.x);
    d.r = 0.5 + (d.r - 0.5) * 0.75 + (d2.r - 0.5) * 0.6;
    d.g = clamp(0.6 * d.g + 0.6 * d2.g, 0.0, 1.0);
    d.ba = 0.5 + (d.ba - 0.5) * 0.85 + (d2.ba - 0.5) * 0.4;
  }
#endif
  float tone = smoothstep(0.25, 0.75, 0.65 * mac.r + 0.35 * mac.g);
  vec3 c = mix(a.rgb, b.rgb, tone);
  float rough = a.a;
  float bump = k.z;
  float smoothness = 0.0;

  if (road) {
    // Repairs: rectangles of newer, darker binder.
    vec2 cell = vec2(13.0, 9.0);
    vec2 g = floor(uv / cell);
    float h = terHash(g);
    if (h > (cls == C_TRACK ? 0.94 : 0.8)) {
      vec2 f = fract(uv / cell) * cell;
      vec2 size = vec2(1.2 + 3.4 * terHash(g + 91.0), 0.8 + 1.8 * terHash(g + 57.0));
      vec2 at = vec2(1.0) + (cell - size - 2.0) * vec2(terHash(g + 13.0), terHash(g + 29.0));
      vec2 rim = min(f - at, at + size - f);
      float edge = min(rim.x, rim.y) + 0.10 * (mac.a - 0.5);
      float w = max(px, 0.03);
      float inside = smoothstep(-w, w, edge);
      float seam = inside * (1.0 - smoothstep(0.04 + w, 0.09 + 2.0 * w, edge)) * smoothstep(0.5, 0.05, px);
      c *= 1.0 - (0.07 + 0.12 * terHash(g + 41.0)) * inside - 0.15 * seam;
      rough -= 0.05 * inside;
    }
    // Sealed cracks along the contour lines of a noise, here and there.
    float line = abs(mac.b - 0.5) / max(0.0001, 0.006 + 0.012 * px);
    float where = smoothstep(0.6, 0.72, mac.g) * smoothstep(0.35, 0.05, px);
    c *= 1.0 - 0.34 * where * (1.0 - smoothstep(0.5, 1.3, line));
    c *= 0.9 + 0.2 * mac.a;
    c = mix(c, c * 1.17 + 0.006, wear);               // polished stone shows in the wheel tracks
    rough -= 0.13 * wear;
    c = mix(c, vec3(0.17, 0.15, 0.12), 0.32 * grime * (0.5 + mac.b));
  } else if (cls == C_PLAZA) {
    // Waves belong to the promenades and squares near the sea, not to car parks up in the hills.
    float shown = smoothstep(0.44, 0.52, mac.r) * smoothstep(75.0, 60.0, wp.y);
    float black = terWaves(uv + 0.05 * (d.ba - 0.5), px, shown);
    c = mix(c, vec3(0.042, 0.043, 0.047), black * 0.93);
  } else if (cls == C_PAVEMENT) {
    c *= 0.93 + 0.14 * mac.b;
    c = mix(c, c * vec3(0.78, 0.76, 0.72), 0.45 * smoothstep(0.55, 0.8, mac.g) + 0.2 * grime);
  } else if (cls == C_GOLF || cls == C_PITCH) {
    float s = sin(dot(uv, cls == C_GOLF ? vec2(0.62, 0.40) : vec2(1.15, 0.0)));
    c *= 1.0 + 0.09 * smoothstep(-0.35, 0.35, s) - 0.045;
  } else if (cls == C_FARMLAND) {
    float s = sin(dot(uv, vec2(3.7, 1.9)) + 2.4 * mac.r);
    float shown = smoothstep(1.6, 0.4, px);
    c *= 1.0 + 0.2 * s * shown;
    d.ba += vec2(0.09, 0.046) * cos(dot(uv, vec2(3.7, 1.9)) + 2.4 * mac.r) * smoothstep(0.8, 0.1, px);
  } else if (cls == C_GARDEN || cls == C_LAWN || cls == C_MEADOW || cls == C_SCRUB || cls == C_DUNE || cls == C_GROUND) {
    // Bare and dry patches.
    float dry = smoothstep(0.60, 0.74, mac.b * 0.6 + mac.g * 0.4 + 0.1 * (d.r - 0.5));
    c = mix(c, cls == C_DUNE ? vec3(0.2, 0.22, 0.09) : mix(e.rgb, vec3(0.37, 0.29, 0.18), 0.5), dry * (cls == C_LAWN ? 0.3 : 0.55));
  }

  c = mix(c, e.rgb, d.g * e.a);
  c *= 1.0 + k.y * (d.r * 2.0 - 1.0) / (1.0 + TER_REPEAT * px);          // from afar the repeat would show
  if (!road && cls != C_PLAZA && cls != C_PAVEMENT && cls != C_COBBLE) c *= 0.84 + 0.32 * mac.b;

  float wet = uWetness * (0.35 + 0.65 * smoothstep(0.35, 0.9, n.y));
  // The sea keeps the lowest strip of the beach wet, whatever the class.
  if (cls == C_SAND || cls == C_ROCK || cls == C_DUNE || cls == C_SEA) {
    wet = max(wet, 1.0 - smoothstep(terWetTop, terWetTop + 0.25, wp.y + 0.12 * (mac.b - 0.5)));
    bump *= mix(1.0, 0.35, wet);
  }
  if (cls != C_WATER && cls != C_POOL) {
    c *= 1.0 - 0.52 * wet * k.w;
    float sheen = road || cls == C_PLAZA || cls == C_PAVEMENT || cls == C_COBBLE || cls == C_CONCRETE ? 0.34 : 0.62;
    rough = mix(rough, min(rough, sheen), wet * 0.9);
#ifdef TER_PUDDLES
    if (uWetness > 0.02 && n.y > 0.985 && (road || cls == C_CONCRETE || cls == C_PLAZA)) {
      float low = 0.55 * mac.b + 0.45 * mac.r + 0.10 * wear + 0.05 * (0.5 - d.r);
      float pool = smoothstep(0.60, 0.64, low * (0.86 + 0.14 * uWetness)) * smoothstep(0.985, 0.996, n.y) * smoothstep(0.3, 0.8, uWetness);
      c *= 1.0 - 0.45 * pool;
      rough = mix(rough, 0.05, pool);
      smoothness = pool;
    }
#endif
  }

  Ter t;
  t.color = max(c, vec3(0.002));
  t.rough = clamp(rough, 0.04, 1.0);
  t.slope = (d.ba - 0.5) * 2.0 * bump * (1.0 - smoothness);
#ifdef TER_PUDDLES
  if (smoothness > 0.0 && uRain > 0.0 && dist < 60.0) {
    vec2 rip = terTex(${layer('noise')}, uv * 0.9 + vec2(0.31, 0.17) * floor(uTime * 12.0), gx * 0.9, gy * 0.9).ba - 0.5;
    t.slope += rip * 0.16 * smoothness * uRain;
  }
#endif
  t.flat_ = smoothness;
  return t;
}

Ter terMix(Ter a, Ter b, float w) {
  return Ter(mix(a.color, b.color, w), mix(a.rough, b.rough, w), mix(a.slope, b.slope, w), mix(a.flat_, b.flat_, w));
}

// Sand with darker beds of weed, bluer with depth.
vec3 terSeabed(float y, vec4 mac) {
  vec3 bed = mix(vec3(0.42, 0.37, 0.25), vec3(0.24, 0.25, 0.17), smoothstep(0.4, 0.8, 0.6 * mac.r + 0.4 * mac.b));
  return mix(vec3(0.02, 0.075, 0.09), bed, exp(min(y, 0.0) * 0.28)) * (0.92 + 0.16 * mac.a);
}

vec4 terMacro(vec2 p, vec2 gx, vec2 gy) {
  vec4 m = terTex(${layer('noise')}, p / 83.0, gx / 83.0, gy / 83.0);
#ifdef TER_RICH
  vec4 o = terTex(${layer('noise')}, p.yx / 391.0 + 0.37, gx.yx / 391.0, gy.yx / 391.0);
  m.rg = clamp(0.5 + (m.rg - 0.5) * 0.8 + (o.rg - 0.5) * 0.7, 0.0, 1.0);
#endif
  return m;
}
`;
}

/** Applies `terSlope` (world x, z slopes) to the shading normal; replaces `lights_fragment_begin`. */
export const NORMAL_STAGE = `
#ifdef TER_NORMALS
  normal = normalize((viewMatrix * vec4(normalize(terN + terTilt), 0.0)).xyz);
#endif
#include <lights_fragment_begin>`;

/** GLSL functions that decode the surface maps. */
function mapDecoding(world) {
  const id = (name) => world.ids.surface[name];
  const codes = FAMILY_ORDER.map((f, k) => {
    const names = FAMILIES[f];
    return `  if (family == ${k}) return ${names.slice(1).reverse().reduce((rest, n, i) => `code == ${names.length - 1 - i} ? ${id(n)} : ${rest}`, id(names[0]))};`;
  }).join('\n');
  const levels = Object.entries(LEVEL).filter(([, v]) => v !== 1).map(([n, v]) => `cls == ${id(n)} ? ${v.toFixed(2)} : `).join('');
  return `
int terCode(int packed_, int family) {
${FAMILY_ORDER.map((_, f) => `  if (family == ${f}) return ${codeExpression(f, 'packed_')};`).join('\n')}
  return 0;
}
int terClassOf(int family, int code) {
${codes}
  return ${id('ground')};
}
float terLevel(int cls) { return ${levels}1.0; }
`;
}

const NEAR_HEAD = `
varying vec3 vTerN;
flat varying vec4 vTerPatch;`;

/** Vertex code of LOD0 and LOD1: normal, and the map of the patch from its instance number. */
export const nearVertex = {
  head: `${NEAR_HEAD}
uniform vec4 uTerPatch[64];
uniform int uTerParts;`,
  transform: `
#ifdef USE_BATCHING
  vTerPatch = uTerPatch[int(getIndirectIndex(gl_DrawID)) / uTerParts];
#else
  vTerPatch = vec4(0.0, 0.0, -1.0, 0.0);
#endif
  vTerN = normal;`,
};

/** Fragment code of LOD0 and LOD1. */
export function nearFragment(world, knobs) {
  const head = `
${defines(knobs)}
${NEAR_HEAD}
${library(world)}
${mapDecoding(world)}
uniform highp sampler2DArray uTerMapA;
uniform highp sampler2DArray uTerMapB;
uniform highp sampler2DArray uTerIds;
uniform sampler2D uTerOverview;
uniform sampler2D uTerShore;  // of the ocean: how open the shore is
uniform vec4 uTerShoreGrid;
uniform float uTerRunUp;     // metres that waves climb on an open beach; below 0: no ocean
uniform vec4 uTerWorld;      // xMin, zMin, 1 / width, 1 / depth
uniform vec4 uTerSpan;       // span, margin, texels of map A, texels of map B
uniform vec4 uTerFade;       // overview from, to; bump until; holes for the ocean
uniform int uTerDebug;       // 0 none, 1 classes, 2 LOD, 3 coverage
uniform vec3 uTerTint;
uniform vec3 uTerFlat[${world.classes.surface.length}];
vec3 terTilt;
vec3 terN;
vec3 terDebugColor;

int terOwn;                       // family of the cell itself: 0 natural, 1…4
int terIdAt(vec2 cell, out int natural_) {
  vec4 t = texelFetch(uTerIds, ivec3(clamp(ivec2(floor(cell)), 0, ${ID_SIZE - 1}), int(vTerPatch.w + 0.5)), 0);
  int g = int(t.g * 255.0 + 0.5);
  natural_ = g & 31;
  terOwn = g >> 5;
  return int(t.r * 255.0 + 0.5);
}`;

  const color = `
{
  vec3 wp = vGfxWorldPos;
  vec2 gx = dFdx(wp.xz);
  vec2 gy = dFdy(wp.xz);
  float gh = abs(dFdx(wp.y)) + abs(dFdy(wp.y));
  float dist = distance(wp, cameraPosition);
  terN = normalize(vTerN);
  vec4 mac = terMacro(wp.xz, gx, gy);
  if (uTerRunUp >= 0.0 && wp.y < 1.0) {
    terWetTop = uTerRunUp * textureLod(uTerShore, (wp.xz - uTerWorld.xy) * uTerShoreGrid.xy + 0.5 * uTerShoreGrid.zw, 0.0).r;
  }
  int top = C_SEA;
  int second = C_SEA;
  float share = 1.0;                                // of the top class
  float wear = 0.0;
  float grime = 0.0;
  bool hole = false;

  if (vTerPatch.z >= 0.0) {
    bool mapA = vTerPatch.z < 1000.0;
    float layer = mapA ? vTerPatch.z : vTerPatch.z - 1000.0;
    float extent = uTerSpan.x + 2.0 * uTerSpan.y;
    float size = mapA ? uTerSpan.z : uTerSpan.w;
    vec2 loc = wp.xz - vTerPatch.xy;
    vec3 uvw = vec3((loc + uTerSpan.y) / extent, layer);
    vec2 ux = gx / extent;
    vec2 uy = gy / extent;
    vec4 cov = mapA ? textureGrad(uTerMapA, uvw, ux, uy) : textureGrad(uTerMapB, uvw, ux, uy);
    vec4 cdx = dFdx(cov);
    vec4 cdy = dFdy(cov);
    float idScale = ${ID_SPAN.toFixed(1)} / uTerSpan.x;
    vec2 cell = loc * idScale + ${ID_GUTTER.toFixed(1)};
    int natural_ = -1;
    int unused0;
    int packed_ = terIdAt(cell, unused0);

    // Ragged borders of natural ground: look the class up a little to the side.
    vec2 jitter = (vec2(mac.a, mac.b) - 0.5) * vec2(3.4, 3.4);
#ifdef TER_RICH
    vec4 fine = terTex(${layer('noise')}, wp.xz / 7.3, gx / 7.3, gy / 7.3);
    jitter += (fine.ga - 0.5) * 2.4;
    float speck = fine.a;
#else
    float speck = mac.a;
#endif
    // Natural class by the weights of the four cells around the shifted place: borders without steps.
    vec2 shift = jitter;
    int first;
    int beside;
    terIdAt(cell, first);
    int side = terIdAt(cell + jitter * idScale, beside);
    if (first == C_DIRT || beside == C_DIRT) shift *= 0.16;                // tracks keep their width
    vec2 corner = cell + shift * idScale - 0.5;
    vec2 f = fract(corner);
    int kind[4];
    vec4 part = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
    for (int k = 0; k < 4; k++) terIdAt(corner + vec2(k & 1, k >> 1), kind[k]);
    int natural2 = kind[0];
    float share1 = -1.0;
    float share2 = 0.0;
    for (int k = 0; k < 4; k++) {
      float sum = 0.0;
      for (int m = 0; m < 4; m++) if (kind[m] == kind[k]) sum += part[m];
      if (kind[k] == natural_ && share1 >= 0.0) continue;
      if (sum > share1) {
        natural2 = natural_;
        share2 = max(share1, 0.0);
        natural_ = kind[k];
        share1 = sum;
      } else if (sum > share2) {
        natural2 = kind[k];
        share2 = sum;
      }
    }
    if (cov.r + cov.g + cov.b < 0.02) {
      vec3 at = vec3(uvw.xy + 0.7 * jitter / extent, layer);
      vec4 moved = mapA ? textureGrad(uTerMapA, at, ux, uy) : textureGrad(uTerMapB, at, ux, uy);
      // Never where the look-up lands on a street.
      cov.a = mix(cov.a, moved.a, step(moved.r + moved.g + moved.b, 0.02));
      if (cov.a > 0.5) packed_ = side;
    }

    ivec4 id = ivec4(terClassOf(0, terCode(packed_, 0)), terClassOf(1, terCode(packed_, 1)),
      terClassOf(2, terCode(packed_, 2)), terClassOf(3, terCode(packed_, 3)));
    float w[5];
    w[0] = min(cov.r / terLevel(id.x), 1.0);
    w[1] = min(cov.g / terLevel(id.y), 1.0);
    w[2] = min(cov.b / terLevel(id.z), 1.0);
    w[3] = cov.a;
    w[4] = max(1.0 - w[0] - w[1] - w[2] - w[3], 0.0);
    int i1 = 4;
    for (int i = 0; i < 4; i++) if (w[i] > w[i1]) i1 = i;
    int i2 = i1 == 0 ? 1 : 0;
    for (int i = 0; i < 5; i++) if (i != i1 && w[i] > w[i2]) i2 = i;

    // Sharpen the border between the two to one pixel. The ramp in the map is one texel wide; what counts is how
    // many texels one pixel covers ACROSS the border, so that edges stay crisp at grazing angles.
    vec2 g1 = i1 == 4 ? -vec2(dot(cdx, vec4(1.0)), dot(cdy, vec4(1.0))) : vec2(cdx[i1], cdy[i1]);
    vec2 g2 = i2 == 4 ? -vec2(dot(cdx, vec4(1.0)), dot(cdy, vec4(1.0))) : vec2(cdx[i2], cdy[i2]);
    vec2 g = g1 - g2;
    float gl = length(g);
    vec2 tx = ux * size;
    vec2 ty = uy * size;
    float across = gl > 0.002 ? length(tx * g.x + ty * g.y) / gl : max(length(tx), length(ty));
    float sharp = max(1.0, 1.0 / max(across, 0.02));
    // A pavement is one texel wide in the 2 m map of an LOD1 tile: sharpened fully it would turn into beads.
    if (extent > 1.2 * size) sharp = min(sharp, 1.5);
    float gap = w[i1] - w[i2];
    if (i1 >= 3 || i2 >= 3) {
      // Grass creeps over the edge and sand over the grass, only 1 to 2 cm on roads and paved ground. The
      // noise moves the border towards the same side from both of its sides: towards the later family.
      int hard = min(i1, i2);
      float creep = hard == 0 ? 0.2 : hard == 1 ? 0.3 : 0.7;
      gap += (i1 > i2 ? 1.0 : -1.0) * (speck - 0.5) * creep * step(0.001, w[i2]) * min(1.0, sharp - 1.0);
    }
    share = clamp(0.5 + 0.5 * gap * sharp, 0.0, 1.0);

    top = i1 == 4 ? natural_ : id[i1];
    second = i2 == 4 ? natural_ : id[i2];

    if (i1 == 4 && w[4] > 0.97 && share2 > 0.0) {
      second = natural2;
      share = clamp(0.5 + 1.6 * (share1 - share2), 0.0, 1.0);
    }
    float ramp = length(g1) / max(across, 0.02);    // change of the top channel per texel
    if (i1 < 2 && w[i1] > 0.8) {
      // Two classes of one family meet: the level in the channel tells them apart.
      float value = cov[i1];
      int other = top;
      vec2 base = cell - 0.5;
      for (int k = 0; k < 4; k++) {
        int unused_;
        int c2 = terClassOf(i1, terCode(terIdAt(base + vec2(k & 1, k >> 1), unused_), i1));
        if (c2 != top && terOwn == i1 + 1) other = c2;
      }
      float here = terLevel(top);
      float between = abs(terLevel(other) - here);
      // A steeper ramp is the outer edge of the family, which only passes through the other level.
      if (other != top && between > 0.01 && ramp < 1.1 * between + 0.06) {
        float t = (value - terLevel(other)) / (here - terLevel(other));
        second = other;
        share = clamp(0.5 + (t - 0.5) * sharp, 0.0, 1.0);
      } else if (i1 == 0) {
        // Not on the ramp at the edge of the carriageway, which passes through the same values.
        wear = clamp((1.0 - value / here) / 0.055, 0.0, 1.0) * smoothstep(0.25, 0.09, ramp) * (0.55 + 0.9 * mac.b);
      }
    }
#ifdef TER_RICH
    if (i1 < 2) {
      vec4 blur = mapA ? textureLod(uTerMapA, uvw, 3.0) : textureLod(uTerMapB, uvw, 2.0);
      grime = smoothstep(0.97, 0.55, blur[i1] / terLevel(top));
    }
#endif
    if (uTerFade.w > 0.5) {
      // The ocean's basin lies in the hole: no flat water is left beside it.
      hole = w[2] > 0.5;
      if (i1 == 2) top = second;
      if (i1 == 2 || i2 == 2) share = 1.0;
    }
  }
  if (hole) discard;

  Ter t = terSurface(top, wp, wp.xz, gx, gy, terN, dist, wear, grime, mac);
  if (share < 0.995) t = terMix(terSurface(second, wp, wp.xz, gx, gy, terN, dist, wear, grime, mac), t, share);

  bool soft = top != C_PAVEMENT && top != C_PLAZA && top != C_ASPHALT && top != C_PARKING && top != C_TRACK
    && top != C_COBBLE && top != C_CONCRETE && top != C_BALLAST && top != C_PITCH && top != C_WATER && top != C_POOL;
  if (soft) {
    float steep = smoothstep(0.80, 0.66, terN.y + 0.12 * (mac.b - 0.5));
    if (steep > 0.0) t = terMix(t, terCliff(wp, terN, gx, gy, gh, mac), steep);
  }
  if (wp.y < 0.0) {                                 // the sea bed, seen through the water
    t.color = mix(t.color, terSeabed(wp.y, mac), smoothstep(0.0, 0.8, -wp.y));
  }

  float away = smoothstep(uTerFade.x, uTerFade.y, dist);
  if (away > 0.0 && wp.y > 0.0) {
    vec2 ov = (wp.xz - uTerWorld.xy) * uTerWorld.zw;
    vec3 seen = textureGrad(uTerOverview, ov, gx * uTerWorld.zw, gy * uTerWorld.zw).rgb;
    t.color = mix(t.color, seen * (0.88 + 0.24 * mac.b) * (1.0 - 0.3 * uWetness), away);
  }
  diffuseColor.rgb = t.color;
#ifdef STANDARD
  roughnessFactor = mix(t.rough, 0.95, away);
#endif
  float relief = 1.0 - smoothstep(0.25 * uTerFade.z, uTerFade.z, dist);
  terTilt = -vec3(t.slope.x, 0.0, t.slope.y) * relief;
  terN = mix(terN, vec3(0.0, 1.0, 0.0), 0.8 * t.flat_);

  terDebugColor = uTerDebug == 1 ? uTerFlat[share < 0.5 ? second : top] : t.color * uTerTint;
}
`;

  const opaque = `
#include <opaque_fragment>
if (uTerDebug > 0) gl_FragColor.rgb = uTerDebug == 1 ? terDebugColor : mix(gl_FragColor.rgb, uTerTint, 0.45);`;
  return { head, color, replace: [['lights_fragment_begin', NORMAL_STAGE], ['opaque_fragment', opaque]] };
}

/** Far terrain: the overview picture, tiles with near geometry collapsed. */
export function farShader(world, knobs) {
  return {
    vertexHead: 'varying vec3 vTerN; uniform sampler2D uTileMask; attribute vec2 aTile;',
    vertexTransform: 'vTerN = normal; if (texelFetch(uTileMask, ivec2(aTile + 0.5), 0).r > 0.5) transformed = vec3(0.0);',
    fragmentHead: `${defines({ rich: knobs.rich })}
varying vec3 vTerN;
${library(world)}
uniform sampler2D uTerOverview;
uniform vec4 uTerWorld;
uniform int uTerDebug;
uniform vec3 uTerTint;`,
    fragmentColor: `
{
  vec3 wp = vGfxWorldPos;
  vec2 gx = dFdx(wp.xz);
  vec2 gy = dFdy(wp.xz);
  vec4 mac = terMacro(wp.xz, gx, gy);
  vec3 c = texture2D(uTerOverview, (wp.xz - uTerWorld.xy) * uTerWorld.zw).rgb;
  c *= (0.88 + 0.24 * mac.b) * (1.0 - 0.3 * uWetness);
  float steep = smoothstep(0.80, 0.62, normalize(vTerN).y);
  c = mix(c, vec3(0.36, 0.31, 0.23) * (0.7 + 0.6 * mac.a), 0.6 * steep);
  c = mix(c, terSeabed(wp.y, mac), smoothstep(0.0, 0.8, -wp.y));
  diffuseColor.rgb = c;
}`,
    replace: [['opaque_fragment', `
#include <opaque_fragment>
if (uTerDebug > 0) gl_FragColor.rgb = mix(gl_FragColor.rgb, uTerTint, 0.45);`]],
  };
}

/** Backdrop: hills of heath, wood and rock; at the border the colours of the overview's edge. */
export function backdropShader(world, knobs) {
  return {
    vertexHead: 'varying vec3 vTerN;',
    vertexTransform: 'vTerN = normal;',
    fragmentHead: `${defines({ rich: knobs.rich })}
varying vec3 vTerN;
${library(world)}
uniform sampler2D uTerOverview;
uniform vec4 uTerWorld;`,
    fragmentColor: `
{
  vec3 wp = vGfxWorldPos;
  vec2 gx = dFdx(wp.xz);
  vec2 gy = dFdy(wp.xz);
  vec4 mac = terMacro(wp.xz * 0.21, gx * 0.21, gy * 0.21);
  float wood = smoothstep(0.42, 0.62, 0.5 * mac.r + 0.35 * mac.g + 0.15 * mac.b + 0.0006 * clamp(wp.y, 0.0, 350.0));
  vec3 c = mix(vec3(0.235, 0.205, 0.11), vec3(0.075, 0.095, 0.042), wood);
  c = mix(c, vec3(0.42, 0.36, 0.29), 0.5 * smoothstep(0.62, 0.7, mac.b) * smoothstep(200.0, 60.0, wp.y));    // villages
  c = mix(c, vec3(0.3, 0.27, 0.21), smoothstep(0.86, 0.7, normalize(vTerN).y));
  vec2 size = 1.0 / uTerWorld.zw;
  vec2 p = wp.xz - uTerWorld.xy;
  vec2 q = clamp(p, vec2(30.0), size - 30.0);
  float d = distance(p, q);
  vec3 edge = textureLod(uTerOverview, q * uTerWorld.zw, 3.0 + min(d / 150.0, 3.0)).rgb;
  c = mix(edge, c, smoothstep(40.0, 1600.0, d + 500.0 * (mac.b - 0.5)));
  c = mix(c, vec3(0.03, 0.09, 0.1), smoothstep(0.0, -1.0, wp.y));
  diffuseColor.rgb = c * (0.88 + 0.24 * mac.a) * (1.0 - 0.3 * uWetness);
}`,
  };
}

/** Extension code of `surfaceLook`: one class, or a class per vertex. */
export function lookShader(world, knobs, attribute) {
  return {
    vertexHead: `varying vec3 vTerN;${attribute ? '\nattribute float aSurface;\nflat varying int vTerClass;' : ''}`,
    vertexTransform: `vTerN = normalize(mat3(modelMatrix) * normal);${attribute ? '\nvTerClass = int(aSurface + 0.5);' : ''}`,
    fragmentHead: `${defines(knobs)}
varying vec3 vTerN;
${attribute ? 'flat varying int vTerClass;' : 'uniform int uTerLook;'}
${library(world)}
uniform float uTerRelief;
vec3 terTilt;
vec3 terN;`,
    fragmentColor: `
{
  vec3 wp = vGfxWorldPos;
  terN = normalize(vTerN);
  // The ground plane on level faces, the face itself on upright ones.
  bool level = abs(terN.y) > 0.5;
  vec2 along = normalize(vec2(terN.z, -terN.x) + vec2(1e-5, 0.0));
  vec2 uv = level ? wp.xz : vec2(dot(wp.xz, along), wp.y);
  vec2 gx = level ? dFdx(wp.xz) : vec2(dot(dFdx(wp.xz), along), dFdx(wp.y));
  vec2 gy = level ? dFdy(wp.xz) : vec2(dot(dFdy(wp.xz), along), dFdy(wp.y));
  float dist = distance(wp, cameraPosition);
  vec4 mac = terMacro(wp.xz, dFdx(wp.xz), dFdy(wp.xz));
  Ter t = terSurface(${attribute ? 'vTerClass' : 'uTerLook'}, wp, uv, gx, gy, terN, dist, 0.0, 0.0, mac);
  diffuseColor.rgb = t.color;
#ifdef STANDARD
  roughnessFactor = t.rough;
#endif
  vec3 slope = level ? vec3(t.slope.x, 0.0, t.slope.y) : vec3(along.x * t.slope.x, t.slope.y, along.y * t.slope.x);
  terTilt = -slope * (1.0 - smoothstep(0.25 * uTerRelief, uTerRelief, dist));
  terN = mix(terN, vec3(0.0, 1.0, 0.0), 0.8 * t.flat_);
}`,
    replace: [['lights_fragment_begin', NORMAL_STAGE]],
  };
}
