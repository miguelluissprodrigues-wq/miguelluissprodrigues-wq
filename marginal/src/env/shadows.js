/** Shadow settings of the one directional light by tier and by its height (DESIGN A.4). */

/**
 * `mapSize`: side of one cascade in texels; `splits`: metres from the camera at which each ends; `every`: drawn each n-th
 * frame, the near one always; `soft`: half width of the filter's tent in texels, for the offset. On Low there are no shadows.
 */
export const SHADOWS = {
  low: null,
  medium: { mapSize: 1536, splits: [35, 160], every: [1, 2] },
  high: { mapSize: 1536, splits: [18, 65, 260], every: [1, 2, 4] },
  ultra: { mapSize: 2048, splits: [22, 80, 320], every: [1, 1, 2] },
};

/** Depth bias along the light, metres. */
const BIAS = 0.05;
/** Half width of the filter, texels (`lightchunks.js`). */
const SOFT = 2.5;

/**
 * Bias of a light at an elevation.
 *
 * A flat floor needs an offset along its normal of the filter's half width · texel · cos(elevation) not to shade itself, less
 * what the depth bias gives. three draws back faces into the shadow map, so closed shapes and one-sided ground do not need
 * it; two-sided things do.
 * @param {number} up sine of the light's elevation
 * @param {{ bias: number, offset: number }} out `bias`: metres along the light; `offset`: along the normal, texels
 */
export function shadowFor(up, out) {
  out.bias = BIAS;
  out.offset = 0.5 + SOFT * Math.sqrt(Math.max(0, 1 - up * up)) * 0.8;
  return out;
}

/** Angle, radians, by which the sun may move before the shadows follow: finer when they are long. */
export const shadowStep = (up) => 0.0035 * Math.min(Math.max(up, 0.12), 1);
