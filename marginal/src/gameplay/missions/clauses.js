/**
 * What runs beside the steps of a mission: a clock, a meter that goes down, a vehicle that must last. A step begins one with `begin: { name: { do, … } }`, a later
 * one ends it with `end: [name]`. Three-free. Each: `args` for the validator, `create(o, run)` → `{ tick(h), impact?(vehicle, dv, other), hud(), keep(), restore(kept) }`.
 * `hud()` → `{ timer }` or `{ meter: { label, value } }`; `keep()` → what a checkpoint saves of it, plain JSON.
 */
const clamp01 = (v) => Math.min(Math.max(v, 0), 1);

/** What spoils what: change of speed in a blow (m/s) from which it counts, loss per m/s beyond, m/s² sideways and along that are borne, loss per second and m/s² beyond. */
export const CARE = {
  cargo: { blow: 1.1, per: 0.055, side: 4.6, sideways: 0.022, along: 6.5, lengthways: 0.012 },
  comfort: { blow: 0.7, per: 0.075, side: 3.4, sideways: 0.034, along: 4.2, lengthways: 0.026 },
  paint: { blow: 0.9, per: 0.11, side: Infinity, sideways: 0, along: Infinity, lengthways: 0 },
};

/** How a vehicle is thrown about: speed sideways and along, smoothed over a fifth of a second. */
export class Sway {
  constructor() { this.side = 0; this.along = 0; this.heading = null; this.speed = 0; }

  tick(h, heading, speed) {
    if (this.heading !== null) {
      const turn = Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading)) / h;
      const k = Math.min(1, h * 5);
      this.side += (Math.abs(turn * speed) - this.side) * k;
      this.along += (Math.abs(speed - this.speed) / h - this.along) * k;
    }
    this.heading = heading; this.speed = speed;
  }
}

export const CLAUSES = {
  /** A clock that runs down. `seconds`, or `par: { from, to: [spots], factor, plus }`: the time the streets need, times `factor`, plus so many seconds a stop. */
  timer: {
    args: { seconds: 'number', par: 'par', stops: 'steps', least: 'number', fail: 'text!' },
    create(o, run) {
      let left = o.seconds ?? run.stage.par(o.par);
      const all = left;
      return {
        tick(h) { left -= h; if (left <= 0) run.fail(o.fail); },
        hud: () => ({ timer: Math.max(left, 0) }),
        keep: () => ({ left, all }),
        /** Never less than what the rest of the way needs, or a late checkpoint could not be won: `stops` are the steps that go to the places of `par.to`. */
        restore(k, step) {
          const i = o.stops?.indexOf(step) ?? -1; const rest = o.par && i > 0 ? run.stage.par({ ...o.par, from: o.par.to[i - 1], to: o.par.to.slice(i) }) : 0;
          left = Math.min(all, Math.max(k.left, rest, o.least ?? 60));
        },
        get left() { return left; },
      };
    },
  },

  /** Cargo, comfort or paint: goes down with blows and hard driving of one vehicle; empty is the end. `ease`: a factor on every loss, for a drive that is a chase as well. */
  care: {
    args: { vehicle: 'vehicle!', kind: 'care!', label: 'text!', fail: 'text!', hurts: 'line', ease: 'number' },
    create(o, run) {
      const K = CARE[o.kind];
      let left = 1; const sway = new Sway(); let quiet = 0; let since = 9; let worst = 0;
      const lose = (by) => {
        by *= o.ease ?? 1; left = clamp01(left - by);
        if (by > 0.03 && quiet <= 0 && o.hurts) { quiet = 9; run.say(o.hurts); }
        if (left <= 0) run.fail(o.fail);
      };
      return {
        tick(h) {
          quiet -= h; since += h;
          const v = run.stage.vehicle(o.vehicle);
          if (!v || run.stage.me().vehicle !== v) { sway.heading = null; sway.side = sway.along = 0; return; }
          sway.tick(h, run.stage.headingOf(v), v.state.speed);
          if (v.state.onGround < 2) return;
          const over = Math.max(sway.side - K.side, 0) * K.sideways + Math.max(Math.min(sway.along, 12) - K.along, 0) * K.lengthways;
          if (over > 0) lose(over * h);
        },
        /** One crash comes as several blows in a row: only the worst of them counts. */
        impact(vehicle, dv) {
          if (vehicle !== run.stage.vehicle(o.vehicle)) return;
          if (since > 0.5) worst = K.blow;
          since = 0; if (dv <= worst) return;
          const cost = (v) => Math.min((v - K.blow) * K.per, 0.45); const by = cost(dv) - cost(worst); worst = dv; lose(by);
        },
        hud: () => ({ meter: { label: o.label, value: left } }),
        keep: () => ({ left }),
        restore(k) { left = Math.max(k.left, 0.35); },
        get left() { return left; },
      };
    },
  },

  /** A vehicle, somebody else's or his own, that must not be wrecked. */
  protect: {
    args: { vehicle: 'vehicle!', label: 'text!', fail: 'text!', least: 'number' },
    create(o, run) {
      const least = o.least ?? 0.25;
      const share = () => { const v = run.stage.vehicle(o.vehicle); return !v ? 1 : v.alive ? clamp01((v.state.health - least) / (1 - least)) : 0; };
      return { tick() { if (share() <= 0) run.fail(o.fail); }, hud: () => ({ meter: { label: o.label, value: share() } }), keep: () => ({}), restore() {}, get left() { return share(); } };
    },
  },
};
