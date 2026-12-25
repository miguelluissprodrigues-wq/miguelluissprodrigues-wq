/**
 * freedrive — free roam: what the player can have without a story yet. A car that waits for him where he begins, a vehicle of any type
 * brought to the kerb beside him, a jump to a named place, the hour and the weather, a weapon, and a few people round the place while there is no
 * `peds`. One page of the pause menu; walking, driving, cameras and the readout belong to `player`. API and numbers: docs/systems/freedrive.md.
 *
 * Exports for tests: `PLACES`, `kerbSpots`, `kerbSpot`.
 * Consumes `player:spawn` (the waiting car), `game:teleport` (people, a car at the new place), `player:enterVehicle`. Emits nothing.
 * Tier knob: `PEOPLE`.
 */
import { VEHICLES } from '../content/vehicles.js';
import { VEHICLE_NAMES } from '../content/names.js';
import { SLOTS } from '../content/weapons.js';
import { freeSpot, standHeight } from '../player/drive.js';

const FIRST = 'hatch_a'; const FIRST_COLOR = 0xB23A2A;      // a red one, to be found among the others
const TYPES = Object.keys(VEHICLES);

/** People round the starting place, at most, per tier; none as soon as `peds` exists. */
const PEOPLE = { low: 5, medium: 8, high: 10, ultra: 12 };
const PEOPLE_FROM = 6; const PEOPLE_TO = 24;   // m
const MOVE_PEOPLE = 150;               // m; a teleport further than this takes them along
const WEATHER_HOLD = 12;               // game hours that the weather of the menu lasts
const NEAR = 15;                       // m; a car that is his or free within this is near enough
const STREET = 30;                     // m; brought to the kerb rather than beside him within this
const REACH = 45;                      // m along the streets where a kerb is looked for
const KERB_GAP = 0.2;                  // m between car and kerb
const FROM_JUNCTION = 9; const FROM_CROSSING = 7;    // m kept free
const APART = 1.2;                     // m between him and the body of the car, so that he does not stand in it
const LEAVES = { oneWay: 3.1, twoWay: 5.4 };         // m of carriageway that should be left for the others
const KEEP = 90;                       // m: a waiting car is part of the save within this, and is forgotten beyond 3 × this
const NOTICE = 7;                      // s that a line about the car stays
const LEVEL = 3;                       // m: a street whose height differs from his by more is the one above or below
const SUNK = 0.05;                     // m that his feet may be under the ground, see `lift`
const STAND = 0.02;                    // m that his body rides above it (`OFFSET` of the walker)

/**
 * Where the page can take him: anchors of the world; `track`: a vehicle is put at the anchor itself, not on the nearest public road.
 * A world without one of them leaves it out.
 */
export const PLACES = [
  { id: 'spawn.default', name: 'station' }, { id: 'meet.oldtown_square', name: 'oldtown' }, { id: 'meet.fish_quay', name: 'quay' },
  { id: 'meet.view_marina', name: 'marina' }, { id: 'meet.boca', name: 'boca' }, { id: 'meet.view_guia', name: 'guia' },
  { id: 'meet.beach_guincho', name: 'guincho' }, { id: 'meet.malveira_layby', name: 'malveira' }, { id: 'meet.estoril_gardens', name: 'gardens' },
  { id: 'meet.beach_tamariz', name: 'tamariz' }, { id: 'meet.monte_view', name: 'monte' }, { id: 'meet.sao_pedro_station', name: 'saopedro' },
  { id: 'meet.view_parede', name: 'parede' }, { id: 'meet.alcabideche_square', name: 'alcabideche' }, { id: 'activity.circuit_grid', name: 'circuit', track: true },
];

const STRINGS = {
  en: {
    title: 'Free roam', place: 'Go to', vehicle: 'Have a vehicle brought', weapon: 'Have a weapon', time: 'Time of day', weather: 'Weather',
    clear: 'Clear', cloudy: 'Cloudy', overcast: 'Overcast', fog: 'Fog', rain: 'Rain',
    waits: { ahead: 'Yours: {name}, {metres} m ahead of you', right: 'Yours: {name}, {metres} m to your right', left: 'Yours: {name}, {metres} m to your left', behind: 'Yours: {name}, {metres} m behind you' },
    above: '{line}, on the road above', below: '{line}, on the road below',
    noRoom: 'There is no room for it here.',
    at: {
      station: 'Cascais, the station', oldtown: 'Cascais, the old town', quay: 'The fish quay', marina: 'The marina', boca: 'Boca do Inferno', guia: 'Guia, the lighthouse',
      guincho: 'Guincho beach', malveira: 'Malveira da Serra', gardens: 'Estoril, the casino gardens', tamariz: 'Tamariz beach', monte: 'Monte Estoril, the view', saopedro: 'São Pedro, the station',
      parede: 'Parede, the sea front', alcabideche: 'Alcabideche, the square', circuit: 'The race track',
    },
    kind: {
      city: 'small car', hatch: 'hatchback', sedan: 'saloon', estate: 'estate car', suv: 'off-roader', coupe: 'coupé', super: 'sports car', classic: 'open classic', pickup: 'pick-up', van: 'van',
      minibus: 'minibus', bus: 'bus', tuktuk: 'three-wheeler', scooter: 'scooter', moto: 'motorcycle', taxi: 'taxi', police: 'patrol car', ambulance: 'ambulance',
    },
  },
  pt: {
    title: 'Passeio livre', place: 'Ir para', vehicle: 'Mandar vir um veículo', weapon: 'Ter uma arma', time: 'Hora do dia', weather: 'Tempo',
    clear: 'Limpo', cloudy: 'Nuvens', overcast: 'Encoberto', fog: 'Nevoeiro', rain: 'Chuva',
    waits: { ahead: 'É teu: {name}, {metres} m à tua frente', right: 'É teu: {name}, {metres} m à tua direita', left: 'É teu: {name}, {metres} m à tua esquerda', behind: 'É teu: {name}, {metres} m atrás de ti' },
    above: '{line}, na estrada lá em cima', below: '{line}, na estrada lá em baixo',
    noRoom: 'Aqui não há lugar para ele.',
    at: {
      station: 'Cascais, estação', oldtown: 'Cascais, centro histórico', quay: 'Cais dos pescadores', marina: 'Marina', boca: 'Boca do Inferno', guia: 'Guia, farol',
      guincho: 'Praia do Guincho', malveira: 'Malveira da Serra', gardens: 'Estoril, jardins do casino', tamariz: 'Praia do Tamariz', monte: 'Monte Estoril, miradouro', saopedro: 'São Pedro, estação',
      parede: 'Parede, marginal', alcabideche: 'Alcabideche, largo', circuit: 'Autódromo',
    },
    kind: {
      city: 'citadino', hatch: 'utilitário', sedan: 'berlina', estate: 'carrinha', suv: 'jipe', coupe: 'coupé', super: 'desportivo', classic: 'clássico aberto', pickup: 'caixa aberta', van: 'furgão',
      minibus: 'miniautocarro', bus: 'autocarro', tuktuk: 'triciclo', scooter: 'scooter', moto: 'mota', taxi: 'táxi', police: 'carro-patrulha', ambulance: 'ambulância',
    },
  },
};

/** Two vehicles share a name in different clothes: the service comes before the class. */
const kindOf = (type) => { const { service, class: name } = VEHICLES[type]; return STRINGS.en.kind[service] ? service : name; };

/**
 * Places beside the kerb of the public streets round a point, nose with the traffic, best first: near him, on his side, and with room left for the others.
 * Only the map is asked; whether something stands there is for the caller.
 * @param {object} world ctx.world @param {number} x @param {number} z metres
 * @param {{ length: number, width: number }} dims of the vehicle @param {{ y?: number, reach?: number }} [o] `y`: his height, which chooses between a bridge and the street below; without it every level
 * @returns {{ x: number, y: number, z: number, heading: number, score: number }[]}
 */
export function kerbSpots(world, x, z, dims, { y, reach = REACH } = {}) {
  const { roads, ids } = world;
  const { edges, crossings } = roads;
  const c = ids.roadClass;
  const never = new Set([c.motorway, c.motorwayLink, c.driveway, c.parkingAisle, c.alley, c.circuit]);
  const closed = roads.flagMask('private', 'garage', 'roundabout', 'tunnel');
  const out = [];
  const p = [0, 0, 0];
  for (const edge of roads.edgesNear(x, z, reach)) {
    if (never.has(edges.cls[edge]) || edges.flags[edge] & closed || !roads.isConnected(edge)) continue;
    const width = edges.width[edge];
    const length = edges.length[edge];
    const open = [roads.isPermitted(2 * edge), roads.isPermitted(2 * edge + 1)];
    const left = width - dims.width - KERB_GAP - (open[0] && open[1] ? LEAVES.twoWay : LEAVES.oneWay);
    if (width < dims.width + 1) continue;
    const zebras = [];
    for (let i = crossings.edgeStart[edge]; i < crossings.edgeStart[edge + 1]; i++) zebras.push(crossings.s[i]);
    const end = FROM_JUNCTION + dims.length / 2;
    for (let s = end; s <= length - end; s += 2) {
      if (zebras.some((q) => Math.abs(q - s) < FROM_CROSSING + dims.length / 2)) continue;
      for (const side of [1, -1]) {
        // Right of a→b one drives a→b. In a one-way street of one lane both kerbs are good; where there are more, the left one is a median.
        if (open[0] !== open[1] && roads.laneCount(open[0] ? 2 * edge : 2 * edge + 1) > 1 && side !== (open[0] ? 1 : -1)) continue;
        const dir = open[0] && open[1] ? (side > 0 ? 0 : 1) : open[0] ? 0 : 1;
        const offset = side * (width / 2 - dims.width / 2 - KERB_GAP);
        roads.pointAlong(edge, s, p, offset);
        const d = Math.hypot(p[0] - x, p[1] - z);
        if (d > reach) continue;
        const h = roads.heightAlong(edge, s, offset);
        if (y !== undefined && Math.abs(h - y) > LEVEL) continue;
        // On the far side he has to cross the street; where the rest is narrow the others have to wait for each other.
        roads.pointAlong(edge, s, p);
        const across = (p[0] - x) ** 2 + (p[1] - z) ** 2 < d * d;
        roads.pointAlong(edge, s, p, offset);
        out.push({ x: p[0], y: h, z: p[1], heading: p[2] + (dir ? Math.PI : 0), score: d + (across ? 4 : 0) + (left < 0 ? 6 - 8 * left : 0) });
      }
    }
  }
  return out.sort((a, b) => a.score - b.score);
}

/**
 * The place where a vehicle is put down for him: a free bay or the kerb, else level ground beside him, else a bay or the kerb of the road above or below.
 * @param {object} ctx @param {number} x @param {number} z @param {number} y his feet @param {number} heading
 * @param {object} dims of the vehicle @param {{ ground?: boolean, near?: number }} [o] `ground`: only beside him, not in the street; `near`: m, a place in the street
 *   further off than this is taken only when there is none beside him
 * @returns {{ x: number, y: number, z: number, heading: number } | null}
 */
export function kerbSpot(ctx, x, z, y, heading, dims, { ground = false, near = STREET } = {}) {
  const { world } = ctx;
  const { physics, vehicles, traffic } = ctx.systems;
  const { GROUPS, RAPIER } = physics;
  const box = new RAPIER.Cuboid(dims.width / 2 + 0.12, Math.max(dims.height / 2 - 0.25, 0.3), dims.length / 2 + 0.25);
  const solid = GROUPS.STATIC | GROUPS.VEHICLE | GROUPS.PROP | GROUPS.CHARACTER;
  /** Does it fit: colliders there, nothing in the way, nobody about to drive through, he himself not under it? */
  const fits = (p) => {
    if (!vehicles.solidAt(p.x, p.z)) return false;
    const dx = p.x - x; const dz = p.z - z;
    const along = Math.abs(dx * Math.sin(p.heading) - dz * Math.cos(p.heading)); const beside = Math.abs(dx * Math.cos(p.heading) + dz * Math.sin(p.heading));
    if (along < dims.length / 2 + APART && beside < dims.width / 2 + APART) return false;
    const floor = physics.groundAt(p.x, p.z, p.y + 1.5);
    if (Math.abs(floor - p.y) > 0.5) return false;
    p.y = floor;
    if (physics.shapeCast(box, { x: p.x, y: floor + dims.height / 2 + 0.3, z: p.z }, physics.headingQuat(p.heading), { x: 0, y: 1, z: 0 }, 0.02, solid)) return false;
    return !traffic || !traffic.carsNear(p.x, p.z, dims.length / 2 + 8).some((c) => {
      const ahead = (p.x - c.x) * Math.sin(c.heading) - (p.z - c.z) * Math.cos(c.heading);
      return Math.hypot(p.x - c.x, p.z - c.z) < (dims.length + c.length) / 2 + 0.8 + Math.max(0, ahead > 0 ? c.speed : 0);
    });
  };
  /** Bays and kerbs, best first; `level`: only those at his height. */
  const street = (level) => {
    const spots = kerbSpots(world, x, z, dims, level ? { y } : {});
    const kinds = world.classes.parkingKind;
    for (const tile of ctx.stream.active.values()) {
      const p = tile.data.parking;
      for (let i = 0; i < p.count; i++) {
        const sx = p.xz[2 * i]; const sz = p.xz[2 * i + 1]; const d = Math.hypot(sx - x, sz - z);
        const kind = kinds[p.kind[i]];
        if (d > REACH || kind.name === 'private' || kind.length < dims.length + 0.2 || kind.width < dims.width + 0.1 || (level && Math.abs(p.y[i] - y) > LEVEL)) continue;
        spots.push({ x: sx, y: p.y[i], z: sz, heading: p.heading[i], score: d - 3 });
      }
    }
    return spots.sort((a, b) => a.score - b.score);
  };
  const spot = ground ? null : street(true).find(fits);
  if (spot && Math.hypot(spot.x - x, spot.z - z) <= near) return spot;
  // No street, or none close by: hard, level ground he can see from where he stands.
  const { surface } = world.ids;
  const hard = new Set([surface.asphalt, surface.plaza, surface.concrete, surface.parking, surface.track, surface.gravel, surface.dirt, surface.bare, surface.cobble, surface.sand, surface.ground]);
  const soft = new Set([...hard, surface.pavement, surface.lawn, surface.meadow, surface.dune, surface.scrub]);
  const road = world.roads.nearestEdge(x, z, { maxDist: 60 });
  // Far enough off to be seen whole, and to walk to; closer only when there is nothing.
  const least = dims.length / 2 + 4;
  /** All of it on such ground? */
  const on = (kinds, px, pz, h) => [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].every(([a, b]) => {
    const w = (a * dims.width) / 2; const l = (b * dims.length) / 2;
    return kinds.has(world.surfaceAt(px + Math.cos(h) * w + Math.sin(h) * l, pz + Math.sin(h) * w - Math.cos(h) * l));
  });
  for (const kinds of [hard, soft]) for (const r of [0, 1.5, 3, 4.5, 6, 8, -1.5, -3].map((d) => least + d)) {
    for (let k = 0; k < 16; k++) {
      const a = heading + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (Math.PI / 8);
      const px = x + Math.sin(a) * r; const pz = z - Math.cos(a) * r;
      const floor = physics.groundAt(px, pz, y + 1.5);
      if (Math.abs(floor - y) > 1.2 || floor < 0.4 || world.normalAt(px, pz)[1] < 0.985) continue;
      // Nose to the street, so that he only has to drive off.
      const out = road ? Math.atan2(road.x - px, pz - road.z) : heading;
      for (const h of [out, ...(road ? [road.heading, road.heading + Math.PI].sort((g, i) => Math.cos(i - out) - Math.cos(g - out)) : [])]) {
        const p = { x: px, y: floor, z: pz, heading: h };
        if (on(kinds, px, pz, h) && fits(p)) return p;
      }
    }
  }
  // On the rocks under a sea front the only street is up there.
  return spot ?? (ground ? null : street(false).find(fits)) ?? null;
}

export default function create(ctx) {
  const people = [];
  const centre = { x: Infinity, z: Infinity };           // of the people
  let physics = null; let vehicles = null; let player = null;
  let gift = null;                     // the vehicle that waits for him; his own once he has sat in it
  let saved = null;                    // { gift } or { seat }: what the save said
  let started = false;
  let next = null;                     // { type, pose, color, old }: at the wheel once the old vehicle has gone
  let page = null; let line = null;
  let notice = 0;                      // s that the line stays
  let lifts = 0;                       // times that he had sunk into the ground

  const say = (text, seconds = NOTICE) => { line?.set(text); notice = text ? seconds : 0; };
  const nameOf = (type) => `${VEHICLE_NAMES[type]} (${ctx.t('freedrive.kind.' + kindOf(type))})`;
  const known = (type) => { if (!TYPES.includes(type)) throw new RangeError('freedrive: no vehicle ' + type); return type; };

  /** Where the vehicle is, as he sees it. */
  function tell(vehicle) {
    const p = player.position; const v = vehicle.body.translation();
    const dx = v.x - p.x; const dz = v.z - p.z;
    const yaw = ctx.game.cameraOwner === 'player' ? player.aim().yaw : player.heading;
    const off = Math.atan2(Math.sin(Math.atan2(dx, -dz) - yaw), Math.cos(Math.atan2(dx, -dz) - yaw));
    const side = Math.abs(off) < 0.7 ? 'ahead' : Math.abs(off) > 2.4 ? 'behind' : off > 0 ? 'right' : 'left';
    const line = ctx.t('freedrive.waits.' + side, { name: nameOf(vehicle.type), metres: Math.round(Math.hypot(dx, dz)) });
    const up = v.y - p.y;
    say(Math.abs(up) > LEVEL ? ctx.t(up > 0 ? 'freedrive.above' : 'freedrive.below', { line }) : line);
  }

  function drop() {
    if (gift?.alive && gift !== player.vehicle && gift !== player.lastVehicle) gift.despawn();
    gift = null;
  }

  function put(type, pose, { color, plate, seed, parked = true } = {}) {
    const v = vehicles.spawn(type, { ...pose, y: pose.y + 0.02, parked, color, plate, seed: seed ?? 3 });
    v.free = true;                     // no lock, no crime
    v.owner = 'freedrive';             // `traffic` leaves it alone
    physics.sync();
    gift = v;
    return v;
  }

  /**
   * A vehicle to the kerb beside him, unlocked. The one that waited before goes, unless he has driven it.
   * @param {string} [type] @param {{ quiet?: boolean, asked?: boolean, ground?: boolean, near?: number, color?: number }} [o] `asked`: false says nothing when there is no room;
   *   `ground`, `near`: as `kerbSpot` @returns {object | null} the Vehicle; null where there is no room
   */
  function bring(type = FIRST, { quiet = false, asked = true, ground = false, near, color } = {}) {
    known(type);
    if (!started) return null;
    const p = player.position;
    drop();
    const spot = kerbSpot(ctx, p.x, p.z, p.y, player.heading, VEHICLES[type].dims, { ground, near });
    if (!spot) { if (!quiet && asked) say(ctx.t('freedrive.noRoom')); return null; }
    const v = put(type, spot, { color });
    if (!quiet) tell(v);
    return v;
  }

  const beside = (v) => { if (!v?.alive || v.state.wrecked || v.state.inWater) return false; const p = player.position; const at = v.body.translation(); return Math.hypot(at.x - p.x, at.z - p.z) < NEAR * 2; };

  /** On foot and without a car: one waits. */
  function provide({ track = false, near } = {}) {
    if (player.vehicle || beside(player.lastVehicle) || beside(gift)) return;
    bring(FIRST, { asked: false, ground: track, near, color: FIRST_COLOR });
  }

  /** Room in a lane, with the traffic that is about to be there? */
  function clear(length, except) {
    return (x, z) => {
      const { traffic } = ctx.systems;
      const r = length / 2 + 5;
      if (vehicles.nearest(x, z, r, (v) => v !== except)) return false;
      return !traffic || !traffic.carsNear(x, z, r + 14).some((c) => {
        const ahead = (x - c.x) * Math.sin(c.heading) - (z - c.z) * Math.cos(c.heading);
        return Math.hypot(x - c.x, z - c.z) < r + c.length / 2 + Math.max(0, ahead > 0 ? c.speed : 0);
      });
    };
  }

  /** Behind the wheel in the nearest lane at once: for tests and for scenes that begin in a vehicle. `pose`: exactly there. */
  function drive(type = FIRST, pose = null, looks = {}) {
    known(type);
    if (!started || next) return;
    const p = player.position; const { heading, vehicle: old } = player;
    const at = pose ?? (old ? { x: p.x, y: p.y, z: p.z, heading } : freeSpot(ctx.world, p.x, p.z, heading, p.y, clear(VEHICLES[type].dims.length, null))) ?? { ...ctx.game.start };
    if (old) { next = { type, pose: { ...at }, looks, old }; old.despawn(); } else board(type, at, looks);
  }

  function board(type, pose, looks) {
    drop();
    const y = standHeight(physics, ctx.world, pose.x, pose.z, pose.y);
    const v = put(type, { x: pose.x, y, z: pose.z, heading: pose.heading }, { ...looks, parked: false });
    gift = null;
    player.enter(v, { now: true });
  }

  /** @param {string} id of `PLACES`, or any anchor @returns {Promise<void>} */
  async function goTo(id) {
    const a = ctx.world.anchor(id);
    if (!a) throw new RangeError('freedrive: no place ' + id);
    const track = Boolean(PLACES.find((p) => p.id === id)?.track);
    const v = player.vehicle;
    const spot = v && !track ? freeSpot(ctx.world, a.x, a.z, a.heading, a.y, clear(v.spec.dims.length, v)) : null;
    const to = spot ?? a;
    drop();
    await ctx.game.teleport(to.x, to.z, to.heading, to.y);
    provide({ track });
  }

  /**
   * On ground that rises more steeply than about 20° the walker takes a step for a seam and goes on without the height of it: he sinks, and
   * once he is under it nothing holds him. Until that is mended in `src/player/walker.js` (`_move`): back onto it, before his next step. The
   * terrain is the lowest ground there is; every pavement and deck lies above it.
   */
  function lift() {
    const { body, phase } = player;
    if (!body || phase === 'swim' || phase === 'climb') return;
    const p = body.translation();
    const floor = ctx.world.heightAt(p.x, p.z);
    if (p.y > floor - SUNK) return;
    // Not `physics.setPose`: that would stop the smooth drawing for a frame.
    body.setTranslation({ x: p.x, y: floor + STAND, z: p.z }, true);
    physics.sync();
    lifts++;
  }

  // --- people, until `peds` ------------------------------------------------------------

  function clearPeople() {
    for (const c of people.splice(0)) c.dispose();
    centre.x = centre.z = Infinity;
  }

  /** The same place gives the same people. */
  function gather(x, z) {
    clearPeople();
    centre.x = x; centre.z = z;
    if (!ctx.systems.characters || ctx.systems.peds) return;
    const most = PEOPLE[ctx.config.quality] ?? PEOPLE.high;
    for (let i = 0; i < 90 && people.length < most; i++) tryPerson(x, z, i);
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

  // --- the system ------------------------------------------------------------------------

  /** After `player` has put him down. */
  function start() {
    ({ physics, vehicles, player } = ctx.systems);
    line ??= ctx.game.shell.line('freedrive');           // below the lines of `player`
    started = true;
    const s = saved;
    saved = null;
    const p = player.position;
    if (!player.vehicle && s?.seat) {
      // A save of the build before `player`: he sat in this one, here.
      board(s.seat.type, { x: p.x, y: p.y, z: p.z, heading: player.heading }, s.seat);
    } else if (!player.vehicle && s?.gift && Math.hypot(s.gift.x - p.x, s.gift.z - p.z) < KEEP && vehicles.solidAt(s.gift.x, s.gift.z) && !vehicles.nearest(s.gift.x, s.gift.z, 2.5)) {
      put(s.gift.type, { x: s.gift.x, y: standHeight(physics, ctx.world, s.gift.x, s.gift.z, s.gift.y), z: s.gift.z, heading: s.gift.heading }, s.gift);
    } else provide({ near: NEAR });
    gather(p.x, p.z);
  }

  /** A weapon into his hand, with rounds for it. */
  function arm(id) {
    const { combat } = ctx.systems;
    if (combat.give(player, id)) combat.select(player, id);
  }

  const clock = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;

  function rows() {
    const { environment } = ctx.systems;
    const kinds = environment ? environment.kinds : [];
    const fail = (error) => ctx.debug.error('freedrive', error, 'goTo');
    return [
      {
        type: 'list', key: 'freedrive.place', close: true, get: () => null,
        options: () => PLACES.filter((p) => ctx.world.anchor(p.id)).map((p) => ({ value: p.id, key: 'freedrive.at.' + p.name })),
        set: (id) => { goTo(id).catch(fail); },
      },
      {
        type: 'list', key: 'freedrive.vehicle', close: true, get: () => null,
        options: () => TYPES.map((value) => ({ value, text: nameOf(value) })),
        set: (type) => bring(type),
      },
      ...(ctx.systems.combat ? [{
        type: 'list', key: 'freedrive.weapon', close: true, get: () => null,
        options: () => SLOTS.filter((id) => id !== 'fists').map((id) => ({ value: id, key: 'combat.name.' + id })),
        set: arm,
      }] : []),
      ...(environment ? [
        { type: 'range', key: 'freedrive.time', min: 0, max: 23.75, step: 0.25, big: 0.5, get: () => ctx.time.clock % 24, set: (h) => environment.setTime(h), format: clock },
        {
          type: 'list', key: 'freedrive.weather', options: () => kinds.map((value) => ({ value, key: 'freedrive.' + value })),
          get: () => ctx.env.weather.kind, set: (kind) => environment.setWeather(kind, { instant: true, hold: WEATHER_HOLD }),
        },
      ] : []),
    ];
  }

  /** What a vehicle does, for tests and the tools that drive one: null on foot. */
  function state() {
    const v = player.vehicle;
    if (!v || next) return null;
    const p = player.position;
    const q = v.body.rotation();
    return { x: p.x, y: p.y, z: p.z, heading: player.heading, id: v.id, type: v.type, ...v.state, slip: [...v.state.slip], upright: 1 - 2 * (q.x * q.x + q.z * q.z) };
  }

  return {
    id: 'freedrive',
    /** The vehicle he drives: `player.vehicle`. Null on foot and for two frames while `drive` changes it. */
    get car() { return next ? null : player?.vehicle ?? null; },
    /** The vehicle that waits for him, or null. */
    get waiting() { return gift?.alive ? gift : null; },
    bring, drive, goTo,

    init() {
      ctx.i18n.register('freedrive', STRINGS);
      page = ctx.game.shell.page('freedrive', { title: 'freedrive.title', rows });
      ctx.events.on('player:spawn', start);                // it follows `game:ready`; `player` comes later in the registry
      ctx.events.on('game:teleport', ({ x, z }) => { if (!started || Math.hypot(x - centre.x, z - centre.z) <= MOVE_PEOPLE) return; say(''); gather(x, z); });
      ctx.events.on('player:enterVehicle', ({ vehicle }) => { say(''); if (vehicle === gift) gift = null; });
      ctx.events.on('i18n:change', () => say(''));
      // With all pages in it the menu is longer than a phone held wide. Core sets it back to the top before it is on display, which
      // browsers ignore: "Resume" would stay out of sight. To be mended in `Shell.openPause` (show the veil first).
      ctx.events.on('game:pause', ({ reason }) => { if (reason === 'menu') queueMicrotask(() => { const list = ctx.uiRoot?.querySelector('#shell .scroll'); if (list) list.scrollTop = 0; }); });
      const { debug } = ctx;
      debug.register('freedrive.state', state);
      debug.register('freedrive.bring', (type) => bring(type)?.id ?? null);
      debug.register('freedrive.goTo', (id) => goTo(id));
      debug.register('freedrive.vehicle', (type) => drive(type));
      debug.register('freedrive.reset', () => (player.vehicle ? player.reset() : drive()));
      debug.register('freedrive.scene', () => ({ waiting: gift?.alive ? gift.type : null, people: people.length, lifts }));
    },

    fixedUpdate() { if (started) lift(); },

    /** The new vehicle once the old one has gone, and the end of a waiting car that nobody wants. */
    update() {
      if (next && !next.old.alive) {
        const n = next;
        next = null;
        board(n.type, n.pose, n.looks);
      }
      if (gift && !gift.alive) gift = null;
      if (gift) {
        const p = player.position; const at = gift.body.translation();
        // From here on it belongs to nobody, and `traffic` takes it away out of sight.
        if (Math.hypot(at.x - p.x, at.z - p.z) > 3 * KEEP) { gift.owner = null; gift = null; }
      }
    },

    frame(rdt) {
      if (notice > 0 && !ctx.time.paused && (notice -= rdt) <= 0) line.set('');
    },

    /** The waiting car; the player's own vehicles are in the part of `player`, clock and weather in that of `environment`. */
    serialize() {
      if (!started) return saved?.gift ? { v: 2, gift: saved.gift } : undefined;
      if (!gift?.alive || gift.state.wrecked) return { v: 2, gift: null };
      const p = gift.body.translation(); const q = gift.body.rotation();
      const heading = Math.atan2(-2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
      return { v: 2, gift: { type: gift.type, color: Number.isInteger(gift.color) ? gift.color : undefined, plate: gift.plate, x: p.x, y: p.y, z: p.z, heading } };
    },
    deserialize(data) {
      if (data.v !== 1 && data.v !== 2) throw new Error('freedrive: unknown save version ' + data.v);
      const color = (o) => (Number.isInteger(o.color) ? o.color : undefined);
      if (data.v === 1) { saved = TYPES.includes(data.type) ? { seat: { type: data.type, color: color(data) } } : null; return; }
      const g = data.gift;
      saved = g && TYPES.includes(g.type) && [g.x, g.y, g.z, g.heading].every(Number.isFinite) ? { gift: { ...g, color: color(g) } } : null;
    },

    dispose() {
      page?.remove();
      line?.remove();
      clearPeople();
      if (gift?.alive) gift.despawn();
      gift = next = null;
      started = false;
    },
  };
}
