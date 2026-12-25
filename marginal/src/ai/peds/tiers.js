/**
 * Tier knobs of the pedestrians (DESIGN A.7, A.8; PHONE.md 5: counts before quality). Three-free.
 *
 *   cap       people at most, scripted ones not counted
 *   radius    of the populated circle (m)
 *   hidden    beyond this distance from the camera people may appear and go in plain view, dissolving (m)
 *   bodies    distance up to which they have a physics capsule and are moved in every step (m); beyond it in every second or third
 *   steered   how many of the nearest go through the character controller, the dearest thing here
 *   think     steps between two looks around
 *   faces     different people per preset: few, so that `characters` finds their meshes again
 *   dead      those who stay down and lie about, at most
 *   parasols  drawn at most
 */
export const TIERS = {
  low: { cap: 32, radius: 85, hidden: 70, bodies: 32, steered: 1, think: 6, faces: 10, dead: 4, parasols: 8 },
  medium: { cap: 60, radius: 135, hidden: 105, bodies: 45, steered: 2, think: 5, faces: 14, dead: 7, parasols: 24 },
  high: { cap: 80, radius: 170, hidden: 120, bodies: 60, steered: 4, think: 4, faces: 20, dead: 10, parasols: 40 },
  ultra: { cap: 110, radius: 210, hidden: 150, bodies: 70, steered: 6, think: 3, faces: 30, dead: 12, parasols: 60 },
};

/** On a phone: script is what is short. */
export const PHONE_TIERS = {
  low: { ...TIERS.low, cap: 22, radius: 75, hidden: 60, bodies: 22, steered: 0, think: 8 },
  medium: { ...TIERS.medium, cap: 36, radius: 110, hidden: 85, bodies: 28, steered: 0, think: 6 },
  high: { ...TIERS.high, cap: 48, radius: 135, hidden: 105, bodies: 32, steered: 1, think: 6, faces: 16 },
  ultra: { ...TIERS.ultra, cap: 60, radius: 160, hidden: 120, bodies: 36, steered: 1, think: 5, faces: 20 },
};

/** What the knob `peds.people` leaves of the cap, by level. */
export const SHED = [1, 0.62, 0.35];

/** The row in force. @param {{ phone?: boolean, quality: string }} config @param {number} [level] of the knob */
export function tierOf(config, level = 0) {
  const row = (config.phone ? PHONE_TIERS : TIERS)[config.quality] || TIERS.medium;
  return level ? { ...row, cap: Math.round(row.cap * SHED[level]), steered: 0, bodies: Math.min(row.bodies, 26) } : row;
}
