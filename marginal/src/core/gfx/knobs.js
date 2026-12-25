/**
 * `ctx.gfx.knobs`: named steps of quality that change at run time without a rebuild, and the fixed order in which the pace keeper
 * (`pace.js`) gives them up when frames take too long. Three-free. docs/systems/core.md, "Pace".
 */

/**
 * The order in which steps are given up: most saving for the least visible loss first. A step is `'<knob>:<level>'`.
 * A knob that is not named here comes last, in the order of registration.
 */
export const ORDER = [
  'shadow.soft:1', 'sky.detail:1', 'flora.taps:1', 'vehicles.near:1', 'traffic.bodies:1', 'traffic.parked:1', 'shadow.far:1', 'combat.blood:1', 'post.ao:1', 'flora.near:1',
  'characters.fine:1', 'vehicles.shadow:1', 'flora.fine:1', 'vehicles.rich:1', 'vehicles.light:1', 'streets.reach:1', 'landmarks.detail:1', 'flora.grass:1', 'shadow.size:1', 'vehicles.cube:1', 'vehicles.hero:1',
  'characters.near:1', 'traffic.cars:1', 'police.units:1', 'peds.people:1', 'activities.cast:1', 'world.far:1', 'world.near:1', 'post.bloom:1', 'shadow.soft:2', 'sky.detail:2', 'world.far:2', 'streets.reach:2', 'landmarks.detail:2',
  'traffic.parked:2', 'peds.people:2', 'activities.cast:2', 'characters.near:2', 'vehicles.near:2', 'shadow.far:2', 'world.near:2', 'post.smaa:1',
];

/** Setting of a knob that the player has set by hand. */
export const settingOf = (id) => 'gfx.knob.' + id;

const callsOf = ({ calls = 0 }, tier) => (typeof calls === 'number' ? calls : calls[tier] || 0);

export class Knobs {
  /** @param {{ config: object, debug?: object }} ctx */
  constructor(ctx) {
    this.ctx = ctx;
    /** Goes up when a knob comes or goes. */
    this.version = 0;
    this._defs = new Map();
    this._shed = new Map();                        // knob → level, by the pace keeper
    this._applied = new Map();
  }

  /**
   * Announce a knob. A second one with the same id takes the place of the first (a system that was built again).
   * @param {object} o
   * @param {string} o.id `'<system>.<name>'` @param {string} o.system
   * @param {string} o.label i18n key of the name on the Advanced page
   * @param {string[]} o.levels i18n key of each level, finest first
   * @param {({ reads?: number, triangles?: number, calls?: number, share: number }|null)[]} o.saves for each level what it saves
   *   over the one before it, the first null: texture reads a pixel where it acts, triangles, draw calls (a number, or tier → number), and `share`: the part of
   *   the time of a frame on High that this is estimated to be, from which the keeper works out how far to jump
   * @param {Record<string, number>} o.start tier → level that the tier has by itself; a tier that is not named has no such knob
   * @param {(level: number, tier: string) => void} o.apply puts a level into effect now. Any number of calls with the same
   *   arguments must do no harm
   * @param {() => boolean} [o.ready] false while there is nothing to apply it to
   * @param {boolean} [o.raise] the player may choose levels finer than that of the tier
   * @param {boolean} [o.hold] applied again every second, for values that its system writes, too
   * @returns {() => void} take it away
   */
  register(o) {
    const { id, levels, saves, start, apply } = o;
    if (!/^[a-z]+\.[a-z]+$/i.test(id || '')) throw new Error("knob ids are '<system>.<name>': " + id);
    if (!o.system || !o.label || typeof apply !== 'function' || !start) throw new Error(`knob ${id} needs system, label, start and apply`);
    if (!Array.isArray(levels) || levels.length < 2 || !Array.isArray(saves) || saves.length !== levels.length) throw new Error(`knob ${id} needs two levels or more, and what each saves`);
    for (const [i, s] of saves.entries()) if (i && !(s && s.share >= 0 && s.share < 1)) throw new Error(`knob ${id}: level ${i} does not say what it saves`);
    for (const level of Object.values(start)) if (!levels[level]) throw new Error(`knob ${id} starts on a level it does not have`);
    const def = { ready: () => true, raise: false, hold: false, ...o };
    this._defs.set(id, def);
    this._applied.delete(id);
    this.version++;
    return () => {
      if (this._defs.get(id) !== def) return;
      this._defs.delete(id);
      this._applied.delete(id);
      this.version++;
    };
  }

  get(id) {
    return this._defs.get(id) || null;
  }

  /** Knobs that the tier has and that have something to act on. */
  list(tier = this.ctx.config.quality) {
    return [...this._defs.values()].filter((d) => d.start[tier] !== undefined && this._ready(d));
  }

  _ready(def) {
    try {
      return !!def.ready();
    } catch (error) {
      this._failed(def, error);
      return false;
    }
  }

  _failed(def, error) {
    this.ctx.debug?.error('core', error, 'knob ' + def.id);
  }

  /** Levels the player may choose on a tier. */
  choices(id, tier = this.ctx.config.quality) {
    const def = this.get(id);
    const from = def.raise ? 0 : def.start[tier];
    return def.levels.map((_, i) => i).filter((i) => i >= from);
  }

  /** Level the player has set by hand, or null: automatic. */
  hand(id, tier = this.ctx.config.quality) {
    const level = this.ctx.config.get(settingOf(id));
    return Number.isInteger(level) && this.get(id) && this.choices(id, tier).includes(level) ? level : null;
  }

  /** Set a knob by hand, null for automatic. Stored. */
  setHand(id, level) {
    if (!this.get(id)) throw new RangeError('no such knob: ' + id);
    if (level !== null && !this.get(id).levels[level]) throw new RangeError(`knob ${id} has no level ${level}`);
    this.ctx.config.set(settingOf(id), level === null ? undefined : level);
    this.apply();
  }

  /** Level in effect. */
  level(id, tier = this.ctx.config.quality) {
    return this.hand(id, tier) ?? Math.max(this.get(id).start[tier], this._shed.get(id) ?? 0);
  }

  /**
   * Steps the keeper may take on a tier, in their order; knobs set by hand are not among them.
   * @returns {{ id: string, knob: string, level: number, share: number, calls: number }[]}
   */
  steps(tier = this.ctx.config.quality) {
    const all = [];
    for (const def of this.list(tier)) {
      if (this.hand(def.id, tier) !== null) continue;
      for (let level = def.start[tier] + 1; level < def.levels.length; level++) all.push({ id: `${def.id}:${level}`, knob: def.id, level, share: def.saves[level].share, calls: callsOf(def.saves[level], tier) });
    }
    const place = ({ id }) => { const i = ORDER.indexOf(id); return i < 0 ? ORDER.length : i; };
    return all.sort((a, b) => place(a) - place(b));                         // a stable sort
  }

  /** The keeper: these levels are given up, all others are not. @param {Map<string, number>} levels */
  shed(levels) {
    this._shed = new Map(levels);
    this.apply();
  }

  /** Put into effect what is not yet. @param {{ again?: boolean, held?: boolean }} [o] `again`: everything, `held`: what others write, too */
  apply({ again = false, held = false } = {}) {
    const { quality } = this.ctx.config;
    for (const def of this.list(quality)) {
      const level = this.level(def.id, quality);
      const key = quality + level;
      if (!again && !(held && def.hold) && this._applied.get(def.id) === key) continue;
      this._applied.set(def.id, key);
      try {
        def.apply(level, quality);
      } catch (error) {
        this._failed(def, error);
      }
    }
  }

  /** Everything back to what the tier has by itself, before systems are built: they size their buffers by it. */
  release() {
    const { quality } = this.ctx.config;
    for (const def of this._defs.values()) {
      if (!def.release) continue;
      try {
        def.release(quality);
      } catch (error) {
        this._failed(def, error);
      }
    }
    this._applied.clear();
  }
}
