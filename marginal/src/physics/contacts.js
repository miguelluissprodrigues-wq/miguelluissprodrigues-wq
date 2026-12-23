/**
 * Contact events (DESIGN 6.3 R8): turns Rapier's event queue into `impact`,
 * `contact:start` and `contact:stop` on the physics event bus, carrying registered tags.
 *
 * An impact is reported when its peak tick has passed (one tick after it, at most three),
 * then the pair is quiet for 0.25 s. If something stronger happens in that time it is
 * reported when the time is over; anything weaker is dropped.
 */

/** Tag of every collider that was never tagged. */
export const UNTAGGED = Object.freeze({ kind: 'static' });

const PEAK_TICKS = 3;
const QUIET_TICKS = 15;                // 0.25 s

export class Contacts {
  /** @param {object} bus EventBus @param {object} RAPIER */
  constructor(bus, RAPIER) {
    this.bus = bus;
    this.queue = new RAPIER.EventQueue(false);
    this.world = null;
    this.tick = 0;
    this._tags = new Map();            // collider handle → tag
    this._gone = [];                   // handles of removed colliders, forgotten after their stop event
    this._pairs = new Map();           // 'h1:h2' → rate-limiter record
    this._changes = [];                // contact:start / contact:stop to emit
    this._hit = null;
    this._c1 = null;
    this._c2 = null;
    this._strongest = -1;
    this._onManifold = (m, flipped) => {
      const n = m.numContacts();
      let strength = 0;
      for (let i = 0; i < n; i++) strength += m.contactImpulse(i);
      if (n === 0 || strength <= this._strongest) return;
      this._strongest = strength;
      const v = m.normal();
      const s = flipped ? -1 : 1;
      this._hit = { point: centre(m, flipped ? this._c2 : this._c1), normal: { x: v.x * s, y: v.y * s, z: v.z * s } };
    };
    this._onCollision = (h1, h2, started) => {
      const a = this.tagOf(h1);
      const b = this.tagOf(h2);
      this._changes.push(started, ...(a.kind === 'static' && b.kind !== 'static' ? [b, a] : [a, b]));
    };
    this._onForce = (e) => this._force(e);
    this._h = 1 / 60;
  }

  /** Register the tag of a collider; null forgets it. */
  tag(collider, tag) {
    if (tag) this._tags.set(collider.handle, tag);
    else this._tags.delete(collider.handle);
  }

  /** Tag by handle; never null. */
  tagOf(handle) {
    return this._tags.get(handle) || UNTAGGED;
  }

  /** The collider is being removed: its tag lives until the stop events are out. */
  forget(handle) {
    this._gone.push(handle);
  }

  /** Read the queue after a world step of length `h`. Emits nothing. */
  drain(h) {
    this._h = h;
    this.queue.drainCollisionEvents(this._onCollision);
    this.queue.drainContactForceEvents(this._onForce);
  }

  /** End of a fixed tick: emit everything that is due. Handlers may do anything. */
  emit() {
    this.tick++;
    const changes = this._changes;
    if (changes.length) {
      this._changes = [];
      for (let i = 0; i < changes.length; i += 3) {
        this.bus.emit(changes[i] ? 'contact:start' : 'contact:stop', { a: changes[i + 1], b: changes[i + 2] });
      }
    }
    if (this._pairs.size) {
      const due = [];
      for (const [key, p] of this._pairs) {
        if (p.quietUntil > this.tick) continue;
        if (p.best) {
          if (p.quietUntil === 0 && p.bestTick === this.tick && this.tick - p.since < PEAK_TICKS) continue;
          due.push(p.best);
          p.sent = p.best.impulse;
          p.best = null;
          p.quietUntil = this.tick + QUIET_TICKS;
        } else {
          this._pairs.delete(key);
        }
      }
      for (const impact of due) this.bus.emit('impact', impact);
    }
    if (this._gone.length) {
      for (const h of this._gone) this._tags.delete(h);
      this._gone.length = 0;
    }
  }

  dispose() {
    this.queue.free();
    this._tags.clear();
    this._pairs.clear();
  }

  _force(e) {
    const { world } = this;
    const h1 = e.collider1();
    const h2 = e.collider2();
    const c1 = world.getCollider(h1);
    const c2 = world.getCollider(h2);
    if (!c1 || !c2) return;
    const impulse = e.totalForceMagnitude() * this._h;
    // Rapier compares forces with the threshold; over the tiny step of `sync()` that
    // comparison means nothing, so compare impulses per real tick.
    const threshold = Math.min(limitOf(c1), limitOf(c2)) / 60;
    if (!(impulse >= threshold)) return;
    const key = h1 < h2 ? h1 + ':' + h2 : h2 + ':' + h1;
    let p = this._pairs.get(key);
    const now = this.tick + 1;                        // number of the tick being processed
    if (!p) {
      p = { since: now, bestTick: 0, best: null, sent: 0, quietUntil: 0 };
      this._pairs.set(key, p);
    }
    if (impulse <= (p.best ? p.best.impulse : p.quietUntil > now ? p.sent : 0)) return;
    this._hit = null;
    this._strongest = -1;
    this._c1 = c1;
    this._c2 = c2;
    world.contactPair(c1, c2, this._onManifold);
    const m = this._hit;
    const a = this.tagOf(h1);
    const b = this.tagOf(h2);
    const swap = a.kind === 'static' && b.kind !== 'static';
    if (swap && m) for (const k of ['x', 'y', 'z']) m.normal[k] = -m.normal[k];
    p.best = { a: swap ? b : a, b: swap ? a : b, impulse, point: m ? m.point : null, normal: m ? m.normal : null };
    p.bestTick = now;
  }
}

/**
 * Mean contact point of a manifold in world space. Computed from the points local to the
 * manifold's first collider, because `solverContactPoint` is empty for mesh contacts.
 */
function centre(manifold, collider) {
  const n = manifold.numContacts();
  const p = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < n; i++) {
    const c = manifold.localContactPoint1(i);
    p.x += c.x / n;
    p.y += c.y / n;
    p.z += c.z / n;
  }
  const { x, y, z, w } = collider.rotation();
  const t = collider.translation();
  const ax = 2 * (y * p.z - z * p.y);
  const ay = 2 * (z * p.x - x * p.z);
  const az = 2 * (x * p.y - y * p.x);
  return {
    x: t.x + p.x + w * ax + y * az - z * ay,
    y: t.y + p.y + w * ay + z * ax - x * az,
    z: t.z + p.z + w * az + x * ay - y * ax,
  };
}

/**
 * Threshold of a collider on a dynamic body that asked for force events; infinite otherwise:
 * what rests on a kinematic body must not be measured by the mass of that body.
 */
function limitOf(collider) {
  return collider.activeEvents() & 2 && collider.parent()?.isDynamic() ? collider.contactForceEventThreshold() : Infinity;
}
