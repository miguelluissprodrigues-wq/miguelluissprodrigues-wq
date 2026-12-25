/**
 * Vehicle catalogue (DESIGN 6.1): 15 vehicles and 4 service variants. Ids are neutral;
 * display names are in `names.js`, dynamics-only parameters in `src/vehicles/tuning.js`,
 * the shapes in `src/vehicles/visual/designs.js`.
 *
 * Units and signs. Frame: origin on the ground, on the centreline, midway between the axles;
 * forward −Z, right +X, up +Y.
 *   dims      metres. `trackF`, `trackR` between wheel centres (0 on two wheels, and 0 for the
 *             single front wheel of the three-wheeler); `overhangF`
 *             from the front axle to the nose; `comHeight` above the ground; `comZ` negative
 *             towards the front: the front axle carries `0.5 − comZ / wheelbase` of the weight.
 *             `width` is the body without mirrors, `height` without aerials, light bars and signs.
 *   mass      kg, kerb weight without driver.
 *   power     kW; torque N·m, the peaks; redline rpm.
 *   gears     forward ratios, first gear first. The scooter's belt drive is given as steps.
 *   reverse   ratio; 0 = no reverse gear. finalDrive multiplies all of them.
 *   topSpeed  km/h.
 *   seats     hip points, driver first (left-hand drive); `door` is the side to get in by.
 *   spawnWeight  relative frequency in traffic; value: € when sold in perfect condition.
 *   colors    body colours, 0xRRGGBB in sRGB; a repeated entry is that much more frequent.
 *
 * A service variant is a complete entry too: it starts as a copy of its `base`.
 */

// Paint shades that several types share: the neutral ones are most of what is on the road.
const WHITE = 0xE9E9E4;
const SILVER = 0xB4B8BC;
const GREY = 0x54585D;
const BLACK = 0x17191C;

const BASE_VEHICLES = {
  city_a: {
    class: 'city', service: null, base: null, wheels: 4,
    dims: {
      length: 3.48, width: 1.62, height: 1.5, wheelbase: 2.34, trackF: 1.41, trackR: 1.4,
      wheelRadius: 0.285, wheelWidth: 0.175, groundClearance: 0.14, overhangF: 0.63, comHeight: 0.54, comZ: -0.24,
    },
    mass: 930,
    power: 52, torque: 96, redline: 6500,
    drive: 'fwd',
    gears: [3.6, 1.95, 1.3, 1.02, 0.87], reverse: 3.4, finalDrive: 4.4, topSpeed: 160,
    seats: [
      { x: -0.33, y: 0.55, z: 0.06, door: 'L' }, { x: 0.33, y: 0.55, z: 0.06, door: 'R' },
      { x: -0.3, y: 0.58, z: 0.76, door: 'L' }, { x: 0.3, y: 0.58, z: 0.76, door: 'R' },
    ],
    spawnWeight: 7, value: 6200,
    colors: [WHITE, WHITE, WHITE, SILVER, GREY, BLACK, 0xC23A2B, 0x7FB4C4, 0xE3C64A, 0x9DBFA9],
  },
  hatch_a: {
    class: 'hatch', service: null, base: null, wheels: 4,
    dims: {
      length: 4.06, width: 1.76, height: 1.47, wheelbase: 2.63, trackF: 1.52, trackR: 1.51,
      wheelRadius: 0.33, wheelWidth: 0.195, groundClearance: 0.15, overhangF: 0.78, comHeight: 0.54, comZ: -0.26,
    },
    mass: 1160,
    power: 74, torque: 160, redline: 6300,
    drive: 'fwd',
    gears: [3.55, 1.95, 1.28, 0.96, 0.78], reverse: 3.4, finalDrive: 4.36, topSpeed: 180,
    seats: [
      { x: -0.37, y: 0.53, z: 0.12, door: 'L' }, { x: 0.37, y: 0.53, z: 0.12, door: 'R' },
      { x: -0.38, y: 0.56, z: 0.92, door: 'L' }, { x: 0, y: 0.58, z: 0.92, door: 'R' }, { x: 0.38, y: 0.56, z: 0.92, door: 'R' },
    ],
    spawnWeight: 10, value: 9500,
    colors: [WHITE, WHITE, WHITE, SILVER, SILVER, SILVER, GREY, GREY, BLACK, BLACK, 0x8E2F2A, 0x1F4C86, 0x7F9A8C, 0xB5552B],
  },
  sedan_a: {
    class: 'sedan', service: null, base: null, wheels: 4,
    dims: {
      length: 4.68, width: 1.81, height: 1.45, wheelbase: 2.8, trackF: 1.56, trackR: 1.56,
      wheelRadius: 0.345, wheelWidth: 0.215, groundClearance: 0.14, overhangF: 0.84, comHeight: 0.54, comZ: -0.22,
    },
    mass: 1480,
    power: 125, torque: 340, redline: 4800,
    drive: 'fwd',
    gears: [3.7, 2.1, 1.4, 1.05, 0.86, 0.74], reverse: 3.5, finalDrive: 3.45, topSpeed: 215,
    seats: [
      { x: -0.38, y: 0.5, z: 0.1, door: 'L' }, { x: 0.38, y: 0.5, z: 0.1, door: 'R' },
      { x: -0.4, y: 0.53, z: 0.94, door: 'L' }, { x: 0, y: 0.55, z: 0.94, door: 'R' }, { x: 0.4, y: 0.53, z: 0.94, door: 'R' },
    ],
    spawnWeight: 5, value: 17500,
    colors: [BLACK, BLACK, BLACK, GREY, GREY, GREY, SILVER, SILVER, WHITE, WHITE, 0x1E3252, 0x5A2430, 0x2C4238],
  },
  estate_a: {
    class: 'estate', service: null, base: null, wheels: 4,
    dims: {
      length: 4.72, width: 1.81, height: 1.48, wheelbase: 2.8, trackF: 1.56, trackR: 1.56,
      wheelRadius: 0.345, wheelWidth: 0.215, groundClearance: 0.14, overhangF: 0.84, comHeight: 0.56, comZ: -0.16,
    },
    mass: 1560,
    power: 125, torque: 340, redline: 4800,
    drive: 'fwd',
    gears: [3.7, 2.1, 1.4, 1.05, 0.86, 0.75], reverse: 3.5, finalDrive: 3.5, topSpeed: 210,
    seats: [
      { x: -0.38, y: 0.5, z: 0.1, door: 'L' }, { x: 0.38, y: 0.5, z: 0.1, door: 'R' },
      { x: -0.4, y: 0.53, z: 0.94, door: 'L' }, { x: 0, y: 0.55, z: 0.94, door: 'R' }, { x: 0.4, y: 0.53, z: 0.94, door: 'R' },
    ],
    spawnWeight: 4, value: 18500,
    colors: [GREY, GREY, GREY, SILVER, SILVER, SILVER, BLACK, BLACK, WHITE, WHITE, 0x2B4A63, 0x4F6048, 0x6E3B2A],
  },
  suv_a: {
    class: 'suv', service: null, base: null, wheels: 4,
    dims: {
      length: 4.52, width: 1.87, height: 1.69, wheelbase: 2.71, trackF: 1.6, trackR: 1.6,
      wheelRadius: 0.385, wheelWidth: 0.235, groundClearance: 0.2, overhangF: 0.88, comHeight: 0.67, comZ: -0.2,
    },
    mass: 1690,
    power: 125, torque: 350, redline: 4800,
    drive: 'awd',
    gears: [3.9, 2.25, 1.5, 1.12, 0.92, 0.79], reverse: 3.6, finalDrive: 3.96, topSpeed: 195,
    seats: [
      { x: -0.39, y: 0.72, z: 0.06, door: 'L' }, { x: 0.39, y: 0.72, z: 0.06, door: 'R' },
      { x: -0.4, y: 0.75, z: 0.88, door: 'L' }, { x: 0, y: 0.77, z: 0.88, door: 'R' }, { x: 0.4, y: 0.75, z: 0.88, door: 'R' },
    ],
    spawnWeight: 5, value: 24500,
    colors: [WHITE, WHITE, WHITE, GREY, GREY, GREY, BLACK, BLACK, SILVER, SILVER, 0x7A5233, 0x34566A, 0x2F4B3A, 0xA8946E],
  },
  coupe_a: {
    class: 'coupe', service: null, base: null, wheels: 4,
    dims: {
      length: 4.42, width: 1.85, height: 1.31, wheelbase: 2.63, trackF: 1.58, trackR: 1.59,
      wheelRadius: 0.35, wheelWidth: 0.25, groundClearance: 0.12, overhangF: 0.84, comHeight: 0.47, comZ: -0.06,
    },
    mass: 1430,
    power: 190, torque: 390, redline: 7000,
    drive: 'rwd',
    gears: [3.6, 2.2, 1.55, 1.2, 0.98, 0.82], reverse: 3.4, finalDrive: 4.07, topSpeed: 250,
    seats: [{ x: -0.38, y: 0.42, z: 0.26, door: 'L' }, { x: 0.38, y: 0.42, z: 0.26, door: 'R' }],
    spawnWeight: 1.2, value: 38000,
    colors: [BLACK, BLACK, GREY, GREY, WHITE, WHITE, SILVER, SILVER, 0xA32622, 0x1F4F8C, 0xC4632B, 0xD9AE22],
  },
  super_a: {
    class: 'super', service: null, base: null, wheels: 4,
    dims: {
      length: 4.52, width: 1.98, height: 1.14, wheelbase: 2.66, trackF: 1.66, trackR: 1.64,
      wheelRadius: 0.355, wheelWidth: 0.3, groundClearance: 0.1, overhangF: 1.06, comHeight: 0.41, comZ: 0.2,
    },
    mass: 1440,
    power: 440, torque: 640, redline: 8500,
    drive: 'awd',
    gears: [3.4, 2.25, 1.66, 1.3, 1.07, 0.92, 0.8], reverse: 3.0, finalDrive: 4.01, topSpeed: 320,
    seats: [{ x: -0.37, y: 0.33, z: -0.14, door: 'L' }, { x: 0.37, y: 0.33, z: -0.14, door: 'R' }],
    spawnWeight: 0.15, value: 185000,
    colors: [GREY, GREY, BLACK, BLACK, WHITE, WHITE, SILVER, SILVER, 0xC24A18, 0x0F6F73, 0x5C1F33, 0xD6C32A],
  },
  classic_a: {
    class: 'classic', service: null, base: null, wheels: 4,
    dims: {
      length: 4.15, width: 1.66, height: 1.27, wheelbase: 2.4, trackF: 1.36, trackR: 1.35,
      wheelRadius: 0.3, wheelWidth: 0.17, groundClearance: 0.14, overhangF: 0.78, comHeight: 0.48, comZ: 0.02,
    },
    mass: 960,
    power: 72, torque: 142, redline: 6000,
    drive: 'rwd',
    gears: [3.6, 2.05, 1.38, 0.95], reverse: 3.6, finalDrive: 3.9, topSpeed: 170,
    seats: [{ x: -0.33, y: 0.44, z: 0.34, door: 'L' }, { x: 0.33, y: 0.44, z: 0.34, door: 'R' }],
    spawnWeight: 0.3, value: 32000,
    colors: [WHITE, 0xEDE6D3, 0x9DA3A6, 0x9DA3A6, BLACK, 0x3B3F42, 0x9C2A22, 0x5D8F8A, 0xD7B45A],
  },
  pickup_a: {
    class: 'pickup', service: null, base: null, wheels: 4,
    dims: {
      length: 5.28, width: 1.87, height: 1.8, wheelbase: 3.18, trackF: 1.58, trackR: 1.58,
      wheelRadius: 0.385, wheelWidth: 0.255, groundClearance: 0.23, overhangF: 0.9, comHeight: 0.72, comZ: -0.26,
    },
    mass: 2050,
    power: 130, torque: 420, redline: 4300,
    drive: 'awd',
    gears: [4.1, 2.3, 1.5, 1.14, 0.94, 0.8], reverse: 3.8, finalDrive: 3.75, topSpeed: 180,
    seats: [
      { x: -0.39, y: 0.8, z: -0.27, door: 'L' }, { x: 0.39, y: 0.8, z: -0.27, door: 'R' },
      { x: -0.4, y: 0.83, z: 0.5, door: 'L' }, { x: 0.4, y: 0.83, z: 0.5, door: 'R' },
    ],
    spawnWeight: 1.2, value: 23000,
    colors: [WHITE, WHITE, WHITE, SILVER, SILVER, GREY, GREY, BLACK, BLACK, 0x7B2B26, 0x3E5240],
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
    colors: [WHITE, WHITE, WHITE, WHITE, WHITE, SILVER, SILVER, GREY, BLACK, 0xC9A35A, 0x35566E],
  },
  minibus_a: {
    class: 'minibus', service: null, base: null, wheels: 4,
    dims: {
      length: 6.3, width: 2.02, height: 2.62, wheelbase: 3.85, trackF: 1.72, trackR: 1.7,
      wheelRadius: 0.35, wheelWidth: 0.225, groundClearance: 0.18, overhangF: 0.98, comHeight: 0.85, comZ: 0.12,
    },
    mass: 2750,
    power: 110, torque: 380, redline: 4300,
    drive: 'rwd',
    gears: [4.4, 2.5, 1.6, 1.18, 0.95, 0.82], reverse: 4.0, finalDrive: 4.1, topSpeed: 150,
    seats: [
      { x: -0.58, y: 0.98, z: -0.95, door: 'L' }, { x: 0.55, y: 0.98, z: -0.92, door: 'R' },
      { x: -0.7, y: 1.0, z: 0.1, door: 'R' }, { x: -0.25, y: 1.0, z: 0.1, door: 'R' }, { x: 0.68, y: 1.0, z: 0.1, door: 'R' },
      { x: -0.7, y: 1.0, z: 0.95, door: 'R' }, { x: -0.25, y: 1.0, z: 0.95, door: 'R' }, { x: 0.68, y: 1.0, z: 0.95, door: 'R' },
      { x: -0.7, y: 1.0, z: 1.8, door: 'R' }, { x: -0.25, y: 1.0, z: 1.8, door: 'R' }, { x: 0.68, y: 1.0, z: 1.8, door: 'R' },
      { x: 0, y: 1.0, z: 2.65, door: 'R' },
    ],
    spawnWeight: 0.8, value: 27000,
    colors: [WHITE, WHITE, WHITE, WHITE, SILVER, SILVER, SILVER, GREY, BLACK, 0x2E5D74],
  },
  tuk_a: {
    class: 'tuktuk', service: null, base: null, wheels: 3,
    dims: {
      length: 2.72, width: 1.32, height: 1.8, wheelbase: 1.96, trackF: 0, trackR: 1.13,
      wheelRadius: 0.215, wheelWidth: 0.115, groundClearance: 0.14, overhangF: 0.36, comHeight: 0.5, comZ: 0.18,
    },
    mass: 480,
    power: 7, torque: 16, redline: 6500,
    drive: 'rwd',
    gears: [4.6, 2.6, 1.5, 0.86], reverse: 4.6, finalDrive: 8.0, topSpeed: 70,
    seats: [
      { x: 0, y: 0.72, z: -0.22, door: 'L' },
      { x: -0.38, y: 0.74, z: 0.72, door: 'L' }, { x: 0, y: 0.74, z: 0.72, door: 'R' }, { x: 0.38, y: 0.74, z: 0.72, door: 'R' },
    ],
    spawnWeight: 1, value: 7800,
    colors: [0xEEEBE2, 0xEEEBE2, 0xEEEBE2, 0x26292C, 0x26292C, 0xA9AEB1, 0xA9AEB1, 0x666B6F, 0x2E7F86, 0xC75B34, 0xE2B93B, 0x3E6FA3],
  },
  bus_a: {
    class: 'bus', service: null, base: null, wheels: 4,
    dims: {
      length: 10.9, width: 2.55, height: 3.02, wheelbase: 5.5, trackF: 2.12, trackR: 2.04,
      wheelRadius: 0.48, wheelWidth: 0.29, groundClearance: 0.22, overhangF: 2.6, comHeight: 0.98, comZ: 0.62,
    },
    mass: 10800,
    power: 135, torque: 800, redline: 2600,
    drive: 'rwd',
    gears: [4.4, 2.55, 1.6, 1.1, 0.76], reverse: 4.6, finalDrive: 5.2, topSpeed: 110,
    seats: [
      { x: -0.78, y: 1.2, z: -4.3, door: 'R' },
      { x: -0.95, y: 0.98, z: -1.2, door: 'R' }, { x: -0.5, y: 0.98, z: -1.2, door: 'R' }, { x: 0.92, y: 0.98, z: -1.2, door: 'R' },
      { x: -0.95, y: 0.98, z: -0.3, door: 'R' }, { x: 0.92, y: 0.98, z: -0.3, door: 'R' },
      { x: -0.95, y: 0.98, z: 0.6, door: 'R' }, { x: -0.5, y: 0.98, z: 0.6, door: 'R' },
      { x: -0.95, y: 1.18, z: 2.3, door: 'R' }, { x: 0.5, y: 1.18, z: 2.3, door: 'R' }, { x: 0.92, y: 1.18, z: 2.3, door: 'R' },
      { x: -0.5, y: 1.18, z: 3.3, door: 'R' }, { x: 0.92, y: 1.18, z: 3.3, door: 'R' },
    ],
    spawnWeight: 0.6, value: 68000,
    colors: [WHITE, WHITE, WHITE, SILVER, SILVER, GREY, 0x2C7A86, 0xC8643A],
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
    colors: [0xEDE8DA, 0xEDE8DA, 0xEDE8DA, BLACK, BLACK, BLACK, SILVER, GREY, 0x2F7F86, 0xB4472F, 0xD9A441],
  },
  moto_a: {
    class: 'moto', service: null, base: null, wheels: 2,
    dims: {
      length: 2.1, width: 0.8, height: 1.16, wheelbase: 1.43, trackF: 0, trackR: 0,
      wheelRadius: 0.315, wheelWidth: 0.16, groundClearance: 0.15, overhangF: 0.32, comHeight: 0.52, comZ: 0.0,
    },
    mass: 195,
    power: 84, torque: 88, redline: 10500,
    drive: 'rwd',
    gears: [2.9, 2.06, 1.62, 1.35, 1.17, 1.05], reverse: 0, finalDrive: 4.7, topSpeed: 225,
    seats: [{ x: 0, y: 0.84, z: 0.17, door: 'L' }, { x: 0, y: 0.92, z: 0.5, door: 'L' }],
    spawnWeight: 1.5, value: 9800,
    colors: [BLACK, BLACK, BLACK, GREY, GREY, WHITE, WHITE, SILVER, SILVER, 0xA62A24, 0x2456A0, 0x3F6B4A],
  },
};

/** A service variant: a complete entry that starts from its base. */
function variant(base, service, { dims, ...changes }) {
  const from = BASE_VEHICLES[base];
  return { ...from, ...changes, service, base, dims: { ...from.dims, ...dims } };
}

export const VEHICLES = {
  ...BASE_VEHICLES,
  taxi_a: variant('sedan_a', 'taxi', { mass: 1500, spawnWeight: 0.9, value: 14000, colors: [0xE4A92A] }),
  police_a: variant('hatch_a', 'police', {
    mass: 1240, power: 92, torque: 210, finalDrive: 3.95, topSpeed: 194, spawnWeight: 0.15, value: 11000, colors: [0xF0F1F0],
  }),
  police_b: variant('suv_a', 'police', {
    mass: 1790, power: 145, torque: 390, finalDrive: 3.5, topSpeed: 205, spawnWeight: 0.08, value: 26000, colors: [0xF0F1F0],
  }),
  ambulance_a: variant('van_a', 'ambulance', { mass: 2480, power: 110, torque: 370, topSpeed: 160, spawnWeight: 0.08, value: 34000, colors: [0xF2F2EC] }),
};
