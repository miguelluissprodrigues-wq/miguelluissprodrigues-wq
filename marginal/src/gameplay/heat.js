/**
 * heat — the alert (GAME_DESIGN 5, 7.4, 7.11; exact API in docs/systems/heat.md): which crimes somebody in authority knows of, the
 * level 0…5, "seen" and "search", the bar and the zone, and the slips after an arrest or a knock-out.
 *
 * Public: `level`, `state`, `bar`, `zone`, `add`, `sight`, `clear`, `setFloor`, `lock`, `respray`, `hide`, `charge`, `paper`, `say`, `ask`, `badge`, `setBadge`, `owed`.
 * Emits `heat:change { level, prev, reason }`, `heat:state { state }`, `heat:crime { kind, x, z, seen, level }`, `heat:report { kind, x, z }`, `badge:change { eyes, prev, standing, reason, by }`, `badge:suspended {}`, and `crime` for what is done to the police.
 * Consumes `crime`, `vehicle:impact`, `vehicle:wrecked`, `player:down`, `game:ready`, `game:teleport`.
 * Peers, all null-checked: `police player vehicles traffic economy combat ui map audio`. No quality knobs. Not saved.
 */
import { ALIASES, BY_SEVERITY, CRIMES, HEAT, SAME } from '../content/police.js';
import { Badge } from './heat/badge.js';
import { DrivingWatch } from './heat/driving.js';
import { HeatHud } from './heat/hud.js';
import { HeatState, Reports } from './heat/state.js';
import { STRINGS } from './heat/strings.js';

const PAST = 6;                              // ticks of speed kept, to know who drove into whom
const EARS = 48;                             // m within which somebody at the wheel notices a crime
const at = { x: 0, y: 0, z: 0 }; const vel = { x: 0, y: 0, z: 0 };

export default function create(ctx) {
  const { events, world } = ctx;
  let started = false; let hud = null; let quiet = false; let told = ''; let number = 0;
  let duty = null;                           // somebody he has hit: `{ x, z, t, still }`
  let blows = []; let recent = [];
  const past = new Map();                    // vehicle → { x, z: last speeds, i }
  const { systems } = ctx;
  const own = () => systems.player?.vehicle ?? null;
  const where = () => systems.player?.position ?? ctx.game?.subject?.() ?? at;
  const isPolice = (v) => Boolean(v && (systems.police?.unitOf?.(v) || v.spec?.service === 'police'));
  const isOfficer = (o) => Boolean(o && systems.police?.isOfficer?.(o));

  const machine = new HeatState({
    onChange(level, prev, reason) {
      events.emit('heat:change', { level, prev, reason });
      if (level > prev && CRIMES[reason]) { why = reason; whyFor = 6; } else if (!level) whyFor = 0;
      if (!level && prev && reason !== 'arrest' && reason !== 'down' && reason !== 'warning' && reason !== 'badge') heat.say(null, reason === 'escaped' ? 'heat.escaped' : 'heat.cleared', 3);
      if (!level) { reports.clear(); blows = []; duty = null; recent = []; watch.quiet.clear(); }
    },
  });
  const reports = new Reports((r) => { events.emit('heat:report', { kind: r.kind, x: r.x, z: r.z }); commit(r.kind, r, false); });
  const watch = new DrivingWatch(world, (s, g) => systems.traffic?.signalState?.(s, g) ?? 'green', (kind) => { if (systems.police?.sees) commit(kind, where(), true); });

  let badge = null;                          // `Badge` while he plays the one with the badge
  function watched(e) {
    events.emit('badge:change', e); if (e.eyes > e.prev) { whyEyes = ctx.t('heat.badge.line', { n: e.eyes, why: ctx.t('heat.badge.why.' + e.reason) }); eyesFor = 6; }
    if (badge.suspended) events.emit('badge:suspended', {});
  }

  /** The police know of it now. */
  function commit(kind, { x, z }, seen) {
    const now = ctx.time.now;
    recent = recent.filter((r) => now - r.t < SAME.seconds);
    const c = CRIMES[kind];
    // Whoever carries the badge is never chased, he is watched (docs/STORY.md 6).
    if (badge && !badge.suspended && machine.locked === null && !machine.floor) { if (!recent.some((r) => r.kind === kind)) { recent.push({ kind, x, z, t: now }); badge.crime(kind, seen); } return machine.level; }
    if (!c.police && recent.some((r) => r.kind === kind && Math.hypot(r.x - x, r.z - z) < SAME.metres)) return machine.level;
    recent.push({ kind, x, z, t: now });
    const level = machine.crime(kind, { x, z, seen });
    events.emit('heat:crime', { kind, x, z, seen, level });
    return level;
  }

  /** Something was done at a place. Who knows? */
  function happened(kind, o, { told: known = false, sure = false } = {}) {
    const c = CRIMES[kind];
    const p = where();
    const { police } = systems;
    const near = Math.hypot(p.x - o.x, p.z - o.z) < 50;
    if (c.police || (near && police?.sees)) return void commit(kind, o, Boolean(police?.sees) || c.police === true);
    if (c.patrol) return;
    if (known) { if (Math.hypot(p.x - o.x, p.z - o.z) <= c.gone) commit(kind, o, false); return; }      // who is gone by then has got away with it
    const drivers = systems.traffic?.carsNear?.(o.x, o.z, EARS) ?? [];
    const others = systems.peds ? 0 : (systems.characters?.list ?? []).filter((w) => w.object3D && w !== systems.player?.character && Math.hypot(w.object3D.position.x - o.x, w.object3D.position.z - o.z) < 35).length;
    if ((sure || drivers.length || others) && reports.add({ kind, x: o.x, z: o.z }) && !machine.level) heat.say(null, 'heat.report', 3);
  }

  function onCrime(c) {
    if (quiet || !started || !Number.isFinite(c?.x + c?.z)) return;
    if (isOfficer(c.by) || isOfficer(c.source) || isOfficer(c.actor) || c.npc) return;
    let kind = ALIASES[c.kind] ?? c.kind;
    if (!CRIMES[kind]) kind = BY_SEVERITY[Math.max(1, Math.min(3, Math.round(c.severity ?? 1)))];
    if ((kind === 'carTheft' || kind === 'carjack') && isPolice(c.vehicle)) kind = 'policeCarTheft';
    if ((kind === 'punch' || kind === 'assault') && isOfficer(c.victim)) kind = 'officerPunch';
    happened(kind, c, { told: Boolean(c.witnessed), sure: kind === 'carjack' });
  }

  // ---- collisions -----------------------------------------------------------------------------

  function remember(h) {
    const v = own();
    if (!v || !systems.vehicles) { if (past.size) past.clear(); return; }
    const p = where();
    for (const o of systems.vehicles.list) {
      if (!o.body || (o !== v && Math.abs(o.object3D ? o.object3D.position.x - p.x : 0) > 16)) { past.delete(o); continue; }
      let r = past.get(o);
      if (!r) past.set(o, r = { x: new Float32Array(PAST), z: new Float32Array(PAST), i: 0 });
      const u = o.body.linvel(vel);
      r.x[r.i % PAST] = u.x; r.z[r.i % PAST] = u.z; r.i++;
    }
    if (past.size > 60) past.clear();
  }

  const before = (v) => { const r = past.get(v); if (!r) return [0, 0]; const i = r.i >= PAST ? r.i % PAST : 0; return [r.x[i], r.z[i]]; };

  function onImpact({ vehicle, other, impulse, normal }) {
    const mine = own();
    if (!started || !mine || vehicle !== mine) return;
    const o = other.entity;
    if (other.kind === 'character') {
      if (o && o !== systems.player && !systems.peds && !isOfficer(o)) { vehicle.body.translation(at); happened('hitAndRun', { x: at.x, z: at.z }); }
      return;
    }
    if (other.kind !== 'vehicle' || !o?.spec) return;
    const dv = impulse / Math.min(mine.mass, o.mass);
    const [ax, az] = before(mine); const [bx, bz] = before(o);
    let nx = normal?.x ?? 0; let nz = normal?.z ?? 0;
    if (Math.hypot(nx, nz) < 0.3) { mine.body.translation(at); o.body.translation(vel); nx = vel.x - at.x; nz = vel.z - at.z; }
    const l = Math.hypot(nx, nz) || 1;
    const me = Math.max(0, (ax * nx + az * nz) / l); const him = Math.max(0, -(bx * nx + bz * nz) / l);
    const parting = (bx * nx + bz * nz) / l;                                     // he drives away from me
    if (him > me || me - Math.max(0, parting) < 1) return;                       // it was the other one
    const p = mine.body.translation(at); const place = { x: p.x, z: p.z };
    if (isPolice(o)) {
      if (dv < HEAT.policeFrom) return;
      const now = ctx.time.now;
      blows = blows.filter((t) => now - t < HEAT.hits.seconds); blows.push(now);
      o.lastHitByPlayer = now;
      attack(blows.length >= HEAT.hits.count ? 'policeRammed' : 'policeHit', place);
      return;
    }
    const someone = Boolean(o.driver || o.agent);
    if (dv < (someone ? HEAT.crashFrom : HEAT.parkedFrom) || o.owner === 'player' || o.free) return;
    happened(someone ? 'crash' : 'parkedCar', place, { sure: someone });
    if (someone) duty = { ...place, t: 0, still: 0 };
  }

  /** What is done to the police: they know, and the street hears of it. */
  function attack(kind, place) {
    commit(kind, place, true);
    if (CRIMES[kind].level < 3) return;
    quiet = true;
    try { events.emit('crime', { kind, ...place, severity: 2, witnessed: true }); } finally { quiet = false; }
  }

  /** Has he stayed with somebody he ran into? */
  function duties(h) {
    if (!duty) return;
    const p = where(); const d = Math.hypot(p.x - duty.x, p.z - duty.z);
    duty.t += h;
    if (Math.abs(systems.player?.speed ?? 0) < 1 && d < 30) duty.still += h;
    if (duty.still > HEAT.leave.stop || duty.t > HEAT.leave.seconds) duty = null;
    else if (d > HEAT.leave.metres) { const q = duty; duty = null; happened('hitAndRun', q, { sure: true }); }
  }

  // ---- knocked out ----------------------------------------------------------------------------

  async function onDown() {
    if (systems.police?.arresting) return;                                       // they have him already: `arrest` sees to him, whatever happens meanwhile
    const { level } = machine;
    machine.clear('down');
    const { player, combat } = systems;
    if (combat || !player?.autoRespawn || !hud || !world.anchor('respawn.hospital')) return;
    player.autoRespawn = false;
    const zone = world.zoneAt(player.position.x, player.position.z);
    try {
      if (level) heat.charge(HEAT.fines[1], 'fine');
      heat.charge(HEAT.hospital, 'hospital');
      await heat.paper({ kind: 'hospital', zone, amount: HEAT.hospital }, () => player.respawn('respawn.hospital'));
    } catch (error) { ctx.debug.error('heat', error, 'hospital'); } finally { player.autoRespawn = true; }
  }

  /** See `paper`. */
  async function slip(o, then) {
    const { ui, player } = systems;
    number = (number * 37 + 417) % 9973;
    if (ui?.slip) {
      const lift = await ui.slip({ kind: o.kind, place: o.zone ?? undefined, number, ...(o.kind === 'arrest' ? { heat: o.level, fine: o.amount, weapons: Boolean(o.weapons) } : { bill: o.amount }) });
      try { if (started) await then(); } finally { lift?.(); }
      return;
    }
    if (hud) {
      const { t } = ctx; const euro = (n) => t('heat.slip.euro', { n: ctx.i18n.number?.(n, 0) ?? n });
      const release = player?.lock?.('slip'); const pop = ctx.input.push('dialog');
      const { style } = ctx.canvas;
      style.transition = 'filter .8s'; style.filter = 'grayscale(1)';
      const { scale } = ctx.time; ctx.time.scale = 0.25;
      try {
        await hud.slip({
          title: t(o.kind === 'arrest' ? 'heat.slip.arrest' : 'heat.slip.down'), number: t('heat.slip.number', { n: String(number).padStart(4, '0') }),
          rows: [[t('heat.slip.place'), o.zone ?? t('heat.slip.nowhere')], ...(o.kind === 'arrest' ? [[t('heat.slip.offence'), t('heat.level', { level: o.level })], [t('heat.slip.fine'), euro(o.amount)], [t('heat.slip.weapons'), t(o.weapons ? 'heat.slip.yes' : 'heat.slip.no')]] : [[t('heat.slip.bill'), euro(o.amount)]])],
          go: t('heat.slip.go'),
        });
        if (started) { hud.fade(true); fading = 0.4; await new Promise((resolve) => { faded = resolve; }); }
      } finally { pop(); release?.(); ctx.time.scale = scale; style.filter = ''; style.transition = ''; }
    }
    try { if (started) await then(); } finally { hud?.fade(false); }
  }
  let desk = Promise.resolve();              // the slip before this one

  const heat = {
    id: 'heat',
    /** 0…5 */
    get level() { return machine.level; },
    /** 'clear' | 'seen' | 'search' */
    get state() { return machine.state; },
    /** 1 → 0 while they search. */
    get bar() { return machine.bar; },
    /** `{ x, z, r }` in the search, else null. */
    get zone() { return machine.zone; },
    /** Where they saw him last. */
    get last() { return machine.last; },
    /** Would a stop now be more than a warning? */
    get arrestable() { return machine.level > 1 || machine.arrestable; },
    get mayhem() { return machine.mayhem; },
    /** € he owes while there is no wallet (`economy`). */
    owed: 0,

    /**
     * A crime that the police know of from now on.
     * @param {string} kind of `CRIMES` in src/content/police.js; unknown, or a place that is not finite: `RangeError`
     * @param {{ x?: number, z?: number, seen?: boolean }} [o] default: where the player is, reported and not seen
     * @returns {number} level
     */
    add(kind, o = {}) {
      if (!CRIMES[kind]) throw new RangeError('heat.add: ' + kind);
      const p = where(); const place = { x: o.x ?? p.x, z: o.z ?? p.z };
      if (!Number.isFinite(place.x) || !Number.isFinite(place.z)) throw new RangeError(`heat.add: ${kind} at ${place.x}, ${place.z}`);
      if (CRIMES[kind].police) { attack(kind, place); return machine.level; }
      return commit(kind, place, Boolean(o.seen));
    },
    /** For `police`, every tick: does anybody see him, and where is he? */
    sight(seen, x, z) { machine.sight(seen, x, z); },
    /** Over. `reason`: 'arrest' and 'down' also end floor and lock. */
    clear(reason) { return machine.clear(reason); },
    /** Not below this level, 0…5, until `setFloor(0)`. */
    setFloor(level) { machine.setFloor(level); },
    /** Exactly this level until `lock(null)`. */
    lock(level) { machine.lock(level); },
    /** After new paint. @returns {boolean} whether the alert is over */
    respray() { const ok = machine.respray(); if (ok) systems.police?.forget?.(); return ok; },
    /** He is in a safehouse (true) or has come out. Unseen, up to level 2 it is over at once; above, the search ends three times as fast. */
    hide(on) { machine.hidden = Boolean(on); if (on && machine.state === 'search' && machine.level <= HEAT.respray) machine.clear('safehouse'); },
    /** Take money: from the wallet when there is one. Not finite or below 0: `RangeError`. @returns {number} € */
    charge(amount, reason) {
      if (!Number.isFinite(amount) || amount < 0) throw new RangeError('heat.charge: ' + amount);
      const { economy } = systems;
      if (economy?.spend) economy.spend(amount, { reason, force: true }); else heat.owed += amount;
      return amount;
    },

    /** For `police`: what he sees of an order and of the bar before an arrest, see `HeatHud.notice`; null: nothing. */
    notice(o) { hud?.notice(o); },

    /**
     * For `police`: a question with at most three answers, beside the rest of what they say; null takes it away. The game goes on under it. `value` of the object, 1…0, is what is left of his patience.
     * @param {{ title: string, text: string, answers: { id: string, text: string, hint?: string, vars?: object }[], value?: number, done: (id: string) => void } | null} o
     */
    ask(o) { hud?.ask(o); },
    /** Is a question open? */
    get asking() { return Boolean(hud?.card); },

    /** Suspicion and standing while he plays the badge, see `heat/badge.js`; else null. */
    get badge() { return badge; },
    /** He takes up the badge, or lays it down. @param {null | { eyes?: number, standing?: number } | object} o null; numbers to begin with; or what `badge.serialize()` gave @param {boolean} [jump] into another part of the story */
    setBadge(o, jump = false) { if (machine.level) machine.clear('badge'); badge = o ? (o.v ? Badge.from(o, watched, jump) : new Badge({ ...o, change: watched })) : null; return badge; },

    /** Blue light behind the camera. @param {number} strength 0…1 @param {number} side −1…1 */
    glow(strength, side) { hud?.glow(strength, side); },

    /** One line for the player. @param {string|null} speaker i18n key @param {string} key @param {number} [seconds] @param {object} [vars] of the line */
    say(speaker, key, seconds = 3, vars) {
      const { ui } = systems;
      if (ui?.subtitle) ui.subtitle(speaker, key, seconds, vars); else hud?.line(speaker && ctx.t(speaker), ctx.t(key, vars), seconds);
    },

    /**
     * A paper slip that waits for the player's yes, then something done behind a covered picture. One at a time: a second waits until the first is over
     * (never ask for one inside `then` and wait for it).
     * @param {{ kind: 'arrest'|'hospital', zone?: string|null, level?: number, amount: number, weapons?: boolean }} o
     * @param {() => Promise<void>} then where he goes meanwhile
     * @returns {Promise<void>} when he can see again
     */
    paper(o, then) {
      const mine = desk.then(() => (started ? slip(o, then) : undefined));
      desk = mine.catch(() => {});
      return mine;
    },

    init() {
      ctx.i18n?.register('heat', STRINGS);
      if (ctx.uiRoot) hud = new HeatHud(ctx);
      events.on('game:ready', () => { started = true; });
      events.on('crime', onCrime);
      events.on('vehicle:impact', onImpact);
      events.on('vehicle:wrecked', ({ vehicle }) => {
        if (started && isPolice(vehicle) && ctx.time.now - (vehicle.lastHitByPlayer ?? -99) < 12) { vehicle.body.translation(at); attack('policeWrecked', { x: at.x, z: at.z }); }
      });
      events.on('player:down', onDown);
      events.on('player:enterVehicle', () => watch.begin());
      events.on('game:teleport', () => { watch.reset(); past.clear(); duty = null; });
      const { debug } = ctx;
      debug.register('heat.state', () => ({ level: machine.level, state: machine.state, bar: machine.bar, zone: machine.zone && { ...machine.zone }, mayhem: machine.mayhem, calls: reports.list.map((r) => ({ ...r })), owed: heat.owed }));
      debug.register('heat.set', (level = 0, seen = false) => { if (!level) machine.clear('debug'); else { const p = where(); machine.last.x = p.x; machine.last.z = p.z; machine.mayhem = 0; machine._to(level, 'debug'); if (seen) machine.sight(true, p.x, p.z); } return machine.level; });
      debug.register('heat.add', (kind, o) => heat.add(kind, o));
      debug.register('heat.badge', (o = {}) => { heat.setBadge(o); return heat.badge?.serialize() ?? null; });
      debug.register('heat.lock', (level = null) => heat.lock(level));
      debug.register('heat.slip', (kind = 'arrest') => { void heat.paper({ kind, zone: 'Monte Estoril', level: 3, amount: 300, weapons: true }, async () => {}); });
    },

    fixedUpdate(h) {
      if (!started) return;
      const { player } = systems;
      const p = where();
      remember(h);
      reports.tick(h, p.x, p.z);
      duties(h);
      machine.tick(h, p.x, p.z);
      const v = own();
      if (v?.body && player) {
        const u = v.body.linvel(vel);
        watch.tick(h, p, Math.atan2(u.x, -u.z), Math.hypot(u.x, u.z));
      } else watch.reset();
      if (machine.state !== told) {
        if (told === 'seen' && machine.state === 'search') heat.say(null, 'heat.search', 3);
        told = machine.state;
        events.emit('heat:state', { state: told });
      }
    },

    frame(rdt) {
      const { ui, map } = systems;
      since += rdt;
      if (since > 0.12 || machine.state !== fed) {          // often enough for a bar that drains
        since = 0; fed = machine.state;
        const row = { level: machine.level, seen: machine.state !== 'search', progress: machine.bar };
        for (const s of [ui, map]) { s?.setHeat?.(row); s?.setSearchZone?.(machine.zone); }
      }
      if (!hud) return;
      hud.set(machine, Boolean(ui?.setHeat) || ctx.time.paused || ctx.game.phase === 'title');
      if (ctx.time.paused) hud.glow(0, 0);
      hud.tick(rdt);
      if (!ctx.time.paused) whyFor = Math.max(0, whyFor - rdt);
      const { level, state } = machine; const { t } = ctx; let line = '';
      if (level && whyFor > 0) { if (whyKey !== why || whyLevel !== level || whyFor > 5.9) { whyKey = why; whyLevel = level; whyLine = t('heat.whyLine', { level, why: t('heat.why.' + why) }); } line = whyLine; }
      else if (level && state === 'search' && machine.locked === null && !machine.floor) { const rate = HEAT.search[level] / (machine.hidden ? HEAT.hidden : HEAT.inside); const s = Math.max(1, Math.ceil(machine.bar * rate)); if (s !== secs || key !== level) { secs = s; key = level; ends = t(level > 2 ? 'heat.leave' : 'heat.hidden', { s }); } line = ends; } else if (level > 1 && state === 'seen') line = t(systems.player?.armed && !own() ? 'heat.drop' : 'heat.seen');
      const stop = level ? null : systems.police?.stop; if (stop) { const k = stop.gun || stop.shown ? 'gun' : stop.record ? 'known' : 'check'; if (k !== checkKey) { checkKey = k; checkLine = t('heat.check.' + k); } line = checkLine; }
      if (!level && eyesFor > 0) { eyesFor -= rdt; line = whyEyes; }
      hud.reason(line); hud.place(rdt, ctx.time.paused || ctx.game.phase === 'title' || Boolean(systems.police?.arresting) || Boolean(ctx.game.cameraOwner === 'missions'));
      hud.frame(rdt, ctx.time.paused || Boolean(hud.confirm));
      if (hud.confirm && ctx.input.pressed('confirm')) hud.confirm();
      if (faded && (fading -= rdt) <= 0) { const f = faded; faded = null; f(); }
    },

    dispose() { started = false; faded?.(); faded = null; hud?.dispose(); hud = null; if (ctx.canvas) ctx.canvas.style.filter = ''; past.clear(); },
  };
  let why = ''; let whyFor = 0; let whyKey = ''; let whyLevel = 0; let whyLine = '';      // the line is made once, not every frame
  let checkKey = ''; let checkLine = ''; let whyEyes = ''; let eyesFor = 0;
  let secs = 0; let key = 0; let ends = '';
  let fading = 0; let faded = null; let since = 0; let fed = '';
  return heat;
}
