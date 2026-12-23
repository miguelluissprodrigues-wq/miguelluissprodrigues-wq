/**
 * GLSL that draws the layers. Pass one writes height (16 bits), lightness and mask of a layer into a scratch target; pass two
 * turns the height into slopes with four reads. Everything repeats after one tile.
 */
import { LAYERS } from './layers.js';

export const VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Steps a texel is divided into for the way to the centre of a sett. */
export const SETT_STEP = 8;
/** The way to a sett's centre in repeats, from the values stored in `setts`: `(rg − 0.5) · SETT_SPAN`, to a sixteenth of a texel. */
export const SETT_SPAN = 255 / SETT_STEP / 512;

const id = (name) => LAYERS.findIndex((l) => l.name === name);

export const SURFACE = `
precision highp float;
precision highp int;
out vec4 outColor;
uniform int uLayer;
uniform float uSize;
const float SETT_STEP = ${SETT_STEP.toFixed(1)};

uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
ivec2 wrap(ivec2 c, ivec2 per) { return ((c % per) + per) % per; }
vec3 hash(ivec2 c, ivec2 per, int seed) {
  c = wrap(c, per);
  return vec3(pcg(uvec3(uint(c.x), uint(c.y), uint(seed)))) / 4294967295.0;
}
vec3 hash(ivec2 c, int per, int seed) { return hash(c, ivec2(per), seed); }
// Value noise that repeats after per cells; p in cells.
float noise(vec2 p, ivec2 per, int seed) {
  ivec2 c = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(c, per, seed).x, hash(c + ivec2(1, 0), per, seed).x, f.x),
    mix(hash(c + ivec2(0, 1), per, seed).x, hash(c + ivec2(1, 1), per, seed).x, f.x), f.y);
}
float noise(vec2 p, int per, int seed) { return noise(p, ivec2(per), seed); }
float fbm(vec2 uv, ivec2 per, int octaves, int seed) {
  float s = 0.0;
  float a = 0.5;
  float t = 0.0;
  for (int o = 0; o < octaves; o++) {
    s += a * noise(uv * vec2(per), per, seed + o);
    t += a;
    a *= 0.5;
    per *= 2;
  }
  return s / t;
}
float fbm(vec2 uv, int per, int octaves, int seed) { return fbm(uv, ivec2(per), octaves, seed); }
// Distance to the nearest and second nearest point of a jittered grid, the way to the nearest, its random numbers.
struct Cell { float f1; float f2; vec2 to; vec3 id; };
Cell cells(vec2 uv, ivec2 per, float jitter, int seed) {
  vec2 p = uv * vec2(per);
  ivec2 c = ivec2(floor(p));
  Cell r = Cell(9.0, 9.0, vec2(0.0), vec3(0.0));
  ivec2 at = c;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 g = c + ivec2(i, j);
    vec2 d = vec2(g) + 0.5 + (hash(g, per, seed).xy - 0.5) * jitter - p;
    float l = length(d);
    if (l < r.f1) { r.f2 = r.f1; r.f1 = l; r.to = d; at = g; } else if (l < r.f2) r.f2 = l;
  }
  r.id = hash(at, per, seed + 77);
  return r;
}
Cell cells(vec2 uv, int per, float jitter, int seed) { return cells(uv, ivec2(per), jitter, seed); }

// Curved blades lying at random angles. x: height, y: lightness, z: 1 for a dry one.
vec3 blades(vec2 uv, int per, int count, float len, float wide, int seed, vec3 under) {
  vec2 p = uv * float(per);
  ivec2 c = ivec2(floor(p));
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) for (int k = 0; k < count; k++) {
    ivec2 g = c + ivec2(i, j);
    vec3 a = hash(g, per, seed + 3 * k);
    vec3 b = hash(g, per, seed + 3 * k + 1);
    float turn = 6.28318 * a.z;
    vec2 dir = vec2(cos(turn), sin(turn));
    vec2 q = p - (vec2(g) + a.xy) + 0.5 * len * dir;                  // along: 0 … len, foot to tip
    float s = dot(q, dir) / len;
    if (s < 0.0 || s > 1.0) continue;
    float off = dot(q, vec2(-dir.y, dir.x)) - (b.x - 0.5) * 1.1 * len * s * s;
    float w = wide * (1.0 - 0.75 * s) * (0.7 + 0.6 * b.y);
    float cover = smoothstep(w, 0.35 * w, abs(off));
    float h = cover * (0.35 + 0.65 * s) * (0.55 + 0.45 * b.z);
    if (h > under.x) under = vec3(h, 0.34 + 0.3 * b.y + 0.24 * s - 0.1 * abs(off) / w, step(0.8, a.x * 0.5 + b.z * 0.5));
  }
  return under;
}

float box(vec2 p, vec2 half_) { vec2 d = abs(p) - half_; return max(d.x, d.y); }

// Courses of blocks. xy: place in the block, −0.5 … 0.5; zw: its number.
vec4 bond(vec2 uv, ivec2 n, float shift) {
  vec2 p = uv * vec2(n);
  float row = floor(p.y);
  p.x += shift * mod(row, 2.0);
  return vec4(fract(p) - 0.5, wrap(ivec2(floor(p)), n));
}

// One of four decals on a sheet; p: −1 … 1 inside its cell. x: height, y: lightness, z: coverage.
vec3 cover(int kind, vec2 p, vec2 uv) {
  float grit = fbm(uv, 48, 3, 300) - 0.5;
  if (kind == 0) {                                  // round iron cover in its frame
    float r = length(p) / 0.86;
    float a = atan(p.y, p.x);
    float body = smoothstep(1.0, 0.985, r);
    float seam = smoothstep(0.012, 0.004, abs(r - 0.86));
    vec2 g = p * 7.5;
    vec2 q = abs(fract(vec2(g.x + g.y, g.x - g.y) * 0.5) - 0.5);
    float lug = smoothstep(0.17, 0.23, max(q.x, q.y)) * step(r, 0.80) * step(0.24, r);
    float ring = step(0.80, r) * step(r, 0.845) + step(0.2, r) * step(r, 0.24) + step(0.89, r);
    float hole = smoothstep(0.045, 0.03, length(vec2(abs(p.x) - 0.5, p.y)));
    float h = 0.4 * max(lug, ring) - 0.5 * seam - 0.6 * hole;
    float v = 0.42 + 0.2 * max(lug, ring) + 0.3 * grit - 0.34 * seam - 0.34 * hole + 0.05 * sin(a * 3.0);
    return vec3(h, v, body);
  }
  if (kind == 1) {                                  // gully: bars across a slot
    float d = box(p, vec2(0.86, 0.62));
    float body = smoothstep(0.012, 0.0, d);
    float inner = box(p, vec2(0.76, 0.52));
    float bar = smoothstep(0.24, 0.2, abs(fract(p.x * 5.26 + 0.5) - 0.5));
    bar = max(bar, smoothstep(0.045, 0.035, abs(p.y)));
    float slot = (1.0 - bar) * step(inner, 0.0);
    return vec3(0.6 * (1.0 - slot), mix(0.55 + 0.4 * grit, 0.03, slot), body);
  }
  if (kind == 2) {                                  // chamber cover of concrete and steel, two leaves
    float d = box(p, vec2(0.86, 0.6));
    float body = smoothstep(0.012, 0.0, d);
    float line = min(abs(box(p, vec2(0.8, 0.54))), abs(p.x) + step(0.54, abs(p.y)));
    float seam = smoothstep(0.016, 0.006, line);
    float eye = smoothstep(0.05, 0.035, length(vec2(abs(p.x) - 0.62, p.y))) * 0.8;
    vec2 q = fract(vec2(p.x + p.y, p.x - p.y) * 9.0) - 0.5;
    float tread = smoothstep(0.2, 0.1, abs(q.x) + 0.5 * abs(q.y)) * step(box(p, vec2(0.78, 0.52)), 0.0);
    return vec3(0.35 * tread - 0.5 * seam - 0.5 * eye, 0.5 + 0.12 * tread + 0.35 * grit - 0.36 * seam - 0.35 * eye, body);
  }
  // Tar poured along cracks: a wandering line with branches.
  float w = 0.0;
  float edge = 1.0 - smoothstep(0.7, 0.95, max(abs(p.x), abs(p.y)));
  vec2 q = p + 0.35 * (vec2(fbm(uv, 6, 4, 310), fbm(uv, 6, 4, 320)) - 0.5);
  float main_ = abs(q.y - 0.16 * sin(q.x * 3.1) - 0.05 * sin(q.x * 9.0));
  float branch = abs(q.x + 0.25 - 0.5 * q.y) + 2.0 * step(q.y, 0.1);
  float other = abs(q.x - 0.38 + 0.6 * q.y) + 2.0 * step(-0.05, q.y);
  float d = min(main_, min(branch, other) * 1.4);
  w = smoothstep(0.034, 0.018, d + 0.02 * grit) * edge;
  return vec3(0.35 * w, 0.2 + 0.2 * grit, w);
}

vec3 spill(int kind, vec2 p, vec2 uv) {
  float a = fbm(uv, 10, 5, 330);
  float b = fbm(uv, 40, 3, 340);
  float r = length(p);
  if (kind == 0) {                                  // oil: a pool with drops around it
    float blot = smoothstep(0.5, 0.12, r + 0.7 * (a - 0.5));
    Cell c = cells(uv, 44, 0.9, 350);
    float drop = smoothstep(0.32, 0.2, c.f1 / (0.4 + 0.7 * c.id.x)) * step(0.62, c.id.y) * smoothstep(0.85, 0.3, r + 0.4 * (a - 0.5));
    return vec3(0.0, 0.25 + 0.3 * (b - 0.5), max(blot * (0.55 + 0.5 * b), 0.75 * drop) * smoothstep(0.95, 0.75, r));
  }
  if (kind == 1) {                                  // a pair of tyre marks, u along
    float x = p.x;
    float lane = min(abs(p.y - 0.52), abs(p.y + 0.52));
    float tread = 0.72 + 0.28 * smoothstep(0.1, 0.3, abs(fract(p.y * 14.0) - 0.5));
    float fade = smoothstep(-0.95, -0.2, x) * smoothstep(0.96, 0.86, x);
    float broken = 0.55 + 0.9 * (fbm(uv, ivec2(16, 60), 3, 360) - 0.3);
    return vec3(0.0, 0.2, clamp(smoothstep(0.2, 0.14, lane) * tread * fade * broken, 0.0, 1.0));
  }
  if (kind == 2) {                                  // fallen leaves
    vec3 best = vec3(0.0);
    for (int k = 0; k < 3; k++) {
      Cell c = cells(uv + float(k) * 0.37, 32 + 8 * k, 1.0, 370 + k);
      float turn = 6.28 * c.id.x;
      vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * c.to;
      float leaf = smoothstep(0.02, 0.0, length(vec2(q.x, q.y * (1.5 + 1.2 * q.x))) - 0.34) * step(0.72, c.id.y);
      float vein = smoothstep(0.03, 0.0, abs(q.y));
      if (leaf > 0.5) best = vec3(0.4 + 0.2 * float(k), 0.3 + 0.55 * c.id.z - 0.12 * vein, leaf);
    }
    best.z *= smoothstep(0.95, 0.5, r + 0.6 * (a - 0.5));
    return best;
  }
  float damp = smoothstep(0.75, 0.25, r + 0.9 * (a - 0.5));     // damp
  return vec3(0.0, 0.4, damp * 0.9);
}

// x: height, y: lightness, z: mask.
vec3 surface(vec2 uv) {
  if (uLayer == ${id('asphalt')}) {                 // crushed stone rolled into dark binder
    Cell a = cells(uv, 190, 0.95, 1);
    Cell b = cells(uv + 0.31, 124, 1.0, 2);
    float small = smoothstep(0.05, 0.22, a.f2 - a.f1) * step(0.2, a.id.z);
    float big = smoothstep(0.05, 0.2, b.f2 - b.f1) * step(0.6, b.id.x);
    float stone = max(small, big);
    vec3 who = big > 0.5 ? b.id : a.id;
    float v = mix(0.26, 0.38 + 0.3 * who.y, stone) + 0.16 * (fbm(uv, 160, 2, 3) - 0.5) + 0.14 * (fbm(uv, 7, 4, 4) - 0.5);
    float pit = smoothstep(0.72, 0.85, noise(uv * 60.0, 60, 5));
    return vec3((0.35 * stone * (0.6 + 0.6 * who.z) - 0.3 * pit), v - 0.12 * pit, stone * step(0.92, who.y));
  }
  if (uLayer == ${id('calcada')} || uLayer == ${id('setts')}) {        // calçada: small irregular limestone cubes
    vec2 w = uv + 0.0035 * vec2(noise(uv * 24.0, 24, 5) - 0.5, noise(uv * 24.0, 24, 6) - 0.5);
    Cell a = cells(w, 44, 0.42, 4);
    float top = smoothstep(0.03, 0.2, a.f2 - a.f1);
    if (uLayer == ${id('setts')}) return vec3(a.to, a.id.x);
    float chip = fbm(uv, 90, 3, 8) - 0.5;
    float v = mix(0.1, 0.5 + 0.3 * (a.id.x - 0.45), top) + 0.16 * chip * top;
    return vec3(top * (0.75 + 0.35 * a.id.y) + 0.14 * chip, v, top * step(0.93, a.id.z));
  }
  if (uLayer == ${id('cobble')}) {                  // granite setts in rows
    vec2 p = uv * vec2(20.0, 26.0);
    p.x += hash(ivec2(int(floor(p.y)), 3), ivec2(26, 8), 9).x;
    p += 0.12 * vec2(noise(uv * 40.0, 40, 10) - 0.5, noise(uv * 40.0, 40, 11) - 0.5);
    vec2 f = fract(p) - 0.5;
    vec3 who = hash(ivec2(floor(p)), ivec2(20, 26), 12);
    vec2 e = smoothstep(vec2(0.5), vec2(0.33), abs(f));
    float top = sqrt(min(e.x, e.y));
    float grain = fbm(uv, 110, 3, 13) - 0.5;
    return vec3(top * (0.85 + 0.3 * who.y) + 0.12 * grain, mix(0.1, 0.5 + 0.3 * (who.x - 0.5), top) + 0.3 * grain, step(0.7, who.z) * top);
  }
  if (uLayer == ${id('grass')}) {
    float clump = fbm(uv, 7, 5, 25);
    vec3 b = vec3(0.12 * noise(uv * 90.0, 90, 24), 0.16 + 0.2 * noise(uv * 120.0, 120, 27), 0.0);        // soil and thatch between the blades
    b = blades(uv, 34, 3, 1.5, 0.085, 100, b);
    b.y *= 0.88;
    b = blades(uv + 0.37, 30, 4, 1.15, 0.075, 120, b);
    b.x *= 0.94;
    b = blades(uv + 0.71, 26, 3, 1.0, 0.07, 140, b);
    return vec3(1.1 * b.x * (0.6 + 0.8 * clump), b.y + 0.5 * (clump - 0.5), b.z * smoothstep(0.4, 0.62, fbm(uv + 0.37, 6, 4, 26)));
  }
  if (uLayer == ${id('turf')}) {                    // closely cut
    vec3 b = blades(uv, 52, 3, 1.05, 0.12, 160, vec3(0.1, 0.3, 0.0));
    b = blades(uv + 0.29, 47, 3, 0.9, 0.11, 180, b);
    return vec3(0.55 * b.x, 0.12 + 0.75 * b.y + 0.22 * (fbm(uv, 14, 4, 28) - 0.5), b.z * smoothstep(0.5, 0.66, fbm(uv, 5, 4, 29)));
  }
  if (uLayer == ${id('soil')}) {                    // earth with pebbles
    float n = fbm(uv, 5, 7, 40);
    Cell a = cells(uv, 34, 1.0, 41);
    Cell b = cells(uv, 90, 1.0, 42);
    float peb = smoothstep(0.34, 0.2, a.f1) * step(0.86, a.id.x);
    float small = smoothstep(0.36, 0.2, b.f1) * step(0.76, b.id.x);
    float tuft = smoothstep(0.55, 0.75, fbm(uv, 11, 4, 43));
    float crumb = fbm(uv, 100, 3, 44) - 0.5;
    return vec3(n * 1.3 + 0.45 * peb + 0.2 * small + 0.25 * crumb, 0.5 + 0.6 * (n - 0.5) - 0.12 * tuft + 0.12 * small * (b.id.y - 0.3) + 0.5 * crumb, max(peb, small * 0.6));
  }
  if (uLayer == ${id('sand')}) {                    // wind ripples that fork, grains, bits of shell
    float warp = fbm(uv, 5, 4, 50);
    float amp = smoothstep(0.42, 0.66, fbm(uv, 3, 3, 51));
    float phase = 6.28318 * (uv.y * 42.0 + uv.x * 3.0 + 7.0 * warp);
    float r = sin(phase + 0.45 * sin(phase));
    float lump = fbm(uv, 12, 5, 52);
    float grain = noise(uv * 256.0, 256, 53);
    Cell s = cells(uv, 70, 1.0, 54);
    float shell = smoothstep(0.17, 0.1, s.f1) * step(0.93, s.id.x);
    return vec3(0.3 * r * amp + 0.7 * lump + 0.12 * grain + 0.3 * shell, 0.5 + 0.1 * r * amp + 0.4 * (lump - 0.5) + 0.34 * (grain - 0.5), shell);
  }
  if (uLayer == ${id('trampled')}) {                // sand that many feet have walked on
    float h = 0.5 * fbm(uv, 9, 5, 55);
    float v = 0.5;
    for (int k = 0; k < 3; k++) {
      Cell c = cells(uv + float(k) * 0.29, 12 + 3 * k, 0.9, 400 + k);
      float turn = 6.28 * c.id.x;
      vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * c.to;
      float d = length(vec2(q.x, q.y * (2.1 - 0.5 * q.x))) * (0.85 + 0.5 * c.id.z) + 0.12 * (noise(uv * 70.0, 70, 58) - 0.5);
      float here = smoothstep(0.35, 0.6, c.id.y);
      float dent = smoothstep(0.42, 0.14, d) * here;
      float rim = smoothstep(0.62, 0.42, d) * smoothstep(0.24, 0.4, d) * here;
      h = mix(h, h * 0.5 - 0.35 + 0.1 * float(k), dent * 0.9) + 0.22 * rim;
      v += -0.09 * dent + 0.05 * rim;
    }
    float grain = noise(uv * 256.0, 256, 56);
    return vec3(1.5 * h + 0.12 * grain, v + 0.3 * (grain - 0.5) + 0.2 * (fbm(uv, 24, 3, 57) - 0.5), 0.0);
  }
  if (uLayer == ${id('rock')}) {                    // sea-worn limestone: pitted pavement with fissures in two directions
    vec2 w = uv + 0.05 * vec2(fbm(uv, 5, 6, 60) - 0.5, fbm(uv, 5, 6, 61) - 0.5);
    Cell a = cells(w, ivec2(5, 9), 0.9, 62);
    Cell b = cells(w + 0.013, ivec2(19, 13), 1.0, 63);
    float open = smoothstep(0.35, 0.62, fbm(uv, 4, 3, 67));
    float fissure = (1.0 - smoothstep(0.0, 0.055, a.f2 - a.f1)) * smoothstep(0.4, 0.55, fbm(uv + 0.6, 5, 3, 59));
    float crack = (1.0 - smoothstep(0.0, 0.07, b.f2 - b.f1)) * open;
    float n = fbm(uv, 9, 7, 64);
    float pits = smoothstep(0.6, 0.74, fbm(uv, 38, 3, 68)) * smoothstep(0.42, 0.62, fbm(uv + 0.2, 6, 4, 69));
    float h = 1.6 * n + 1.3 * fbm(uv, 34, 5, 58) + 0.35 * a.id.x + 0.25 * b.id.y - 0.9 * fissure * (0.4 + 0.6 * open) - 0.3 * crack - 0.55 * pits;
    float v = 0.5 + 0.6 * (n - 0.5) + 0.7 * (fbm(uv, 34, 5, 58) - 0.5) + 0.1 * (a.id.y - 0.5) + 0.08 * (b.id.x - 0.5) - 0.24 * fissure * (0.3 + 0.7 * open) - 0.09 * crack - 0.24 * pits + 0.3 * (fbm(uv, 110, 3, 66) - 0.5);
    return vec3(h, v, smoothstep(0.52, 0.72, fbm(uv, 8, 5, 65)));
  }
  if (uLayer == ${id('strata')}) {                  // beds of limestone, v upwards. z: shade under a ledge
    float y = uv.y * 13.0 + 1.1 * (fbm(uv, ivec2(3, 6), 4, 200) - 0.5);
    y += 0.32 * sin(6.28318 * uv.y * 2.0);
    float bed = floor(y);
    float f = y - bed;
    vec3 who = hash(ivec2(int(bed), 5), ivec2(13, 16), 201);
    float px = uv.x * (5.0 + floor(4.0 * who.z)) + who.x * 7.0 + 0.5 * (fbm(uv, 10, 4, 202) - 0.5);
    float joint = smoothstep(0.0, 0.035, 0.5 - abs(fract(px) - 0.5));
    vec3 block = hash(ivec2(int(mod(floor(px), 5.0 + floor(4.0 * who.z))), int(bed)), ivec2(64, 13), 203);
    float lip = smoothstep(0.0, 0.1, f) * smoothstep(1.0, 0.86, f);
    float n = fbm(uv, 14, 6, 204);
    float h = 0.9 * who.x + 0.35 * block.x + 0.7 * lip + 0.4 * joint + 0.9 * n + 0.9 * fbm(uv, 40, 4, 206);
    float v = 0.42 + 0.26 * (who.y - 0.5) + 0.12 * (block.y - 0.5) + 0.16 * lip + 0.1 * joint + 0.5 * (n - 0.5) + 0.4 * (fbm(uv, 40, 4, 206) - 0.5) + 0.35 * (fbm(uv, 100, 3, 205) - 0.5);
    return vec3(h, v, smoothstep(0.62, 0.98, f) * step(0.4, hash(ivec2(int(bed) + 1, 5), ivec2(13, 16), 201).x));
  }
  if (uLayer == ${id('litter')}) {                  // leaves, needles, low tufts
    float h = 0.0;
    float v = 0.36 + 0.3 * (fbm(uv, 80, 3, 78) - 0.5);
    float g = 0.0;
    for (int k = 0; k < 3; k++) {
      Cell a = cells(uv + float(k) * 0.31, 44 + 15 * k, 1.0, 70 + k);
      float turn = 6.28 * a.id.z;
      vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * a.to;
      float leaf = smoothstep(0.42, 0.3, length(vec2(q.x, q.y * 2.4))) * step(0.25, a.id.y);
      v = mix(v, 0.28 + 0.52 * a.id.x - 0.1 * smoothstep(0.05, 0.0, abs(q.y)), leaf);
      g = mix(g, step(0.6, a.id.y), leaf);
      h = max(h, leaf * (0.4 + 0.25 * float(k)));
    }
    float tuft = smoothstep(0.42, 0.72, fbm(uv, 6, 5, 74));
    vec3 b = blades(uv, 40, 3, 1.2, 0.08, 220, vec3(0.0));
    v = mix(v, b.y + 0.05, step(0.02, b.x) * tuft);
    return vec3(h + 0.8 * tuft + 0.5 * b.x * tuft, v + 0.12 * (tuft - 0.4), g * (1.0 - 0.7 * tuft));
  }
  if (uLayer == ${id('stones')}) {                  // broken stone
    Cell a = cells(uv, 40, 1.0, 80);
    Cell b = cells(uv + 0.5, 62, 1.0, 81);
    float s = smoothstep(0.0, 0.3, a.f2 - a.f1) * (0.55 + 0.6 * a.id.x);
    float t = smoothstep(0.0, 0.3, b.f2 - b.f1) * (0.3 + 0.6 * b.id.x);
    float h = max(s, t);
    vec3 who = s > t ? a.id : b.id;
    vec2 to = s > t ? a.to : b.to;
    float facet = dot(to, vec2(cos(6.28 * who.x), sin(6.28 * who.x)));
    return vec3(h + 0.5 * facet, 0.12 + 0.62 * h * (0.55 + 0.6 * who.y) + 0.14 * (fbm(uv, 120, 2, 82) - 0.5), step(0.75, who.z) * h);
  }
  if (uLayer == ${id('concrete')}) {                // floated concrete: pores, stains; joints are drawn by who uses it
    float stain = fbm(uv, 4, 6, 90);
    Cell pore = cells(uv, 60, 1.0, 91);
    float hole = smoothstep(0.16, 0.08, pore.f1) * step(0.8, pore.id.x);
    float fine = fbm(uv, 130, 2, 93) - 0.5;
    float brush = fbm(uv, ivec2(8, 160), 2, 94) - 0.5;
    float craze = smoothstep(0.03, 0.0, abs(fbm(uv, 6, 5, 95) - 0.5)) * smoothstep(0.5, 0.65, fbm(uv, 3, 3, 96));
    return vec3(-0.4 * hole + 0.2 * fine + 0.18 * brush - 0.25 * craze, 0.52 + 0.8 * (stain - 0.5) - 0.32 * hole + 0.3 * fine + 0.16 * brush - 0.1 * craze, smoothstep(0.55, 0.8, fbm(uv, 7, 4, 92)));
  }
  if (uLayer == ${id('covers')} || uLayer == ${id('spills')}) {
    vec2 q = uv * 2.0;
    int kind = int(q.x) + 2 * int(q.y);
    vec2 p = fract(q) * 2.0 - 1.0;
    return uLayer == ${id('covers')} ? cover(kind, p, uv) : spill(kind, p, uv);
  }
  if (uLayer == ${id('plaster')}) {                 // smooth render: sweeps of the trowel
    vec2 w = uv + 0.06 * vec2(fbm(uv, 4, 3, 230) - 0.5, fbm(uv, 4, 3, 231) - 0.5);
    Cell a = cells(w, 7, 1.0, 232);
    float sweep = fbm(uv + 0.1 * a.id.xy, ivec2(10, 26), 3, 233) - 0.5;
    float n = fbm(uv, 5, 5, 234) - 0.5;
    float grain = fbm(uv, 170, 2, 235) - 0.5;
    float crack = smoothstep(0.012, 0.0, abs(fbm(uv, 3, 6, 236) - 0.5)) * smoothstep(0.52, 0.66, fbm(uv, 4, 3, 237));
    return vec3(0.9 * n + 0.5 * sweep + 0.1 * grain - 0.18 * crack + 0.1 * smoothstep(0.0, 0.1, a.f2 - a.f1), 0.5 + 0.32 * n + 0.22 * sweep + 0.16 * grain - 0.22 * crack, crack);
  }
  if (uLayer == ${id('roughcast')}) {               // thrown render: grains of sand and fine gravel
    Cell a = cells(uv, 96, 1.0, 240);
    Cell b = cells(uv, 57, 1.0, 241);
    float g = max(smoothstep(0.5, 0.1, a.f1) * a.id.x, smoothstep(0.45, 0.1, b.f1) * step(0.5, b.id.x));
    float n = fbm(uv, 6, 5, 242) - 0.5;
    return vec3(0.55 * g + 0.6 * n, 0.4 + 0.2 * g + 0.3 * n + 0.12 * (a.id.y - 0.5), 0.0);
  }
  if (uLayer == ${id('flaked')}) {                  // render that has come off the bricks. z: brick shows
    float edge = fbm(uv, 4, 6, 250) + 0.12 * (fbm(uv, 40, 3, 251) - 0.5);
    float gone = smoothstep(0.560, 0.572, edge);
    float lip = smoothstep(0.545, 0.56, edge) * (1.0 - gone);
    vec4 q = bond(uv, ivec2(11, 36), 0.5);
    vec3 who = hash(ivec2(q.zw), ivec2(64), 252);
    float brick = smoothstep(0.5, 0.45, abs(q.x)) * smoothstep(0.5, 0.36, abs(q.y));
    float n = fbm(uv, 7, 5, 253) - 0.5;
    float grain = fbm(uv, 130, 3, 254) - 0.5;
    vec3 below = vec3(-0.6 + 0.3 * brick * (0.7 + 0.4 * who.x) + 0.2 * grain, 0.3 + 0.2 * brick * (0.4 + who.y) + 0.4 * grain, 1.0);
    vec3 above = vec3(0.5 * n + 0.15 * lip + 0.08 * grain, 0.5 + 0.3 * n + 0.14 * grain - 0.1 * lip, 0.0);
    return mix(above, below, gone);
  }
  if (uLayer == ${id('ashlar')}) {                  // dressed blocks with rounded edges. z: joint
    vec4 q = bond(uv, ivec2(4, 8), 0.5);
    vec3 who = hash(ivec2(q.zw), ivec2(64), 260);
    vec2 metres = (0.5 - abs(q.xy)) * vec2(0.7, 0.35);
    float d = min(metres.x, metres.y) + 0.004 * (noise(uv * 60.0, 60, 261) - 0.5);
    float top = smoothstep(0.004, 0.022, d);
    float n = fbm(uv, 24, 5, 262) - 0.5;
    float tool = fbm(uv, ivec2(90, 24), 2, 263) - 0.5;
    return vec3(1.6 * sqrt(top) + 0.5 * n + 0.2 * tool + 0.15 * who.x, 0.5 + 0.22 * (who.y - 0.5) + 0.34 * n + 0.12 * tool - 0.26 * (1.0 - top), 1.0 - top);
  }
  if (uLayer == ${id('rubble')}) {                  // field stones in mortar. z: mortar
    vec2 w = uv + 0.02 * vec2(fbm(uv, 12, 3, 270) - 0.5, fbm(uv, 12, 3, 271) - 0.5);
    Cell a = cells(w, ivec2(9, 13), 0.85, 272);
    float top = smoothstep(0.05, 0.3, a.f2 - a.f1);
    float n = fbm(uv, 20, 5, 273) - 0.5;
    return vec3(2.2 * sqrt(top) * (0.7 + 0.4 * a.id.x) + 0.9 * n, mix(0.52, 0.5 + 0.4 * (a.id.y - 0.5), top) + 0.5 * n - 0.2 * top * (1.0 - top), 1.0 - top);
  }
  if (uLayer == ${id('boards')}) {                  // concrete cast against boards, v upwards. z: bolt holes and joints
    float x = uv.x * 16.0;
    vec3 who = hash(ivec2(int(floor(x)), 1), ivec2(16, 4), 280);
    float seam = smoothstep(0.5, 0.46, abs(fract(x) - 0.5));
    float grain = fbm(uv + vec2(0.0, who.x), ivec2(120, 6), 3, 281) - 0.5;
    vec2 g = fract(uv * vec2(3.0, 2.0)) - 0.5;
    float hole = smoothstep(0.03, 0.022, length(g * vec2(1.0, 1.5)));
    float stain = fbm(uv, 4, 5, 282) - 0.5;
    return vec3(0.25 * who.y + 0.3 * seam + 0.4 * grain - 0.9 * hole, 0.5 + 0.12 * (who.z - 0.5) + 0.3 * grain + 0.4 * stain - 0.12 * (1.0 - seam) - 0.35 * hole, max(hole, 1.0 - seam));
  }
  if (uLayer == ${id('ribbed')}) {                  // folded sheet metal, ribs along v. z: laps and screws
    float f = abs(fract(uv.x * 9.0) - 0.5) * 2.0;
    float rib = smoothstep(0.35, 0.62, f);
    float lap = smoothstep(0.004, 0.0, abs(uv.y - 0.5));
    vec2 g = vec2((fract(uv.x * 9.0) - 0.5) / 9.0, abs(uv.y - 0.5) - 0.02);
    float screw = smoothstep(0.004, 0.002, length(g));
    float n = fbm(uv, ivec2(6, 3), 4, 290) - 0.5;
    return vec3(2.2 * rib + 0.4 * screw - 0.3 * lap, 0.5 + 0.06 * rib + 0.2 * n - 0.2 * lap - 0.1 * screw, max(lap, screw));
  }
  return vec3(0.0);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  if (uLayer == ${id('noise')}) {
    outColor = clamp((vec4(fbm(uv, 4, 6, 100), fbm(uv, 5, 5, 110), fbm(uv, 16, 4, 120), fbm(uv, 60, 3, 130)) - 0.5) * 1.45 + 0.5, 0.0, 1.0);
    return;
  }
  if (uLayer == ${id('stains')}) {
    float from = fbm(uv, ivec2(34, 2), 4, 210);
    float streak = smoothstep(0.5, 0.78, from) * (0.35 + 0.65 * fbm(uv, ivec2(60, 3), 3, 214));
    float crack = smoothstep(0.010, 0.0, abs(fbm(uv, 3, 7, 218) - 0.5)) * smoothstep(0.5, 0.64, fbm(uv, 4, 3, 226));
    outColor = vec4(clamp(streak * 1.5, 0.0, 1.0), smoothstep(0.4, 0.72, fbm(uv, 6, 6, 217)), crack, clamp((fbm(uv, 50, 4, 228) - 0.5) * 1.5 + 0.5, 0.0, 1.0));
    return;
  }
  vec3 s = surface(uv);
  if (uLayer == ${id('setts')}) {
    vec2 w = uv + 0.0035 * vec2(noise(uv * 24.0, 24, 5) - 0.5, noise(uv * 24.0, 24, 6) - 0.5);
    Cell a = cells(w, 44, 0.42, 4);
    // The centre lies on a grid of eighths of a texel, and so does every texel: the way between them is a whole number of steps.
    vec2 texel = floor(gl_FragCoord.xy) + 0.5;
    vec2 steps = floor((w + a.to / 44.0) * uSize * SETT_STEP + 0.5) - texel * SETT_STEP;
    outColor = vec4((clamp(steps, -128.0, 127.0) + 128.0) / 255.0, s.z, smoothstep(0.03, 0.2, a.f2 - a.f1));
    return;
  }
  float h = clamp((s.x + 2.0) / 8.0, 0.0, 1.0) * 255.0;
  outColor = vec4(floor(h) / 255.0, fract(h), clamp(s.yz, 0.0, 1.0));
}`;

/** Slope: half the height difference between neighbours, for 512 texels a tile. */
export const SLOPE = `
precision highp float;
uniform sampler2D uFrom;
uniform bool uRaw;
uniform float uSize;
out vec4 outColor;
float height(ivec2 p) {
  int n = int(uSize);
  vec2 t = texelFetch(uFrom, (p + n) % n, 0).rg;
  return (floor(t.r * 255.0 + 0.5) + t.g) / 255.0 * 8.0;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 t = texelFetch(uFrom, p, 0);
  if (uRaw) { outColor = t; return; }
  vec2 d = vec2(height(p + ivec2(1, 0)) - height(p - ivec2(1, 0)), height(p + ivec2(0, 1)) - height(p - ivec2(0, 1))) * uSize / 512.0;
  outColor = vec4(t.ba, clamp(0.5 + 0.25 * d, 0.0, 1.0));
}`;
