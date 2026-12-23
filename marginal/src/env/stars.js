/**
 * The stars: the brightest ones where they really are, so that the Plough, Scorpius, the Summer
 * Triangle and the Pole Star can be found, and a random field of faint ones. Three-free.
 */
import { mulberry32 } from '../core/hash.js';

/** Right ascension (hours), declination (degrees), magnitude, warmth −1 blue … 1 orange. */
const BRIGHT = [
  [14.261, 19.18, -0.05, 1], [18.616, 38.78, 0.03, -0.4], [19.846, 8.87, 0.77, 0], [20.690, 45.28, 1.25, -0.4],
  [16.490, -26.43, 1.0, 1], [13.420, -11.16, 0.98, -0.8], [10.139, 11.97, 1.36, -0.6], [2.530, 89.26, 1.98, 0.2],
  [11.062, 61.75, 1.79, 0.7], [11.031, 56.38, 2.37, 0], [11.897, 53.69, 2.44, 0], [12.257, 57.03, 3.31, 0],
  [12.900, 55.96, 1.77, 0], [13.399, 54.93, 2.23, 0], [13.792, 49.31, 1.86, -0.6], [14.845, 74.16, 2.08, 0.9],
  [15.345, 71.83, 3.0, 0], [17.560, -37.10, 1.62, -0.7], [16.836, -34.29, 2.29, 0.7], [16.005, -22.62, 2.29, -0.7],
  [16.091, -19.81, 2.56, -0.7], [15.981, -26.11, 2.89, -0.7], [17.622, -42.99, 1.86, 0.2], [17.708, -39.03, 2.39, -0.7],
  [16.353, -25.59, 2.9, -0.5], [16.598, -28.22, 2.82, -0.7], [18.403, -34.38, 1.79, -0.2], [18.921, -26.30, 2.05, -0.6],
  [19.044, -29.88, 2.6, 0], [18.350, -29.83, 2.7, 0.8], [18.466, -25.42, 2.8, 0.7], [18.097, -30.42, 2.98, 0.6],
  [15.578, 26.71, 2.22, -0.1], [17.582, 12.56, 2.08, 0], [19.771, 10.61, 2.72, 0.9], [20.370, 40.26, 2.23, 0.4],
  [19.512, 27.96, 3.05, 0.6], [19.750, 45.13, 2.86, -0.2], [20.770, 33.97, 2.48, 0.6], [18.746, 37.6, 4.3, 0],
  [18.835, 33.36, 3.5, -0.4], [18.982, 32.69, 3.25, -0.4], [21.736, 9.88, 2.38, 0.9], [23.063, 28.08, 2.44, 0.9],
  [23.079, 15.21, 2.48, -0.3], [0.220, 15.18, 2.83, -0.6], [0.140, 29.09, 2.06, -0.4], [0.675, 56.54, 2.24, 0.6],
  [0.153, 59.15, 2.28, 0.1], [0.945, 60.72, 2.15, -0.7], [1.430, 60.24, 2.66, 0], [1.907, 63.67, 3.37, -0.5],
  [22.961, -29.62, 1.16, -0.1], [21.310, 62.59, 2.45, 0], [5.278, 46.0, 0.08, 0.5], [17.943, 51.49, 2.23, 0.8],
  [11.818, 14.57, 2.14, -0.1], [10.333, 19.84, 2.01, 0.6], [14.750, 27.07, 2.35, 0.6], [16.504, 21.49, 2.78, 0.6],
];
export const FAINT = 850;

/**
 * Vertex data: equatorial unit vectors and `[magnitude, warmth, twinkle phase]` per star.
 * @returns {{ position: Float32Array, star: Float32Array, count: number }}
 */
export function starField(seed = 4711) {
  const count = BRIGHT.length + FAINT;
  const position = new Float32Array(count * 3);
  const star = new Float32Array(count * 3);
  const next = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    let ra = next() * 2 * Math.PI;
    let s = next() * 2 - 1;
    // Each magnitude has about three times as many stars as the one before.
    let magnitude = 5.4 + Math.log(Math.max(next(), 0.012)) / Math.log(2.9);
    let warmth = (next() - 0.45) * 1.2;
    const phase = next() * 6.283;
    if (i < BRIGHT.length) {
      const b = BRIGHT[i];
      ra = (b[0] / 12) * Math.PI;
      s = Math.sin((b[1] / 180) * Math.PI);
      [, , magnitude, warmth] = b;
    }
    const c = Math.sqrt(1 - s * s);
    position.set([c * Math.cos(ra), c * Math.sin(ra), s], i * 3);
    star.set([magnitude, warmth, phase], i * 3);
  }
  return { position, star, count };
}
