/**
 * Vehicle catalogue (DESIGN 6.1). Seeded with three complete entries. Ids are neutral;
 * display names are in `names.js`, dynamics-only parameters in `src/vehicles/tuning.js`.
 *
 * Units and signs. Frame: origin on the ground, on the centreline, midway between the axles;
 * forward −Z, right +X, up +Y.
 *   dims      metres. `trackF`, `trackR` between wheel centres (0 on two wheels); `overhangF`
 *             from the front axle to the nose; `comHeight` above the ground; `comZ` negative
 *             towards the front: the front axle carries `0.5 − comZ / wheelbase` of the weight.
 *   mass      kg, kerb weight without driver.
 *   power     kW; torque N·m, the peaks; redline rpm.
 *   gears     forward ratios, first gear first. The scooter's belt drive is given as steps.
 *   reverse   ratio; 0 = no reverse gear. finalDrive multiplies all of them.
 *   topSpeed  km/h.
 *   seats     hip points, driver first (left-hand drive); `door` is the side to get in by.
 *   spawnWeight  relative frequency in traffic; value: € when sold in perfect condition.
 *   colors    body colours, 0xRRGGBB in sRGB; repeated entries would be more frequent.
 */
export const VEHICLES = {
  hatch_a: {
    class: 'hatch', service: null, base: null, wheels: 4,
    dims: {
      length: 4.06, width: 1.76, height: 1.47, wheelbase: 2.55, trackF: 1.52, trackR: 1.51,
      wheelRadius: 0.31, wheelWidth: 0.195, groundClearance: 0.15, overhangF: 0.82, comHeight: 0.54, comZ: -0.26,
    },
    mass: 1160,
    power: 74, torque: 160, redline: 6300,
    drive: 'fwd',
    gears: [3.55, 1.95, 1.28, 0.96, 0.78], reverse: 3.4, finalDrive: 4.1, topSpeed: 180,
    seats: [
      { x: -0.37, y: 0.53, z: 0.12, door: 'L' }, { x: 0.37, y: 0.53, z: 0.12, door: 'R' },
      { x: -0.38, y: 0.56, z: 0.92, door: 'L' }, { x: 0, y: 0.58, z: 0.92, door: 'R' }, { x: 0.38, y: 0.56, z: 0.92, door: 'R' },
    ],
    spawnWeight: 10, value: 9500,
    colors: [0xE9E7E0, 0xB9BCC0, 0x54585D, 0x1E2023, 0x8E2F2A, 0x27456E, 0x7F9A8C],
  },
  van_a: {
    class: 'van', service: null, base: null, wheels: 4,
    dims: {
      length: 5.25, width: 1.98, height: 2.28, wheelbase: 3.25, trackF: 1.68, trackR: 1.66,
      wheelRadius: 0.34, wheelWidth: 0.215, groundClearance: 0.17, overhangF: 0.95, comHeight: 0.78, comZ: -0.28,
    },
    mass: 1940,
    power: 96, torque: 330, redline: 4600,
    drive: 'fwd',
    gears: [4.0, 2.15, 1.35, 0.97, 0.76, 0.63], reverse: 3.7, finalDrive: 4.0, topSpeed: 158,
    seats: [
      { x: -0.56, y: 0.93, z: -0.55, door: 'L' }, { x: 0.06, y: 0.93, z: -0.5, door: 'R' }, { x: 0.56, y: 0.93, z: -0.5, door: 'R' },
    ],
    spawnWeight: 3, value: 14500,
    colors: [0xF0EFEA, 0xF0EFEA, 0xC9CBCC, 0x3F4A55, 0xC9A35A],
  },
  scooter_a: {
    class: 'scooter', service: null, base: null, wheels: 2,
    dims: {
      length: 1.87, width: 0.70, height: 1.14, wheelbase: 1.31, trackF: 0, trackR: 0,
      wheelRadius: 0.23, wheelWidth: 0.11, groundClearance: 0.12, overhangF: 0.24, comHeight: 0.45, comZ: 0.12,
    },
    mass: 118,
    power: 9, torque: 11.5, redline: 9200,
    drive: 'rwd',
    gears: [2.6, 1.8, 1.25, 0.88], reverse: 0, finalDrive: 8.8, topSpeed: 98,
    seats: [{ x: 0, y: 0.77, z: 0.2, door: 'L' }, { x: 0, y: 0.82, z: 0.52, door: 'L' }],
    spawnWeight: 3, value: 1900,
    colors: [0xEDE8DA, 0x2F7F86, 0xB4472F, 0x26282B, 0xD9A441],
  },
};
