/**
 * Rig for the vehicle tests: the real vehicles system on the real physics, on the fixture world or
 * on a proving ground (a plane of any slope, surface and steps with the size of the fixture), and
 * catalogue entries for the classes, so that every class is tested whether or not the real
 * catalogue has it yet. Holds no tests itself.
 */
import create, { resolveSpec } from '../../src/vehicles/index.js';
import { VEHICLES } from '../../src/content/vehicles.js';
import { createHeightField } from '../../src/world/data/heightfield.js';
import { emptyTile } from '../../src/world/data/index.js';
import { H, rig } from './physics-rig.mjs';
import { loadFromDisk } from './node-world.mjs';

export { H };
export const EAST = Math.PI / 2;
export const kmh = (v) => v / 3.6;

const dims = (length, width, height, wheelbase, trackF, trackR, wheelRadius, wheelWidth, overhangF, comHeight, comZ) => ({
  length, width, height, wheelbase, trackF, trackR, wheelRadius, wheelWidth, groundClearance: 0.15, overhangF, comHeight, comZ,
});
const entry = (cls, wheels, d, mass, power, torque, redline, drive, gears, reverse, finalDrive, topSpeed) => ({
  class: cls, service: null, base: null, wheels, dims: d, mass, power, torque, redline, drive, gears, reverse, finalDrive, topSpeed,
  seats: [{ x: 0, y: 0.5, z: 0, door: 'L' }], spawnWeight: 1, value: 1, colors: [0x888888],
});
/** Entries of our own, one per class that the seed of the catalogue lacks. */
export const TEST_VEHICLES = {
  t_city: entry('city', 4, dims(3.5, 1.63, 1.5, 2.3, 1.4, 1.39, 0.28, 0.17, 0.66, 0.54, -0.25), 930, 51, 95, 6200, 'fwd', [3.6, 1.95, 1.3, 0.95, 0.76], 3.4, 4.2, 158),
  t_sedan: entry('sedan', 4, dims(4.65, 1.82, 1.45, 2.75, 1.57, 1.56, 0.33, 0.215, 0.88, 0.54, -0.2), 1430, 110, 270, 5600, 'fwd', [3.7, 2.05, 1.35, 1.0, 0.78, 0.65], 3.5, 3.7, 212),
  t_suv: entry('suv', 4, dims(4.6, 1.88, 1.7, 2.7, 1.6, 1.6, 0.36, 0.235, 0.92, 0.68, -0.15), 1720, 125, 340, 5200, 'awd', [3.9, 2.2, 1.45, 1.05, 0.82, 0.68], 3.6, 3.6, 195),
  t_coupe: entry('coupe', 4, dims(4.4, 1.84, 1.32, 2.55, 1.56, 1.58, 0.33, 0.25, 0.85, 0.48, 0.02), 1380, 220, 400, 7000, 'rwd', [3.6, 2.2, 1.55, 1.2, 0.98, 0.8], 3.4, 3.5, 255),
  t_super: entry('super', 4, dims(4.5, 1.98, 1.16, 2.65, 1.68, 1.66, 0.345, 0.3, 1.02, 0.43, 0.2), 1450, 440, 580, 8400, 'awd', [3.3, 2.3, 1.75, 1.4, 1.15, 0.95, 0.78], 3.1, 3.7, 318),
  t_classic: entry('classic', 4, dims(4.1, 1.6, 1.28, 2.4, 1.33, 1.32, 0.31, 0.165, 0.75, 0.5, -0.03), 1020, 82, 165, 6000, 'rwd', [3.6, 2.1, 1.38, 1.0], 3.5, 3.9, 178),
  t_pickup: entry('pickup', 4, dims(5.3, 1.87, 1.8, 3.2, 1.57, 1.57, 0.38, 0.245, 0.92, 0.7, -0.2), 2020, 125, 400, 4600, 'awd', [4.2, 2.3, 1.5, 1.1, 0.85, 0.7], 3.8, 3.6, 176),
  t_minibus: entry('minibus', 4, dims(5.9, 2.0, 2.6, 3.65, 1.7, 1.68, 0.35, 0.225, 1.0, 0.92, -0.1), 2550, 110, 350, 4400, 'rwd', [4.2, 2.3, 1.45, 1.0, 0.8, 0.66], 3.9, 3.9, 148),
  t_tuk: entry('tuktuk', 3, dims(2.7, 1.32, 1.76, 1.92, 0, 1.13, 0.22, 0.12, 0.35, 0.56, 0.16), 420, 9, 20, 7000, 'rwd', [3.8, 2.2, 1.4, 1.0], 4.0, 4.2, 62),
  t_bus: entry('bus', 6, dims(12, 2.55, 3.1, 6.3, 2.1, 1.88, 0.48, 0.3, 2.65, 1.25, 0.8), 12800, 220, 1250, 2500, 'rwd', [3.4, 1.9, 1.35, 1.0, 0.75], 3.2, 4.8, 88),
  t_moto: entry('moto', 2, dims(2.08, 0.78, 1.12, 1.42, 0, 0, 0.31, 0.16, 0.32, 0.55, -0.02), 192, 74, 78, 10500, 'rwd', [2.8, 2.05, 1.6, 1.35, 1.15, 1.0], 0, 5.1, 228),
};
Object.assign(VEHICLES, TEST_VEHICLES);
const classes = new Set(Object.values(VEHICLES).filter((v) => !v.spawnWeight || v.value !== 1).map((v) => v.class));
/** Every id of the real catalogue, plus our own entry for each class it lacks. */
export const IDS = Object.keys(VEHICLES).filter((id) => !(id in TEST_VEHICLES) || !classes.has(VEHICLES[id].class));
export const specOf = (id) => resolveSpec(VEHICLES, id);

/**
 * A world with the frame of the fixture, no objects in it and a height function of our own.
 * @param {(x: number, z: number) => number} height metres
 * @param {string|((x: number, z: number) => string)} surface class name
 */
export async function provingGround(height = () => 0, surface = 'asphalt') {
  const base = await loadFromDisk();
  const { gridW, gridH, gridStep: step, bounds, coverGrid, manifest } = base;
  const { scale } = manifest.grid;
  const offset = -200;
  const heightGrid = new Uint16Array(gridW * gridH);
  for (let j = 0, p = 0; j < gridH; j++) {
    for (let i = 0; i < gridW; i++, p++) heightGrid[p] = Math.round((height(bounds.xMin + i * step, bounds.zMin + j * step) - offset) / scale);
  }
  const world = Object.create(base);
  const id = (name) => base.ids.surface[name];
  const one = typeof surface === 'string' ? id(surface) : 0;
  return Object.assign(world, {
    heightGrid, manifest: { ...manifest, grid: { ...manifest.grid, offset } },
    ...createHeightField({ xMin: bounds.xMin, zMin: bounds.zMin, ...manifest.grid, offset }, heightGrid, coverGrid),
    surfaceAt: typeof surface === 'string' ? () => one : (x, z) => id(surface(x, z)),
    loadTile: async (ix, iz) => emptyTile(ix, iz, world), getTile: () => null, hasTile: () => false,
    surfaceGridJob: function* none() { yield; },
  });
}

/**
 * @param {{ at?: [number, number], given?: object, wetness?: number, lod0?: number }} [o]
 *   `given`: a world, for example from `provingGround`; without it the fixture
 */
export async function vehiclesRig({ at = [0, 0], given, wetness = 0, lod0 = 700 } = {}) {
  const r = await rig({ at, given, lod0, lod1: 900 });
  r.ctx.env = { weather: { wetness }, night: 0 };
  const system = create(r.ctx);
  await system.init();
  r.ctx.systems.vehicles = system;
  await r.go(...at);
  const heard = [];
  for (const type of ['vehicle:impact', 'vehicle:wrecked', 'vehicle:spawn', 'vehicle:despawn']) {
    r.ctx.events.on(type, (e) => heard.push([type, e]));
  }
  const self = {
    ...r, system, heard,
    spawn: (id, o = {}) => system.spawn(id, { x: at[0], z: at[1], heading: EAST, ...o }),
    /** `seconds` of ticks; `input` for `v` (or none); `each(vehicle)` after every tick. */
    run(v, seconds, input, each = () => {}) {
      if (v && input) v.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: 0, ...input });
      const n = Math.round(seconds / H);
      for (let i = 0; i < n; i++) {
        r.tick(1, () => system.fixedUpdate(H), () => system.postPhysics(H));
        if (each(v, i) === false) break;
      }
      return v && v.alive ? v.body.translation() : null;
    },
    /** Move the vehicle back by whole laps of a uniform ground, so that a run never ends. */
    lap(v, dx) {
      const p = v.body.translation();
      if (p.x > 350) v.body.setTranslation({ x: p.x - dx, y: p.y, z: p.z }, true);
      if (Math.abs(p.z) > 350) v.body.setTranslation({ x: p.x, y: p.y, z: 0 }, true);
    },
    headingOf(v) { const f = v.forward; return Math.atan2(f.x, -f.z); },
    upOf(v) { const q = v.body.rotation(); return 1 - 2 * (q.x * q.x + q.z * q.z); },
    end() { system.dispose(); r.tick(1); r.done(); },
  };
  return self;
}
