/** `ctx.time` (DESIGN 4.3). Written by the frame loop only, except `scale`, `clock` and `day`. */
export const FIXED_STEP = 1 / 60;
export const MAX_FIXED_STEPS = 5;

export function createTime() {
  return {
    /** Simulation seconds and the scaled step of this frame (0 while paused). */
    now: 0,
    dt: 0,
    /** Real seconds since boot and of this frame (at most 0.1). */
    realNow: 0,
    realDt: 0,
    /** Frame counter. */
    frame: 0,
    /** Time scale (slow motion). */
    scale: 1,
    /** True while any pause reason is held. */
    paused: false,
    /** Interpolation factor between the last two fixed steps, 0…1. */
    alpha: 0,
    /** In-game hours 0…24 and day counter, owned by the environment system. */
    clock: 12,
    day: 1,
  };
}
