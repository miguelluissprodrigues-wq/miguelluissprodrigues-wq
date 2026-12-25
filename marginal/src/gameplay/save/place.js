/**
 * Puts a whole save, or a new game, into the running game without loading the page again (docs/systems/save.md, "Without a reload").
 * Each system gets its part through `deserialize`; what is missing from the save, its part of a new game. Then the player is set down.
 */
import { VEHICLES } from '../../content/vehicles.js';
import { standHeight } from '../../player/drive.js';
import { TODAY } from '../era/calendar.js';

const NEAR = 250;                        // m within which the vehicle he left is put back, as in `player`

/**
 * The parts of a new game. Left out on purpose: the station of the radio and the views of the camera, which are the player's taste and not his progress.
 * `test: every system that saves is here or is excused` in save.system.test.mjs.
 */
export const fresh = () => ({
  freedrive: { v: 2, gift: null },
  player: { v: 1, health: 100, armour: 0, vehicle: null, left: null },
  combat: { v: 1, weapons: {}, now: null, taken: {} },
  missions: { v: 1, done: {}, flags: {}, tiles: [], hints: [] },
  economy: { v: 1, money: 0 },
  era: { v: 1, day: TODAY, at: 1 },
  save: { v: 1, played: 0 },
});

/** Where a new game begins. */
function beginning(world) {
  const a = world.anchor('spawn.default');
  if (a) return { x: a.x, z: a.z, heading: a.heading, y: a.y };
  const { xMin, xMax, zMin, zMax } = world.bounds;
  return { x: (xMin + xMax) / 2, z: (zMin + zMax) / 2, heading: 0 };
}

/** A vehicle of a save, or null when it cannot be one. */
const known = (o) => (o && Object.hasOwn(VEHICLES, o.type) ? { type: o.type, color: Number.isInteger(o.color) ? o.color : undefined, plate: o.plate, seed: o.seed } : null);

/** After a new game: does `missions` still show the store on the quay, which it says is not his? It opens the store once in a page and does not close it (docs/systems/save.md, "Needs from others"). */
export function leftover({ systems }) {
  const { missions, ui } = systems;
  return Boolean(missions && !missions.unlocked.includes('safehouse') && ui?.markers?.().some((m) => m.kind === 'home'));
}

/**
 * @param {object} ctx
 * @param {object|null} save null: a new game
 * @param {object} neutral parts that only the running game knows: `{ environment }`
 * @returns {Promise<{ mission: object|null }>} when he stands or sits there and the place is loaded. `mission`: the checkpoint to go on from, when the game is being played
 *   already; behind the title `missions` keeps it for itself until Play
 */
export async function put(ctx, save, neutral = {}) {
  // Another year may be another world: that one first, with new systems, before any of them is spoken to.
  await ctx.era?.open(save?.systems?.era);
  const { systems, game, world, events } = ctx;
  const { missions, heat, player, vehicles, freedrive, physics } = systems;
  if (missions?.current) missions.leave();
  heat?.clear?.('load');

  const parts = {};
  for (const [id, part] of Object.entries({ ...neutral, ...fresh() })) if (systems[id]) parts[id] = part;
  Object.assign(parts, save?.systems);
  let mission = null;
  if (game.phase === 'play' && parts.missions?.now) {
    const { now, ...rest } = parts.missions;
    mission = now; parts.missions = rest;
  }
  const spot = (save && game.savedStart(save)) || beginning(world);
  game.start = { ...spot };
  game.applySave({ v: 1, t: save?.t ?? 0, systems: parts });
  if (!player || !vehicles) { await game.teleport(spot.x, spot.z, spot.heading, spot.y); return { mission }; }

  const old = [player.vehicle, player.lastVehicle, freedrive?.waiting].filter((v) => v?.alive);
  await player.respawn(spot, { keepHealth: true });
  // They end with the next tick of the game; until then they must be neither in the way nor "his car, close by".
  for (const v of new Set(old)) { v.owner = null; v.setPose(spot.x + 600, 400, spot.z + 600, 0); v.despawn(); }
  physics?.sync?.();

  const part = parts.player ?? {};
  const spawn = (o, at, parked) => vehicles.spawn(o.type, { x: at.x, y: standHeight(physics, world, at.x, at.z, at.y) + 0.02, z: at.z, heading: at.heading, color: o.color, plate: o.plate, seed: o.seed, parked });
  const sits = known(part.vehicle); const left = !sits && known(part.left);
  if (sits) {
    const v = spawn(sits, spot, false); physics?.sync?.();
    player.enter(v, { now: true });
  } else if (left) {
    const { x, y, z, heading } = part.left;
    if ([x, z, heading].every(Number.isFinite) && Math.hypot(x - spot.x, z - spot.z) < NEAR && vehicles.solidAt(x, z) && !vehicles.nearest(x, z, 2.5)) {
      const v = spawn(left, { x, y, z, heading }, true); physics?.sync?.();
      player.enter(v, { now: true });                // so that it is his own; then out again, to where he was
      await player.respawn(spot, { keepHealth: true });
    }
  }
  // `player` says this once, at boot. Whoever waits for him to appear (`freedrive`: the waiting car) does it again.
  const p = player.position;
  events.emit('player:spawn', { x: p.x, y: p.y, z: p.z, heading: player.heading });
  return { mission };
}
