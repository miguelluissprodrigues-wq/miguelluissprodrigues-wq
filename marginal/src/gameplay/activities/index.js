/**
 * activities — what happens in the town between missions, and who one gets to know (GAME_DESIGN C9, docs/systems/activities.md). Content: `src/content/{happenings,acquaintances}.js`.
 * Needs `player peds vehicles physics`; uses `traffic police heat combat economy missions ui audio` when they are there. Emits `activity:start join end`, `acquaintance:met favour`. Saved by id.
 * Knob of the pace keeper: `activities.cast`. Debug: `activities.state list start end stay meet log places tell`.
 */
import { HAPPENINGS } from '../../content/happenings.js';
import { Director } from './director.js';
import { Locals } from './locals.js';
import { Ground, arrange, find } from './places.js';
import { Scene } from './scene.js';
import { tierRow } from './tiers.js';
import { Town } from './town.js';
import { words } from './words.js';

const LOOK = 0.1;                        // s between two looks at card, marker and way
const TRIES = 4;                         // kinds that are tried at one turn of the director

export default function create(ctx) {
  let town = null; let director = null; let locals = null; let scene = null; let favour = null; let searching = null; let started = false; let page = null; let wait = 0; let shed = 0; let gone = false; let serial = 0; let wanted = null; let marked = false; let unknob = null; const leaving = []; const count = {};
  const S = ctx.systems; const row = () => tierRow(ctx.config.quality, ctx.config.phone, shed); const mission = () => Boolean(S.missions?.current);
  const usable = () => Boolean(S.player && S.peds?.spawnScripted && S.vehicles);

  // ---- happenings ------------------------------------------------------------------------------------

  /** Roles that take part, by what the tier has room for; null when the least does not fit. */
  function cast(d) { const t = row(); const pick = (o, most) => { const all = Object.keys(o); const least = all.filter((k) => !o[k].extra); if (least.length > most) return null; return [...least, ...all.filter((k) => o[k].extra)].slice(0, most); }; const people = pick(d.people, t.people); const cars = pick(d.cars, t.cars); return people && cars && (!cars.length || S.vehicles) && (!Object.values(d.cars).some((c) => c.drive) || S.traffic?.spawnScripted) ? { people, cars } : null; }
  const hidden = (x, y, z, size) => !town.eye.sees(x, y, z, size) && (size < 1.5 || (S.vehicles.solidAt(x, z) && !town.taken(x, z, 5.5)));

  function* look(list, rng) { for (const d of list) { const who = cast(d); if (!who) continue; const plan = yield* find(town.places, d, { ...town.me() }, rng, hidden, who); if (plan) return { d, plan }; yield; } return null; }

  /** Looks for a place beside the game, and begins there. @returns {Promise<boolean>} */
  async function seek(list, { forced = false } = {}) {
    const mine = searching = {}; const rng = ctx.rng.stream('activities', 'place', director.n, serial++); let got = null;
    try { got = await ctx.scheduler.add(() => look(list, rng), { priority: 3, label: 'activities.place' }); } catch (error) { if (!gone) ctx.debug.error('activities', error, 'place'); } if (searching !== mine) return false; searching = null; if (gone || scene || !got) return false;
    // Some frames have gone by: is it still out of sight?
    const { d, plan } = got; for (const p of Object.values(plan.people)) if (!p.in && town.eye.sees(p.x, p.y, p.z, 0.6)) return false; for (const c of Object.values(plan.cars)) if (!hidden(c.x, c.y, c.z, 2.6)) return false; if (!forced && mission() && !d.quiet) return false;
    begin(d, plan, forced); return true;
  }
  function begin(d, plan, forced) {
    town.sparks = row().sparks; scene = new Scene(town, d, plan, { rng: ctx.rng.stream('activities', d.id, director.n, serial), forced, over }); director.began(d.id); count[d.id] = (count[d.id] ?? 0) + 1; ctx.events.emit('activity:start', { id: d.id, x: plan.place.x, z: plan.place.z });
  }
  function over(q) {
    if (scene === q) scene = null; if (q.outcome === 'gone') return; director.ended(q.joined); const run = q.leaving(); run.next(); leaving.push(run); unmark(); town.objective(null); town.ungoal(); if (q.good && q.def.met) locals.hear(q.def.met); ctx.events.emit('activity:end', { id: q.id, outcome: q.outcome, joined: q.joined, pay: q.paid });
  }
  function unmark() { if (marked) { marked = false; S.ui?.setMarker('activity', null); } }

  const now = () => { const m = town.me(); return { mission: mission(), foot: m.foot, clock: ctx.time.clock, rain: ctx.env?.weather?.rain ?? 0, people: row().people, cars: S.traffic ? row().cars : 0 }; };
  function direct(h) {
    if (searching || !usable()) return; const busy = Boolean(scene || favour || locals.talking || S.player.state === 'down'); const s = { busy, mission: mission(), heat: town.heat() };
    if (wanted && !busy && s.heat === 0) { const d = HAPPENINGS.find((q) => q.id === wanted); if (d && (d.foot === undefined || d.foot === town.me().foot)) { wanted = null; void seek([d]).then((ok) => { if (!ok && !gone) wanted = d.id; }); return; } }
    if (!director.tick(h, s)) return; const list = director.order(now()).slice(0, TRIES); director.none(); if (list.length) void seek(list);
  }

  // ---- favours -------------------------------------------------------------------------------------------

  const free = () => !scene?.joined && !favour && !mission();
  const system = {
    id: 'activities',
    /** What is under way, or null: `{ id, kind: 'happening'|'favour', joined, seconds, x, z }`. */
    active() { if (favour) { const g = favour.goal(); return { id: favour.id, kind: 'favour', joined: true, seconds: Math.round(favour.t), x: g?.x ?? favour.home.x, z: g?.z ?? favour.home.z }; } if (scene) { const m = scene.middle; return { id: scene.id, kind: 'happening', joined: scene.joined, seconds: Math.round(scene.t), x: m.x, z: m.z }; } return null; },
    /**
     * Begin something, whatever the director thinks. What is under way ends with `left`.
     * @param {string} id a happening, or `<acquaintance>.<favour>` @param {{ place?: { x, z, heading?, y? }, from?: number, to?: number }} [o] `place`: there and nowhere else, seen or not; `from`, `to`: m from him
     * @returns {Promise<boolean>} false: there is no place for it now
     */
    async start(id, o = {}) {
      const [who, what] = String(id).split('.'); if (what) { if (!locals.byId.get(who)?.favours.some((f) => f.id === what)) throw new RangeError('no such favour: ' + id); system.end(); return Boolean(locals.begin(who, what)); }
      const d = HAPPENINGS.find((q) => q.id === id); if (!d) throw new RangeError('no such happening: ' + id); if (!usable()) return false; system.end(); searching = null; const def = o.from || o.to ? { ...d, place: { ...d.place, from: o.from ?? d.place.from, to: o.to ?? d.place.to } } : d;
      if (!o.place) return seek([def], { forced: true }); const who2 = cast(d); if (!who2) return false; const place = { heading: 0, ...o.place, y: o.place.y ?? ctx.world.heightAt(o.place.x, o.place.z) }; town.places.forget(); const g = arrange(town.places, d, place, () => true, who2); let r = g.next(); while (!r.done) r = g.next(); const plan = r.value; if (!plan) return false; begin(d, plan, true); return true;
    },
    /** End what is under way: all of it, or only when it is `id`. */
    end(id) { if (scene && (!id || scene.id === id)) scene.end('left'); if (favour && (!id || favour.id === id)) favour.end('left'); },
    /** Is somebody known who gives this? `casino` for the Casino's door. */
    perk: (perk) => locals.list.some((a) => a.gives === perk && locals.of(a.id).done.length >= 2 && !locals.of(a.id).hurt),
    /** `{ id, name, role, met, heard, trust, done, of, hurt, gives, here }[]`, roles as i18n keys. */
    people: () => locals.list.map((a) => { const k = locals.of(a.id); return { id: a.id, name: a.name, role: `activities.who.${a.id}.role`, met: k.met, heard: k.heard, trust: k.trust, done: k.done.length, of: a.favours.length, hurt: k.hurt > 0, gives: a.gives, here: locals.here.has(a.id) }; }),
    /** Times that each happening has begun in this session. */ get counts() { return { ...count }; },

    init() {
      ctx.i18n.register('activities', words()); town = new Town(ctx); town.places = new Ground(ctx.world); director = new Director(ctx.rng, HAPPENINGS);
      locals = new Locals(town, { free, started: (q) => { if (scene) scene.end('left'); favour = q; wait = 0; }, over: () => { favour = null; town.objective(null); town.ungoal(); page?.refresh(); }, news: () => { director.wait = Math.min(director.wait, 1.5); }, race: () => { wanted = 'challenge'; } });
      unknob = ctx.gfx?.knobs?.register?.({ id: 'activities.cast', system: 'activities', label: 'activities.knob', levels: ['knobs.level.full', 'knobs.level.less', 'knobs.level.least'], start: { low: 0, medium: 0, high: 0, ultra: 0 }, saves: [null, { triangles: 8000, calls: 3, share: 0.004 }, { triangles: 12000, calls: 4, share: 0.004 }], apply: (l) => { shed = l; } }) ?? null;
      page = S.ui?.addPage?.('activities', { title: 'activities.page', rows }) ?? null; const on = (t, f) => ctx.events.on(t, f);
      on('game:ready', () => { started = true; }); on('tile:enter', () => town.places.forget()); on('tile:exit', () => town.places.forget()); on('i18n:change', () => page?.refresh()); on('acquaintance:met', () => page?.refresh());
      on('mission:start', () => { if (scene && !scene.def.quiet && !scene.forced) scene.end('mission'); favour?.end('mission'); town.card.close(); town.guiding = false; });
      on('player:down', () => { town.card.close(); scene?.end('down'); favour?.end('down'); }); on('police:arrest', () => { town.card.close(); scene?.end('alert'); favour?.end('alert'); });
      on('heat:change', ({ level, prev = 0 }) => { if (level <= prev) return; if (scene && scene.id !== 'chase' && !scene.forced && (!scene.joined || level > 1)) scene.end('alert'); });
      on('game:teleport', () => { if (scene && town.far(scene.middle) > scene.def.leave) scene.end('left'); });
      const mine = (by) => by === S.player || (by && by === S.player?.vehicle); const harm = (ped, by) => { if (!ped) return; scene?.hurt(ped, by); favour?.hurt(ped, mine(by)); locals.hurt(ped, mine(by)); };
      on('ped:knockdown', ({ ped, by }) => harm(ped, by)); on('combat:hit', ({ target, by, amount }) => { if (target?.actor && amount > 0) harm(target, by); });
      on('vehicle:impact', ({ vehicle, impulse, other }) => { const dv = impulse / Math.max(vehicle.mass || 1200, 1); scene?.impact(vehicle, dv, other); favour?.impact(vehicle, dv); });
      const command = (n, f) => ctx.debug.register('activities.' + n, f);
      command('state', () => ({ active: system.active(), card: scene?.card ?? favour?.hud() ?? null, goal: scene?.goal() ?? favour?.goal() ?? null, wait: Math.round(director.wait), recent: [...director.recent], searching: Boolean(searching), asked: town.card.asked?.text ?? null, here: [...locals.here.keys()], outcome: scene?.outcome ?? null, leaving: town.leaving.length }));
      command('list', () => HAPPENINGS.map((d) => d.id)); command('start', (id, o) => system.start(id, o)); command('end', (id) => system.end(id)); command('log', () => town.log); command('next', (s = 0.5) => { director.wait = s; }); command('scene', () => scene); command('favour', () => favour); command('locals', () => locals);
      /** Goes to where somebody stands. */
      command('meet', async (id) => { const a = locals.byId.get(id); const at = ctx.world.anchor(a.at.anchor); await ctx.game.teleport(at.x, at.z, at.heading, at.y); return at; }); command('answer', (id) => town.card.done?.(id));
      command('homes', () => Object.fromEntries(locals.homes)); command('places', (id, n = 5) => { const d = HAPPENINGS.find((q) => q.id === id); const out = []; for (let i = 0; i < n; i++) { const g = find(town.places, d, { ...town.me() }, ctx.rng.stream('activities', 'try', i), () => true, cast(d)); let r = g.next(); while (!r.done) r = g.next(); out.push(r.value?.place ?? null); } return out; });
    },

    update(h) {
      if (!(h > 0) || !started || ctx.game.phase !== 'play') return;
      if (scene) scene.tick(h); if (favour) favour.tick(h); direct(h); if (usable()) locals.tick(h, row());
      for (let i = leaving.length - 1; i >= 0; i--) if (leaving[i].next(h).done) leaving.splice(i, 1); if (town.leaving.length) town.tick(h);
      if ((wait -= h) <= 0) { wait = LOOK; show(); } town.update(h);
    },
    lateUpdate(dt) { town.film(dt); },
    frame() { town.card.frame(); },

    serialize: () => ({ v: 1, director: director.serialize(), ...locals.serialize(), now: favour ? favour.who.id : null }),
    deserialize(d) {
      if (d.v !== 1) throw new Error('activities: unknown save version ' + d.v); town.card.close(); searching = null; wanted = null; if (scene) { const q = scene; scene = null; q.drop(); } if (favour) { const q = favour; q.over = () => {}; q.outcome = 'gone'; for (const u of q.uses) u.remove(); q.play.end?.('gone'); favour = null; } town.objective(null); town.ungoal(); unmark(); locals.clear(); director.deserialize(d.director); locals.deserialize(d);
      if (d.now && locals.byId.has(d.now)) locals.show(d.now, true); page?.refresh();
    },
    dispose() { gone = true; unknob?.(); searching = null; if (scene) { const q = scene; scene = null; q.drop(); } if (favour) { favour.over = () => {}; favour.end('gone'); favour = null; } unmark(); locals?.dispose(); page?.remove(); town?.dispose(); },
  };

  /** Card, marker and way: ten times a second. */
  function show() {
    if (favour) { town.objective(favour.hud()); town.goal(favour.goal(), LOOK); return; } if (!scene) return; town.objective(scene.card); const g = scene.goal(); town.goal(g, LOOK); const near = !g && scene.d < 150 && scene.t > 0.5; if (near) { const m = scene.middle; marked = true; S.ui?.setMarker('activity', { kind: 'activity', x: m.x, z: m.z }); } else unmark();
  }

  function rows() {
    const list = locals.list.filter((a) => { const k = locals.of(a.id); return k.met || k.heard; }); const out = [{ type: 'text', key: list.length ? 'activities.count' : 'activities.nobody', vars: { n: list.length, of: locals.list.length }, id: 'count' }];
    if (favour) out.push({ type: 'action', id: 'stop', close: true, key: 'activities.stop', vars: { what: `${favour.who.name}` }, run: () => favour?.end('left') });
    for (const a of list) {
      const k = locals.of(a.id); const p = (h) => `${h % 24}:00`; const shown = locals.shown.has(a.id); out.push({ type: 'text', head: true, id: a.id, key: `activities.who.${a.id}.name` }, { type: 'text', id: a.id + '-at', key: a.hours ? 'activities.hours' : 'activities.always', vars: { role: ctx.t(`activities.who.${a.id}.role`), place: town.placeName(a.at.anchor), ...(a.hours ? { from: p(a.hours[0]), to: p(a.hours[1]) } : {}) } });
      if (k.done.length >= 2) out.push({ type: 'text', id: a.id + '-gives', key: 'activities.gives.' + a.gives }); out.push({ type: 'action', id: a.id + '-show', close: !shown, key: shown ? 'activities.unshow' : 'activities.show', run: () => { locals.show(a.id, !shown); page?.refresh(); } });
    }
    return out;
  }

  return system;
}
