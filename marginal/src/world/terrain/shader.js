/**
 * GLSL of the ground. `library` paints any surface class at a world position from the class table and the
 * detail textures; the terrain's own materials and `terrain.surfaceLook` share it, so that a raised
 * pavement or a deck looks exactly like the ground beside it.
 */
import { FAMILIES, FAMILY_ORDER, ID_GUTTER, ID_SIZE, ID_SPAN, LEVEL, codeExpression } from './maps.js';
import { CONCRETE, PLAZA, PLAZA_YARD } from './facts.js';

/** `#define`s of a tier. */
export function defines(knobs) {
  return [
    knobs.normals && '#define TER_NORMALS', knobs.rich && '#define TER_RICH', knobs.rings && '#define TER_RINGS', !knobs.normals && '#define TER_LOW',
  ].filter(Boolean).join('\n') + '\n';
}

/** Constants with the ids of the classes the code treats by name. */
function idConstants(world) {
  return world.classes.surface.map((c) => `const int C_${c.name.toUpperCase()} = ${c.id};`).join('\n');
}

/** Uniform names the library needs: uTerClass, uMatlib, uTime, uWetness, uRain. `mat`: the material library in use. */
export function library(world, mat) {
  const styles = [['PLAZA', PLAZA], ['CONCRETE', CONCRETE]].flatMap(([group, list]) => Object.entries(list)
    .map(([name, v]) => `const int S_${group}_${name.toUpperCase()} = ${v};`)).join('\n');
  return `
${mat.glsl}
${idConstants(world)}
${styles}
const int S_YARD = ${PLAZA_YARD};
uniform vec4 uTerClass[${world.classes.surface.length * 4}];
uniform float uTime;
uniform float uWetness;
uniform float uRain;

#ifdef TER_RICH
#define TER_REPEAT 1.2
#else
#define TER_REPEAT 4.0
#endif

// slope: tilt of the surface along world x, y, z; flat_: share of standing water; high: which of two materials lies on top.
struct Ter { vec3 color; float rough; vec3 slope; float flat_; float high; };

// The place (facts.js); set before terSurface is called.
int terStyle = S_YARD;
float terTurn = 0.0;              // direction of the pattern, radians
float terShown = 1.0;             // the pattern ends where this falls below a half
float terWall = 0.0;              // 1 at the wall of a house
float terLow = 0.4;               // how likely water stands here
float terWetTop = 0.12;           // metres above the sea that waves keep wet here

vec4 terTex(float which, vec2 uv, vec2 gx, vec2 gy) {
  return matTexGrad(which, uv, gx, gy);
}
float terHash(vec2 c) {
  uvec2 v = uvec2(ivec2(c) + 32768);
  uint h = v.x * 1597334677u ^ v.y * 3812015801u;
  h = (h ^ (h >> 15u)) * 2246822519u;
  return float((h ^ (h >> 13u)) >> 8u) / 16777215.0;
}

// Drawings of black stone in white, p in metres along the courses of the stones, w: half a pixel or more. 1 = black.
// Periods are whole numbers of stones (3 m / 44), so that every line of a drawing is laid the same way.
const float SETT = 0.0681818;
float terBand(float d, float half_, float w) { return smoothstep(w, -w, abs(d) - half_); }
float terPattern(int style, vec2 p, float px) {
  float w = clamp(px * 0.6, 0.002, 0.6);
  float mean;
  float k;
  if (style == S_PLAZA_WAVES) {
    float phase = p.y / 2.1 + 0.36 * sin(p.x * 1.0472) + 0.05 * sin(p.x * 3.14);
    k = smoothstep(0.56 - w, 0.56 + w, abs(fract(phase) - 0.5) * 2.0);
    mean = 0.44;
  } else if (style == S_PLAZA_BANDS) {              // a wide and a narrow band, lozenges between them
    vec2 q = vec2(p.x, mod(p.y, 84.0 * SETT) - 42.0 * SETT);
    k = max(terBand(abs(q.y) - 38.0 * SETT, 3.0 * SETT, w), terBand(abs(q.y) - 31.0 * SETT, SETT, w));
    vec2 l = abs(vec2(mod(q.x, 52.0 * SETT) - 26.0 * SETT, q.y));
    k = max(k, terBand(l.x * 0.7 + l.y - 1.05, 0.11, w));
    k = max(k, smoothstep(w, -w, l.x * 0.7 + l.y - 0.5));
    mean = 0.2;
  } else if (style == S_PLAZA_GRID) {               // squares with a lozenge where the lines cross
    float half_ = 31.0 * SETT;
    vec2 q = abs(mod(p, 2.0 * half_) - half_);
    k = max(terBand(q.x - half_, 3.0 * SETT, w), terBand(q.y - half_, 3.0 * SETT, w));
    k = max(k, smoothstep(w, -w, (half_ - q.x) + (half_ - q.y) - 0.72));
    k = max(k, terBand(max(q.x, q.y) - 20.0 * SETT, SETT, w));
    k = max(k, smoothstep(w, -w, q.x + q.y - 0.55));
    mean = 0.19;
  } else if (style == S_PLAZA_COMPASS) {            // stars of eight points in rings
    vec2 q = mod(p, 9.0) - 4.5;
    float r = length(q);
    k = max(terBand(r - 3.8, 0.17, w), terBand(r - 3.36, 0.075, w));
    vec2 a = sqrt(abs(q) + 0.0001);
    vec2 b = sqrt(abs(vec2(q.x + q.y, q.x - q.y)) * 0.7071 + 0.0001);
    float star = max(1.77 - (a.x + a.y), 1.42 - (b.x + b.y));
    k = max(k, smoothstep(-0.6 * w, 0.6 * w, star) * step(0.0, 3.3 - r));
    vec2 c = 4.5 - abs(q);
    k = max(k, smoothstep(w, -w, c.x + c.y - 0.75));
    mean = 0.21;
  } else {                                          // scales
    vec2 q = vec2(p.x / 1.5, p.y / 0.75);
    float row = floor(q.y);
    float d = 9.0;
    for (int i = 0; i < 2; i++) {
      float at = row - float(i);
      float x = (fract(q.x + 0.5 * mod(at, 2.0)) - 0.5) * 1.5;
      float r = length(vec2(x, (q.y - at) * 0.75));
      if (r < 0.75) d = r;
    }
    k = max(terBand(d - 0.69, 0.06, w), smoothstep(w, -w, d - 0.2));
    mean = 0.24;
  }
  return mix(k, mean, smoothstep(0.25, 0.6, w));
}

// Rings of drops on standing water: slope of the surface.
vec2 terRings(vec2 p, float t) {
  vec2 sum = vec2(0.0);
  for (int k = 0; k < 3; k++) {
    vec2 q = p * (2.3 + 0.8 * float(k)) + float(k) * 0.37;
    vec2 c = floor(q);
    float h = terHash(c + 31.0 * float(k));
    float when = t * (0.9 + 0.5 * h) + h * 17.0;
    float age = fract(when);
    vec2 at = vec2(terHash(c + floor(when) * 7.0 + 3.0), terHash(c + floor(when) * 13.0 + 11.0)) * 0.5 + 0.25;
    vec2 d = fract(q) - at;
    float r = length(d);
    float front = r - 0.42 * age;
    sum += d / max(r, 0.01) * sin(front * 60.0) * smoothstep(0.09, 0.0, abs(front)) * (1.0 - age) * smoothstep(0.5, 0.35, r);
  }
  return sum;
}

// The beds from one side, p in metres, with the grain of the rock on them.
vec4 terRockSide(vec2 p, vec2 gx, vec2 gy) {
  vec4 t = terTex(MAT_STRATA, p / 9.0, gx / 9.0, gy / 9.0);
#ifdef TER_RICH
  vec4 f = terTex(MAT_ROCK, p.yx / 2.1, gx.yx / 2.1, gy.yx / 2.1);
  t.r += (f.r - 0.5) * 0.7;
  t.ba += (f.ab - 0.5) * 0.7;
#endif
  return t;
}

// Bedded limestone on steep faces, seen from the side; the two ways to look at it are blended by the normal.
Ter terCliff(vec3 wp, vec3 n, vec3 gx, vec3 gy, vec4 mac) {
  vec2 side = pow(abs(n.zx) + 0.001, vec2(3.0));
  side /= side.x + side.y;
#ifdef TER_LOW
  side = side.x > side.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
#endif
  // The beds dip a little, and swell where the noise is large.
  float dip = 0.9 * (mac.r - 0.5) + 0.05 * wp.x + 0.03 * wp.z;
  vec4 d = vec4(0.0);
  vec3 slope = vec3(0.0);
  if (side.x > 0.02) {
    vec4 t = terRockSide(vec2(wp.x, wp.y + dip), gx.xy, gy.xy);
    d += t * side.x;
    vec2 s = matSlope(t) * side.x;
    slope += vec3(s.x, s.y, 0.0);
  }
  if (side.y > 0.02) {
    vec4 t = terRockSide(vec2(wp.z + 3.7, wp.y + dip), gx.zy, gy.zy);
    d += t * side.y;
    vec2 s = matSlope(t) * side.y;
    slope += vec3(0.0, s.y, s.x);
  }
  float band = terHash(vec2(floor((wp.y + dip) * 0.62), 7.0));
  vec3 c = mix(vec3(0.33, 0.285, 0.215), vec3(0.47, 0.425, 0.345), 0.5 * band + 0.5 * mac.b);
  c = mix(c, vec3(0.42, 0.31, 0.18), 0.35 * smoothstep(0.5, 0.75, mac.g));                  // iron
#ifdef TER_LOW
  // The rock layer stands in for the strata here: its mask means lighter areas, and it has no beds. A few soft bands take their place.
  c *= 1.0 + 0.4 * (d.r * 2.0 - 1.0);
  float bed = fract((wp.y + dip) * 0.62);
  c *= 1.0 - 0.16 * smoothstep(0.16, 0.0, bed) * smoothstep(0.9, 0.3, length(vec2(gx.y, gy.y)));
#else
  c *= 1.0 + 0.95 * (d.r * 2.0 - 1.0);
  c *= 1.0 - 0.5 * d.g;                                                                      // under the ledges
#endif
  Ter t;
  t.color = max(c, vec3(0.004));
  t.rough = 0.92;
  t.slope = slope * 1.5;
  t.flat_ = 0.0;
  t.high = d.r;
  return t;
}

// What the sea does to rock above the water: a wet foot, then the dark belt of lichen.
void terSplash(inout Ter t, vec3 wp, vec4 mac) {
  float y = wp.y + 0.5 * (mac.b - 0.5) + 0.3 * (mac.a - 0.5);
  float wet = 1.0 - smoothstep(terWetTop, terWetTop + 0.35, y);
  float belt = 1.0 - smoothstep(terWetTop + 0.4, terWetTop + 1.7, y);
  t.color *= mix(vec3(1.0), vec3(0.42, 0.41, 0.38), max(0.75 * belt, wet));
  t.rough = mix(t.rough, 0.42, wet);
}

/**
 * wp: world position; uv: metres on the surface (wp.xz on the ground); gx, gy: screen derivatives of uv; n: world normal;
 * dist: metres from the camera; wear, edge: 0…1, wheel tracks and the border of the paving; mac: four large noises.
 */
Ter terSurface(int cls, vec3 wp, vec2 uv, vec2 gx, vec2 gy, vec3 n, float dist, float wear, float edge, vec4 mac) {
  vec4 a = uTerClass[cls * 4];
  vec4 b = uTerClass[cls * 4 + 1];
  vec4 e = uTerClass[cls * 4 + 2];
  vec4 k = uTerClass[cls * 4 + 3];
  float px = length(gx) + length(gy);
  bool road = cls == C_ASPHALT || cls == C_PARKING || cls == C_TRACK;
  bool laid = cls == C_PAVEMENT || cls == C_PLAZA || cls == C_COBBLE || cls == C_CONCRETE;
  float layer = b.a;
  float scale = k.x;
  bool drawn = cls == C_PLAZA && terStyle >= S_PLAZA_WAVES && terStyle <= S_PLAZA_SCALES;
  vec2 along = vec2(cos(terTurn), sin(terTurn));
  vec2 turned = vec2(dot(uv, along), dot(uv, vec2(-along.y, along.x)));
  bool rows = cls == C_PLAZA;                       // the stones are laid along the drawing, or along the house
  if (rows && terStyle == S_YARD + 2) layer = MAT_COBBLE;
  if (cls == C_CONCRETE && terStyle == S_CONCRETE_WASHED) { layer = MAT_STONES; scale = 1.9; }
  if (cls == C_CONCRETE && terStyle == S_CONCRETE_TERRAZZO) { layer = MAT_STONES; scale = 2.6; }
  vec2 q = (rows ? turned : uv) * scale;
  vec2 dx = gx * scale;
  vec2 dy = gy * scale;
  if (rows) {
    dx = vec2(dot(dx, along), dot(dx, vec2(-along.y, along.x)));
    dy = vec2(dot(dy, along), dot(dy, vec2(-along.y, along.x)));
  }
  vec4 d = terTex(layer, q, dx, dy);
  if (rows) d.ba = 0.5 + vec2(along.x * (d.b - 0.5) - along.y * (d.a - 0.5), along.y * (d.b - 0.5) + along.x * (d.a - 0.5));
#ifdef TER_RICH
  // A second, turned and larger copy breaks up the repeat of natural ground and asphalt; on rock it is a finer one.
  if (!laid) {
    mat2 turn = mat2(0.788, 0.616, -0.616, 0.788) * (cls == C_ROCK ? 3.1 : 0.31);
    vec4 d2 = terTex(layer, turn * q, turn * dx, turn * dy);
    d.r = 0.5 + (d.r - 0.5) * 0.8 + (d2.r - 0.5) * (road ? 0.22 : cls == C_ROCK ? 0.7 : 0.5);
    if (!road) d.g = clamp(0.65 * d.g + 0.5 * d2.g, 0.0, 1.0);
    d.ba = 0.5 + (d.ba - 0.5) * 0.9 + (d2.ba - 0.5) * (cls == C_ROCK ? 0.8 : 0.35);
  }
#endif
  float tone = smoothstep(0.25, 0.75, 0.65 * mac.r + 0.35 * mac.g);
  vec3 c = mix(a.rgb, b.rgb, tone);
  float rough = a.a;
  float contrast = k.y;
  float bump = k.z;
  float accent = e.a;
  float pool = 0.0;
  float soak = k.w;

#ifdef TER_LOW
  if (road) { contrast *= 0.6; accent *= 0.5; }     // the small layers hold no single grains
#endif
  if (road) {
    // Old surfacing whose binder has worn off: bare, coarse stone.
    float bare_ = smoothstep(0.56, 0.68, 0.6 * mac.b + 0.4 * mac.g + 0.12 * (mac.a - 0.5));
    c *= 1.0 + 0.16 * bare_;
    contrast *= 1.0 + 0.8 * bare_;
    bump *= 1.0 + 0.7 * bare_;
    accent *= 1.0 + bare_;
    c *= 0.88 + 0.24 * mac.a;
    // Hairline cracks along the contour lines of a noise, here and there.
    float line = abs(mac.b - 0.5) / max(0.0001, 0.0045 + 0.012 * px);
    float where = smoothstep(0.55, 0.7, mac.g) * smoothstep(0.25, 0.04, px);
    c *= 1.0 - 0.34 * where * (1.0 - smoothstep(0.5, 1.2, line));
    // Wheel tracks: polished stone, elsewhere dark binder pressed up; it changes along the lane.
    float shine = smoothstep(0.35, 0.65, mac.r + 0.2 * (mac.g - 0.5));
    c *= 1.0 + wear * mix(-0.17, 0.17, shine);
    contrast *= 1.0 - 0.35 * wear * (1.0 - shine);
    rough -= 0.13 * wear;
    c = mix(c, vec3(0.17, 0.15, 0.12), 0.4 * edge * (0.4 + mac.b));                          // dust and leaves in the gutter
  } else if (cls == C_PLAZA) {
    if (drawn) {
      vec2 at = turned;
      float soft = px;
#ifdef TER_RICH
      // The drawing is looked up at the centre of the stone, so that every stone is wholly black or white.
      float whole = smoothstep(0.075, 0.045, px);
      if (whole > 0.0) {
        at = mix(turned, matSettCentre(q) / scale, whole);
        soft *= 1.0 - whole;
      }
#endif
      float black = terPattern(terStyle, at, soft);
#ifdef TER_RICH
      black = mix(black, step(0.5, black), whole);
#endif
      black *= smoothstep(0.44, 0.56, terShown);
      c = mix(c, vec3(0.040, 0.041, 0.045), black * 0.96);
      accent *= 1.0 - black;
      contrast += 0.2 * black;
    } else if (terStyle > S_YARD) {
      c *= terStyle == S_YARD + 1 ? vec3(0.95, 0.89, 0.80) : terStyle == S_YARD + 2 ? vec3(0.78, 0.76, 0.73) : vec3(0.88, 0.87, 0.86);
    }
    c *= 0.92 + 0.16 * mac.b;
  } else if (cls == C_PAVEMENT) {
    c *= 0.93 + 0.14 * mac.b;
    c = mix(c, c * vec3(0.78, 0.76, 0.72), 0.45 * smoothstep(0.55, 0.8, mac.g) + 0.2 * edge);
  } else if (cls == C_CONCRETE) {
    vec2 size = terStyle == S_CONCRETE_PANELS ? vec2(2.4, 1.8) : terStyle == S_CONCRETE_SLABS ? vec2(1.2, 0.8) : terStyle == S_CONCRETE_WASHED ? vec2(1.8) : vec2(0.4);
    vec2 g = turned / size;
    if (terStyle == S_CONCRETE_SLABS) g.x += 0.5 * mod(floor(g.y), 2.0);
    float h = terHash(floor(g));
    vec2 f = (0.5 - abs(fract(g) - 0.5)) * size;
    float w = max(px * 0.5, 0.0015);
    float half_ = terStyle == S_CONCRETE_TERRAZZO ? 0.0015 : 0.005;
    float joint = smoothstep(half_ + w, half_, min(f.x, f.y)) * min(1.0, 2.0 * half_ / w);
    float shown = smoothstep(0.7, 0.2, px / size.y);
    if (terStyle == S_CONCRETE_WASHED) { c *= vec3(1.12, 1.03, 0.88); contrast = 0.4; bump = 0.6; accent = 0.4; }
    if (terStyle == S_CONCRETE_TERRAZZO) { c *= vec3(1.18, 1.10, 0.98); contrast = 0.2; bump = 0.06; accent = 0.5; rough = 0.55; }
    if (terStyle == S_CONCRETE_SLABS) c *= vec3(1.06, 1.03, 0.98);
    c *= 1.0 + (h - 0.5) * 0.2 * shown;
    c *= 1.0 - (0.5 * joint + 0.12 * smoothstep(0.09, 0.0, min(f.x, f.y))) * shown;
    c *= 1.0 - 0.22 * smoothstep(0.52, 0.72, mac.b * 0.7 + mac.g * 0.3);                     // old stains
    c = mix(c, c * vec3(0.72, 0.74, 0.62), 0.5 * edge);
  } else if (cls == C_COBBLE) {
    c = mix(c, c * 0.72, 0.6 * edge);
  } else if (cls == C_GOLF || cls == C_PITCH) {
    float s = sin(dot(uv, cls == C_GOLF ? vec2(0.62, 0.40) : vec2(1.15, 0.0)));
    c *= 1.0 + 0.09 * smoothstep(-0.35, 0.35, s) - 0.045;
  } else if (cls == C_FARMLAND) {
    float s = sin(dot(uv, vec2(3.7, 1.9)) + 2.4 * mac.r);
    float shown = smoothstep(1.6, 0.4, px);
    c *= 1.0 + 0.2 * s * shown;
    d.ba += vec2(0.09, 0.046) * cos(dot(uv, vec2(3.7, 1.9)) + 2.4 * mac.r) * smoothstep(0.8, 0.1, px);
  } else if (cls == C_SAND) {
    float up = wp.y - terWetTop + 0.5 * (mac.b - 0.5);
#ifdef TER_RICH
    // Where people walk: above the reach of the waves, in some places more than in others.
    float walked = smoothstep(0.3, 0.8, up) * smoothstep(0.38, 0.56, 0.5 * mac.r + 0.5 * mac.g);
    if (walked > 0.02) {
      vec4 t = terTex(MAT_TRAMPLED, uv / 4.5, gx / 4.5, gy / 4.5);
      d = mix(d, t, walked);
      contrast += 0.12 * walked;
      bump += 0.5 * walked;
    }
    // The line of the last high water: weed, bits of wood, shells.
    float tide = terBand(up - 0.42, 0.10, 0.12) + 0.45 * terBand(up - 0.95, 0.05, 0.12);
    if (tide > 0.02) {
      vec4 t = terTex(MAT_LITTER, uv / 2.3, gx / 2.3, gy / 2.3);
      float weed = tide * smoothstep(0.44, 0.56, 0.55 * mac.a + 0.45 * t.r + 0.1 * (mac.b - 0.5));
      c = mix(c, vec3(0.085, 0.065, 0.04) * (0.5 + t.r), 0.85 * weed);
      d.g = clamp(d.g + tide * step(0.93, t.r) , 0.0, 1.0);
    }
#endif
    c *= 0.94 + 0.12 * mac.b;
  } else if (cls == C_ROCK) {
    c = mix(c, vec3(0.42, 0.31, 0.12), 0.3 * smoothstep(0.62, 0.76, mac.a) * smoothstep(2.5, 6.0, wp.y));       // yellow lichen
  } else if (cls == C_GARDEN || cls == C_LAWN || cls == C_MEADOW || cls == C_SCRUB || cls == C_DUNE || cls == C_GROUND) {
    // Bare and dry patches.
    float dry = smoothstep(0.60, 0.74, mac.b * 0.6 + mac.g * 0.4 + 0.1 * (d.r - 0.5));
    c = mix(c, cls == C_DUNE ? vec3(0.2, 0.22, 0.09) : mix(e.rgb, vec3(0.37, 0.29, 0.18), 0.5), dry * (cls == C_LAWN ? 0.3 : 0.55));
  }

  c = mix(c, e.rgb, d.g * accent);
  c *= max(1.0 + contrast * (d.r * 2.0 - 1.0) / (1.0 + TER_REPEAT * px), 0.05);             // from afar the repeat would show
  if (!road && !laid) c *= 0.84 + 0.32 * mac.b;
  // The foot of a wall: splashed earth, moss in the joints.
  c = mix(c, c * (laid ? vec3(0.66, 0.66, 0.56) : vec3(0.7)), terWall * terWall * (0.45 + 0.55 * mac.b));

  float wet = uWetness * (0.35 + 0.65 * smoothstep(0.35, 0.9, n.y));
  bool hard = road || laid || cls == C_BALLAST;
  // The sea keeps the lowest strip of the beach wet, whatever the class.
  if (cls == C_SAND || cls == C_ROCK || cls == C_DUNE || cls == C_SEA) {
    float sea = 1.0 - smoothstep(terWetTop, terWetTop + 0.25, wp.y + 0.12 * (mac.b - 0.5));
    if (cls != C_ROCK) {
      wet = max(wet, sea);
      bump *= mix(1.0, 0.25, sea);
      pool = 0.55 * sea * smoothstep(terWetTop + 0.02, terWetTop - 0.25, wp.y);             // the sheet of water that runs back
    }
  }
  if (cls != C_WATER && cls != C_POOL) {
    c *= 1.0 - 0.52 * wet * soak;
    float sheen = road ? 0.30 : laid ? 0.20 : cls == C_SAND || cls == C_DUNE ? 0.3 : 0.62;
    rough = mix(rough, min(rough, sheen + 0.12 * (mac.a - 0.5)), wet * 0.9);
    if (laid) bump *= 1.0 - 0.45 * wet;                                                      // a film of water fills the joints
    if (uWetness > 0.02 && terLow > 0.01 && (hard || cls == C_GRAVEL || cls == C_DIRT || cls == C_BARE)) {
      // Water collects in hollows of the ground and in the gutters of level streets; the relief stands out of it at the rim.
      float level = 0.55 * terLow + 0.26 * edge * (road ? 1.0 : 0.3) + 0.27 * mac.b + 0.2 * mac.r + 0.05 * wear - 0.07 * (d.r - 0.5);
      float from = mix(0.80, 0.565, smoothstep(0.0, 1.0, uWetness)) + (laid ? 0.05 : 0.0);
      float stand = smoothstep(0.0, 0.25, terLow);
      pool = max(pool, smoothstep(from, from + 0.035, level) * stand);
      c *= 1.0 - 0.22 * smoothstep(from - 0.07, from, level) * stand * (1.0 - pool);          // the damp rim
    }
    c *= 1.0 - 0.42 * pool;
    rough = mix(rough, 0.045, pool);
  }

  Ter t;
  t.color = max(c, vec3(0.002));
#ifdef TER_NORMALS
  rough = matRough(rough, bump * (1.0 - pool), px * scale * MAT_SIZE * 0.5);
#endif
  t.rough = clamp(rough, 0.04, 1.0);
  vec2 s = matSlope(d) * bump * (1.0 - pool);
#ifdef TER_RINGS
  if (pool > 0.05 && uRain > 0.01 && dist < 30.0) s += terRings(uv, uTime) * 0.2 * pool * uRain * smoothstep(30.0, 9.0, dist);
#endif
  t.slope = vec3(s.x, 0.0, s.y);
  t.flat_ = pool;
  t.high = d.r;
  return t;
}

Ter terMix(Ter a, Ter b, float w) {
  return Ter(mix(a.color, b.color, w), mix(a.rough, b.rough, w), mix(a.slope, b.slope, w), mix(a.flat_, b.flat_, w), mix(a.high, b.high, w));
}

// Sand with darker beds of weed, bluer with depth.
vec3 terSeabed(float y, vec4 mac) {
  vec3 bed = mix(vec3(0.42, 0.37, 0.25), vec3(0.24, 0.25, 0.17), smoothstep(0.4, 0.8, 0.6 * mac.r + 0.4 * mac.b));
  return mix(vec3(0.02, 0.075, 0.09), bed, exp(min(y, 0.0) * 0.28)) * (0.92 + 0.16 * mac.a);
}

vec4 terMacro(vec2 p, vec2 gx, vec2 gy) {
  vec4 m = terTex(MAT_NOISE, p / 83.0, gx / 83.0, gy / 83.0);
#ifdef TER_RICH
  vec4 o = terTex(MAT_NOISE, p.yx / 391.0 + 0.37, gx.yx / 391.0, gy.yx / 391.0);
  m.rg = clamp(0.5 + (m.rg - 0.5) * 0.8 + (o.rg - 0.5) * 0.7, 0.0, 1.0);
#endif
  return m;
}
`;
}

/** Applies `terTilt` (tilt along world x, y, z) to the shading normal; replaces `lights_fragment_begin`. */
export const NORMAL_STAGE = `
#ifdef TER_NORMALS
  normal = normalize((viewMatrix * vec4(normalize(terN + terTilt), 0.0)).xyz);
#endif
#include <lights_fragment_begin>`;

/** Low has no environment map in its lights: standing water takes one look at the sky's cube. */
export const LOW_MIRROR = `
#ifdef TER_LOW
if (terPool > 0.01) {
  vec3 seen = normalize(vGfxWorldPos - cameraPosition);
  float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(-seen.y, 0.0, 1.0), 5.0);
  totalEmissiveRadiance += textureLod(uEnvMap, reflect(seen, vec3(0.0, 1.0, 0.0)), 1.0).rgb * fresnel * terPool;
}
#endif`;
const LOW_HEAD = `
#ifdef TER_LOW
uniform samplerCube uEnvMap;
#endif
float terPool = 0.0;`;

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

/** Fragment code of LOD0 and LOD1. `holes`: water is left out for the ocean; only the quadrants that hold some pay for the discard. */
export function nearFragment(world, knobs, mat, holes) {
  const head = `
${defines(knobs)}${holes ? '#define TER_HOLES\n' : ''}
${NEAR_HEAD}
${library(world, mat)}
${LOW_HEAD}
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
uniform vec4 uTerFade;       // overview from, to; bump until; 1: the ocean draws the water
uniform int uTerDebug;       // 0 none, 1 classes, 2 LOD, 3 coverage
uniform vec3 uTerTint;
uniform vec3 uTerFlat[${world.classes.surface.length}];
vec3 terTilt;
vec3 terN;
vec3 terDebugColor;

int terOwn;                       // family of the cell itself: 0 natural, 1…4
vec4 terCell(vec2 cell) {
  return texelFetch(uTerIds, ivec3(clamp(ivec2(floor(cell)), 0, ${ID_SIZE - 1}), int(vTerPatch.w + 0.5)), 0);
}
int terIdAt(vec2 cell, out int natural_) {
  vec4 t = terCell(cell);
  int g = int(t.g * 255.0 + 0.5);
  natural_ = g & 31;
  terOwn = g >> 5;
  return int(t.r * 255.0 + 0.5);
}
void terSetStyle(int byte_) {
  terStyle = byte_ & 15;
  terTurn = float(byte_ >> 4) * ${(Math.PI / 16).toFixed(7)};
}`;

  const color = `
{
  vec3 wp = vGfxWorldPos;
  vec3 wx = dFdx(wp);
  vec3 wy = dFdy(wp);
  vec2 gx = wx.xz;
  vec2 gy = wy.xz;
  float dist = distance(wp, cameraPosition);
  float away = smoothstep(uTerFade.x, uTerFade.y, dist);
  if (wp.y <= 0.0) away = 0.0;
  terN = normalize(vTerN);
  vec4 mac = terMacro(wp.xz, gx, gy);
  if (uTerRunUp >= 0.0 && wp.y < 4.0) {
    terWetTop = uTerRunUp * textureLod(uTerShore, (wp.xz - uTerWorld.xy) * uTerShoreGrid.xy + 0.5 * uTerShoreGrid.zw, 0.0).r;
  }
  int top = C_SEA;
  int second = C_SEA;
  float share = 1.0;                                // of the top class
  float wear = 0.0;
  float edge = 0.0;
  bool rugged = false;                              // the border is that of natural ground: one material creeps over the other
  bool hole = false;

  if (vTerPatch.z >= 0.0 && away < 0.999) {
    bool mapA = vTerPatch.z < 1000.0;
    float layer = mapA ? vTerPatch.z : vTerPatch.z - 1000.0;
    float extent = uTerSpan.x + 2.0 * uTerSpan.y;
    float size = mapA ? uTerSpan.z : uTerSpan.w;
    vec2 loc = wp.xz - vTerPatch.xy;
    vec3 uvw = vec3((loc + uTerSpan.y) / extent, layer);
    vec2 ux = gx / extent;
    vec2 uy = gy / extent;
    vec4 cov = mapA ? textureGrad(uTerMapA, uvw, ux, uy) : textureGrad(uTerMapB, uvw, ux, uy);
    // Inside this block all pixels of a patch come by here; what follows below branches.
    vec4 cdx = dFdx(cov);
    vec4 cdy = dFdy(cov);
    float idScale = ${ID_SPAN.toFixed(1)} / uTerSpan.x;
    vec2 cell = loc * idScale + ${ID_GUTTER.toFixed(1)};
    vec4 here_ = terCell(cell);
    int facts = int(here_.a * 255.0 + 0.5);
    int packed_ = int(here_.r * 255.0 + 0.5);
    int own_ = int(here_.g * 255.0 + 0.5);
    terSetStyle(int(here_.b * 255.0 + 0.5));
    bool calm = facts > 127 && length(gx) + length(gy) < 1.5 / idScale;
    terWall = float((facts >> 4) & 7) / 7.0;
    terLow = float(facts & 15) / 15.0;
    if (!calm || uWetness > 0.02) {
      // The facts between the four cells around, and how far the pattern reaches among cells of this paving.
      vec2 c0 = cell - 0.5;
      vec2 f = fract(c0);
      terWall = 0.0;
      terLow = 0.0;
      float paved = 0.0;
      float laid = 0.0;
      int pattern = 0;
      for (int k = 0; k < 4; k++) {
        vec2 o = vec2(k & 1, k >> 1);
        vec4 t = terCell(c0 + o);
        vec2 m = mix(1.0 - f, f, o);
        float w = m.x * m.y;
        int v = int(t.a * 255.0 + 0.5);
        terWall += w * float((v >> 4) & 7) / 7.0;
        terLow += w * float(v & 15) / 15.0;
        if ((int(t.g * 255.0 + 0.5) >> 5) != 2 || terClassOf(1, terCode(int(t.r * 255.0 + 0.5), 1)) != C_PLAZA) continue;
        paved += w;
        int style = int(t.b * 255.0 + 0.5);
        if ((style & 15) >= S_PLAZA_WAVES && (style & 15) <= S_PLAZA_SCALES) { laid += w; pattern = style; }
      }
      if (laid > 0.0) {
        terSetStyle(pattern);
        terShown = laid / paved;
      }
    }
    if (calm) {
      // Nothing changes near by: one class, no border.
      int family = own_ >> 5;
      top = family == 0 ? (own_ & 31) : terClassOf(family - 1, terCode(packed_, family - 1));
      if (family == 1) wear = clamp((1.0 - cov.r / terLevel(top)) / 0.055, 0.0, 1.0) * (0.55 + 0.9 * mac.b);
      if (family == 3) {
        hole = uTerFade.w > 0.5;
      }
    } else {
    int natural_ = -1;

    // Ragged borders of natural ground: look the class up a little to the side.
    vec2 jitter = (vec2(mac.a, mac.b) - 0.5) * vec2(3.4, 3.4);
#ifdef TER_RICH
    vec4 fine = terTex(MAT_NOISE, wp.xz / 7.3, gx / 7.3, gy / 7.3);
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
      // One lies over the other along a strip of 10 (roads, paving) to 25 cm.
      rugged = true;
      sharp = min(sharp, max(1.0, extent / size / (hard < 3 ? 0.10 : 0.25)));
    }
    share = clamp(0.5 + 0.5 * gap * sharp, 0.0, 1.0);

    top = i1 == 4 ? natural_ : id[i1];
    second = i2 == 4 ? natural_ : id[i2];

    if (i1 == 4 && w[4] > 0.97 && share2 > 0.0) {
      second = natural2;
      share = clamp(0.5 + 1.6 * (share1 - share2), 0.0, 1.0);
      rugged = true;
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
        rugged = false;
      } else if (i1 == 0) {
        // Not on the ramp at the edge of the carriageway, which passes through the same values.
        wear = clamp((1.0 - value / here) / 0.055, 0.0, 1.0) * smoothstep(0.25, 0.09, ramp) * (0.55 + 0.9 * mac.b);
      }
    }
#ifdef TER_RICH
    if (i1 < 2) {
      vec4 blur = mapA ? textureLod(uTerMapA, uvw, 3.0) : textureLod(uTerMapB, uvw, 2.0);
      edge = smoothstep(0.97, 0.55, blur[i1] / terLevel(top));
    }
#endif
    if (uTerFade.w > 0.5) {
      // The ocean's basin lies in the hole: no flat water is left beside it.
      hole = w[2] > 0.5;
      if (i1 == 2) top = second;
      if (i1 == 2 || i2 == 2) share = 1.0;
    }
    }
  }
#ifdef TER_HOLES
  if (hole) discard;
#endif

  Ter t;
  if (away < 0.999) {
    t = terSurface(top, wp, wp.xz, gx, gy, terN, dist, wear, edge, mac);
    if (share < 0.995) {
      Ter o = terSurface(second, wp, wp.xz, gx, gy, terN, dist, wear, edge, mac);
      float w = share;
      // Close up the higher grains win; from afar the border stays soft.
      if (rugged) w = mix(smoothstep(0.25, 0.75, share + (t.high - o.high) * 2.4 * share * (1.0 - share)), share, smoothstep(0.02, 0.12, length(gx) + length(gy)));
      t = terMix(o, t, w);
    }
    bool soft = top != C_PAVEMENT && top != C_PLAZA && top != C_ASPHALT && top != C_PARKING && top != C_TRACK
      && top != C_COBBLE && top != C_CONCRETE && top != C_BALLAST && top != C_PITCH && top != C_WATER && top != C_POOL;
    if (soft) {
      float bend = terN.y + 0.12 * (t.high - 0.5) + 0.08 * (mac.b - 0.5);
      float steep = top == C_ROCK ? smoothstep(0.95, 0.84, bend) : smoothstep(0.84, 0.70, bend);
      if (steep > 0.0) t = terMix(t, terCliff(wp, terN, wx, wy, mac), steep);
      if (wp.y < 5.0) {                               // below the water line too: it shows between the waves
        float stone = top == C_ROCK ? 1.0 : steep;
        Ter washed = t;
        terSplash(washed, wp, mac);
        t = terMix(t, washed, stone);
      }
    }
    if (wp.y < 0.0) {                               // the sea bed, seen through the water
      t.color = mix(t.color, terSeabed(wp.y, mac), smoothstep(0.0, 0.8, -wp.y));
    }
  } else t = Ter(vec3(0.0), 0.95, vec3(0.0), 0.0, 0.5);

  if (away > 0.0) {
    vec2 ov = (wp.xz - uTerWorld.xy) * uTerWorld.zw;
    vec3 seen = textureGrad(uTerOverview, ov, gx * uTerWorld.zw, gy * uTerWorld.zw).rgb;
    t.color = mix(t.color, seen * (0.88 + 0.24 * mac.b) * (1.0 - 0.3 * uWetness), away);
  }
  diffuseColor.rgb = t.color;
  terPool = t.flat_ * (1.0 - away);
#ifdef STANDARD
  roughnessFactor = mix(t.rough, 0.95, away);
#endif
  float relief = 1.0 - smoothstep(0.25 * uTerFade.z, uTerFade.z, dist);
  terTilt = -t.slope * relief;
  terN = mix(terN, vec3(0.0, 1.0, 0.0), 0.8 * t.flat_);

  terDebugColor = uTerDebug == 1 ? uTerFlat[share < 0.5 ? second : top] : t.color * uTerTint;
}
`;

  const opaque = `
#include <opaque_fragment>
if (uTerDebug > 0) gl_FragColor.rgb = uTerDebug == 1 ? terDebugColor : mix(gl_FragColor.rgb, uTerTint, 0.45);`;
  return { head, color, emissive: LOW_MIRROR, replace: [['lights_fragment_begin', NORMAL_STAGE], ['opaque_fragment', opaque]] };
}

/** Far terrain: the overview picture, tiles with near geometry collapsed. */
export function farShader(world, knobs, mat) {
  return {
    vertexHead: 'varying vec3 vTerN; uniform sampler2D uTileMask; attribute vec2 aTile;',
    vertexTransform: 'vTerN = normal; if (texelFetch(uTileMask, ivec2(aTile + 0.5), 0).r > 0.5) transformed = vec3(0.0);',
    fragmentHead: `${defines({ rich: knobs.rich })}
varying vec3 vTerN;
${library(world, mat)}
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
export function backdropShader(world, knobs, mat) {
  return {
    vertexHead: 'varying vec3 vTerN;',
    vertexTransform: 'vTerN = normal;',
    fragmentHead: `${defines({ rich: knobs.rich })}
varying vec3 vTerN;
${library(world, mat)}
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
export function lookShader(world, knobs, mat, attribute) {
  return {
    vertexHead: `varying vec3 vTerN;${attribute ? '\nattribute float aSurface;\nflat varying int vTerClass;' : ''}`,
    vertexTransform: `vTerN = normalize(mat3(modelMatrix) * normal);${attribute ? '\nvTerClass = int(aSurface + 0.5);' : ''}`,
    fragmentHead: `${defines(knobs)}
varying vec3 vTerN;
${attribute ? 'flat varying int vTerClass;' : 'uniform int uTerLook;'}
${library(world, mat)}
${LOW_HEAD}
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
  vec3 slope = level ? t.slope : vec3(along.x * t.slope.x, t.slope.z, along.y * t.slope.x);
  terPool = t.flat_;
  terTilt = -slope * (1.0 - smoothstep(0.25 * uTerRelief, uTerRelief, dist));
  terN = mix(terN, vec3(0.0, 1.0, 0.0), 0.8 * t.flat_);
}`,
    fragmentEmissive: LOW_MIRROR,
    replace: [['lights_fragment_begin', NORMAL_STAGE]],
  };
}
