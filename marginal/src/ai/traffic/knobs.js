/**
 * Tier knobs of the traffic (DESIGN A.7, A.8; PHONE.md 5: counts before quality).
 *
 *   cars         driving vehicles at rush hour, most of all
 *   radius       m round the player in which they live; they go at 1.25 × that
 *   appear       m from the camera beyond which a vehicle may come and go in plain view
 *   dynamic      most of them that are dynamic bodies at once (DESIGN A.8: 40)
 *   real         m within which a driving vehicle is a dynamic body
 *   parked       parked vehicles drawn, nearest first; `bodies` of them solid, `reach` m to the farthest
 *   variety      the kinds of parked and driving cars that a draw call is spent on
 */
export const KNOBS = {
  low: { cars: 22, dynamic: 14, radius: 210, appear: 150, real: 45, parked: 34, bodies: 24, reach: 95, variety: ['hatch_a', 'city_a', 'suv_a', 'van_a'], trainGlow: false },
  medium: { cars: 36, dynamic: 26, radius: 300, appear: 220, real: 85, parked: 90, bodies: 50, reach: 160, variety: null, trainGlow: true },
  high: { cars: 64, dynamic: 40, radius: 360, appear: 270, real: 120, parked: 170, bodies: 80, reach: 210, variety: null, trainGlow: true },
  ultra: { cars: 84, dynamic: 48, radius: 450, appear: 350, real: 150, parked: 260, bodies: 100, reach: 280, variety: null, trainGlow: true },
};

/**
 * On a phone (docs/PHONE.md): fewer of each. A real vehicle costs a phone about as much script as ten on rails, and one beyond 42 m
 * looks the same on rails; what is lost is that it can be hit from afar, by somebody else than the player. Whoever the player may touch has a
 * body in any case (`index.js`, `nearness`).
 */
export const PHONE_KNOBS = {
  low: { ...KNOBS.low, cars: 18, dynamic: 6, real: 34, parked: 30, bodies: 18, reach: 90 },
  medium: { ...KNOBS.medium, cars: 30, dynamic: 8, radius: 270, real: 40, parked: 70, bodies: 34, reach: 130 },
  high: { ...KNOBS.high, cars: 42, dynamic: 8, radius: 300, appear: 230, real: 42, parked: 110, bodies: 44, reach: 160 },
  ultra: { ...KNOBS.ultra, cars: 54, dynamic: 12, radius: 340, appear: 260, real: 52, parked: 150, bodies: 60, reach: 190 },
};

/** The table this device goes by. @param {{ phone?: boolean }} config */
export const tableOf = (config) => (config.phone ? PHONE_KNOBS : KNOBS);
