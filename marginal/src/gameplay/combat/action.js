/**
 * What moves in a firearm, and how a shot moves it in the hands: slide, bolt, drum and fore-end, in step with the shares of time of `hold.js` (`LOADING`, `CARRIED`). Three-free;
 * one `Action` for each weapon in a hand, which makes no objects and does nothing while nobody fires or loads.
 */
const TURN = Math.PI / 3;
/**
 * travel: m the slide, bolt or fore-end goes back; cycle: s of its way there and back (longer than in life: at 60 pictures a second it would not be seen); stays: open after the last round;
 * pump: s after the shot until it goes back, s back, s of rest, s forth; drum: s for a sixth of a turn.
 * blow: [push, climb, w, damp]: share of the hands' movement (`kick` of `aimAt`), rad the muzzle climbs, how fast (rad/s) and how firmly it settles (1: without swinging over)
 */
export const ACTION = {
  pistol: { travel: 0.034, cycle: 0.1, stays: true, blow: [0.62, 0.085, 21, 0.62] },
  revolver: { drum: 0.13, blow: [1, 0.17, 14, 0.62] },
  smg: { travel: 0.036, cycle: 0.075, stays: false, blow: [0.36, 0.022, 30, 0.7] },
  shotgun: { travel: 0.054, pump: [0.17, 0.12, 0.04, 0.15], blow: [1.1, 0.1, 13, 0.7] },
  rifle: { travel: 0.052, cycle: 0.095, stays: true, blow: [0.6, 0.034, 24, 0.66] },
};
/** What has just happened, for the ear and for the cases: bits of `Action.told`. */
export const TOLD = { back: 1, forth: 2, magOut: 4, magIn: 8, rack: 16, open: 32, empty: 64, round: 128, close: 256, pull: 512 };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const NEVER = 99;
/** Shares of loading: the hand pulls the slide from, to, and it is home again; the drum opens, the cases fall, it is full, it closes. */
export const PULL = [0.86, 0.92, 0.95]; export const DRUM = { open: [0.03, 0.1], empty: 0.26, full: 0.7, close: [0.82, 0.9] };

export class Action {
  constructor(id) {
    this.id = id; this.def = ACTION[id] ?? null;
    /** m the mover is back; rad the drum is turned; 0…1 it is swung out; without rounds in it; anything of it away from its place. */
    this.slide = 0; this.turn = 0; this.swing = 0; this.spent = false; this.moving = false; this.told = 0;
    /** The blow: `x` 0…1 and a little below as it swings, `side` −1…1 */
    this.x = 0; this.v = 0; this.side = 0; this.t = NEVER; this.pump = NEVER; this.share = -1; this.open = false; this.sixth = 0; this.live = false;
  }

  /** A shot. @param {number} [side] −1…1 which way it goes aside */
  fired(side = 0) {
    const { def } = this; if (!def) return; this.t = 0; this.live = true; this.side = side; const [push, , w, z] = def.blow;
    const r = Math.sqrt(1 - z * z); this.v += push * w * Math.exp((z / r) * Math.atan2(r, z)) * 1.12;        // reaches about `push`
    if (def.pump) this.pump = -def.pump[0]; if (def.drum) this.sixth = (this.sixth + 1) % 6;
  }

  /** The fore-end is worked without a shot: after the tube was empty. */
  work() { if (this.def?.pump) { this.pump = -0.04; this.live = true; } }

  /** @param {number} dt s @param {number} clip rounds in it @param {number} share of loading, −1: none. Sets the fields above */
  frame(dt, clip, share) {
    this.told = 0; const { def } = this; if (!def) return; const dry = clip === 0 && def.stays === true;
    if (!this.live && share < 0 && this.share < 0 && dry === this.open) return;
    const was = this.share; this.share = share; const past = (s) => was < s && share >= s && was >= 0;
    // ---- the blow, a spring
    const [, , w, z] = def.blow; let left = Math.min(dt, 0.1); while (left > 1e-5) { const h = Math.min(left, 1 / 90); left -= h; this.v += (-w * w * this.x - 2 * z * w * this.v) * h; this.x += this.v * h; }
    if (Math.abs(this.x) < 0.004 && Math.abs(this.v) < 0.05) { this.x = this.v = 0; }
    this.t += dt; let slide = 0; let moving = false;
    if (def.cycle) {
      const x = this.t / def.cycle; if (x < 1) { slide = x < 0.35 ? x / 0.35 : dry ? 1 : 1 - (x - 0.35) / 0.65; moving = true; } else if (dry) { slide = 1; moving = true; }
      if (share >= PULL[0]) { const k = share < PULL[1] ? smooth(PULL[0], PULL[1], share) : 1 - (share - PULL[1]) / (PULL[2] - PULL[1]); slide = Math.max(0, share < PULL[1] ? Math.max(slide, k) : k); moving = true; }
      if (past(PULL[0]) && !dry) this.told |= TOLD.pull; if (past(PULL[1])) this.told |= TOLD.rack; if (past(0.2)) this.told |= TOLD.magOut; if (past(0.74)) this.told |= TOLD.magIn;
      if (share > 0.18 && share < 0.76) moving = true;
    }
    if (def.pump) {
      if (this.pump < NEVER) {
        const before = this.pump; const p = this.pump += dt; const [, back, rest, forth] = def.pump; moving = true;
        slide = p < 0 ? 0 : p < back ? smooth(0, back, p) : p < back + rest ? 1 : 1 - smooth(back + rest, back + rest + forth, p);
        if (before < back * 0.6 && p >= back * 0.6) this.told |= TOLD.back; if (before < back + rest + forth * 0.7 && p >= back + rest + forth * 0.7) this.told |= TOLD.forth; if (p > back + rest + forth) this.pump = NEVER;
      }
      if (past(0.86)) this.told |= TOLD.round;
    }
    if (def.drum) {
      const turn = smooth(0, 1, this.t / def.drum); this.turn = (this.sixth - 1 + turn) * TURN; if (this.t < def.drum) moving = true; else this.turn = this.sixth * TURN;
      this.swing = share < 0 ? 0 : smooth(...DRUM.open, share) * (1 - smooth(...DRUM.close, share)); this.spent = share >= DRUM.empty && share < DRUM.full; if (this.swing > 0) moving = true;
      if (past(DRUM.open[0])) this.told |= TOLD.open; if (past(DRUM.empty)) this.told |= TOLD.empty; if (past(DRUM.full)) this.told |= TOLD.round; if (past(DRUM.close[1])) this.told |= TOLD.close;
    }
    if (share < 0 && was >= 0) { if (def.cycle && was < PULL[1] && was > 0.8) this.told |= TOLD.rack; if (def.drum && was < DRUM.close[1] && was > 0.75) this.told |= TOLD.close; }      // the last steps of a slow picture
    this.open = dry; this.slide = slide * (def.travel ?? 0); this.moving = moving; this.live = (moving && !(dry && this.t > 0.4 && share < 0)) || this.x !== 0 || this.v !== 0 || this.pump < NEVER;
  }

  /** Forgets everything: another weapon, or he has let go of it. */
  rest() { this.t = this.pump = NEVER; this.x = this.v = this.slide = this.swing = 0; this.share = -1; this.live = this.moving = this.spent = this.open = false; }
}
