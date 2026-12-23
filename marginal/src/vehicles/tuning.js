/**
 * Dynamics-only parameters of the vehicles (DESIGN 6.1): one row per class, laid over `BASE`,
 * then per-id overrides. Everything a player would find on a data sheet (mass, power, gears,
 * top speed, dimensions) is in `src/content/vehicles.js` and is not repeated here.
 *
 * Grip and tyres
 *   grip       tyre factor on the surface's `mu`, front axle; gripR the same for the rear. The rear
 *              holds a little longer, so a car pushed too hard runs wide before it spins.
 *   loadSens   loss of grip per unit of extra relative load (N / static N − 1)
 *   slipPeak   slip angle of the greatest side force, rad; slide: share of it left when fully sliding
 *   sxPeak     longitudinal slip ratio beyond which a wheel counts as sliding
 * Chassis
 *   ride       bounce frequency, Hz: fixes spring rate and static sag; damp: damping ratio
 *   bump       travel up to the bump stop, m
 *   arbF, arbR anti-roll stiffness as a multiple of the wheel's spring rate
 *   rollC, pitchC  height at which side and drive forces act, as a share of the centre-of-mass
 *              height (roll centre, anti-dive): more = less body roll and less load transfer
 *   gyrYaw, gyrPitch  radius of gyration as a share of the wheelbase; gyrRoll of the track
 * Brakes and driveline
 *   brakeG     deceleration the brakes could reach with unlimited grip, g
 *   abs, tc    share of the available grip that brakes and engine may use; above 1 the wheels can
 *              lock or spin
 *   split      front share of the torque with awd; shift: seconds without drive in a gear change
 *   launch     engine speed at which the clutch slips on a full-throttle start, share of redline
 *   efficiency of the driveline; engineI: inertia of the engine, kg·m²
 *   idle       rpm; engineBrake: drag torque of the closed throttle, share of peak torque
 *   reverseMax m/s
 * Steering
 *   lock       at walking pace, rad; steerG: side acceleration full lock asks for at speed, g
 *   steerExtra slip allowance added to that angle, rad
 *   steerIn, steerOut  keyboard filter, full strokes per second towards lock and back, when slow;
 *              both fall with speed
 *   counter    share of a slide's angle that the steering takes by itself; esc: stability control: yaw
 *              damping beyond the turn asked for, 1/s, with a cut of the torque
 * Body
 *   downforce  lift coefficient × area, m² (positive presses down); tough: speed change that wrecks, m/s
 *   lean       largest lean angle of a two-wheeler, rad (0 = none); rider: kg added to the mass
 */
const BASE = {
  grip: 1.0, gripR: 1.06, loadSens: 0.05, slipPeak: 0.12, slide: 0.82, sxPeak: 0.1,
  ride: 1.45, damp: 0.42, bump: 0.13, arbF: 0.7, arbR: 0.45, rollC: 0.25, pitchC: 0.3,
  gyrYaw: 0.49, gyrPitch: 0.47, gyrRoll: 0.42,
  brakeG: 1.35, abs: 0.97, tc: 0.95, split: 0.4, shift: 0.22, launch: 0.42, efficiency: 0.88, engineI: 0.09,
  idle: 850, engineBrake: 0.22, reverseMax: 9,
  lock: 0.6, steerG: 0.95, steerExtra: 0.035, steerIn: 4.2, steerOut: 7, counter: 0.45, esc: 6,
  downforce: 0, tough: 21, lean: 0, rider: 0,
};

/** @type {Record<string, Partial<typeof BASE>>} */
export const CLASS_TUNING = {
  city: { ride: 1.5, lock: 0.66, steerIn: 4.6, gyrRoll: 0.4 },
  hatch: {},
  sedan: { ride: 1.35 },
  estate: { ride: 1.35, arbR: 0.5 },
  suv: { ride: 1.4, grip: 0.97, gripR: 1.03, rollC: 0.38, arbF: 1.0, arbR: 0.7, bump: 0.14, tough: 24 },
  coupe: {
    grip: 1.03, gripR: 1.09, ride: 1.75, damp: 0.5, bump: 0.12, arbF: 0.9, arbR: 0.6, abs: 0.99, tc: 0.99, shift: 0.14,
    counter: 0.4, esc: 4, steerG: 1.0, steerIn: 4.8,
  },
  super: {
    grip: 1.03, gripR: 1.12, ride: 2.05, damp: 0.58, bump: 0.12, arbF: 1.0, arbR: 0.7, abs: 0.99, tc: 0.98, shift: 0.07,
    split: 0.35, counter: 0.4, esc: 5, steerG: 1.0, steerIn: 5, downforce: 0.45,
  },
  classic: {
    grip: 0.93, gripR: 0.95, ride: 1.3, damp: 0.34, arbF: 0.5, arbR: 0.25, brakeG: 1.05, abs: 1.03, tc: 1.03, shift: 0.32,
    slide: 0.88, slipPeak: 0.15, counter: 0.6, esc: 3.2, steerG: 0.9,
  },
  pickup: { grip: 0.93, gripR: 0.98, ride: 1.55, rollC: 0.4, arbF: 1.0, arbR: 0.5, bump: 0.15, tough: 25, tc: 0.98 },
  van: { grip: 0.91, gripR: 0.98, ride: 1.45, rollC: 0.42, arbF: 1.1, arbR: 0.8, bump: 0.14, steerG: 0.85, steerIn: 3.4, tough: 23 },
  minibus: { grip: 0.89, gripR: 0.96, ride: 1.4, rollC: 0.45, arbF: 1.2, arbR: 0.9, steerG: 0.8, steerIn: 3.2, tough: 24 },
  tuktuk: {
    grip: 0.82, gripR: 0.86, ride: 1.7, rollC: 0.6, arbR: 1.4, bump: 0.08, lock: 0.72, steerG: 0.65, steerIn: 4, brakeG: 1.0,
    tough: 15, idle: 1100, engineI: 0.008,
  },
  bus: {
    grip: 0.78, gripR: 0.86, ride: 1.15, damp: 0.5, rollC: 0.5, arbF: 1.6, arbR: 1.2, bump: 0.15, brakeG: 0.95, lock: 0.74,
    steerG: 0.55, steerIn: 2.4, steerOut: 4, shift: 0.4, tough: 30, idle: 600, engineI: 0.8, gyrYaw: 0.55, gyrPitch: 0.5,
    reverseMax: 5,
  },
  scooter: {
    grip: 0.92, gripR: 0.98, ride: 1.8, damp: 0.55, bump: 0.12, rollC: 1, pitchC: 0.35, gyrRoll: 0, abs: 0.92, tc: 0.9, shift: 0,
    brakeG: 1.0, lock: 0.7, steerIn: 5, lean: 0.72, rider: 70, tough: 13, idle: 1700, engineI: 0.004, counter: 0, esc: 4, launch: 0.6,
  },
  moto: {
    grip: 1.02, gripR: 1.08, ride: 1.8, damp: 0.55, bump: 0.13, rollC: 1, pitchC: 0.35, gyrRoll: 0, abs: 0.95, tc: 0.95, shift: 0.09,
    brakeG: 1.15, lock: 0.55, steerIn: 4.6, lean: 0.82, rider: 75, tough: 14, idle: 1300, engineI: 0.012, counter: 0, esc: 4, launch: 0.5,
  },
};

/** Overrides per vehicle id, on top of its class. @type {Record<string, Partial<typeof BASE>>} */
export const ID_TUNING = {
  police_a: { grip: 1.04, gripR: 1.1, ride: 1.65, damp: 0.48, abs: 0.98, tc: 0.97, tough: 25 },
  police_b: { grip: 1.02, gripR: 1.08, ride: 1.6, damp: 0.48, tough: 28 },
  ambulance_a: { grip: 0.94, gripR: 1.01, ride: 1.5, tough: 25 },
};

/**
 * Tuning of a vehicle: base, class, id.
 * @param {string} id catalogue id @param {string} cls its class
 * @returns {typeof BASE}
 */
export function tuningOf(id, cls) {
  return { ...BASE, ...CLASS_TUNING[cls], ...ID_TUNING[id] };
}
