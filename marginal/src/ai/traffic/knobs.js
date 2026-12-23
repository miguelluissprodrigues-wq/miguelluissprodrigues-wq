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
