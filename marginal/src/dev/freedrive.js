/**
 * freedrive — the drive loop of the wave-2 build: one vehicle of the catalogue with somebody at the wheel, driven from
 * the `vehicle` input context, with core's chase camera and a small readout, and a few parked cars and people round the
 * place it starts at. Leaves the manifest when `player` lands. API and numbers: docs/systems/freedrive.md.
 *
 * Exports for tests and later drivers: `driveInput`, `roadSpot`, `freeSpot`, `standHeight`, `framing`.
 * Consumes `game:ready` (spawns the vehicle), `game:teleport` (moves it), `i18n:change`. Emits nothing.
 * Owns the input base context. Tier knobs: `SCENE`.
 */
import { Quaternion, Vector3 } from 'three';
import { VEHICLES } from '../content/vehicles.js';
import { VEHICLE_NAMES } from '../content/names.js';
import { StreetSketch } from './streetsketch.js';

const KMH = 3.6;
const FIRST = 'hatch_a';
const TYPES = Object.keys(VEHICLES);

/** What stands round the starting place: parked vehicles and people, at most, per tier. */
const SCENE = {
  low: { cars: 6, people: 5 }, medium: { cars: 12, people: 8 }, high: { cars: 14, people: 10 }, ultra: { cars: 18, people: 12 },
};
const CARS_WITHIN = 140;               // m
const PEOPLE_FROM = 6; const PEOPLE_TO = 24;   // m
const MOVE_SCENE = 150;                // m; a teleport further than this takes parked cars and people along

const STRINGS = {
  en: {
    speed: '{speed} km/h', gear: '{speed} km/h · {gear}', keys: '{reset}: back to the road · {next}: next vehicle ({name})',
    title: 'Free drive', vehicle: 'Vehicle', next: 'Next vehicle', time: 'Time of day', weather: 'Weather', reset: 'Back to the road',
    clear: 'Clear', cloudy: 'Cloudy', overcast: 'Overcast', fog: 'Fog', rain: 'Rain',
    camera: 'Camera', near: 'Near', normal: 'Normal', far: 'Far',
  },
  pt: {
    speed: '{speed} km/h', gear: '{speed} km/h · {gear}', keys: '{reset}: voltar à estrada · {next}: outro veículo ({name})',
    title: 'Passeio livre', vehicle: 'Veículo', next: 'Outro veículo', time: 'Hora do dia', weather: 'Tempo', reset: 'Voltar à estrada',
    clear: 'Limpo', cloudy: 'Nuvens', overcast: 'Encoberto', fog: 'Nevoeiro', rain: 'Chuva',
    camera: 'Câmara', near: 'Perto', normal: 'Normal', far: 'Longe',
  },
};
const CAMERAS = [{ far: 1, pitch: -0.2 }, { far: 1.5, pitch: -0.3 }, { far: 0.7, pitch: -0.12 }];
const EDGE_MARGIN = 3;                 // m inside the world border where the car is brought back
const FAR_RESET = 80;                  // m; a road further off needs a teleport, which loads the place
const SAME_LEVEL = 30;                 // m; within this the height of the car chooses between deck and street
const ABOVE_SEA = 30;                  // m; pier decks are looked for from here
const WEATHER_HOLD = 12;               // game hours that the weather of the menu lasts
const WHEEL_TURN = 4;                  // steering wheel ÷ front wheels, for the hands

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * The one mapping from driving actions to vehicle input (DESIGN 4.5, 6.1): the brake becomes
 * reverse once the car stands, and throttle brakes a car that rolls backwards. Tells the input the speed, for the touch buttons.
 * @param {{ axis(name: string): number, down(name: string): boolean }} input `ctx.input`
 * @param {number} speed m/s, signed
 * @param {object} [out] result to reuse
 * @returns {{ throttle: number, brake: number, steer: number, handbrake: number }} as `vehicle.setInput`
 */
export function driveInput(input, speed, out = {}) {
  input.setVehicleSpeed?.(speed);
  const gas = input.axis('throttle');
  const brake = input.axis('brake');
  out.throttle = gas;
  out.brake = brake;
  if (gas > 0 && speed < -1) {
    out.throttle = 0;
    out.brake = Math.max(gas, brake);
  } else if (brake > 0 && gas === 0 && speed < 0.5) {
    out.throttle = -brake;
    out.brake = 0;
  }
  out.steer = input.axis('steer');
  out.handbrake = input.down('handbrake') ? 1 : 0;
  return out;
}

/**
 * The road to go back to: a public one, at the height `y` when there is one close by. Private
 * plots, garages, driveways, parking aisles, alleys and one-way roads out of the world have no way back: only when
 * nothing else exists.
 */
function wayBack(world, x, z, y) {
  const { roads, ids } = world;
  const out = (1 << ids.roadClass.driveway) | (1 << ids.roadClass.parkingAisle) | (1 << ids.roadClass.alley);
  const open = { excludeFlags: roads.flagMask('private', 'garage'), classMask: ~out, connected: true };
  return (y !== undefined && roads.nearestEdge(x, z, { ...open, y, maxDist: SAME_LEVEL }))
    || roads.nearestEdge(x, z, open)
    || (y !== undefined && roads.nearestEdge(x, z, { y, maxDist: SAME_LEVEL }))
    || roads.nearestEdge(x, z);
}

/**
 * A place in the right-hand lane of the nearest public road.
 * @param {object} world ctx.world
 * @param {number} x @param {number} z metres
 * @param {number} heading wanted direction; the lane that comes closest is taken
 * @param {number} [y] height of the car, to choose between a deck and the street below it
 * @returns {{ x: number, y: number, z: number, heading: number } | null} null in a world without roads
 */
export function roadSpot(world, x, z, heading, y) {
  const { roads } = world;
  const hit = wayBack(world, x, z, y);
  if (!hit) return null;
  const { edge } = hit;
  const length = roads.edges.length[edge];
  const s = clamp(hit.s, Math.min(6, length / 2), Math.max(length - 6, length / 2));
  const along = roads.pointAlong(edge, s)[2];
  let dir = Math.cos(along - heading) >= 0 ? 0 : 1;
  if (!roads.isPermitted(2 * edge + dir)) dir = 1 - dir;
  const de = 2 * edge + dir;
  const [px, pz, h] = roads.lanePoint(de, 0, s);
  return { x: px, y: roads.heightAlong(edge, s, roads.laneOffset(de, 0)), z: pz, heading: h };
}

/**
 * Height of what is solid at a point, for putting something down there.
 * @param {object} physics the physics system @param {object} world ctx.world
 * @param {number} x @param {number} z metres; the colliders there have to exist
 * @param {number} [y] height of the wanted deck; without it the street below a bridge, and over
 *   the sea a pier deck when there is one
 * @returns {number} metres
 */
export function standHeight(physics, world, x, z, y) {
  const floor = world.heightAt(x, z);
  if (y > floor) return physics.groundAt(x, z, y + 2.5);
  return physics.groundAt(x, z, floor < 0 ? ABOVE_SEA : floor + 2.5);
}

/**
 * Chase camera for a vehicle of this size: metres and radians, for `ctx.debug.cam.follow`.
 * @param {{ length: number, height: number }} dims @param {number} [view] 0 normal, 1 far, 2 close
 */
export function framing(dims, view = 0) {
  const c = CAMERAS[view];
  return { distance: (2.6 + 1.2 * dims.length) * c.far, height: 0.35 + 0.72 * dims.height, pitch: c.pitch };
}

/**
 * `roadSpot` moved along the street to where no vehicle stands or comes by, within some 60 m; the spot itself when all is taken.
 * @param {(x: number, z: number) => boolean} free
 */
export function freeSpot(world, x, z, heading, y, free) {
  const first = roadSpot(world, x, z, heading, y);
  if (!first || free(first.x, first.z)) return first;
  for (let d = 10; d <= 60; d += 10) {
    for (const side of [-d, d]) {
      const spot = roadSpot(world, first.x + Math.sin(first.heading) * side, first.z - Math.cos(first.heading) * side, first.heading, first.y);
      if (spot && Math.cos(spot.heading - first.heading) > 0.5 && free(spot.x, spot.z)) return spot;
    }
  }
  return first;
}

const at = new Vector3();              // of the car, read once per use
const forward = new Vector3();
const up = new Vector3();
const rotation = new Quaternion();

export default function create(ctx) {
  const input = {};
  const parked = [];
  const people = [];
  const centre = { x: Infinity, z: Infinity };           // of the parked cars and people
  let shown = '';                      // speed and gear on the readout
  let physics = null;
  let car = null;
  let driver = null;                   // Character, or null
  let saved = null;                    // vehicle of the save
  let next = null;                     // { type, pose, … }: comes when the old vehicle has gone
  let speedLine; let placeLine; let hintLine;
  let view = 0;                        // chase distance, index into CAMERAS
  let lamps;                           // undefined: by themselves
  let overturned = 0;                  // s
  let sincePlace = Infinity;           // s since street and zone were looked up
  let returning = false;
  let cockpitOf = null;
  let page = null;                     // of the pause menu
  let streets = null;                  // StreetSketch, until the system of that name exists

  const headingOf = () => {
    forward.set(0, 0, -1).applyQuaternion(car.body.rotation(rotation));
    return Math.atan2(forward.x, -forward.z);
  };
  const upright = () => up.set(0, 1, 0).applyQuaternion(car.body.rotation(rotation)).y;
  const where = () => {
    if (next) return { ...next.pose };
    if (!car) return { ...ctx.game.start };
    car.body.translation(at);
    return { x: at.x, y: at.y, z: at.z, heading: headingOf() };
  };
  /** For the camera: speed and the turn that the front wheels ask for. */
  const moving = { speed: 0, turn: 0 };
  const motion = () => {
    moving.speed = car ? car.state.speed : 0;
    moving.turn = car ? (moving.speed * Math.tan(car.state.steerAngle)) / car.spec.dims.wheelbase : 0;
    return moving;
  };
  const chase = () => ctx.debug.cam.follow(car.object3D, { ...framing(car.spec.dims, view), motion });
  const following = () => !!car && ctx.debug.cam.following === car.object3D;
  const standOn = (x, z, y) => standHeight(physics, ctx.world, x, z, y) + 0.02;

  /** Put the car somewhere, standing still; `y` picks a deck instead of the street below. */
  function place(x, z, heading, y) {
    car.repair();
    car.setPose(x, standOn(x, z, y), z, heading);
    overturned = 0;
    sincePlace = Infinity;
    // While __game.view() flies elsewhere the camera is not ours to take.
    if (following()) chase();
  }

  /** Room for the car at a point of the road, with the traffic that is about to be there? */
  function clear(x, z) {
    const { traffic, vehicles } = ctx.systems;
    const r = car.spec.dims.length / 2 + 5;
    if (vehicles.nearest(x, z, r, (v) => v !== car)) return false;
    return !traffic || !traffic.carsNear(x, z, r + 14).some((c) => {
      const ahead = (x - c.x) * Math.sin(c.heading) - (z - c.z) * Math.cos(c.heading);
      return Math.hypot(x - c.x, z - c.z) < r + c.length / 2 + Math.max(0, ahead > 0 ? c.speed : 0);
    });
  }

  /** Back to the nearest road, upright, standing and repaired. */
  function reset({ heading, sunk = false } = {}) {
    if (!car || next || returning) return;
    const p = car.body.translation(at);
    const spot = freeSpot(ctx.world, p.x, p.z, heading ?? headingOf(), sunk ? undefined : p.y, clear) || { ...ctx.game.start };
    if (Math.hypot(spot.x - p.x, spot.z - p.z) <= FAR_RESET) {
      place(spot.x, spot.z, spot.heading, spot.y);
      return;
    }
    returning = true;
    ctx.game.teleport(spot.x, spot.z, spot.heading, spot.y)
      .catch((error) => ctx.debug.error('freedrive', error, 'reset'))
      .finally(() => { returning = false; });
  }

  /** Bring the car back when it is lost: in the sea, over the border or on its roof. */
  function rescue(h) {
    const p = car.body.translation(at);
    const { xMin, xMax, zMin, zMax } = ctx.world.bounds;
    const out = p.x < xMin + EDGE_MARGIN || p.x > xMax - EDGE_MARGIN || p.z < zMin + EDGE_MARGIN || p.z > zMax - EDGE_MARGIN;
    if (out) {
      reset({ heading: Math.atan2((xMin + xMax) / 2 - p.x, p.z - (zMin + zMax) / 2), sunk: true });
    } else if (car.state.inWater && p.y < -0.5) {
      reset({ sunk: true });
    } else {
      // Two-wheelers pick themselves up.
      overturned = car.spec.wheels > 2 && upright() < 0.3 && Math.abs(car.state.speed) < 3 ? overturned + h : 0;
      if (overturned > 1.5) reset();
    }
  }

  /** Puts a vehicle with a driver at a pose, and the camera behind it. */
  function spawn({ type, color, seed, pose }) {
    const { x, z, heading, y } = pose;
    car = ctx.systems.vehicles.spawn(type, { x, y: standOn(x, z, y), z, heading, color, seed: seed ?? 3 });
    car.followed = true;
    physics.sync();
    seat();
    lamps = undefined;
    shown = '';
    sincePlace = Infinity;
    if (ctx.game.cameraOwner === 'debugcam') chase();
  }

  /** Somebody at the wheel. Nobody on Low in a closed car: its windows are not see-through there. */
  function seat() {
    const { characters } = ctx.systems;
    const open = car.spec.wheels < 4 || car.spec.class === 'classic';
    if (!characters || !car.object3D || !cockpitOf || (ctx.config.quality === 'low' && !open)) {
      car.driver = 'dummy';
      return;
    }
    const { hip, floor, wheel } = cockpitOf(car.type);
    const preset = car.spec.wheels === 2 ? 'biker' : { police: 'police', ambulance: 'paramedic' }[car.spec.service] || 'casual';
    if (driver && driver.preset !== preset) {
      driver.dispose();
      driver = null;
    }
    driver ||= characters.create({ seed: 5, preset });
    car.object3D.add(driver.object3D);
    driver.object3D.position.set(hip.x, hip.y, hip.z);
    driver.object3D.rotation.set(0, 0, 0);
    driver.play('drive', {
      fade: 0, floor: hip.y - floor,
      wheel: { x: wheel.x - hip.x, y: wheel.y - hip.y, z: wheel.z - hip.z, radius: wheel.radius, tilt: wheel.tilt },
    });
    car.driver = driver;
  }

  function unseat() {
    if (!driver) return;
    ctx.systems.characters?.root.add(driver.object3D);
    driver.object3D.position.set(0, -500, 0);
  }

  /** The next vehicle of the catalogue, or a given one, at the place and heading of this one. */
  function change(type = TYPES[(TYPES.indexOf(car.type) + 1) % TYPES.length]) {
    if (!car || next) return;
    if (!TYPES.includes(type)) throw new RangeError('freedrive: no vehicle ' + type);
    next = { type, pose: where() };
    unseat();
    car.despawn();                                       // at the end of a tick: the new one must not stand in it
  }

  // --- parked cars and people ------------------------------------------------------------

  function clearScene() {
    for (const v of parked.splice(0)) if (v.alive && v !== car) v.despawn();
    for (const c of people.splice(0)) c.dispose();
    centre.x = centre.z = Infinity;
  }

  /** Cars in the marked bays and kerb slots nearby, people on the pavements. The same place gives the same scene. */
  function dressScene(x, z) {
    clearScene();
    centre.x = x;
    centre.z = z;
    const want = SCENE[ctx.config.quality] || SCENE.high;
    const { world, rng } = ctx;
    const { characters, vehicles } = ctx.systems;
    const kinds = world.classes.parkingKind;
    const slots = [];
    for (const tile of ctx.stream.active.values()) {
      const p = tile.data.parking;
      for (let i = 0; i < p.count; i++) {
        const sx = p.xz[2 * i]; const sz = p.xz[2 * i + 1];
        const d = Math.hypot(sx - x, sz - z);
        if (d > CARS_WITHIN || d < 7 || !vehicles.solidAt(sx, sz)) continue;
        // Some bays stay free, and the near ones come first, not all of them in a row.
        const u = rng.value('freedrive.slot', Math.round(sx * 10), Math.round(sz * 10));
        if (u < 0.55) slots.push({ x: sx, z: sz, y: p.y[i], heading: p.heading[i], kind: kinds[p.kind[i]], u: u / 0.55, d: d * (0.6 + 0.8 * u) });
      }
    }
    if (ctx.systems.traffic) slots.length = 0;            // it parks its own
    slots.sort((a, b) => a.d - b.d || a.x - b.x);
    for (const s of slots) {
      if (parked.length >= want.cars) break;
      const fits = TYPES.filter((id) => VEHICLES[id].spawnWeight > 0 && VEHICLES[id].dims.length < s.kind.length - 0.2 && VEHICLES[id].dims.width < s.kind.width - 0.1);
      if (!fits.length || vehicles.nearest(s.x, s.z, 3.2)) continue;
      const total = fits.reduce((n, id) => n + VEHICLES[id].spawnWeight, 0);
      let left = s.u * total;
      const type = fits.find((id) => (left -= VEHICLES[id].spawnWeight) <= 0) || fits[0];
      const seed = rng.hash('freedrive.car', Math.round(s.x * 10), Math.round(s.z * 10));
      parked.push(vehicles.spawn(type, { x: s.x, y: physics.groundAt(s.x, s.z, s.y + 1.5), z: s.z, heading: s.heading + (s.u - 0.5) * 0.05, parked: true, seed }));
    }
    if (characters) for (let i = 0; i < 90 && people.length < want.people; i++) tryPerson(x, z, i);
  }

  function tryPerson(x, z, i) {
    const { world, rng } = ctx;
    const { surface } = world.ids;
    const a = rng.value('freedrive.person.a', i) * 2 * Math.PI;
    const r = PEOPLE_FROM + (PEOPLE_TO - PEOPLE_FROM) * Math.sqrt(rng.value('freedrive.person.r', i));
    const px = x + Math.sin(a) * r; const pz = z - Math.cos(a) * r;
    const id = world.surfaceAt(px, pz);
    if (id !== surface.pavement && id !== surface.plaza && id !== surface.sand && id !== surface.lawn) return;
    const y = physics.groundAt(px, pz);
    if (y < 0.4 || Math.abs(y - world.heightAt(px, pz)) > 0.4) return;
    if (people.some((c) => Math.hypot(c.object3D.position.x - px, c.object3D.position.z - pz) < 1.1)) return;
    // Room for a body: nothing solid within 0.35 m, up to the head.
    const { GROUPS, RAPIER } = physics;
    if (physics.shapeCast(new RAPIER.Ball(0.35), { x: px, y: y + 2.4, z: pz }, null, { x: 0, y: -1, z: 0 }, 1.9, GROUPS.STATIC | GROUPS.VEHICLE)) return;
    const u = rng.value('freedrive.person.who', i);
    const { characters } = ctx.systems;
    const who = characters.create({ seed: 100 + i, preset: characters.pickPreset(id === surface.sand ? 'beach' : 'street', u) });
    who.object3D.position.set(px, y, pz);
    who.object3D.rotation.y = -(rng.value('freedrive.person.h', i) * 2 * Math.PI);
    if (u > 0.75) who.play(u > 0.88 ? 'phone' : 'talk');
    people.push(who);
  }

  function start() {
    const { world, game } = ctx;
    const { x, z, heading, y } = game.start;
    let pose = game.start;
    // The first start is a place to stand on, in front of the station: the vehicle waits in the street beside it.
    const forecourt = world.anchor('spawn.default');
    if (!saved && forecourt && Math.hypot(forecourt.x - x, forecourt.z - z) < 0.5) {
      const spot = roadSpot(world, x, z, heading, y);
      if (spot && Math.hypot(spot.x - x, spot.z - z) < 40 && ctx.systems.vehicles.solidAt(spot.x, spot.z)) pose = spot;
    }
    spawn({ ...(saved ?? { type: FIRST }), pose });
    dressScene(pose.x, pose.z);
  }

  /** What the menu can do here (docs/PHONE.md §3): everything that has no button on the screen, and quality and language. */
  function menuRows() {
    const { environment } = ctx.systems;
    const { quality, language, saver } = ctx.game.shell.rows();
    const kinds = environment ? environment.kinds : [];
    return [
      {
        type: 'list', key: 'freedrive.vehicle', close: true,
        options: () => TYPES.map((value) => ({ value, text: VEHICLE_NAMES[value] })),
        get: () => (next ? next.type : car && car.type),
        set: (type) => { if (car && !next && type !== car.type) change(type); },
      },
      { type: 'action', key: 'freedrive.reset', close: true, run: () => reset() },
      ...(environment ? [
        {
          type: 'range', key: 'freedrive.time', min: 0, max: 23.75, step: 0.25, big: 0.5, get: () => ctx.time.clock % 24,
          set: (h) => environment.setTime(h),
          format: (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`,
        },
        {
          type: 'choice', key: 'freedrive.weather', options: () => kinds.map((value) => ({ value, key: 'freedrive.' + value })),
          get: () => ctx.env.weather.kind, set: (kind) => environment.setWeather(kind, { instant: true, hold: WEATHER_HOLD }),
        },
      ] : []),
      {
        type: 'choice', key: 'freedrive.camera',
        options: () => [{ value: 2, key: 'freedrive.near' }, { value: 0, key: 'freedrive.normal' }, { value: 1, key: 'freedrive.far' }],
        get: () => view, set: (v) => { view = v; if (following()) chase(); },
      },
      quality, language, saver,
    ];
  }

  function showPlace() {
    const { x, z } = car.body.translation(at);
    placeLine.set([ctx.world.streetAt(x, z), ctx.world.zoneAt(x, z)].filter(Boolean).join(' · '));
    // On touch the buttons speak for themselves.
    if (ctx.input.device === 'touch') hintLine.set(VEHICLE_NAMES[car.type]);
    else hintLine.set(ctx.t('freedrive.keys', {
      reset: ctx.input.glyph('interact'), next: ctx.input.glyph('enterExit'), name: VEHICLE_NAMES[car.type],
    }));
  }

  return {
    id: 'freedrive',
    /** The vehicle that is driven (docs/systems/vehicles.md), null before `game:ready` and for a frame during a change. */
    get car() { return next ? null : car; },
    /** Its Object3D, for cameras. */
    get object3D() { return car && !next ? car.object3D : null; },
    /** Back to the nearest road: `reset({ heading?, sunk? })`; `sunk` ignores the car's height. */
    reset,
    /** Another vehicle in place of this one: `change(typeId?)`, default the next of the catalogue. It is there two frames later. */
    change,

    /** Takes the input base context, the subject and the readout lines; the car comes with `game:ready`. */
    async init() {
      physics = ctx.systems.physics;
      if (!physics) throw new Error('freedrive needs the physics system');
      ctx.i18n.register('freedrive', STRINGS);
      ctx.input.setBase('vehicle');
      ctx.input.setPrompt('interact', true, { icon: 'road', label: 'freedrive.reset' });     // gives touch players the button
      ctx.input.setPrompt('enterExit', true, { icon: 'car', label: 'freedrive.next' });
      ctx.input.offer('map', false);                 // nothing answers it yet
      page = ctx.game.shell.page('freedrive', { title: 'freedrive.title', rows: menuRows });
      ctx.game.setSubject(where);
      speedLine = ctx.game.shell.line('freedrive');
      placeLine = ctx.game.shell.line('freedrive.place');
      hintLine = ctx.game.shell.line('freedrive.hint');
      streets = new StreetSketch(ctx);
      ctx.events.on('game:ready', start);
      ctx.events.on('game:teleport', ({ x, y, z, heading }) => {
        if (next) next.pose = { x, y, z, heading };
        else if (car) place(x, z, heading, y);
        if (car && Math.hypot(x - centre.x, z - centre.z) > MOVE_SCENE) dressScene(x, z);
      });
      ctx.events.on('i18n:change', () => { sincePlace = Infinity; shown = ''; });
      ctx.events.on('input:device', () => { sincePlace = Infinity; });
      ctx.debug.register('freedrive.reset', () => reset());
      ctx.debug.register('freedrive.vehicle', (type) => change(type));
      ctx.debug.register('freedrive.follow', () => { ctx.game.setCameraOwner('debugcam'); chase(); });
      ctx.debug.register('freedrive.state', () => (car && !next ? { ...where(), id: car.id, type: car.type, ...car.state, slip: [...car.state.slip], upright: upright() } : null));
      ctx.debug.register('freedrive.scene', () => ({ parked: parked.filter((v) => v.alive).length, people: people.length }));
      ({ cockpitOf } = await import('../vehicles/visual/index.js'));
    },

    /** Rescue and input; `vehicles` moves the car. */
    fixedUpdate(h) {
      if (!car || next) return;
      rescue(h);
      if (car.owner === 'traffic.driver') return;         // a driver under orders has the wheel
      driveInput(ctx.input, car.state.speed, input);
      input.horn = ctx.input.down('horn');
      input.lights = lamps;
      car.setInput(input);
    },

    /** Keys, the hands of the driver, and the new vehicle once the old one has gone. */
    update() {
      if (next && !car.alive) {
        const n = next;
        next = null;
        spawn(n);
      }
      if (!car || next) return;
      if (driver) driver.setSteer(car.state.steerAngle * (car.spec.wheels === 4 ? WHEEL_TURN : 1));
      if (ctx.input.pressed('headlights')) lamps = !(lamps ?? ctx.env.night > 0.5);
      if (ctx.input.pressed('cameraNext') && following()) {
        view = (view + 1) % CAMERAS.length;
        chase();
      }
      if (ctx.input.pressed('interact')) reset();
      if (ctx.input.pressed('enterExit')) change();
    },

    /** The readout; text is made only when it changes. */
    frame(rdt) {
      if (!car || next) return;
      const { gear } = car.state;
      const speed = Math.round(Math.abs(car.state.speed) * KMH);
      const key = speed * 100 + gear;
      if (key !== shown) {
        shown = key;
        speedLine.set(ctx.t('freedrive.gear', { speed, gear: gear < 0 ? 'R' : gear === 0 ? 'N' : gear }));
      }
      sincePlace += rdt;
      if (sincePlace < 0.25) return;
      sincePlace = 0;
      showPlace();
    },

    preRender() {
      streets.flush();
    },

    /** The vehicle and the chase distance; its place is core's part of the save, clock and weather those of `environment`. */
    serialize() {
      if (!car) return { v: 1, type: saved ? saved.type : FIRST, color: saved ? saved.color : null, view };
      return { v: 1, type: next ? next.type : car.type, color: next ? null : car.color ?? null, view };
    },
    deserialize(data) {
      if (data.v !== 1) throw new Error('freedrive: unknown save version ' + data.v);
      if (TYPES.includes(data.type)) saved = { type: data.type, color: Number.isInteger(data.color) ? data.color : undefined };
      view = CAMERAS[data.view] ? data.view : 0;           // parts of before have none
    },

    /** Gives everything taken in `init` back and removes what it made. */
    dispose() {
      ctx.game.setSubject(null);
      if (page) page.remove();
      ctx.input.offer('map', true);
      ctx.input.setVehicleSpeed(0);
      ctx.input.setPrompt('interact', false);
      ctx.input.setPrompt('enterExit', false);
      ctx.input.setBase('foot');
      for (const line of [speedLine, placeLine, hintLine]) if (line) line.remove();
      if (following()) ctx.debug.cam.follow(null);
      if (streets) streets.dispose();
      clearScene();
      if (driver) {
        unseat();
        driver.dispose();
      }
      if (car && car.alive) car.despawn();
      car = driver = next = null;
    },
  };
}
