/** GLSL of the sea surface. Lighting is in the scene's linear units: an irradiance E lights white to E / π. */
import { RIPPLE_RANGE } from './textures.js';
import { shoreGlsl } from './shoremap.js';
import { waveGlsl } from './waves.js';

/** Sky and sun on water; shared with the pools. Needs uEnvMap, uKeyDir, uKeyColor. */
export const lightGlsl = /* glsl */`
uniform samplerCube uEnvMap;
uniform vec3 uKeyDir;         // towards the sun or the moon
uniform vec3 uKeyColor;       // colour × intensity
uniform vec3 uSkyTint;        // white, but for core's grey stand-in sky
vec3 waterSky(vec3 r, float sigma) {
  // Rough water shows a patch of sky; what would come from below the horizon has bounced once more.
  r.y = abs(r.y) + sigma * 0.8 + 0.01;
  return textureLod(uEnvMap, normalize(r), clamp(1.0 + 9.0 * sigma, 0.0, 4.0)).rgb * uSkyTint;
}
vec3 waterAmbient() {
  // Of the whole sky: overhead, and lower down on the bright side and away from it.
  vec2 a = normalize(uKeyDir.xz + 1e-4) * 0.8;
  vec3 c = textureLod(uEnvMap, vec3(0.0, 1.0, 0.0), 5.0).rgb * 0.4
    + textureLod(uEnvMap, vec3(a.x, 0.6, a.y), 5.0).rgb * 0.3 + textureLod(uEnvMap, vec3(-a.x, 0.6, -a.y), 5.0).rgb * 0.3;
  c *= uSkyTint * 1.5;
  return mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), 0.4);
}
float waterFresnel(float ndv, float sigma) {
  return 0.02 + 0.98 * pow(1.0 - ndv, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));
}
vec3 waterGlint(vec3 n, vec3 v, float variance) {
  vec3 h = normalize(v + uKeyDir);
  float c = max(dot(n, h), 0.02);
  float c2 = c * c;
  float d = exp((c2 - 1.0) / (c2 * 2.0 * variance)) / (6.2831853 * variance * c2 * c2);
  float f = 0.02 + 0.98 * pow(1.0 - clamp(dot(h, v), 0.0, 1.0), 5.0);
  float up = smoothstep(-0.02, 0.04, uKeyDir.y);
  return uKeyColor * min(d * f * up / (4.0 * max(dot(n, v), 0.12)), 24.0);
}
`;

const luma = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const HEMI = 0.62;                                  // `environment`: share of the sky's light in the hemisphere light, but on Low

/**
 * Strength 0…1 of the net of light that sun or moon draw on the bed: it needs shadows, that is direct
 * light on the water beside the light of the sky. 0 in fog, under a closed sky and with a low sun.
 * @param {object} env `ctx.env` @param {boolean} low the tier: Low has all light of the sky in the hemisphere
 */
export function causticStrength({ key, skyColor, ambientIntensity }, low) {
  const direct = key.intensity * luma(key.color) * Math.max(key.dir.y, 0);
  const sky = luma(skyColor) * ambientIntensity / (low ? 1 : HEMI);
  const t = Math.min(Math.max((direct / Math.max(direct + sky, 1e-6) - 0.25) / 0.35, 0), 1);
  return t * t * (3 - 2 * t);
}

export const seaVertex = /* glsl */`
uniform vec4 uWaves[12];
uniform vec4 uSurf;
uniform vec3 uCamPos;
uniform vec2 uCentre;         // the snapped middle of the mesh
uniform vec2 uFade;           // per metre: loss of short waves; 1 / radius of the wave mesh
varying vec3 vWorld;
varying float vCrest;
${shoreGlsl}
${waveGlsl}
void main() {
  vec3 world = vec3(position.x + uCentre.x, 0.0, position.y + uCentre.y);
  float r = distance(world.xz, uCamPos.xz);
  if (r * uFade.y < 0.95) {
    float d;
    vec4 s = seaShore(world.xz, d);
    if (d > -1.2) {
      world.y = seaHeight(world.x, world.z, d, s.r, s.g, s.a, r * uFade.x) * (1.0 - smoothstep(0.6, 0.95, r * uFade.y));
    }
  }
  vWorld = world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const seaFragment = /* glsl */`
uniform vec4 uWaves[12];
uniform vec4 uSurf;
uniform sampler2D uRipple;
uniform sampler2D uFoam;
uniform vec2 uDrift;          // m the small ripples have run with the wind
uniform vec2 uDriftSlow;
uniform vec4 uSea;            // wind speed, slope variance of the ripples, whitecap cover, radians per pixel
uniform float uTime;
uniform float uCaustic;       // 0 under a grey sky, 1 in full sun
varying vec3 vWorld;
${shoreGlsl}
${waveGlsl}
${lightGlsl}

const float RANGE = ${RIPPLE_RANGE.toFixed(1)};
const vec3 ABSORB = vec3(0.42, 0.075, 0.062);   // per metre: clear green-blue coastal water
const vec3 SAND_BED = vec3(0.60, 0.53, 0.37);
const vec3 ROCK_BED = vec3(0.150, 0.155, 0.115);
const vec3 DEEP = vec3(0.0035, 0.0235, 0.0400);
const vec3 COAST = vec3(0.010, 0.060, 0.066);

// One layer of ripples: slope added, variance that filtering lost returned.
float ripple(vec2 uv, float amount, mat2 turn, float keep, inout vec2 slope) {
  vec4 t = texture2D(uRipple, uv);
  vec2 m = (t.rg * 2.0 - 1.0) * keep;
  slope += amount * RANGE * (turn * m);
  return amount * amount * RANGE * RANGE * max(t.b * 0.25 - dot(m, m), 0.0);
}

void main() {
  vec2 p = vWorld.xz;
  vec3 view = uCamPos - vWorld;
  float dist = length(view);
  view /= dist;
  float d;
  vec4 shore = seaShore(p, d);
  float expo = shore.r;
  float open = shore.a;
  float sandy = shore.g;
  float wind = uSea.x;

  // Metres of sea one pixel covers, across and along the line of sight.
  float across = dist * uSea.w;
  float along = across / max(view.y, 0.004);
  vec2 sight = normalize(view.xz + 1e-5);

  // Slope of the large waves, each until it is smaller than a few pixels; the rest is roughness.
  float swellAtt = seaSwellAtt(d, expo);
  float chopAtt = seaChopAtt(d, open);
  vec2 slope = vec2(0.0);
  float lost = 0.0;
  float crest = 0.0;
  for (int i = 0; i < WAVES; i++) {
    vec2 k = uWaves[i].xy;
    float a = uWaves[i].z * (i < 4 ? swellAtt : chopAtt);
    if (a < 0.0005) continue;
    float q = dot(k, p) - uWaves[i].w;
    float foot = abs(dot(k, sight)) * along + length(k) * across;
    float w = exp(-0.12 * foot * foot);
    slope -= k * (a * w * (sin(q) + 0.36 * sin(2.0 * q)));
    crest += a * w * cos(q);
    lost += 0.5 * a * a * dot(k, k) * (1.0 - w * w);
  }

  // Surf: the same crests as the vertex shader, sloped along the depth contours.
  float cycle = seaCycle(p.x, p.y, d);
  float phase = 6.2831853 * cycle;
  float set = seaSet(p.x, p.y);
  float surfAmp = seaSurfAmp(d, expo) * set;
  vec2 seaward = vec2(0.0);
  if (d < 7.0 && d > -1.0) {
    float dx;
    float dz;
    seaShore(p + vec2(4.0, 0.0), dx);
    seaShore(p + vec2(0.0, 4.0), dz);
    seaward = vec2(dx - d, dz - d) * 0.25;
    seaward *= min(1.0, 0.12 / max(length(seaward), 1e-4));
    float foot = min(along, 40.0) * 0.25;
    float rise = -(sin(phase) + 0.84 * sin(2.0 * phase - 0.5) + 0.36 * sin(3.0 * phase - 1.0));
    slope += seaward * (surfAmp * rise * 6.2831853 * 0.887 / sqrt(max(d, 0.0) + 0.12) * exp(-foot * foot * 0.1));
  }

  // Wind ripples, gathered in gusts and slicks so that no two stretches of sea look alike.
  vec2 far = p * 0.00083 + uDriftSlow * 0.0004;
  float gust = texture2D(uFoam, far).g;
  #ifndef LOW
    gust = 0.6 * gust + 0.4 * texture2D(uFoam, vec2(p.y, -p.x) * 0.0031 + uDriftSlow * 0.0011).g;
  #endif
  gust = mix(gust, 0.5, smoothstep(2500.0, 14000.0, dist));               // the tile would show towards the horizon
  float rough = mix(0.5, 1.45, smoothstep(0.25, 0.75, gust)) * (0.55 + 0.45 * open) * (0.35 + 0.65 * smoothstep(0.0, 1.5, d));
  float variance = uSea.y * rough * rough;
  float s = sqrt(variance);
  float keep = 1.0 - smoothstep(1200.0, 7000.0, dist);                   // else the tile lines up towards the horizon
  const mat2 T1 = mat2(1.0, 0.0, 0.0, 1.0);
  const mat2 T2 = mat2(0.819, 0.574, -0.574, 0.819);
  const mat2 T3 = mat2(0.342, -0.940, 0.940, 0.342);
  lost += ripple((p * T1 - uDrift) / 61.0, s * 0.52, T1, keep, slope);
  lost += ripple(((p - uDrift * 0.62) * T2) / 17.3, s * 0.60, T2, keep, slope);
  #ifndef LOW
    lost += ripple(((p + uDrift * 0.21) * T3) / 23.9, s * 0.42, T3, keep, slope);
    lost += ripple(((p - uDrift * 0.35) * T3) / 4.7, s * 0.45, T3, keep, slope);
  #else
    lost += 0.3 * variance;
  #endif

  // At a grazing look the slopes that face away are hidden.
  float toward = dot(slope, sight);
  slope += sight * max(toward - view.y * 0.9, 0.0) * -0.7;
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float ndv = clamp(dot(n, view), 0.02, 1.0);
  float sigma2 = 0.0011 + 0.5 * lost;
  float sigma = sqrt(sigma2);

  // --- light coming back out of the water ---
  vec3 ambient = waterAmbient();
  float sunUp = max(uKeyDir.y, 0.0);
  vec3 light = (uKeyColor * sunUp * 0.92 + ambient * 3.14159) * 0.31831;

  float level = vWorld.y;
  float thick = level + d;                            // metres of water under this point
  float path = max(thick, 0.0) * (1.0 + 0.75 / (0.35 + view.y));
  vec3 through = exp(-ABSORB * path);
  vec2 blots = vec2(texture2D(uFoam, p * 0.0053).g, texture2D(uFoam, p * 0.0195 + 0.31).g);
  float patches = dot(blots, vec2(0.55, 0.45));
  // Off rocky shores the bed is rock with sand between, further out mostly sand everywhere.
  // The map knows straight borders between them: bend these, not at the waterline itself.
  float bare = mix(seaSand(p + (blots - 0.5) * min(shore.b, 50.0) * 1.8), 0.72, smoothstep(15.0, 220.0, shore.b));
  float bedSand = smoothstep(0.30, 0.78, patches * 0.62 + bare * 0.75);
  vec3 bed = mix(ROCK_BED, SAND_BED, bedSand);
  #ifndef LOW
    // Sun ripples on a shallow bed.
    float net = texture2D(uFoam, p * 0.11 + uDrift * 0.02 + slope * 0.4).r * texture2D(uFoam, p.yx * 0.083 - uDrift * 0.017 + slope * 0.4).r;
    bed *= 1.0 + uCaustic * (2.0 * net - 0.45) * smoothstep(0.1, 0.6, thick) * exp(-0.45 * max(thick, 0.0)) * smoothstep(0.25, 0.02, across);
  #endif
  float offshore = smoothstep(40.0, 420.0, shore.b) * (0.4 + 0.6 * smoothstep(5.0, 15.0, d));
  vec3 volume = mix(COAST, DEEP, offshore) * mix(0.86, 1.14, gust);
  vec3 body = bed * through + volume * (1.0 - through);
  // Back-lit faces of waves glow green.
  vec2 keyFlat = normalize(uKeyDir.xz + 1e-4);
  float lit = pow(clamp(-dot(sight, keyFlat) * 0.5 + 0.5, 0.0, 1.0), 3.0) * clamp(toward * 2.2, 0.0, 1.0);
  float tall = clamp(crest + surfAmp * cos(phase) * 1.6, 0.0, 1.2);
  body += vec3(0.010, 0.105, 0.085) * lit * tall * (1.0 - smoothstep(120.0, 700.0, dist));
  body *= light;

  // --- foam ---
  float lace = texture2D(uFoam, p / 13.0 - uDrift * 0.012 + slope * 0.1).r;
  #ifndef LOW
    lace = lace * 0.78 + 0.30 * texture2D(uFoam, (p * T3) / 4.1 + 0.2).b;
    float ragged = texture2D(uFoam, p / 37.0 + vec2(uTime * 0.006, 0.0)).g;
  #else
    float ragged = lace;
  #endif
  float cover = 0.0;
  float since = fract(cycle);                         // 0 when a crest passes, then growing
  if (d < 7.0) {
    // Breaking: water about as deep as the wave is high, foam trailing behind each crest.
    float high = uSurf.y * expo * set;
    // Crests break in sections: whole ones close to the beach, pieces of them further out.
    float section = texture2D(uFoam, p / 210.0 + vec2(floor(uSurf.x + cycle - since) * 0.37, uTime * 0.0011)).g;
    float breaks = smoothstep(0.10, 0.24, high) * smoothstep(6.4 * high + 0.3, 2.4 * high, d)
      * smoothstep(0.30, 0.52, section + 0.42 * smoothstep(2.0 * high, 0.7 * high, d));
    float torn = since + 0.09 * (ragged - 0.5);
    float front = smoothstep(0.95, 0.99, torn) + exp(-since * mix(3.4, 7.0, smoothstep(0.2, 2.0, d)));
    cover = min(breaks * front * (0.5 + 0.8 * ragged), 0.86);
    // The lip of the run-up, and the lace it leaves.
    float lip = smoothstep(0.0, 0.012, thick) * (1.0 - smoothstep(0.03, 0.05 + 0.10 * expo, thick));
    cover = max(cover, lip * (0.35 + 0.75 * expo) * (0.6 + 0.6 * ragged));
    // White water on rock and walls: each crest climbs, breaks up and drains.
    float hard = (1.0 - smoothstep(0.25, 0.7, sandy)) * smoothstep(0.08, 0.5, expo);
    float surge = exp(-since * 2.6) + smoothstep(0.9, 1.0, since);
    float reach = 1.0 - smoothstep(0.0, mix(3.0, 26.0, expo * set) * (0.45 + 0.8 * ragged), shore.b - 5.0 + 8.0 * (1.0 - ragged));
    cover = max(cover, hard * reach * (0.38 + 0.62 * surge));
  }
  // Whitecaps.
  float cap = 0.0;
  if (uSea.z > 0.0009) {
    // Three scales, turned against each other: one tile alone shows as a grid from the air.
    vec2 q = p - uDrift * 0.8;
    float where = 0.40 * texture2D(uFoam, q / 43.0).g + 0.33 * texture2D(uFoam, (q * T2) / 101.0).g + 0.27 * texture2D(uFoam, (q * T3) / 263.0).g
      + clamp(crest * 0.22, -0.10, 0.12) + 0.08 * (gust - 0.5);
    float at = 0.83 - 1.0 * sqrt(uSea.z);
    cap = smoothstep(at, at + 0.11, where) * smoothstep(1.5, 5.0, d) * open * 0.85;
  }
  cover = max(cover, cap);
  // Seen from afar the lace averages out: threshold softly there.
  float soft = mix(0.16, 0.5, smoothstep(0.05, 1.2, across));
  float foam = clamp(smoothstep(1.0 - cover, 1.0 - cover + soft, lace * 1.05 + 0.06) * smoothstep(0.02, 0.18, cover), 0.0, 1.0);
  foam = mix(foam, cover * 0.6, smoothstep(0.6, 3.0, across) * 0.8);
  vec3 white = vec3(0.86, 0.89, 0.90) * light * (0.55 + 0.5 * smoothstep(0.15, 0.9, lace)) * (0.86 + 0.28 * ragged);

  // --- together ---
  float fresnel = waterFresnel(ndv, sigma);
  vec3 sky = waterSky(reflect(-view, n), sigma);
  vec3 glint = waterGlint(n, view, sigma2);
  // Very thin water lets the wet ground through; from half a metre on the colour is ours.
  float dense = 1.0 - exp(-8.0 * max(thick, 0.0));
  float film = 1.0 - (1.0 - dense) * (1.0 - fresnel);
  vec3 color = (body * (1.0 - fresnel) * dense + sky * fresnel) / max(film, 0.02) + glint * smoothstep(0.0, 0.05, thick);
  color = mix(color, white, foam);
  float alpha = mix(film, 1.0, foam) * smoothstep(0.0, 0.02, thick);
  // Far terrain is too coarse for breakwaters and small capes: where the map has land but the sea
  // is in front, show plain ground instead of a hole.
  float ground = smoothstep(0.05, -0.15, thick) * smoothstep(350.0, 700.0, dist);
  color = mix(color, mix(vec3(0.33, 0.30, 0.25), vec3(0.62, 0.55, 0.40), sandy) * light, ground);
  alpha = max(alpha, ground);
  vec3 worldPos = vWorld;
  FOG
  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
