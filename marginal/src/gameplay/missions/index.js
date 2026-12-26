/**
 * missions — the story (docs/systems/missions.md): who has a job for him, one mission under way, its end, the log, the tiles of the coast, saving at the store on the quay.
 * Needs `player vehicles physics`; uses `characters ui economy traffic police heat environment audio nav peds` when they are there.
 * Emits `mission:start step checkpoint fail pass leave tile`. Saved: what is done, flags, tiles, the last checkpoint. No tier knobs.
 */
import { VEHICLES } from '../../content/vehicles.js';
import { DIALOGUE, DIALOGUE_SAGA } from '../../content/dialogue/index.js';
import { CAST, CAST_SAGA } from '../../content/missions/cast.js';
import { FLAGS } from '../../content/missions/flags.js';
import { ALL } from '../../content/missions/index.js';
import { STRINGS } from '../../content/missions/strings.js';
import { PRESENT, Saga, answerOf, inheritance, stanceOf } from '../save/saga.js';
import { Actor } from './actors.js';
import { Archive } from './archive.js';
import { HINTS } from './hints.js';
import { Marks } from './marks.js';
import { Run } from './run.js';
import { Screen } from './screen.js';
import { resolve } from './spots.js';
import { Stage } from './stage.js';
import { Talk } from './talk.js';
import { validate } from './validate.js';

const LOOK = 0.1;                        // s between two looks at objective, marker and way
const GIVER = 130;                       // m within which somebody with a job stands there
const NEAR_START = 70;                   // m from its start a mission with `auto` begins by itself
/** What fails a mission that has words for it (`fails.struck`): somebody on foot is hurt, and it was he. */
const STRUCK = new Set(['hitAndRun', 'punch', 'assault', 'killing']);
/** Games that are on their way to another year: the systems made there wait for the word. */
const moving = new WeakSet();
const LINES = { en: { ...DIALOGUE.en, ...DIALOGUE_SAGA.en }, pt: { ...DIALOGUE.pt, ...DIALOGUE_SAGA.pt } };
const partOf = (m) => m.part ?? PRESENT; const leadOf = (m) => m.lead ?? 'street';
const HOME = { anchor: 'venue.mare_store', right: 0, ahead: 7.6 };

export default function create(ctx, { missions = ALL } = {}) {
  const byId = new Map(missions.map((m) => [m.id, m]));
  const done = new Map();                // id → { seconds, money } of the best time
  const flags = {};                      // '<mission>.<flag>' → answer
  const saga = new Saga(); let air = null;   // what the station says after a postcard
  let run = null; let stage; let marks; let screen; let archive; let page = null;
  let pending = null;                    // a checkpoint from a save, until the game is played
  let started = false; let asking = false; let gone = false;
  let wait = 0; let shown = false; let quiet = null; let density = null; let floor = false; let pace = null;
  const offers = new Map();              // id → { spot, item, actor, marker }
  let home = null;

  const say = (text, kind = 'mission', vars) => ctx.systems.ui?.notify({ text, kind, vars });
  const isDone = (id) => done.has(id);
  const absent = new Set();              // missions whose places this world does not have (the small one of the tests)
  const partNow = () => ctx.era?.part ?? PRESENT;
  /** Is it of the story that is being told: this part, this lead? The parts before the present only once they were begun. */
  const told = (m) => partOf(m) === partNow() && leadOf(m) === saga.lead && (partOf(m) === PRESENT || saga.leads[saga.lead].part >= partOf(m));
  const ready = (m) => told(m) && !absent.has(m.id) && !isDone(m.id) && (m.after ?? []).every(isDone);
  /** Free roam has no story, but for a trial of the saga. */
  const silent = () => Boolean(ctx.game.roaming) && !(saga.trial && partNow() < PRESENT);
  const unlocked = () => new Set(missions.filter((m) => isDone(m.id)).flatMap((m) => m.unlocks ?? []));

  // ---- one mission -------------------------------------------------------------------------------

  /**
   * Begin a mission, at a checkpoint when a step is given. What was under way is given up.
   * @param {string} id @param {{ step?: string, bag?: object, exact?: boolean }} [o] `exact`: this very step (debugging) @returns {Promise<void>} when he can play
   */
  async function start(id, { step, bag, exact = false } = {}) {
    const mission = byId.get(id); if (!mission) throw new RangeError('no such mission: ' + id);
    if (step !== undefined && !mission.steps.some((s) => s.id === step)) throw new RangeError(`${id} has no step ${step}`);
    // Of another year, or of the other lead: first the town and the purse of that story.
    if (ctx.era && (partOf(mission) !== partNow() || (partOf(mission) < PRESENT && !told(mission)))) return tell(leadOf(mission), partOf(mission), { mission: id, step, bag, exact });
    air?.stop(); air = null;
    if (run) end();
    withdraw(); pending = null;
    stage.mission = mission;
    const mine = run = new Run(mission, stage, { emit, answer: (flag) => flags[flag] });
    ctx.systems.heat?.clear?.('mission');
    patrols(); const { environment } = ctx.systems; if (environment && mission.clock !== undefined) { pace ??= environment.rate; environment.rate = pace * mission.clock; }
    ctx.events.emit('mission:start', { id, step: step ?? mission.steps[0].id });
    try { await mine.start(step, bag ?? null, { exact }); } catch (error) { ctx.debug.error('missions', error, 'start ' + id); if (run === mine) { if (exact) leave(); else unloaded(); } throw error; }
  }

  /**
   * Another story: a lead, a part and, when it is asked for, a mission of it. The town is dressed for the year behind the card of the part; the purse of the story he leaves is kept for him. In free roam
   * it is a trial: his save is not touched, and nothing of it is kept.
   * @param {string} lead `'street'` or `'badge'` @param {number} part 1…5 @param {{ mission?: string, step?: string, bag?: object, exact?: boolean, anew?: boolean }} [o] `anew`: from the beginning, what he did in that part is forgotten
   * @returns {Promise<void>} when he can play
   */
  async function tell(lead, part, { mission, step, bag, exact, anew = false } = {}) {
    const mine = missions.filter((m) => partOf(m) === part && leadOf(m) === lead); if (!mine.length) throw new RangeError(`no story yet: ${lead}, part ${part}`); if (moving.has(ctx.game)) throw new Error('missions: already on the way');
    if (run) leave(); withdraw(); pending = null; pointing = null; stage.guide.clear(); marks.show(null); air?.stop(); air = null;
    const { economy } = ctx.systems; const purse = saga.open(lead, part, { from: partNow(), purse: { money: economy?.money ?? 0, currency: economy?.currency ?? 'EUR' } }); saga.trial = Boolean(ctx.game.roaming);
    if (anew) { saga.restart(lead); purse.money = 0; for (const m of mine) { done.delete(m.id); for (const k of Object.keys(flags)) if (k.startsWith(m.id + '.')) delete flags[k]; } }
    const first = mission ? byId.get(mission) : mine.find((m) => !isDone(m.id)); moving.add(ctx.game);
    try {
      if (ctx.era && ctx.era.part !== part) await ctx.era.set(first?.date ?? part);
      const { currency = ctx.era?.currency ?? 'EUR' } = purse; ctx.systems.economy?.deserialize({ v: 1, money: purse.money, currency }); await ctx.systems.missions.go(mission ?? (first?.start.auto ? first.id : null), { step, bag, exact });
    } finally { moving.delete(ctx.game); }
  }
  /** In the year that was asked for. */
  async function go(id, o) { started = true; if (id) await start(id, o); else page?.refresh(); }

  /** `police: false`: nobody of them for the whole mission. `'calm'`: none that only drive about, for a delivery against the clock has no time for one that blocks a narrow road; at an alert they come as ever. */
  function patrols() {
    const p = run?.mission.police; const away = p === false || (p === 'calm' && !(ctx.systems.heat?.level > 0));
    if (away && !quiet) quiet = ctx.systems.police?.suspend?.('mission') ?? null; else if (!away && quiet) { quiet(); quiet = null; }
  }

  /** Again from the last checkpoint. */
  async function retry() {
    if (!run) return; const mine = run; const { kept, mission } = run; ctx.systems.heat?.clear?.('mission');
    // A place that cannot be loaded must not leave him in the dark.
    try { await mine.start(kept?.step ?? mission.steps[0].id, kept?.bag ?? null); } catch (error) { ctx.debug.error('missions', error, 'retry ' + mission.id); if (run === mine) unloaded(); }
  }

  /** The place of a checkpoint could not be loaded: nothing is under way, the checkpoint is kept, also in a save, and he is asked whether to try again. */
  function unloaded() {
    const { mission, kept } = run; const mine = pending = { id: mission.id, step: kept.step, bag: kept.bag }; leave();
    const { ui } = ctx.systems; const reason = 'missions.fail.place'; const title = `missions.${mission.id}.title`;
    const ask = ui ? ui.postcard({ title, picture: mission.picture, place: place(), failed: true, reason }) : screen.choose(reason, [{ id: 'retry', text: 'missions.retry' }, { id: 'leave', text: 'missions.leaveIt' }]);
    void ask.then((answer) => {
      if (pending !== mine || gone) return;
      if (answer === 'retry') { begin(); return; }
      pending = null; ctx.game.autosave?.(); page?.refresh();
    });
  }

  /** Nothing is under way any more; what the town gave up for it comes back. */
  function end() {
    run?.leave(); run = null;
    quiet?.(); quiet = null;
    if (density !== null) { ctx.systems.traffic?.density(density); density = null; }
    if (floor) { ctx.systems.heat?.setFloor(0); floor = false; }
    if (pace !== null) { if (ctx.systems.environment) ctx.systems.environment.rate = pace; pace = null; }
    ctx.systems.ui?.setObjective(null); shown = false; wait = 0;
  }

  function leave() { if (!run) return; const { id } = run.mission; end(); ctx.events.emit('mission:leave', { id }); page?.refresh(); }

  /** What a step asks of the town beside hour and weather: `heat` (not below this alert), `traffic` (a factor on the cars). */
  function town(w) {
    if (w.heat !== undefined && ctx.systems.heat) { ctx.systems.heat.setFloor(w.heat); floor = w.heat > 0; }
    if (w.traffic !== undefined && ctx.systems.traffic) { density ??= ctx.systems.traffic.density(); ctx.systems.traffic.density(w.traffic); }
  }

  function emit(type, o) {
    if (type === 'mission:done') { passed(); return; }
    ctx.events.emit(type, o);
    if (type === 'mission:fail') void failed();
    if (type === 'mission:checkpoint') ctx.game.autosave?.();
  }

  const place = () => ctx.world.zoneAt?.(ctx.systems.player.position.x, ctx.systems.player.position.z) ?? undefined;

  async function failed() {
    const mine = run; const { mission } = mine; const { ui } = ctx.systems; asking = true;
    ui?.setObjective(null); stage.guide.clear(); shown = false;
    // Hospital and police station have papers of their own: those first.
    if (mine.reason === 'missions.fail.down' || mine.reason === 'missions.fail.arrested') { await new Promise((ok) => { ctx.events.once('player:respawn', ok); }); if (run !== mine) { asking = false; return; } }
    const title = `missions.${mission.id}.title`; ctx.systems.audio?.play?.('ui.failed');
    const answer = ui ? await ui.postcard({ title, picture: mission.picture, place: place(), failed: true, reason: mine.reason, vars: mine.reasonVars })
      : await screen.choose(mine.reason, [{ id: 'retry', text: 'missions.retry' }, { id: 'leave', text: 'missions.leaveIt' }], mine.reasonVars);
    asking = false;
    if (run !== mine || mine.state !== 'failed') return;
    if (answer === 'retry') await retry(); else leave();
  }

  function passed() {
    const { mission } = run; const { ui, economy, player } = ctx.systems; const { id } = mission; const last = { ...flags };
    const { money, met, seconds } = run.result(); const first = !isDone(id); const before = unlocked();
    for (const [k, v] of Object.entries(run.flags)) flags[`${id}.${k}`] = v;
    // The first time everything is paid, later the bonus alone would invite to nothing: half.
    const pay = first ? money : Math.round(money / 2);
    done.set(id, { seconds: Math.min(seconds, done.get(id)?.seconds ?? Infinity), money: Math.max(pay, done.get(id)?.money ?? 0) });
    if (mission.part) saga.passed(mission, { first, before: last, now: Object.fromEntries(Object.entries(run.flags).map(([k, v]) => [`${id}.${k}`, v])) });
    const fresh = [...unlocked()].filter((u) => !before.has(u));
    end();
    if (pay) economy?.add(pay, 'mission');
    if (player.health < 100) player.heal(100);
    const chapter = missions.filter((m) => m.chapter === mission.chapter && partOf(m) === partOf(mission) && leadOf(m) === leadOf(mission)).every((m) => isDone(m.id)) && first;
    ctx.events.emit('mission:pass', { id, seconds, money: pay, bonus: met.map((b) => b.text), unlocks: fresh });
    ctx.systems.audio?.play?.('ui.passed');
    const mm = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    // Three lines, the money one of them: the time, what was asked beside it and whether it was met, what is open now.
    const missed = (mission.bonus ?? []).filter((b) => !met.includes(b)); const names = (list) => list.map((b) => ctx.t(b.text)).join(', ');
    const bonus = [met.length ? ctx.t('missions.card.met', { what: names(met) }) : '', missed.length ? ctx.t('missions.card.missed', { what: names(missed) }) : ''].filter(Boolean).join(' · ');
    const lines = mission.closes ? ['missions.card.debt', 'missions.card.marbles'] : fresh.length ? [bonus ? 'missions.card.both' : 'missions.time', `missions.unlock.${fresh[0]}`] : bonus ? ['missions.time', 'missions.card.bonus'] : ['missions.time'];
    const read = ui?.postcard({ title: `missions.${id}.title`, picture: mission.picture, place: place(), money: pay, lines, vars: { time: mm, bonus, debt: ctx.i18n.number?.(saga.leads.street.debt) ?? saga.leads.street.debt, owed: saga.marbles } });
    if (mission.radio) void Promise.resolve(read).then(() => { if (!run && !gone) aired(mission); });
    if (chapter && mission.part) saga.finish(leadOf(mission), partOf(mission));
    if (chapter) say(mission.part ? `missions.unlockFull.part${mission.part}` : 'missions.unlockFull.chapter');
    ctx.game.autosave?.(); page?.refresh();
  }

  /** The station that plays a song for him, once the card is read. */
  function aired(mission) {
    air = new Talk(mission.id, { words: (k) => ctx.t(k), say: (who, key, seconds) => { stage.say(who, key, seconds, 'radio'); ctx.events.emit('speech', { kind: 'story', by: who, key, seconds, body: null, talk: air, ...stage.speaker(who, 'radio') }); }, hush: () => stage.say(null) }, mission.radio);
  }

  // ---- who has a job -----------------------------------------------------------------------------

  function withdraw() {
    for (const [id, o] of offers) { o.item.remove(); if (o.actor) { stage.leaving.push({ a: o.actor, t: 0 }); } ctx.systems.ui?.setMarker(`mission.${id}`, null); }
    offers.clear();
  }

  function offer(m) {
    const spot = stage.spot(m.start.at); const o = { spot, actor: null, item: null, told: false, solid: false }; const position = { x: spot.x, y: spot.y ?? ctx.world.heightAt(spot.x, spot.z), z: spot.z };
    const prompt = { key: 'missions.start', get vars() { return { title: ctx.t(`missions.${m.id}.title`) }; } };
    o.position = position;
    o.item = ctx.systems.player.interactables.add({ position, radius: m.start.who ? 2.6 : 3, height: 4, prompt, priority: 3, onUse: () => { void start(m.id).catch(() => {}); }, enabled: () => !run && !(ctx.systems.heat?.level > 0) });
    ctx.systems.ui?.setMarker(`mission.${m.id}`, { kind: 'mission', x: spot.x, z: spot.z, active: true });
    offers.set(m.id, o);
  }

  /** Whoever has a job stands there while the player is about; a place that depends on the ground is found again when the ground has come. */
  function givers(dt) {
    const me = stage.me();
    for (const m of missions) if (!offers.has(m.id) && ready(m)) { offer(m); say('missions.offer', 'mission', { title: ctx.t(`missions.${m.id}.title`) }); }
    let near = null; let least = 60;
    for (const [id, o] of offers) {
      const { who } = byId.get(id).start; const d = Math.hypot(o.spot.x - me.x, o.spot.z - me.z);
      if (d < GIVER && !o.solid && stage.solid(o.spot) && stage.known(o.spot)) { o.solid = true; o.spot = stage.spot(byId.get(id).start.at); o.position.x = o.spot.x; o.position.z = o.spot.z; o.position.y = ctx.systems.physics.groundAt(o.spot.x, o.spot.z, (o.spot.y ?? ctx.world.heightAt(o.spot.x, o.spot.z)) + 1.5); }
      if (who) { if (d < GIVER && !o.actor && o.solid) o.actor = new Actor(ctx, who, o.spot); else if (d > GIVER + 30 && o.actor) { o.actor.dispose(); o.actor = null; } }
      if (o.actor) o.actor.tick(dt, me);
      if (d < least) { least = d; near = o; }
    }
    marks.show(near && { x: near.position.x, y: near.position.y, z: near.position.z, r: 1.6, over: Boolean(near.actor) }, 2.1);
  }

  // ---- the store on the quay ----------------------------------------------------------------------

  function safehouse() {
    if (home || !ctx.world.anchor(HOME.anchor) || !unlocked().has('safehouse')) return;
    const at = stage.spot(HOME); const position = { x: at.x, y: at.y ?? ctx.world.heightAt(at.x, at.z), z: at.z };
    const item = ctx.systems.player.interactables.add({ position, radius: 2, height: 4, prompt: 'missions.save', enabled: () => !run && !(ctx.systems.heat?.level > 0), onUse: () => { ctx.systems.player.heal(100); if (ctx.systems.save) { ctx.systems.save.save(); return; } const kept = ctx.game.autosave?.(); ctx.systems.audio?.play?.(kept ? 'ui.save' : 'ui.error'); say(kept ? 'missions.saved' : 'missions.unsaved', kept ? 'info' : 'warning'); } });
    ctx.systems.ui?.setMarker('home', { kind: 'home', x: at.x, z: at.z });
    home = { remove() { item.remove(); ctx.systems.ui?.setMarker('home', null); } };
  }

  // ---- the log ------------------------------------------------------------------------------------

  const stateOf = (m) => (run?.mission === m ? 'now' : isDone(m.id) ? 'done' : ready(m) ? 'open' : 'later');
  /** For the phone: every mission known so far. @returns {{ id, number, chapter, title, told, state, seconds?, money? }[]} titles as i18n keys */
  const log = () => missions.filter(told).map((m) => ({ id: m.id, number: m.number, chapter: m.chapter, title: `missions.${m.id}.title`, told: `missions.${m.id}.told`, state: stateOf(m), ...done.get(m.id) }));

  function rows() {
    const out = [];
    if (run) {
      out.push({ type: 'text', head: true, key: `missions.${run.mission.id}.title`, id: 'now' }, { type: 'text', key: `missions.${run.mission.id}.told`, id: 'told' });
      out.push({ type: 'action', key: 'missions.fromCheckpoint', id: 'checkpoint', close: true, run: () => { if (!asking && run) void retry(); } }, { type: 'action', key: 'missions.leaveIt', id: 'leave', close: true, run: () => { if (!asking) leave(); } });
    }
    for (const m of silent() ? [] : missions.filter(told)) {
      const state = stateOf(m); if (state === 'now') continue; if (state === 'later') continue;
      out.push({ type: 'text', head: true, key: `missions.${m.id}.title`, id: `${m.id}-title` }, { type: 'text', key: state === 'done' ? `missions.${m.id}.told` : 'missions.state.open', id: `${m.id}-state` });
      if (!run) out.push(state === 'done' ? { type: 'action', key: 'missions.again', id: `${m.id}-again`, close: true, run: () => { void start(m.id).catch(() => {}); } } : { type: 'action', key: 'missions.way', id: `${m.id}-way`, close: true, run: () => point(m.id) });
    }
    out.push(...sagaRows());
    out.push({ type: 'text', head: true, key: 'missions.archive.page', id: 'tiles' });
    out.push({ type: 'text', key: 'missions.archive.found', vars: { n: archive.done.size, of: archive.list.length }, id: 'tiles-found' });
    for (const q of archive.list) if (archive.done.has(q.id)) out.push({ type: 'action', key: `missions.archive.${q.id}.title`, id: `tile-${q.id}`, close: true, run: () => { void archive.read(q.id); } });
    return out;
  }

  /** The way in until the title offers the choice of the lead: from free roam, part I from the start or one mission of it. In the story: what he owes, and the way back to today. */
  function sagaRows() {
    const roaming = Boolean(ctx.game.roaming); const past = partNow() < PRESENT; const out = []; if (run || !ctx.era || !saga.begun) return out;   /* release 11: the tester's way into part I is held back until its missions are played through */ const act = (id, fn) => ({ id, type: 'action', close: true, run: () => { void fn().catch((error) => ctx.debug.error('missions', error, 'saga')); } });
    out.push({ type: 'text', head: true, key: 'missions.saga.page', id: 'saga' });
    if (saga.begun && past) out.push({ type: 'text', key: 'missions.saga.debt', vars: { n: ctx.i18n.number?.(saga.leads.street.debt) ?? saga.leads.street.debt, m: saga.marbles }, id: 'saga-debt' });
    if (roaming) {
      out.push({ type: 'text', small: true, key: 'missions.saga.trial', id: 'saga-trial' }, { ...act('saga-begin', () => tell('street', 1, { anew: true })), key: 'missions.saga.begin' });
      for (const m of missions) if (m.part === 1) out.push({ ...act(`saga-${m.id}`, () => start(m.id)), text: ctx.t('missions.saga.one', { title: ctx.t(`missions.${m.id}.title`) }) });
    } else if (past) out.push({ ...act('saga-today', () => tell('street', PRESENT)), key: 'missions.saga.today' });
    return out;
  }
  /** The same on the page of free roam, below its own rows. */
  function onRoamPage() {
    const roam = ctx.game.shell?._pages?.get?.('freedrive'); if (!roam || roam.saga) return; const own = roam.rows; const mine = () => [...own(), ...(gone ? [] : sagaRows())]; roam.rows = mine; roam.saga = true; away.push(() => { roam.saga = false; if (roam.rows === mine) roam.rows = own; });
  }
  const away = [];

  let pointing = null;                   // an offer whose way is drawn on the map
  function point(id) { pointing = offers.has(id) ? id : null; if (!pointing) stage.guide.clear(); }

  // ---- begin and go on ----------------------------------------------------------------------------

  /** The game is played: what was under way goes on, or the story begins. */
  function begin() {
    if (!started || ctx.game.phase !== 'play' || moving.has(ctx.game)) return;
    if (run || silent()) return;                             // free roam: the town without a story
    if (pending) { void start(pending.id, pending).catch(() => {}); return; }
    const first = missions.find((m) => m.start.auto && ready(m)); if (!first) return;
    const at = stage.spot(first.start.at); const me = ctx.systems.player.position;
    if (Math.hypot(me.x - at.x, me.z - at.z) < NEAR_START) void start(first.id).catch(() => {});
  }

  function look() {
    patrols();
    const goal = run ? run.target() : pointing ? { ...offers.get(pointing)?.spot, r: 2 } : null; const { ui } = ctx.systems;
    const card = run?.hud() ?? null;
    if (card || shown) ui?.setObjective(card); shown = Boolean(card);
    if (goal && Number.isFinite(goal.x)) stage.guide.set(goal, stage.me(), LOOK); else if (run || pointing) stage.guide.clear();
    if (run && !goal) marks.show(null);
  }

  const system = {
    id: 'missions',
    /** The id of the mission under way and its step, or null. */
    get current() { return run ? { id: run.mission.id, step: run.step?.id ?? null, state: run.state } : null; },
    /** Ids of the missions done. */ get done() { return [...done.keys()]; },
    /** What the player chose, `'<mission>.<flag>'`. */ get flags() { return { ...flags }; },
    /** Ids of what the story has opened: `safehouse jobs nigel`. */ get unlocked() { return [...unlocked()]; },
    /** Ids of the tiles read. */ get tiles() { return [...archive.done]; },
    start, retry, leave, log, go,
    /** The saga (docs/systems/missions.md, "The saga"): who tells the story, and what the choices have left. */
    saga: {
      get lead() { return saga.lead; }, get part() { return partNow(); }, get trial() { return saga.trial; }, get begun() { return saga.begun; },
      /** Contos. */ get debt() { return saga.leads.street.debt; }, /** The little one's account, contos. */ get account() { return saga.leads.badge.account; }, /** How many Zé owes Lápis. */ get marbles() { return saga.marbles; },
      get standing() { return saga.leads.badge.standing; }, get suspicion() { return saga.leads.badge.suspicion; },
      /** Parts that a lead has finished. */ finished: (lead = saga.lead) => [...saga.leads[lead].finished],
      /** What he answered, or the default. */ flag: (id) => answerOf(flags, id),
      /** Did he ever answer? */ chose: (id) => flags[id] !== undefined,
      stance: (of) => stanceOf(flags, of), inheritance: () => inheritance(flags), begin: tell,
    },
    /** Missions that wait for him. */ get waiting() { return missions.filter(ready).map((m) => m.id); },

    async init() {
      ctx.i18n.register('missions', { en: STRINGS.en, pt: STRINGS.pt }); ctx.i18n.register('dialogue', LINES);
      screen = new Screen(ctx); marks = new Marks(ctx); stage = new Stage(ctx, { marks, screen, town }); archive = new Archive(ctx, screen); archive.init();
      const at = { title: 'missions.log', rows };
      page = ctx.systems.ui ? ctx.systems.ui.addPage('missions', at) : ctx.game.shell?.page?.('missions', at) ?? null;

      ctx.events.on('game:ready', () => { started = true; begin(); });
      ctx.events.on('core:play', () => { begin(); queueMicrotask(onRoamPage); });
      ctx.events.on('crime', (c) => { if (run?.mission.fails?.struck && c && !c.npc && !c.witnessed && STRUCK.has(c.kind) && (c.by === undefined || c.by === ctx.systems.player)) run.fail('missions.fail.struck'); });
      ctx.events.on('player:down', () => run?.fail('missions.fail.down'));
      ctx.events.on('police:arrest', () => run?.fail('missions.fail.arrested'));
      ctx.events.on('vehicle:impact', ({ vehicle, impulse, other }) => { if (run && impulse) run.impact(vehicle, impulse / Math.max(vehicle.mass || 1200, 1), other); });
      ctx.events.on('i18n:change', () => page?.refresh());

      for (const m of missions) if (m.steps.length && !placesThere(m)) absent.add(m.id);
      if (ctx.flags?.dev) for (const f of check()) ctx.debug.error('missions', new Error(f), 'validate');
      const command = (name, fn) => ctx.debug.register(`missions.${name}`, fn);
      command('state', () => ({ current: system.current, done: system.done, waiting: system.waiting, unlocked: system.unlocked, tiles: system.tiles, talk: Boolean(run?.talk && !run.talk.done), target: run?.target() ?? null, hud: run?.hud() ?? null, notes: run ? { ...run.notes } : null, seconds: run ? Math.round(run.seconds) : 0, reason: run?.reason ?? null }));
      command('list', () => missions.map((m) => ({ id: m.id, steps: m.steps.map((s) => s.id + (s.checkpoint ? '*' : '')) })));
      command('start', (id, step, exact = false) => start(id, { step, exact }));
      command('skip', () => { run?.skip(); return system.current; });
      command('fail', (reason = 'missions.fail.lost') => run?.fail(reason));
      command('retry', () => retry()); command('leave', () => leave());
      command('next', () => { if (run?.talk && !run.talk.done) run.talk.next(); });
      command('pass', (id) => { done.set(id, { seconds: 0, money: 0 }); page?.refresh(); });
      command('validate', () => check());
      command('saga', () => ({ ...saga.serialize(), part: partNow(), begun: saga.begun, flags: { ...flags }, inheritance: inheritance(flags) }));
      command('begin', (lead = 'street', part = 1, o = { anew: true }) => tell(lead, part, o));
      command('volumes', (id = run?.mission.id) => { const m = byId.get(id); marks.volumes(m ? placesOf(m) : null); return m ? placesOf(m).length : 0; });
      command('tile', (id) => { void archive.read(id); });
      command('offers', () => [...offers].map(([id, o]) => ({ id, x: o.position.x, y: o.position.y, z: o.position.z, there: Boolean(o.actor) })));
      command('way', () => { const { line, i } = stage.guide; return line ? line.slice(2 * i) : null; });
      command('heads', () => stage.shot.heads());
      command('spots', () => Object.fromEntries([...archive.spots].map(([id, s]) => [id, { ...s }])));
    },

    update(dt) {
      if (!(dt > 0) || !started || ctx.game.phase !== 'play') return;
      stage.tick(dt); run?.tick(dt);
      if (run?.state === 'play' && ctx.input.context !== 'dialog') stage.teach.tick(dt, stage.me());
      if (!run && air) { air.tick(dt); if (air.done) air = null; }
      if (!run && !pending && !silent()) { givers(dt); safehouse(); }
      if ((wait -= dt) <= 0) { wait = LOOK; look(); } else if (run && marks.goal?.over) { const g = run.target(); if (g) marks.show(g, g.top ?? 2.2); }
      stage.update(dt); for (const o of offers.values()) o.actor?.pose();
    },
    lateUpdate(dt) { stage.shot.film(dt); },
    frame() { screen.frame(); },

    serialize() {
      const now = run?.kept && run.state !== 'passed' ? { id: run.mission.id, ...run.kept } : pending;
      return { v: 1, done: Object.fromEntries(done), flags: { ...flags }, tiles: [...archive.done], hints: [...stage.teach.known], ...(saga.begun || saga.trial ? { saga: saga.serialize() } : {}), ...(now ? { now } : {}) };
    },
    deserialize(data) {
      if (data.v !== 1) throw new Error('missions: unknown save version ' + data.v);
      // Another save in the same page: nothing of the present game stays.
      if (run) end(); withdraw(); home?.remove(); home = null; pointing = null; stage.guide.clear(); marks.show(null); stage.teach.known.clear();
      done.clear(); for (const [id, d] of Object.entries(data.done ?? {})) if (byId.has(id)) done.set(id, { seconds: Number(d?.seconds) || 0, money: Number(d?.money) || 0 });
      for (const k of Object.keys(flags)) delete flags[k]; Object.assign(flags, data.flags); air?.stop(); air = null;
      if (!saga.deserialize(data.saga)) ctx.debug?.error?.('missions', new Error('a saga of another version'), 'deserialize');
      archive.done.clear(); for (const id of data.tiles ?? []) archive.done.add(id);
      for (const id of data.hints ?? []) if (HINTS[id]) stage.teach.known.add(id);
      const { now } = data; const m = now && byId.get(now.id);
      pending = m && m.steps.some((s) => s.id === now.step) ? { id: now.id, step: now.step, bag: now.bag ?? null } : null;
    },
    dispose() { gone = true; for (const off of away.splice(0)) off(); withdraw(); if (run) end(); home?.remove(); home = null; page?.remove(); archive?.dispose(); stage?.dispose(); marks?.dispose(); screen?.dispose(); },
  };

  /** Every fixed place of a mission, for the overlay. */
  function placesOf(m) {
    const out = []; const add = (s, r) => { if (!s || s.behind) return; const p = resolve(ctx.world, s); out.push({ x: p.x, y: p.y, z: p.z, r }); };
    for (const s of m.steps) { add(s.to && !s.to.time && !s.to.at ? s.to : null, s.r ?? 5); add(s.pile, 1); add(s.at, 1); for (const g of s.gates ?? []) add(g, s.r ?? 14); for (const a of Object.values(s.actors ?? {})) if (a.at) add(a.at, 0.6); if (s.checkpoint?.at) add(s.checkpoint.at, 1); }
    return out;
  }
  function placesThere(m) { let all = true; JSON.stringify(m, (k, v) => { if (['at', 'to', 'anchor', 'kerb', 'lane', 'toward', 'shore', 'from', 'sand'].includes(k) && typeof v === 'string' && !ctx.world.anchor(v)) all = false; return v; }); return all; }
  function check() {
    const strings = { en: { missions: STRINGS.en, dialogue: LINES.en }, pt: { missions: STRINGS.pt, dialogue: LINES.pt } };
    // The small world of the tests has other places: there the anchors are not asked for.
    const whole = Boolean(ctx.world.anchor('meet.monte_view'));
    return validate(missions, { anchor: (id) => !whole || Boolean(ctx.world.anchor(id)) || Boolean(ctx.era?.dress.hidden.has(id)), strings, cast: { ...CAST, ...CAST_SAGA }, flags: FLAGS, vehicleTypes: VEHICLES, hints: HINTS }).map((f) => `${f.mission}${f.step ? '.' + f.step : ''}: ${f.message}`);
  }
  return system;
}
