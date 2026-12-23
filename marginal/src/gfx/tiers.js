/** Knobs of the `post` system per tier. Low has none: the system does nothing there. */

/** Tiers with an antialiased scene target keep SMAA; see docs/systems/post.md. */
export const TIERS = Object.freeze({
  low: null,
  medium: {
    /**
     * radius: metres at the camera; growth: metres more per metre of distance, up to maxRadius;
     * directions × steps × 2 depth samples per half-resolution pixel; power: strength;
     * fade: metres over which the effect ends.
     */
    ao: { radius: 1.8, growth: 0.014, maxRadius: 4, directions: 2, steps: 4, power: 1.5, fade: [90, 220] },
    /** lines: height in pixels of the largest glow image (never under a quarter of the picture). */
    bloom: { lines: 216, day: 0.035, night: 0.08 },
    smaa: { threshold: 0.1, searchSteps: 8 },
  },
  high: {
    ao: { radius: 1.8, growth: 0.014, maxRadius: 4, directions: 3, steps: 6, power: 1.5, fade: [120, 300] },
    bloom: { lines: 270, day: 0.035, night: 0.08 },
    smaa: { threshold: 0.075, searchSteps: 16 },
  },
  ultra: {
    ao: { radius: 1.8, growth: 0.014, maxRadius: 4, directions: 4, steps: 8, power: 1.5, fade: [150, 400] },
    bloom: { lines: 270, day: 0.035, night: 0.08 },
    smaa: { threshold: 0.075, searchSteps: 16 },
  },
});

/**
 * Size of the largest glow image for a picture of w × h pixels. A fixed number of lines keeps the
 * glow equally wide on the screen at every resolution and render scale. The bright pass averages
 * at most 4 × 4 pixels, hence the lower bound; upscaling makes no sense, hence the upper one.
 */
export function bloomSize(w, h, lines) {
  const bh = Math.max(1, Math.round(Math.min(h / 2, Math.max(lines, h / 4))));
  return { w: Math.max(1, Math.round(w * bh / h)), h: bh };
}
