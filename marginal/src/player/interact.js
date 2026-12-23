/**
 * Things to use on foot (or from a vehicle): who registers one gets the prompt and the `interact` action without owning
 * input. Three-free. `ctx.systems.player.interactables` is one of these.
 */
const REACH_BONUS = 0.35;               // m of advantage of the one that is chosen already: the prompt does not flicker

/**
 * Score of one thing for somebody at a point: lower is nearer to being chosen; Infinity: out of reach.
 * What lies behind counts as further away, and each step of priority as 100 m nearer.
 */
export function interactScore(item, x, y, z, heading) {
  const p = item.position;
  const dx = p.x - x; const dz = p.z - z;
  const d = Math.hypot(dx, dz);
  if (d > item.radius || (Number.isFinite(p.y) && Math.abs(p.y - y) > item.height)) return Infinity;
  const ahead = d > 0.3 ? (dx * Math.sin(heading) - dz * Math.cos(heading)) / d : 1;
  if (item.facing && ahead < 0.2) return Infinity;
  return d + (1 - ahead) * 0.8 - 100 * item.priority;
}

export class Interactables {
  constructor() { this.items = []; this.current = null; }

  /**
   * @param {object} o
   * @param {{ x: number, y?: number, z: number }} o.position metres, kept by reference: it may move. `y`: height of the feet there
   * @param {number} [o.radius] 2 m @param {number} [o.height] 2.5 m, reach up and down
   * @param {string|{ key: string, vars?: object }} o.prompt i18n key of what the action does ("Read the plaque")
   * @param {(who: object) => void} o.onUse gets the player system
   * @param {number} [o.priority] whole steps, default 0; higher wins whatever the distance
   * @param {boolean} [o.facing] only while looked at @param {boolean} [o.vehicle] also from the driver's seat, below 3 m/s
   * @param {() => boolean} [o.enabled] asked every time @param {string} [o.icon] of the touch button
   * @returns {{ remove(): void, item: object }}
   */
  add({ position, radius = 2, height = 2.5, prompt, onUse, priority = 0, facing = false, vehicle = false, enabled = null, icon }) {
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) throw new TypeError('interactables.add: position needs x and z');
    if (typeof onUse !== 'function') throw new TypeError('interactables.add: onUse');
    if (!prompt) throw new TypeError('interactables.add: prompt');
    if (!(radius > 0)) throw new RangeError('interactables.add: radius ' + radius);
    const item = { position, radius, height, prompt: typeof prompt === 'string' ? { key: prompt } : prompt, onUse, priority, facing, vehicle, enabled, icon };
    this.items.push(item);
    return { item, remove: () => { const i = this.items.indexOf(item); if (i >= 0) this.items.splice(i, 1); if (this.current === item) this.current = null; } };
  }

  /** The one to offer now, or null. `driving`: only those that take a vehicle. */
  pick(x, y, z, heading, driving = false) {
    let best = null; let least = Infinity;
    for (const item of this.items) {
      if ((driving && !item.vehicle) || (item.enabled && !item.enabled())) continue;
      const s = interactScore(item, x, y, z, heading) - (item === this.current ? REACH_BONUS : 0);
      if (s < least) { least = s; best = item; }
    }
    this.current = best;
    return best;
  }
}
