/**
 * Somebody inside a vehicle of others, once a round has come through glass or door to him: a gunman, a driver of the traffic, a passenger. There is no body to show, only the
 * figure of the vehicle's own model; so he is no more than a target of the one path of harm (`hurtNow` in index.js) with a seat for a place.
 */
import { toWorld } from './cars.js';

export class Rider {
  /** @param {object} vehicle @param {number} seat @param {() => void} slump he is dead: what becomes of the vehicle @param {boolean} foe he had fired first */
  constructor(vehicle, seat, slump, foe = false) { Object.assign(this, { vehicle, seat, slump, foe }); this.seated = true; this.state = 'ride'; this.height = 1.2; this.spot = { x: 0, y: 0, z: 0 }; }

  get alive() { return this.vehicle.alive; }

  /** His seat, live. */
  get position() {
    const { body } = this.vehicle; if (!this.vehicle.alive || !body) return this.spot;
    const s = this.vehicle.seats[this.seat]; return toWorld(body.translation(), body.rotation(), s.x, s.y ?? 0.5, s.z, this.spot);
  }

  /** As `knock` of somebody on foot. Only who dies falls: the seat holds the others. */
  knock({ stay = false } = {}) { if (stay && this.state !== 'down') { this.state = 'down'; this.slump(); } return stay; }
}
