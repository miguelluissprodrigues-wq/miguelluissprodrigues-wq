/**
 * The one material of all vehicles. What a surface is made of is a vertex attribute, what a
 * vehicle looks like (paint, lamps, dirt, damage, wheel pose, plate) comes in instance
 * attributes, so any number of vehicles of one type and level is one draw call, and a second one for
 * see-through glass.
 *
 * Works on Lambert (Low) and, from medium up, on Physical with a clear coat. Three variants:
 *   `solid`   near models, without blending and without `discard`, so that a phone's GPU skips what is hidden
 *   `body`    coarse models in one draw call: blended, lettering and glass come last, all other fragments have alpha 1
 *   `glass`   the same program without writing depth: what lies on a near model (contact shadow, lettering, panel gaps),
 *             and see-through glass
 * The fragment shader is in `surfaces.js`.
 */
import { DoubleSide, ShaderChunk, Vector3 } from 'three';
import { IBL_DIFFUSE } from '../../core/gfx/lightchunks.js';
import { RAKE } from './machines.js';
import { FRAGMENT_COLOR, FRAGMENT_HEAD, FRAGMENT_LOW, OPAQUE, PHYSICAL, reflection } from './surfaces.js';

/** Floats per vehicle in the instance buffer, and the offset of each attribute. */
export const STRIDE = 24;
export const SLOT = {
  iPaint: 0,    // linear colour, finish and dirt (packPaint)
  iLampA: 4,    // head, daytime and fog lamps (packThree), tail, brake, reverse
  iLampB: 8,    // indicators (packPair), seats taken (bit mask; bit 16: the driver lies over the wheel), siren and steady beacons (packPair), damage
  iPose: 12,    // steer of the front wheels (packSteer), spin of wheels 1…3
  iTravel: 16,  // suspension of wheels 1…4
  iMisc: 20,    // plate, seed, contact shadow + wheel blur (packPair), spin of wheel 4
};

const STEER_UNIT = 1 / 1700;                                  // radians; 0.2 mm at the tread of a car
const steps = (a) => Math.round(Math.min(Math.max(a / STEER_UNIT, -2047), 2047)) || 0;
/** Steering angles of the left and the right front wheel (within ±1.2 rad) in one float; 0 is straight ahead. */
export const packSteer = (left, right) => steps(left) * 4096 + steps(right);
/** Two values 0..1 in one float, in steps of 1/255. */
export const packPair = (a, b) => Math.round(a * 255) + 256 * Math.round(b * 255);
/** Three values 0..1 in one float, in steps of 1/255: all 24 bits of its mantissa. */
export const packThree = (a, b, c) => packPair(a, b) + 65536 * Math.round(c * 255);

const vertexHead = /* glsl */`
attribute vec4 aMat;
attribute vec4 aCol;
attribute vec3 aExtra;
attribute vec4 iPaint;
attribute vec4 iLampA;
attribute vec4 iLampB;
attribute vec4 iPose;
attribute vec4 iTravel;
attribute vec4 iMisc;
varying vec3 vVehLocal;
varying vec3 vVehUv;
varying vec3 vVehCol;
varying vec4 vVehSky;
uniform samplerCube uEnvMap;
uniform float uVehRows;                                       // pixels of the picture from top to bottom
flat varying vec4 vVehMat;
flat varying vec4 vVehPaint;
flat varying vec4 vVehInfo;

vec3 vehTurnX(vec3 p, float a) {
  float c = cos(a); float s = sin(a);
  return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
}
float vehSteer() {
  float left = floor(iPose.x / 4096.0 + 0.5);
  float m = aMat.z > 10.5 ? aMat.z - 10.0 : aMat.z;
  return (m > 1.5 && m < 2.5 ? iPose.x - left * 4096.0 : left) * ${STEER_UNIT.toFixed(9)};
}
// Index of the wheel a moving part belongs to: wheels 1…4, what does not roll with them (11…14), a fork (7) and its wheel (8).
int vehWheel() { return aMat.z > 10.5 ? int(aMat.z + 0.5) - 11 : aMat.z > 6.5 ? 0 : int(aMat.z + 0.5) - 1; }
// Rotation of a moving part: wheels roll and steer, a fork steers about its raked axis.
vec3 vehTurn(vec3 p) {
  float m = aMat.z;
  if (m < 0.5) return p;
  if (m > 8.5 && m < 9.5) {                                   // the steering wheel, about its own axis
    float tilt = aCol.a * 1.6; float a = -vehSteer() * 4.0;
    vec3 axis = vec3(0.0, sin(tilt), cos(tilt));
    return p * cos(a) + cross(axis, p) * sin(a) + axis * dot(axis, p) * (1.0 - cos(a));
  }
  bool front = aExtra.z < 0.0;
  bool still = m > 10.5;
  bool fork = m > 6.5 && !still;
  if (!still && (!fork || m > 7.5)) { int i = vehWheel(); p = vehTurnX(p, i < 3 ? -iPose[i + 1] : -iMisc.w); }
  if (front) {
    float a = -vehSteer();
    float c = cos(a); float s = sin(a);
    vec3 axis = fork ? vec3(0.0, ${Math.cos(RAKE).toFixed(5)}, ${Math.sin(RAKE).toFixed(5)}) : vec3(0.0, 1.0, 0.0);
    p = p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
  }
  return p;
}
vec3 vehPlace(vec3 p) {
  float m = aMat.z;
  if (aMat.w > 0.5 && mod(floor(iLampB.y / exp2(aMat.w - 1.0)), 2.0) < 0.5) return vec3(0.0, 0.5, 0.0);
  if (aMat.w > 0.5 && aMat.w < 1.5 && iLampB.y > 65535.5) {   // aExtra of a figure: its hip. It sinks forward and to the door, the hands fall from the wheel
    vec3 q = p - aExtra; float bend = smoothstep(0.02, 0.5, q.y);
    if (q.z < -0.16 && q.y > 0.14) { q.y -= 0.24; q.z += 0.06; }
    float a = -0.72 * bend;
    q = vec3(q.x + sign(aExtra.x) * 0.1 * bend, q.y * cos(a) - q.z * sin(a), q.y * sin(a) + q.z * cos(a));
    return aExtra + q;
  }
  if (m < 0.5) return p;
  p = aExtra + vehTurn(p - aExtra);
  if (m < 6.5 || (m > 7.5 && m < 8.5) || m > 10.5) p.y += iTravel[vehWheel()];
  return p;
}
`;

/** Light of the sky on a vertex: the last, smoothest level of the captured sky. Not in the shadow pass, which has no normals. */
const VERTEX_SKY = /* glsl */`
  vVehSky.rgb = textureLod(uEnvMap, normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz), 12.0).rgb;
  vVehSky.w = dot(textureLod(uEnvMap, vec3(0.0, 1.0, 0.0), 12.0).rgb, vec3(0.3, 0.5, 0.2));
`;

/** What core does with the light of the sky once it is gathered (`gfx_surround` in `core/gfx/lightchunks.js`). */
function surroundings() {
  const text = ShaderChunk.lights_fragment_maps;
  const at = text.lastIndexOf('#if defined( RE_IndirectDiffuse )');
  if (at <= 0 || !text.includes('gfx_surround_fragment', at)) throw new Error('vehicles: core has changed the end of lights_fragment_maps');
  return text.slice(at);
}

const vertexTransform = /* glsl */`
  vVehLocal = position;
  // Of a wheel: the place from its centre, along the axle first. Of the rest: uv and aspect ratio; of paint how hard it was hit.
  vVehUv = aMat.z < 0.5 ? aExtra : aMat.x < 1.5 ? vec3(0.0) : aMat.x > 7.5 && aMat.x < 8.5 ? vec3(0.5, 0.5, 1.0) : position - aExtra;
  vVehCol = pow(aCol.rgb, vec3(2.2));
  if (aMat.x > 11.5 && aMat.x < 12.5 && aCol.a < 0.6) {       // everyone wears something else
    float dye = fract(iMisc.y * 7.13 + aMat.w * 0.37);
    vVehCol = (0.03 + 0.3 * fract(dye * 5.7)) * (0.75 + 0.45 * cos(6.283 * (dye + vec3(0.0, 0.33, 0.67))));
  }
  {
    float lampLevel = 0.0;
    int lamp = int(aMat.y + 0.5);
    float head = mod(iLampA.x, 256.0) / 255.0;
    float day = mod(floor(iLampA.x / 256.0), 256.0) / 255.0;
    if (aMat.x > 15.5) lampLevel = floor(iMisc.z / 256.0) / 255.0;
    else if (aMat.x > 14.5) lampLevel = iLampA.y;
    else if (aMat.x > 4.5 && aMat.x < 5.5) lampLevel = floor(iMisc.z / 256.0) / 255.0;
    else if (lamp == 1 || lamp == 10) lampLevel = min(head, 0.99) + floor(max(day, head) * 20.0 + 0.5);   // two in one: whole part and fraction
    else if (lamp == 2) lampLevel = min(iLampA.y, 0.99) + floor(iLampA.z * 20.0 + 0.5);
    else if (lamp == 3) lampLevel = floor(iLampA.z * 20.0 + 0.5);
    else if (lamp == 4) lampLevel = iLampA.w;
    else if (lamp == 5) lampLevel = mod(iLampB.x, 256.0) / 255.0;
    else if (lamp == 6) lampLevel = floor(iLampB.x / 256.0) / 255.0;
    else if (lamp == 7 || lamp == 8) lampLevel = mod(iLampB.z, 256.0) > 0.5 ? 1.0 + mod(iLampB.z, 256.0) / 255.0 : floor(iLampB.z / 256.0) / 255.0;
    else if (lamp == 11) lampLevel = max(day * 0.6, head);
    else if (lamp == 12 || lamp == 13) lampLevel = floor(iLampA.x / 65536.0) / 255.0;
    vVehMat = vec4(aMat.x, aMat.y, aCol.a, lampLevel);
  }
  vVehPaint = iPaint;
  vVehInfo = vec4(iMisc.xy, mod(iMisc.z, 256.0) / 255.0, iLampB.w);
  if (aMat.x > 13.5 && aMat.x < 14.5) {                       // a panel gap: its band is never narrower than 2.5 pixels, its line fades instead
    mat4 view = modelViewMatrix;
    #ifdef USE_INSTANCING
      view = view * instanceMatrix;
    #endif
    vec3 across = normalize(aCol.rgb * 2.0 - 1.0); vec3 seen = (view * vec4(transformed, 1.0)).xyz; float far = max(length(seen), 0.1);
    float wide = aExtra.z * length(cross(mat3(view) * across, seen / far)) / far * projectionMatrix[1][1] * 0.5 * uVehRows;
    float grow = clamp(2.5 / max(wide, 0.01), 1.0, 6.0);
    transformed += across * ((aExtra.y - 0.5) * aExtra.z * (grow - 1.0)) + normal * (0.0012 * (grow - 1.0));
    vVehUv.z *= grow; vVehCol = vec3(0.0036);
  }
  transformed = vehPlace(transformed);
  if (aMat.x > 15.5 && vVehMat.w < 0.01) transformed = vec3(0.0, 0.5, 0.0);   // wheels that do not blur
`;

/**
 * Make the vehicle material for the current tier.
 * @param {object} ctx @param {import('three').Texture} atlas
 * @param {'body'|'glass'|'solid'} [variant] see above
 * @param {object} [cube] uniforms of a `StreetCube`: this material mirrors the street round the followed car; same program
 * @returns {import('three').Material}
 */
export function createMaterial(ctx, atlas, variant = 'body', cube = null) {
  const { gfx } = ctx;
  const u = gfx.uniforms;
  const low = ctx.config.quality === 'low';
  const material = gfx.litMaterial({ color: 0xffffff, roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.05, transparent: variant !== 'solid', depthWrite: variant !== 'glass', side: DoubleSide });
  material.name = 'vehicles.' + variant;
  const define = (variant === 'solid' ? '#define VEH_SOLID\n' : '') + (low ? '' : '#define VEH_CUBE\n');
  const vehNear = { value: 1e6 };                             // `Library.handover`
  const vehRows = { value: 720 };                             // `Library.handover`
  material.userData.vehRows = vehRows;
  const vehRich = { value: 1 };                               // `Library.handover`, too
  material.userData.vehNear = vehNear;
  material.userData.vehRich = vehRich;
  const street = low ? null : cube ?? { uVehCube: u.uEnvMap, uVehCubeOn: { value: 0 }, uVehCubeAt: { value: Array.from({ length: 6 }, () => new Vector3()) }, uVehCubeFar: { value: new Array(6).fill(14) } };
  material.forceSinglePass = true;                            // both sides in one draw call
  gfx.extendMaterial(material, {
    key: 'vehicles' + (variant === 'solid' ? '.solid' : ''),
    uniforms: {
      uVehAtlas: { value: atlas }, uVehNear: vehNear, uVehRich: vehRich, uVehRows: vehRows, uEnvMap: u.uEnvMap, uTime: u.uTime, uNight: u.uNight, uWetness: u.uWetness, uRain: u.uRain,
      uSunDir: u.uSunDir, uSunColor: u.uSunColor, uSunIntensity: u.uSunIntensity, ...street,
    },
    vertexHead, vertexTransform, fragmentHead: define + FRAGMENT_HEAD, fragmentColor: FRAGMENT_COLOR + (low ? FRAGMENT_LOW : ''),
    fragmentEmissive: 'totalEmissiveRadiance += vehGlow;',
    replace: [
      ['#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = vehTurn(objectNormal);'],
      ['#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\n' + VERTEX_SKY],
      ['opaque_fragment', OPAQUE],
      ...(low ? [] : [['#include <lights_physical_fragment>', PHYSICAL], ['#include <lights_fragment_maps>', reflection(IBL_DIFFUSE, surroundings())]]),
    ],
  });
  return material;                                            // answers to rain itself: not for registerMaterial
}
