/** Which street and which zone the player is in, without flicker at the borders. Three-free. */
export const LOOK_EVERY = 0.25;         // s between two looks
export const STEADY = 0.7;              // s a new name has to last

/** A name that changes only when a new one has lasted. */
export class Steady {
  constructor(seconds = STEADY) { this.seconds = seconds; this.value = undefined; this.next = undefined; this.age = 0; }

  /** @param {string|null} name seen now @param {number} dt s since the last call @returns {boolean} whether `value` changed */
  see(name, dt) {
    if (name === this.value) { this.next = undefined; this.age = 0; return false; }
    if (name !== this.next) { this.next = name; this.age = 0; if (this.value !== undefined) return false; }
    this.age += dt;
    if (this.value !== undefined && this.age < this.seconds) return false;       // the first name counts at once
    this.value = name; this.next = undefined; this.age = 0;
    return true;
  }

  /** Forget it: the next name counts at once (teleport). */
  reset() { this.value = undefined; this.next = undefined; this.age = 0; }
}

export class Whereabouts {
  constructor(world, emit) {
    this.world = world; this.emit = emit;
    this.street = new Steady(); this.zone = new Steady(); this.since = LOOK_EVERY;
  }

  update(dt, x, z) {
    this.since += dt;
    if (this.since < LOOK_EVERY) return;
    const s = this.since; this.since = 0;
    if (this.zone.see(this.world.zoneAt(x, z) ?? null, s)) this.emit('player:zone', { name: this.zone.value });
    if (this.street.see(this.world.streetAt(x, z) ?? null, s)) this.emit('player:street', { name: this.street.value });
  }

  reset() { this.street.reset(); this.zone.reset(); this.since = LOOK_EVERY; }
}
