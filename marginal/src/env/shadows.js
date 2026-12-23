/** Shadow settings of the one directional light by tier and by its height (DESIGN A.4). */

/**
 * `mapSize`, `distance`: A.4. `radius`: PCF radius in texels with a high and with a low sun, soft
 * and long at golden hour. `texel`: size of a texel of the near cascade, metres (measured).
 * On Low there are no shadows.
 */
export const SHADOWS = {
  low: null,
  medium: { mapSize: 1024, distance: 200, radius: [1.4, 2.2], texel: 0.13 },
  high: { mapSize: 2048, distance: 300, radius: [1.6, 3], texel: 0.09 },
  ultra: { mapSize: 2048, distance: 400, radius: [1.6, 3], texel: 0.12 },
};

/** Depth bias along the light, metres. */
const BIAS = 0.05;

/**
 * Bias and softness for a light at an elevation.
 *
 * A flat floor needs a normal offset of (radius + ½) · texel · cos(elevation) not to shade itself.
 * three draws back faces into the shadow map, so closed shapes and one-sided ground do not need it;
 * it is given in full all the same for two-sided things, up to a limit that keeps cars on the ground.
 * @param {object} knobs a row of `SHADOWS` @param {number} up sine of the light's elevation
 * @param {{ radius: number, bias: number, normalBias: number }} out
 */
export function shadowFor(knobs, up, out) {
  const low = 1 - Math.min(Math.max((up - 0.1) / 0.5, 0), 1);
  out.radius = knobs.radius[0] + (knobs.radius[1] - knobs.radius[0]) * low;
  out.normalBias = Math.min((out.radius + 0.5) * knobs.texel * Math.sqrt(1 - up * up), 0.3);
  // The depth range of a cascade is about 2.2 shadow distances.
  out.bias = -BIAS / (2.2 * knobs.distance);
  return out;
}

/** Angle, radians, by which the sun may move before the shadows follow: finer when they are long. */
export const shadowStep = (up) => 0.0035 * Math.min(Math.max(up, 0.12), 1);
