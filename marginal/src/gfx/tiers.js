/** Knobs of the `post` system per tier. Low has none: the system does nothing there. */

/** Tiers with an antialiased scene target smooth edges all the same; see docs/systems/post.md. */
export const TIERS = Object.freeze({
  low: null,
  medium: {
    /**
     * radius: metres at the camera; growth: metres more per metre of distance, up to maxRadius;
     * directions × steps × 2 depth samples per half-resolution pixel; power: strength;
     * fade: metres over which the effect ends.
     */
    ao: { radius: 1.8, growth: 0.014, maxRadius: 4, directions: 2, steps: 4, power: 1.5, fade: [90, 220] },
    /** lines: height in pixels of the glow image (about a quarter of the picture at least). */
    bloom: { lines: 256, day: 0.035, night: 0.08 },
    /** `quick`: edges are found and smoothed within the last pass (`resolve.js`); else two passes of SMAA find them. */
    smaa: { quick: true },
  },
  high: {
    ao: { radius: 1.8, growth: 0.014, maxRadius: 4, directions: 3, steps: 6, power: 1.5, fade: [120, 300] },
    bloom: { lines: 256, day: 0.035, night: 0.08 },
    smaa: { threshold: 0.075, searchSteps: 16 },
  },
  ultra: {
    ao: { radius: 1.8, growth: 0.014, maxRadius: 4, directions: 4, steps: 8, power: 1.5, fade: [150, 400] },
    bloom: { lines: 256, day: 0.035, night: 0.08 },
    smaa: { threshold: 0.075, searchSteps: 16 },
  },
});

/** A side of the glow image: its mip levels should halve evenly, or they drift against each other. */
const even = (n) => (n >= 96 ? Math.round(n / 64) * 64 : Math.max(1, Math.round(n)));

/**
 * Size of the glow image for a picture of w × h pixels. A fixed number of lines keeps the
 * glow equally wide on the screen at every resolution and render scale. The bright pass averages
 * about 4 × 4 pixels, hence the lower bound; upscaling makes no sense, hence the upper one.
 */
export function bloomSize(w, h, lines) {
  const bh = Math.min(h / 2, Math.max(lines, h / 4));
  return { w: even(w * bh / h), h: even(bh) };
}
