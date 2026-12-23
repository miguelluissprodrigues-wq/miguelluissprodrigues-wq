/**
 * Everything of the streets that gives light, as other systems ask for it (`streets.lightsNear`): the heads of the lamps, the
 * lenses of the signals and the lit panels of the bus shelters. Three-free.
 *
 * Candela are on the scale of the scene's own point lights, where a street lamp 7.8 m up has 115; the ratios are those of
 * real ones (a signal lens some 200 cd beside the 1 500 cd of a street lamp, a poster of 1.5 m² some 450).
 */
import { LAMPS, SODIUM, WARM, candelaOf, lampOn, reachOf } from './lamps.js';
import { rgb } from './writer.js';

const linear = (hex) => rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
const [WARM_LINEAR, SODIUM_LINEAR] = [linear(WARM), linear(SODIUM)];
const RED = '#FF2A1C';
const AMBER = '#FFA51E';
const GREEN = '#25E08A';

/** Lenses in the frame of their prop: height, depth, colour, bit of `lensBits`. The models are built from them. */
export const LENSES = {
  signal: [{ y: 3.26, z: -0.256, colour: RED, bit: 1 }, { y: 2.95, z: -0.256, colour: AMBER, bit: 2 }, { y: 2.64, z: -0.256, colour: GREEN, bit: 4 }],
  signalPed: [{ y: 2.42, z: -0.224, colour: RED, bit: 1 }, { y: 2.14, z: -0.224, colour: GREEN, bit: 4 }],
};
const LENS = { signal: { candela: 15, reach: 9, cone: 0.7 }, signalPed: { candela: 6, reach: 5, cone: 0.7 } };
/** Middle of the lit panel of a bus shelter, half its thickness, and the strip light under the roof. */
export const PANEL = { x: 1.86, y: 1.25, z: 0.1, half: 0.065 };
const STRIP = { y: 2.27, z: 0.35 };

/** Share of its light a shelter gives at a night value of 0…1: `P.STRIP` of the prop shader. */
export function signOn(night) {
  const k = Math.max(0, Math.min(1, (night - 0.1) / 0.3));
  return k * k * (3 - 2 * k);
}

/** @returns {object} the light of a lamp head as `headsOf` gives it */
export function lampLight(lamp) {
  const color = WARM_LINEAR.map((v, k) => v + (SODIUM_LINEAR[k] - v) * lamp.tint);
  const { radius } = LAMPS[lamp.model];
  return {
    kind: 'lamp', model: lamp.model, x: lamp.x, y: lamp.y, z: lamp.z, foot: lamp.foot, dir: [0, -1, 0], color,
    candela: candelaOf(lamp), reach: reachOf(lamp),
    cone: lamp.model === 'lampOld' ? Math.PI : Math.atan((1.2 * radius) / (lamp.y - lamp.foot)),       // a lantern shines all round
    on: 0, seed: lamp.seed, ref: -1, bit: 0,
  };
}

/** Lights of a prop that is no lamp, into `out`. `foot`: the height it stands at. */
export function propLights(out, model, x, foot, z, heading, ref) {
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  const add = (kind, [px, py, pz], [dx, dy, dz], color, more) => out.push({
    kind, model, x: x + c * px - s * pz, y: foot + py, z: z + s * px + c * pz, foot, dir: [c * dx - s * dz, dy, s * dx + c * dz], color, ...more,
    on: 0, seed: 0, ref: kind === 'signal' ? ref : -1, bit: more.bit || 0,
  });
  if (model in LENSES) {
    if (ref < 0) return;
    for (const { y, z: d, colour, bit } of LENSES[model]) add('signal', [0, y, d], [0, 0, -1], linear(colour), { ...LENS[model], bit });
  } else if (model === 'busShelter') {
    const poster = { candela: 32, reach: 8, cone: Math.PI / 2 };
    const white = linear('#D8D3BE');
    for (const side of [-1, 1]) add('sign', [PANEL.x + side * PANEL.half, PANEL.y, PANEL.z], [side, 0, 0], white, poster);
    add('sign', [0, STRIP.y, STRIP.z], [0, -1, 0], linear('#F4F6F2'), { candela: 35, reach: 6, cone: Math.PI / 2 });
  }
}

/** Sets `on` of a light: the share of its candela it gives now. `bits(ref)`: lit lenses of a signal head. */
export function refresh(light, night, bits) {
  if (light.kind === 'lamp') light.on = lampOn(light.seed, night);
  else light.on = light.kind === 'sign' ? signOn(night) : (bits(light.ref) & light.bit) !== 0 ? 1 : 0;
  return light;
}
