/**
 * From driving actions to a vehicle (DESIGN 4.5, 6.1): `driveInput`, `SteerAssist`, and where a vehicle may be put back,
 * `roadSpot`, `standHeight`. Three-free, no state but the assist's own.
 */
import { clamp, toward } from './util.js';

/**
 * The one mapping from driving actions to vehicle input: the brake becomes reverse once the vehicle stands, and throttle
 * brakes one that rolls backwards. Tells the input the speed, for the touch buttons. Analogue values pass unchanged.
 * @param {{ axis(name: string): number, down(name: string): boolean, setVehicleSpeed?(v: number): void }} input `ctx.input`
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

/** Numbers of the assist. Angles in rad, rates in 1/s. */
export const ASSIST = {
  from: 0.1,                             // slide angle (between nose and way) at which it begins
  gain: 0.9, most: 0.4,                  // wheel per rad beyond that, and at most
  slowest: 6,                            // m/s
  rate: 3.2,                             // of the wheel while it helps
  hold: 0.5,                             // s it goes on being smooth afterwards: the vehicle takes values between −1 and 1 as a stick
};

/**
 * Helps who steers with keys to catch a slide: turns the wheel a little to where the car is really going. Keys are all or
 * nothing, and a full lock held into a slide spins the car. Sticks and touch steering are left alone, and so is a slide with
 * the handbrake, which is asked for.
 */
export class SteerAssist {
  constructor() { this.wheel = 0; this.left = 0; }

  /**
   * @param {number} steer −1, 0, 1 from the keys @param {number} slide rad, + when the vehicle moves to the right of its nose
   * @param {number} speed m/s @param {boolean} handbrake @param {number} h s
   * @returns {number} steer for `vehicle.setInput`
   */
  tick(steer, slide, speed, handbrake, h) {
    const over = Math.abs(slide) - ASSIST.from;
    const help = speed > ASSIST.slowest && over > 0 && !handbrake ? Math.sign(slide) * Math.min(over * ASSIST.gain, ASSIST.most) : 0;
    if (help) {
      if (this.left <= 0) this.wheel = clamp(steer * 0.6, -0.98, 0.98);
      this.left = ASSIST.hold;
    } else this.left -= h;
    if (this.left <= 0) { this.wheel = steer; return steer; }
    // Exactly −1, 0 and 1 mean keys to the vehicle: stay beside them while the assist has the wheel.
    this.wheel = clamp(toward(this.wheel, steer + help, ASSIST.rate * h), -0.98, 0.98);
    return Math.abs(this.wheel) < 0.002 ? 0.002 : this.wheel;
  }

  reset() { this.wheel = 0; this.left = 0; }
}

const SAME_LEVEL = 30;                 // m; within this the height of the vehicle chooses between deck and street
const ABOVE_SEA = 30;                  // m; pier decks are looked for from here

/** The road to go back to: a public one with a way back, at the height `y` when there is one close by. */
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
 * @param {object} world ctx.world @param {number} x @param {number} z metres
 * @param {number} heading wanted direction; the lane that comes closest is taken
 * @param {number} [y] height of the vehicle, to choose between a deck and the street below it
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
 * As `roadSpot`, moved along the street in steps of 10 m, up to 60 m, to the first place that is free; the first when none is.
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

/**
 * Height of what is solid at a point, for putting something down there.
 * @param {object} physics the physics system @param {object} world ctx.world
 * @param {number} x @param {number} z metres; the colliders there have to exist
 * @param {number} [y] height of the wanted deck; without it the street below a bridge, and over the sea a pier deck when there is one
 * @returns {number} metres
 */
export function standHeight(physics, world, x, z, y) {
  const floor = world.heightAt(x, z);
  if (y > floor) return physics.groundAt(x, z, y + 2.5);
  return physics.groundAt(x, z, floor < 0 ? ABOVE_SEA : floor + 2.5);
}
