/**
 * The verbs of a mission: what the player has to do in a step. Three-free; everything outside comes through `run.stage` (stage.js in the game, a stand-in in the tests).
 *
 * Each verb: `args` — names and kinds for the validator, `!` = needed — and `create(o, run)` → an object with
 *   `tick(h)` → true when it is done;  `target()` → `{ x, z, y?, r?, foot?, near? }` or null, for marker and route;  `hud()` → `{ text?, vars?, meter?, timer? }` over the
 *   objective of the step;  `skip()` puts the world as if it had been done;  `end()` cleans up, done or not;  `impact(vehicle, dv, other)`.
 */
const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const STILL = 1.2;                       // m/s: a vehicle below this stands
const A = {}; const B = {};              // where a vehicle is, for a moment
const STRAYED = 220;                     // m from the vehicle he needs: the job is lost

/** He needs a certain vehicle and is not in it: where to go, and when it is too late. @returns {object|null} the vehicle that he sits in */
function needs(o, run, state) {
  const v = run.stage.vehicle(o.vehicle);
  const me = run.stage.me();
  if (v && me.vehicle === v) { state.out = false; return v; }
  state.out = true;
  const p = run.stage.whereis(o.vehicle, A);
  if (p && dist(me, p) > STRAYED) run.fail('missions.fail.strayed');
  return null;
}
const back = (o, run) => ({ text: 'missions.do.back', vars: run.names(o.vehicle) });
const toVehicle = (o, run) => { const p = run.stage.whereis(o.vehicle); return p && { ...p, r: 2.5, over: true }; };

/** Points passed one after the other, each within `r`; for races, laps and tails. */
export class Gates {
  constructor(points, r, laps = 1) { Object.assign(this, { points, r, laps, next: 0, lap: 0 }); }
  /** How far on: whole gates, and the part of the way to the next. */
  progress(p) {
    const n = this.points.length; const a = this.points[(this.next + n - 1) % n]; const b = this.points[this.next % n];
    const part = this.done ? 0 : clamp01(1 - dist(p, b) / Math.max(dist(a, b), 1));
    return this.lap * n + this.next + part;
  }
  pass(p) {
    if (this.done || dist(p, this.points[this.next]) > this.r) return false;
    this.next++;
    if (this.next === this.points.length) { this.lap++; if (this.lap < this.laps) this.next = 0; }
    return true;
  }
  get done() { return this.lap >= this.laps; }
}

/** A talk at the window: the vehicle stands, somebody walks to it, he stays at the wheel. Whoever finds no way within nine seconds is there when the picture of the talk opens. */
function atWindow(o, run) {
  const { stage } = run; const s = {}; let scene = null; let sent = false; let t = 0;
  return {
    tick(h) {
      if (scene) return scene.done;
      const v = needs(o, run, s); if (!v) return false;
      if (Math.abs(v.state.speed) > STILL) { t = 0; if (sent) { sent = false; stage.send(o.with, null); } return false; }
      const at = stage.window(o.vehicle, o.side); if (!sent) { sent = true; stage.send(o.with, at, 2.3); }
      t += h; const who = stage.actor(o.with);
      if (!who || (dist(who, at) > 0.9 && t < 9) || (run.talking && t < 9)) return false;
      stage.stand(o.with, at); scene = run.scene(o.lines, o.with, o.vehicle); return false;
    },
    target: () => { if (scene) return null; if (s.out) return toVehicle(o, run); const { x, y, z } = stage.actor(o.with); return { x, y, z, r: 1.2, over: true, straight: true }; },
    hud: () => (scene ? null : s.out ? back(o, run) : { text: t > 0 ? 'missions.do.window' : 'missions.do.still' }),
    skip() { scene?.stop(); }, end() { scene?.stop(); },
  };
}

export const VERBS = {
  /** To a place: `by` foot, any, or in the vehicle `vehicle`; it has to stop there unless `stop: false`. */
  go: {
    args: { to: 'spot!', by: 'by', vehicle: 'vehicle', r: 'number', stop: 'boolean' },
    create(o, run) {
      const s = {}; const r = o.r ?? (o.vehicle ? 14 : 5); const at = run.stage.spot(o.to);
      return {
        tick() {
          const me = run.stage.me();
          if (o.vehicle && !needs(o, run, s)) return false;
          if (dist(me, at) > r) return false;
          if (o.by === 'foot' && me.vehicle) return false;
          return o.stop === false || !me.vehicle || Math.abs(me.speed) < STILL;
        },
        target: () => (s.out ? toVehicle(o, run) : { ...at, r, foot: o.by === 'foot' && !run.stage.me().vehicle }),
        hud: () => (s.out ? back(o, run) : o.by === 'foot' && run.stage.me().vehicle && dist(run.stage.me(), at) < r + 30 ? { text: 'missions.do.out' } : null),
        skip: () => run.stage.put(at, o.vehicle ?? null),
      };
    },
  },

  /** Into a vehicle that waits for him. */
  enter: {
    args: { vehicle: 'vehicle!' },
    create: (o, run) => ({ tick: () => { const v = run.stage.vehicle(o.vehicle); return Boolean(v) && run.stage.me().vehicle === v; }, target: () => toVehicle(o, run), skip: () => run.stage.seat(o.vehicle) }),
  },

  /** Out of the vehicle he sits in. */
  leave: { args: {}, create: (o, run) => ({ tick: () => !run.stage.me().vehicle, skip: () => run.stage.unseat() }) },

  /**
   * Bring the vehicle he drives to a stand, anywhere, for so many seconds; `show`: an arrow over somebody he should look at meanwhile.
   * `within`, `else`: he has so many seconds to stand; who drives on goes to that step instead.
   */
  halt: {
    args: { vehicle: 'vehicle!', seconds: 'number', show: 'actor', within: 'number', else: 'step' },
    create(o, run) {
      const s = {}; let t = 0; let spent = 0;
      return {
        tick(h) {
          const v = needs(o, run, s); t = v && Math.abs(v.state.speed) < STILL ? t + h : 0; spent += h;
          if (t >= (o.seconds ?? 1)) return true;
          // Whoever stands when the time is up has stopped in time.
          if (o.within && spent >= o.within && t === 0) { run.turnTo(o.else); return true; }
          return false;
        },
        target: () => { if (s.out) return toVehicle(o, run); if (!o.show) return null; const { x, y, z } = run.stage.actor(o.show); return { x, y, z, r: 1.2, over: true, straight: true }; }, hud: () => (s.out ? back(o, run) : o.within ? { timer: Math.max(o.within - spent, 0) } : null), skip() {},
      };
    },
  },

  /** To somebody, and a talk with him. The controls are away while they speak. `comes`: he walks to the window of the vehicle, on its left or right `side`, and the player stays at the wheel. */
  talk: {
    args: { with: 'actor!', lines: 'lines!', r: 'number', by: 'by', comes: 'boolean', vehicle: 'vehicle', side: 'side' },
    create(o, run) {
      if (o.comes) return atWindow(o, run);
      let scene = null; const r = o.r ?? 3.2;
      const near = () => { const a = run.stage.actor(o.with); const me = run.stage.me(); return a && !me.vehicle && !me.busy && dist(me, a) < r; };
      return {
        tick() { if (!scene) { if (near()) scene = run.scene(o.lines, o.with); return false; } return scene.done; },
        target: () => { if (scene) return null; const { x, y, z } = run.stage.actor(o.with); return { x, y, z, r: 1.4, foot: !run.stage.me().vehicle }; },
        hud: () => (!scene && run.stage.me().vehicle && dist(run.stage.me(), run.stage.actor(o.with)) < 30 ? { text: 'missions.do.out' } : null),
        skip() { scene?.stop(); }, end() { scene?.stop(); },
      };
    },
  },

  /** Carry things on foot: from a pile into a vehicle, or with `unload` out of the vehicle to a place. */
  load: {
    args: { vehicle: 'vehicle!', pile: 'spot!', count: 'number!', unload: 'boolean' },
    create(o, run) {
      const { stage } = run; const pile = stage.pile(stage.spot(o.pile), o.unload ? 0 : o.count);
      let done = 0; let carrying = false; const uses = [];
      const van = () => stage.back(o.vehicle);
      const take = () => { if (carrying || done >= o.count) return; carrying = true; if (!o.unload) pile.set(o.count - done - 1); stage.carry(true); };
      const give = () => { if (!carrying) return; carrying = false; done++; if (o.unload) pile.set(done); stage.carry(false); stage.sound('thump', stage.me()); };
      const on = (get, prompt, run2, when) => uses.push(stage.use({ get position() { return get(); } }, prompt, run2, when));
      on(o.unload ? van : () => pile.at, 'missions.use.take', take, () => !carrying && done < o.count);
      on(o.unload ? () => pile.at : van, 'missions.use.put', give, () => carrying);
      return {
        tick() {
          const v = stage.vehicle(o.vehicle); const me = stage.me();
          if (carrying && me.vehicle) { carrying = false; stage.carry(false); if (!o.unload) pile.set(o.count - done); }
          if (v && dist(stage.whereis(o.vehicle, A), pile.at) > 60) run.fail('missions.fail.strayed');
          return done >= o.count;
        },
        target: () => { const p = (o.unload ? !carrying : carrying) ? van() : pile.at; return { ...p, r: 1.2, foot: true, over: true }; },
        hud: () => ({ text: carrying ? (o.unload ? 'missions.do.down' : 'missions.do.into') : undefined, vars: { n: done, of: o.count, ...run.names(o.vehicle) } }),
        skip() { done = o.count; pile.set(o.unload ? o.count : 0); },
        end() { for (const u of uses) u(); if (carrying) stage.carry(false); if (!o.unload || !o.keep) pile.remove(); },
      };
    },
  },

  /** Stop near somebody, who comes and takes a part of the load. */
  handover: {
    args: { vehicle: 'vehicle!', with: 'actor!', to: 'spot!', r: 'number', seconds: 'number', lines: 'lines' },
    create(o, run) {
      const { stage } = run; const s = {}; const at = stage.spot(o.to); const r = o.r ?? 16; const all = o.seconds ?? 2.5; let t = 0; let wait = 0; let said = false; let sent = false;
      return {
        tick(h) {
          const v = needs(o, run, s); if (!v) return false;
          const there = dist(stage.whereis(o.vehicle, A), at) < r;
          if (!there || Math.abs(v.state.speed) > STILL) { t = wait = 0; if (sent && !there) { sent = false; stage.send(o.with, null); } return false; }
          if (!sent) { sent = true; stage.send(o.with, stage.back(o.vehicle)); }
          if (!said) { said = true; if (o.lines) run.say(o.lines); }
          // Whoever takes it has to be there; somebody who finds no way is not waited for longer than eight seconds.
          t = Math.min(t + h, all); wait += h; const who = stage.actor(o.with); const b = stage.back(o.vehicle);
          if (t < all || (who && b && dist(who, b) > 2.6 && wait < 8)) return false;
          stage.sound('thump', stage.me()); return true;
        },
        target: () => (s.out ? toVehicle(o, run) : { ...at, r }),
        hud: () => (s.out ? back(o, run) : t > 0 ? { text: 'missions.do.handing', meter: { label: 'missions.meter.handing', value: clamp01(t / all) } } : null),
        skip: () => stage.put(at, o.vehicle),
        end() { stage.send(o.with, null); },
      };
    },
  },

  /** Take something that lies somewhere. */
  pickup: {
    args: { at: 'spot!', item: 'item', prompt: 'text' },
    create(o, run) {
      const at = run.stage.spot(o.at); let got = false; const thing = run.stage.pile(at, 1, o.item ?? 'folder');
      const off = run.stage.use({ position: at }, o.prompt ?? 'missions.use.take', () => { got = true; thing.set(0); run.stage.sound('cloth', at); });
      return { tick: () => got, target: () => ({ ...at, r: 1.2, foot: true, over: true }), skip() { got = true; }, end() { off(); thing.remove(); } };
    },
  },

  /** Get rid of them: of scripted cars (`from`), or of the police (`heat: true`). `mild`: they do not ram, only box in; `until`: after so many seconds they let him go; `signal`: the first of them gives two long flashes and a short one. */
  escape: {
    args: { from: 'drivers', heat: 'boolean', vehicle: 'vehicle', far: 'number', seconds: 'number', easier: 'number', fail: 'text', mild: 'boolean', until: 'number', signal: 'boolean' },
    create(o, run) {
      const { stage } = run; const far = o.far ?? 150; const need = o.seconds ?? 6; let free = 0; let held = 0; let t = 0; let told = false; const s = {};
      let left = o.from ? [...o.from] : [];
      const near = () => { const me = stage.me(); let d = Infinity; for (let i = 0; i < left.length; i++) { const p = stage.whereis(left[i], A); if (p) d = Math.min(d, dist(me, p)); } return d; };
      let gap = 0;
      return {
        tick(h) {
          t += h;
          if (o.heat) return t > 1 && stage.heat() === 0;
          if (o.vehicle) needs(o, run, s);
          const me = stage.me();
          for (let i = left.length - 1; i >= 0; i--) {
            const v = stage.vehicle(left[i]); if (!v) continue;
            if (!v.alive || v.state.wrecked) left.splice(i, 1); else if (dist(me, stage.whereis(left[i], A)) > far * 1.8) { stage.dismiss(left[i]); left.splice(i, 1); }
          }
          if (o.signal && !told && t > 1.2) { told = true; stage.signal?.(o.from[0]); }
          if (o.until && t > o.until) { for (const k of left) stage.dismiss(k); return true; }
          // They tire: after a while they are a little slower every second.
          if (left.length) stage.chase(left, me.vehicle ?? me, Math.max(0.6, 1 - Math.max(0, t - (o.easier ?? 75)) / 240), Boolean(o.mild));
          gap = near();
          held = gap < 6.5 && Math.abs(me.speed) < 1.6 ? held + h : Math.max(0, held - h * 2);
          if (held > 4.5) { run.fail(o.fail ?? 'missions.fail.caught'); return false; }
          free = gap > far ? free + h : Math.max(0, free - h * 2);
          return !left.length || free >= need;
        },
        target: () => (s.out ? toVehicle(o, run) : null),
        hud: () => (s.out ? back(o, run) : o.heat ? null : held > 1 ? { text: 'missions.do.boxed', meter: { label: 'missions.meter.lead', value: clamp01(1 - held / 4.5) } } : { meter: { label: 'missions.meter.lead', value: free > 0 ? 0.6 + 0.4 * clamp01(free / need) : 0.6 * clamp01(gap / far) } }),
        skip() { for (const k of left) stage.dismiss(k); left = []; },
        end() { for (const k of o.from ?? []) stage.dismiss(k); },
      };
    },
  },

  /** Stay behind a vehicle, neither too near nor too far, until it has reached the end of its way. */
  follow: {
    args: { target: 'driver!', route: 'spots!', near: 'number', far: 'number', speed: 'number', grace: 'number', tooNear: 'text', tooFar: 'text' },
    create(o, run) {
      const { stage } = run; const near = o.near ?? 16; const far = o.far ?? 90; const grace = o.grace ?? 5; let seen = 0; let lost = 0; let i = 0; let going = false;
      const stops = o.route.map((q) => stage.spot(q));
      return {
        tick(h) {
          const v = stage.vehicle(o.target); if (!v) return false; if (!v.alive) { run.fail(o.tooFar ?? 'missions.fail.lost'); return false; }
          if (!going) { going = true; stage.drive(o.target, stops[i], { speed: o.speed ?? 45 }); }
          if (stage.arrived(o.target)) { i++; going = false; if (i >= stops.length) return true; }
          const d = dist(stage.me(), stage.whereis(o.target, B));
          seen = d < near ? seen + h : Math.max(0, seen - h * 0.5); lost = d > far ? lost + h : Math.max(0, lost - h);
          if (seen > grace) run.fail(o.tooNear ?? 'missions.fail.noticed'); else if (lost > grace * 1.6) run.fail(o.tooFar ?? 'missions.fail.lost');
          return false;
        },
        target: () => { const p = stage.whereis(o.target); return p && { ...p, r: 2.5, over: true, straight: true }; },
        hud: () => ({ text: seen > 0.6 ? 'missions.do.tooNear' : lost > 0.6 ? 'missions.do.tooFar' : undefined, meter: { label: 'missions.meter.cover', value: clamp01(1 - Math.max(seen / grace, lost / (grace * 1.6))) } }),
        skip() {}, end() { stage.dismiss(o.target); },
      };
    },
  },

  /** Through the gates before the others. */
  race: {
    args: { gates: 'spots!', rivals: 'drivers!', r: 'number', laps: 'number', place: 'number', speed: 'number', vehicle: 'vehicle' },
    create(o, run) {
      const { stage } = run; const points = o.gates.map((q) => stage.spot(q)); const r = o.r ?? 14; const mine = new Gates(points, r, o.laps); let home = 0; const s = {};
      const them = o.rivals.map((k, n) => ({ k, g: new Gates(points, r * 1.6, o.laps), going: -1, done: false, speed: (o.speed ?? 80) * (1 - 0.05 * n) }));
      const rank = () => { const me = mine.progress(stage.me()); return 1 + them.filter((c) => c.done || (!c.gone && c.g.progress(stage.whereis(c.k) ?? points[0]) > me)).length; };
      return {
        tick() {
          if (o.vehicle) needs(o, run, s);
          for (const c of them) {
            const v = stage.vehicle(c.k); if (!v) continue; if (!v.alive || v.state.wrecked) { c.gone = true; continue; } if (c.done) continue;
            c.g.pass(stage.whereis(c.k, B)); const at = c.g.lap * points.length + c.g.next;
            if (c.g.done) { c.done = true; home++; } else if (at !== c.going || stage.arrived(c.k)) { c.going = at; stage.drive(c.k, points[c.g.next], { speed: c.speed, lawful: false }); }
          }
          if (home >= (o.place ?? 1)) { run.fail('missions.fail.beaten'); return false; }
          if (stage.me().vehicle && mine.pass(stage.me())) stage.sound('ui.ping');
          return mine.done;
        },
        target: () => (s.out ? toVehicle(o, run) : mine.done ? null : { ...points[mine.next], r }),
        hud: () => ({ vars: { place: rank(), of: them.length + 1, gate: Math.min(mine.next + 1, points.length), gates: points.length, lap: Math.min(mine.lap + 1, mine.laps), laps: mine.laps } }),
        skip() {}, end() { for (const c of them) stage.dismiss(c.k); },
      };
    },
  },

  /** Laps against a time: the first gate is the line; the clock starts when he crosses it. Too slow: again, `tries` times. */
  lap: {
    args: { gates: 'spots!', under: 'number!', r: 'number', tries: 'number', vehicle: 'vehicle' },
    create(o, run) {
      const { stage } = run; const points = o.gates.map((q) => stage.spot(q)); const r = o.r ?? 16; let t = -1; let next = 0; let tries = 0; let best = Infinity; const s = {};
      return {
        tick(h) {
          if (o.vehicle) needs(o, run, s);
          if (t >= 0) t += h;
          if (!stage.me().vehicle || dist(stage.me(), points[next]) > r) return false;
          if (next === 0) {
            if (t > 0) { best = Math.min(best, t); stage.sound('ui.ping'); if (t <= o.under) { run.note('lap', t); return true; } if (++tries >= (o.tries ?? 3)) { run.fail('missions.fail.slow'); return false; } }
            t = 0;
          }
          next = (next + 1) % points.length;
          return false;
        },
        target: () => (s.out ? toVehicle(o, run) : { ...points[next], r }),
        hud: () => ({ timer: t < 0 ? o.under : Math.max(o.under - t, 0), vars: { best: Number.isFinite(best) ? best.toFixed(1) : '–', under: o.under } }),
        skip() {},
      };
    },
  },

  /** Stop a vehicle that runs: ram it until its bar is empty, before it gets where it wants. */
  stop: {
    args: { target: 'driver!', to: 'spot!', speed: 'number', least: 'number', fail: 'text', far: 'number' },
    create(o, run) {
      const { stage } = run; const to = stage.spot(o.to); const least = o.least ?? 0.35; let going = false; let lost = 0;
      const share = () => { const v = stage.vehicle(o.target); return v?.alive ? clamp01((v.state.health - least) / (1 - least)) : 0; };
      return {
        tick(h) {
          const v = stage.vehicle(o.target); if (!v) return false;
          if (!v.alive || share() <= 0) { stage.halt(o.target); return true; }
          if (!going) { going = true; stage.drive(o.target, to, { speed: o.speed ?? 85, lawful: false }); }
          if (stage.arrived(o.target) || dist(stage.whereis(o.target, B), to) < 12) { run.fail(o.fail ?? 'missions.fail.away'); return false; }
          lost = dist(stage.me(), stage.whereis(o.target, B)) > (o.far ?? 260) ? lost + h : 0;
          if (lost > 5) run.fail('missions.fail.lost');
          return false;
        },
        target: () => { const p = stage.whereis(o.target); return p && { ...p, r: 2.5, over: true, straight: true }; },
        hud: () => ({ meter: { label: 'missions.meter.target', value: share() } }), skip() { stage.halt(o.target); },
      };
    },
  },

  /** On foot past guards who see what stands in their cone. */
  sneak: {
    args: { to: 'spot!', guards: 'guards!', r: 'number', fail: 'text' },
    create(o, run) {
      const { stage } = run; const at = stage.spot(o.to); let alarm = 0;
      const guards = o.guards.map((g) => stage.guard(g));
      return {
        tick(h) {
          const me = stage.me(); let most = 0;
          for (const g of guards) most = Math.max(most, sees(g, me, (a, b) => stage.sight(a, b)));
          alarm = most > 0 ? Math.min(alarm + most * h, 1) : Math.max(alarm - h * 0.3, 0);
          if (alarm >= 1) { run.fail(o.fail ?? 'missions.fail.seen'); return false; }
          return !me.vehicle && dist(me, at) < (o.r ?? 1.8);
        },
        target: () => ({ ...at, r: o.r ?? 1.8, foot: true }),
        hud: () => ({ text: alarm > 0.3 ? 'missions.do.hide' : undefined, meter: { label: 'missions.meter.alarm', value: 1 - alarm } }),
        skip: () => stage.put(at, null), end() { for (const g of guards) g.remove(); },
      };
    },
  },

  /** He decides. The id of the answer becomes a flag of the save, `<mission>.<flag>`; an option may lead to another step with `then`. */
  choice: {
    args: { ask: 'text!', options: 'options!', flag: 'flag!', look: 'look' },
    create(o, run) {
      let answer = null; let asked = false;
      return { tick() { if (!asked) { asked = true; run.stage.choose(o.ask, o.options, o.look).then((id) => { answer = id; }); } if (answer === null) return false; run.choose(o.flag, answer, o.options.find((q) => q.id === answer)?.then); return true; }, skip() { answer ??= o.options[0].id; run.choose(o.flag, answer, o.options.find((q) => q.id === answer)?.then); } };
    },
  },

  /** Black, and it is later, or somewhere else. The checkpoint fields of the step say where he stands afterwards; `caption` is what the black shows. */
  cut: {
    args: { caption: 'text', seconds: 'number', to: 'put!' },
    create(o, run) {
      let done = false; let started = false;
      return { tick() { if (!started) { started = true; run.cut(o).then(() => { done = true; }); } return done; }, skip() {} };
    },
  },

  /** So many seconds; `show`: an arrow over somebody. */
  wait: { args: { seconds: 'number!', show: 'actor' }, create(o, run) { let t = 0; return { tick: (h) => (t += h) >= o.seconds, target: () => { if (!o.show) return null; const { x, y, z } = run.stage.actor(o.show); return { x, y, z, r: 1.2, over: true, straight: true }; }, skip() { t = Infinity; } }; } },
};

/**
 * How strongly a guard sees somebody, per second, 0 for not at all: full close by, a third at the edge of his cone; half as far when he crouches; closer than 1.6 m always.
 * @param {{ x: number, z: number, heading: number, range: number, angle: number }} g `angle`: half cone, rad @param {{ x: number, z: number, crouching?: boolean }} me @param {(a, b) => boolean} clear is nothing between
 */
export function sees(g, me, clear) {
  const d = dist(g, me); const range = g.range * (me.crouching ? 0.55 : 1);
  if (d > range) return 0;
  const off = Math.atan2(me.x - g.x, g.z - me.z) - g.heading;
  if (d > 1.6 && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > g.angle) return 0;
  return clear(g, me) ? 0.6 + 1.4 * (1 - d / range) : 0;
}
