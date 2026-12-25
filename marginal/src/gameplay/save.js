/**
 * save — when the game is kept and where, and how one goes on (docs/systems/save.md). Core builds and applies the save (`ctx.game.buildSave`, `applySave`, `autosave`); this
 * system says when, looks after the slot of the player and the copies in his own store on the hosting page, and puts another save or a new game into the running game.
 * Uses `missions heat player ui audio` when they are there. Emits `save:done { slot, kept }`; `player:spawn` after a save was opened. No tier knobs.
 * Consumes `core:play`, `game:ready`, `mission:pass leave tile`, `player:respawn`, `ui:quit`, `i18n:change`, `input:key`.
 */
import { money } from '../ui/format.js';
import { Cloud } from './save/cloud.js';
import { createFakeHost } from './save/fake.js';
import { MOST, SLOTS, describe, sizes, usable } from './save/format.js';
import { put } from './save/place.js';
import { Clock, held, refused } from './save/rules.js';
import { STRINGS } from './save/strings.js';
import { View } from './save/view.js';

const HOME = 'venue.mare_store';         // the place where he can save himself
const FRESH = 'core.newGame';            // set by the title while the page loads again for a new game
const REST = 600;                        // s without autosaves after one was refused
/** What outlives a system that is built again (tier, lost context): one per game. */
const sessions = new WeakMap();

export default function create(ctx) {
  const { game, storage, events } = ctx;
  const clock = new Clock(); const offs = [];
  let session = null; let view = null; let page = null; let busy = false; let queued = false; let rest = 0; let started = false;

  const say = (key, kind = 'info') => events.emit('ui:notify', { text: 'save.' + key, kind });
  const now = () => {
    const { missions, heat, player } = ctx.systems;
    return { phase: game.phase, mission: Boolean(missions?.current), heat: heat?.level ?? 0, health: player ? player.health : 100, busy: busy || game.isPausedFor('loading') };
  };

  // ---- writing -----------------------------------------------------------------------------------

  /** Write the autosave at once. @returns {boolean} whether it will be there after a reload */
  function write() {
    const calls = session.writes;
    const kept = game.autosave();
    if (session.writes === calls) { rest = REST; clock.wrote(); fail(); }     // refused by core: too large
    return kept;
  }

  /** The page goes away, or he does: only what the rules allow, but also under an alert. */
  function leaving() {
    if (!started) return false;
    const kept = held(now(), { leaving: true }) === null && write();
    session.cloud.flush();
    return kept;
  }

  function fail() { if (session.failed) return; session.failed = true; say('failed', 'warning'); }

  /** `ctx.storage` was written, by whomever: core, a mission at its checkpoint, this system. */
  function written(key, save, kept) {
    const slot = key === SLOTS.auto.key ? 'auto' : key === SLOTS[1].key ? '1' : null; if (!slot) return;
    session.writes++; rest = 0;
    if (slot === 'auto') clock.wrote();
    if (kept) { session.failed = false; if (!game.covered) view?.blink(); } else if (storage.available) fail(); else if (session.cloud.state === 'off' || session.cloud.state === 'refused') {
      if (!session.told) { session.told = true; say('session', 'warning'); }
    }
    session.cloud.queue(slot, save);
    events.emit('save:done', { slot, kept });
    page?.refresh();
  }

  // ---- the slot of the player --------------------------------------------------------------------

  /** Metres to the store on the quay; null when it is not his yet, or not on this map. */
  function toHome() {
    const a = ctx.world.anchor?.(HOME); const { missions } = ctx.systems;
    if (!a || (missions && !missions.unlocked.includes('safehouse'))) return null;
    const p = game.subject(); return Math.hypot(p.x - a.x, p.z - a.z);
  }

  const manual = () => usable(storage.get(SLOTS[1].key));

  function save() {
    if (system.cannot) return false;
    const it = game.buildSave();
    if (JSON.stringify(it).length > MOST) { session.failed = false; fail(); return false; }
    const kept = storage.set(SLOTS[1].key, it);
    storage.set(SLOTS.auto.key, it);
    ctx.systems.audio?.play?.(kept ? 'ui.save' : 'ui.error');
    if (kept) say('done');
    return kept;
  }

  // ---- going on from somewhere else ---------------------------------------------------------------

  /** @param {object|null} it a save, null for a new game @returns {Promise<boolean>} */
  async function open(it) {
    if (busy) return false;
    busy = true; view?.close();
    const release = game.pause('loading');
    view?.dark(it ? 'save.working' : 'save.fresh');
    let mission = null; let good = true;
    try { ({ mission } = await put(ctx, it, session.neutral)); } catch (error) { ctx.debug.error('save', error, 'open'); say('broken', 'warning'); good = false; } finally { release(); view?.dark(null); busy = false; }
    if (good && !it) storage.remove(SLOTS.auto.key);
    if (good) clock.soon(2);
    if (good && mission) ctx.systems.missions.start(mission.id, { step: mission.step, bag: mission.bag }).catch(() => {});
    page?.refresh();
    return good;
  }

  /** Behind the title: the first entry of its menu, Play or Continue, as a tap would. */
  function play() { if (game.phase === 'title') document.querySelector('#card-menu li:first-child button')?.click(); }

  async function goOn(it) { const good = await open(it); if (good) play(); return good; }

  // ---- the copy of another device -----------------------------------------------------------------

  const about = (it) => {
    const d = describe(it); const { i18n, t, world } = ctx;
    const when = new Date(d.t).toLocaleString(i18n.lang === 'pt' ? 'pt-PT' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const place = (Number.isFinite(d.x) && Number.isFinite(d.z) && world.zoneAt?.(d.x, d.z)) || 'Cascais';
    return t(d.missions === 1 ? 'save.about1' : 'save.about', { when, place, missions: d.missions, money: money(i18n, d.money) });
  };
  const here = () => usable(storage.get(SLOTS.auto.key));

  function offered() {
    const { offer } = session.cloud; if (!offer || !started) return;
    page?.refresh();
    if (game.phase !== 'title') { if (game.phase === 'play') say('other.note'); return; }
    const mine = here();
    view?.ask(() => [ctx.t('save.other.title'), ctx.t(mine ? 'save.other.ask' : 'save.other.only'), about(offer), ...(mine ? [`${ctx.t('save.other.here')} ${about(mine)}`] : [])], [
      { id: 'take', key: 'save.other.take', run: () => { void answer('cloud'); } },
      { id: 'keep', key: mine ? 'save.other.keep' : 'save.other.begin', run: () => { void answer('local'); } },
    ]);
  }

  /** @param {'cloud'|'local'} which @returns {Promise<boolean>} */
  async function answer(which) {
    if (busy) return false;
    const { offer } = session.cloud; if (!offer) return false;
    // First into the game: if it cannot be opened, the one here stays and the question, too.
    if (which === 'cloud' && !await open(offer)) return false;
    session.cloud.answer(which);
    if (which === 'cloud') { storage.set(SLOTS.auto.key, offer); play(); }
    page?.refresh();
    return true;
  }

  // ---- the page of the pause menu -------------------------------------------------------------------

  const where = () => ({ on: 'cloud', reading: 'looking', waiting: 'looking', refused: 'refused', newer: 'newer' }[session.cloud.state] ?? 'device');
  function rows() {
    const mine = here(); const own = manual(); const why = system.cannot; const { offer } = session.cloud;
    const sure = () => ({ id: 'load', title: 'save.load', rows: () => [{ type: 'text', text: about(own), id: 'which' }, { type: 'text', key: 'save.loadAsk', id: 'ask' }, { type: 'action', key: 'save.loadYes', id: 'yes', close: true, run: () => { void system.load('1'); } }] });
    return [
      ...(offer ? [
        { type: 'text', head: true, key: 'save.other.title', id: 'other' }, { type: 'text', text: about(offer), id: 'other-about' },
        { type: 'action', key: 'save.other.take', id: 'take', close: true, run: () => { void answer('cloud'); } }, { type: 'action', key: 'save.other.keep', id: 'keep', close: true, run: () => { void answer('local'); } },
      ] : []),
      { type: 'text', head: true, key: 'save.auto', id: 'auto' }, mine ? { type: 'text', text: about(mine), id: 'auto-about' } : { type: 'text', key: 'save.none', id: 'auto-about' },
      { type: 'text', head: true, key: 'save.slot', id: 'slot' }, own ? { type: 'text', text: about(own), id: 'slot-about' } : { type: 'text', key: 'save.none', id: 'slot-about' },
      why ? { type: 'text', key: 'save.why.' + why, id: 'why' } : { type: 'action', key: 'save.save', id: 'save', close: true, run: save },
      ...(own ? [{ type: 'link', key: 'save.load', id: 'load', page: sure }] : []),
      { type: 'text', small: true, key: 'save.where.' + (storage.available || session.cloud.state === 'on' ? where() : 'session'), id: 'where' },
    ];
  }

  const system = {
    id: 'save',
    /** Why he cannot save himself now: `'locked' 'away' 'mission' 'heat' 'busy'`, or null when he can. */
    get cannot() { return refused(now(), toHome()); },
    /** Save into his own slot, as "Guardar" does. @returns {boolean} kept beyond this session */
    save,
    /** What the slots hold, for a menu: `{ auto, 1 }`, each `{ t, x, z, money, missions, played }` or null. */
    get slots() { const a = here(); const b = manual(); return { auto: a && describe(a), 1: b && describe(b) }; },
    /** Open a slot in the running game; behind the title he then plays. @param {'auto'|'1'} slot @returns {Promise<boolean>} */
    async load(slot) {
      if (!Object.hasOwn(SLOTS, slot)) throw new RangeError('save: no slot ' + slot);
      const it = usable(storage.get(SLOTS[slot].key)); if (!it) { say('broken', 'warning'); return false; }
      return goOn(it);
    },
    /** Every system as in a new game, without loading the page again; the autosave is gone, the player's own slot stays. @returns {Promise<boolean>} */
    reset: () => open(null),
    /** `reset`, and behind the title he then plays. */
    newGame: () => goOn(null),
    /** A question stands over the title: its menu gets no keys. */
    get asking() { return Boolean(view?.question) || busy; },
    /** 'off' 'waiting' 'reading' 'on' 'asking' 'newer' 'refused': the player's store on the host. */
    get cloud() { return session?.cloud.state ?? 'off'; },
    answer,

    init() {
      ctx.i18n.register('save', STRINGS);
      if (typeof document !== 'undefined' && ctx.uiRoot) view = new View(ctx);
      session = sessions.get(game);
      if (!session) {
        // Before the save is applied: what `environment` says now is a new game.
        const stamps = [storage.get(FRESH) ? null : usable(storage.get(SLOTS.auto.key))?.t, usable(globalThis.window?.claude?.hot?.data)?.t].filter(Number.isFinite);
        session = { writes: 0, played: 0, failed: false, told: false, neutral: {}, on: {}, cloud: null };
        const environment = ctx.systems.environment?.serialize?.(); if (environment) session.neutral.environment = environment;
        session.cloud = new Cloud({
          storage, since: stamps.length ? Math.max(...stamps) : null,
          on: { state: () => session.on.state?.(), ask: () => session.on.ask?.(), take: (slot, it) => session.on.take?.(slot, it) },
        });
        sessions.set(game, session);
        session.cloud.start(globalThis.window?.claude?.use?.bind(window.claude));
      }
      session.on = { state: () => page?.refresh(), ask: offered, take: (slot, it) => { storage.set(SLOTS[slot].key, it); } };
      offs.push(storage.watch(written));
      page = ctx.systems.ui?.addPage?.('save', { title: 'save.title', rows }) ?? null;

      const soon = () => clock.soon(1);
      for (const type of ['mission:pass', 'mission:leave', 'mission:tile', 'player:respawn']) events.on(type, soon);
      // Core says "title" right after this event, in the same turn.
      events.on('game:ready', () => queueMicrotask(() => { started = true; offered(); }));
      events.on('core:play', () => { clock.soon(2); if (view?.question) { view.close(); say('other.note'); } });
      events.on('ui:quit', leaving);
      events.on('i18n:change', () => { view?.relabel(); page?.refresh(); });
      events.on('input:key', ({ code }) => {
        if (!view?.question) return;
        let used = false;
        view.drive((action) => { const yes = ctx.input.does(code, action); used ||= yes; return yes; });
        if (used) ctx.input.consume(code);
      });

      if (typeof window !== 'undefined' && !ctx.flags.test) {
        const listen = (target, type, fn) => { target?.addEventListener(type, fn); offs.push(() => target?.removeEventListener(type, fn)); };
        listen(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') leaving(); });
        listen(window, 'pagehide', leaving);
        listen(ctx.canvas, 'webglcontextlost', leaving);
      }

      const command = (name, fn) => ctx.debug.register('save.' + name, fn);
      command('dump', () => { const it = game.buildSave(); return { save: it, ...sizes(it) }; });
      command('state', () => ({ cloud: system.cloud, calls: session.cloud.calls, offer: Boolean(session.cloud.offer), cannot: system.cannot, held: held(now()), since: clock.since, played: session.played, writes: session.writes, asking: system.asking, slots: system.slots, kept: storage.available }));
      command('now', () => write()); command('leave', leaving); command('manual', save);
      command('load', (slot = '1') => system.load(slot)); command('reset', () => system.reset()); command('newGame', () => system.newGame());
      command('answer', (which) => answer(which));
      /** Spoil a part of a slot, `null` for the whole; it shows after a reload or `save.load`. */
      command('corrupt', (part = 'player', slot = 'auto') => { const it = storage.get(SLOTS[slot].key); if (!it) return false; if (part === null) it.systems = 5; else it.systems[part] = { v: 999 }; return storage.set(SLOTS[slot].key, it); });
      command('wipe', () => { for (const { key } of Object.values(SLOTS)) storage.remove(key); storage.remove('save.copies'); page?.refresh(); });
      /** Put a stand-in for the host's store in place and begin with it anew; options in save/fake.js. */
      command('fakeHost', (o) => { const host = createFakeHost(o); if (typeof window !== 'undefined') window.__saveHost = host; session.cloud.start(host.use); });
      command('fakeDocs', () => Object.fromEntries(window.__saveHost?.docs ?? []));
    },

    update(dt) {
      session.played += dt;
      if (rest > 0) { rest -= dt; return; }
      if (queued || !clock.tick(dt, () => held(now()) === null)) return;
      queued = true;
      // In the time that is left over in a frame, not in one that is full already.
      const end = () => { queued = false; };
      ctx.scheduler.add(() => { if (held(now()) === null) write(); }, { priority: 3, label: 'save.write' }).then(end, end);
    },

    frame(rdt) {
      if (view) { view.frame(rdt); if (view.question) view.drive((action) => ctx.input.pressed(action)); }
      session.cloud.tick(rdt);
    },

    /** Seconds played, for the line about a save. */
    serialize: () => ({ v: 1, played: Math.round(session.played) }),
    deserialize(data) {
      if (data.v !== 1) throw new Error('save: unknown save version ' + data.v);
      session.played = Number.isFinite(data.played) ? Math.max(0, data.played) : 0;
    },
    dispose() {
      for (const off of offs.splice(0)) off();
      page?.remove?.(); page = null; view?.dispose(); view = null; started = false; if (session) session.on = {};
    },
  };
  return system;
}
