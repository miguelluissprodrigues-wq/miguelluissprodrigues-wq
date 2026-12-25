/**
 * Voices: who speaks, when, with which engine, and what the display, the mouth and the sound do meanwhile. docs/systems/voice.md.
 * Public API: `say(o)`, `stop()`, `on`, `speaking`, `engine`, `stats()`. Consumed: `speech`, `game:pause`, `game:resume`, `ui:quit`, `i18n:change`, `config:change`. Emitted: `voice:line`, `voice:end`.
 */
import { CAST } from '../../content/missions/cast.js';
import { RANKS, WAIT } from '../../content/voices.js';
import { Browser } from './browser.js';
import { askCard } from './card.js';
import { Casting } from './casting.js';
import { Hosted } from './hosted.js';
import { Mouth } from './mouth.js';
import { STRINGS } from './strings.js';
import { openAt, pagesOf, secondsOf, shapeOf } from './text.js';

const DUCK = 1 - 10 ** (-8 / 20);         // 8 dB
const HOLD = 0.5;                         // s that the words of a talk are given again each frame while they are spoken
const GAP = 0.16;                         // s between two lines of a talk
const TAPPED = 0.25;                      // s before a line is asked for after he went on by himself: who taps through a talk asks for nothing
const NEXT = 0.6;                         // s for which the next line of a story goes before those who wait
const NEAR = 30;                          // m within which somebody's mouth is worth moving
const GESTURES = ['pointerup', 'touchend', 'click', 'keydown'];

/** @param {object} ctx @param {{ hosted?: object, browser?: object }} [given] engines for tests */
export default function create(ctx, given = {}) {
  const { events, config } = ctx; const casting = new Casting(); const mouth = new Mouth();
  let clock = 0; let count = 0; let now = null; let queue = []; let asking = null; let since = Infinity; let after = null; let ducked = false; let page = null; let held = false; let gone = false;
  /** What a voice has turned out to take, against the count of letters. */ const pace = { hosted: { en: 1, pt: 1 }, browser: { en: 1, pt: 1 } };
  const tally = { lines: 0, dropped: 0, written: 0, failed: {} };

  const out = {
    begin(id) { if (now?.id !== id) return; now.begun = true; now.heard = 0; duck(true); },
    at(id, s) { if (now?.id === id) now.heard = Math.max(now.heard, s); },
    letter(id, i) { if (now?.id === id) now.heard = Math.max(now.heard, (i > 0 ? now.shape.until[Math.min(i, now.text.length) - 1] : 0) * now.seconds); },
    end(id) { if (now?.id !== id) return; learn(now); finish('end'); },
    fail(id, code) { tally.failed[code] = (tally.failed[code] ?? 0) + 1; if (now?.id === id) { duck(false); begin(now); } renew(); },
  };
  const hosted = given.hosted ?? new Hosted(out); const browser = given.browser ?? new Browser(out); const engines = [hosted, browser];

  const consent = () => config.get('voice.on');
  /** The page that hosts the game knows no volume: at 0 nobody is asked to speak. */
  const muted = () => config.get('audio.on', true) === false || Number(config.get('audio.master', 0.9)) <= 0;
  const engineFor = (lang, but = null) => engines.find((e) => !(but?.has(e.id)) && e.able(lang)) ?? null;
  const language = () => (ctx.i18n.lang === 'pt' ? 'pt' : 'en');
  const words = (s, vars) => (s && ctx.i18n.has?.(s) ? ctx.t(s, vars) : String(s ?? ''));

  // ---- one line ---------------------------------------------------------------------------------

  /** @returns {object} a line as this system keeps it */
  function make(o) {
    const lang = o.lang ? (o.lang.startsWith('pt') ? 'pt' : 'en') : language(); const text = words(o.text, o.vars).replace(/\s+/g, ' ').trim(); const rank = typeof o.rank === 'number' ? o.rank : RANKS[o.rank ?? 'happening'] ?? RANKS.happening;
    const line = { id: o.id ?? `line.${++count}`, speaker: o.speaker ?? CAST[o.by]?.name ?? null, by: o.by, name: o.name ?? o.speaker ?? CAST[o.by]?.name ?? null, text, lang, rank, kind: o.rank, body: o.body ?? null, seed: o.seed, temper: o.temper, talk: o.talk ?? null, slot: o.slot ?? null, screen: o.screen !== false, written: Boolean(o.written), test: Boolean(o.test), given: o.seconds ?? 0, left: WAIT[Math.round(rank)] ?? 4, tried: new Set(), begun: false, heard: 0, volume: config.get('audio.master', 0.9) };
    line.over = new Promise((ok) => { line.resolve = ok; }); return line;
  }

  /** Speak it with the next engine that can, or write it. */
  function begin(line) {
    now = line; line.begun = false; line.heard = 0; line.engine = null; since = Infinity;
    const engine = consent() === true && !muted() ? engineFor(line.lang, line.tried) : null; const body = bodyOf(line);
    line.voice ??= casting.voice({ speaker: line.speaker, by: line.by, kind: line.kind === 'police' ? 'police' : undefined, person: body?.person ?? null, seed: line.seed ?? body?.seed, temper: line.temper }, clock);
    line.shape ??= shapeOf(line.text, line.lang);
    if (line.test || near(body)) mouth.take(body); else mouth.take(null);
    if (!line.told) { line.told = true; tally.lines++; events.emit('voice:line', { id: line.id, speaker: line.speaker, text: line.text, lang: line.lang, engine: engine?.id ?? 'written', voice: line.voice }); if (now !== line) return; }
    if (!engine) { write(line); return; }
    line.engine = engine; line.tried.add(engine.id); line.seconds = secondsOf(line.text, line.lang, line.voice.rate) * pace[engine.id][line.lang]; line.spent = 0;
    show(line); hold(line); if (!(line.soon > 0)) launch(line);
  }
  function launch(line) {
    line.soon = 0; line.next = line.engine === hosted ? following(line) : [];
    try { line.engine.speak(line, line.next); } catch (error) { ctx.debug.error?.('voice', error, 'speak'); out.fail(line.id, 'failed'); }
  }

  /** Nobody can speak it: it stands for as long as it takes to read. What another system wrote by itself keeps the time that it gave, unless a voice was tried first. */
  function write(line) {
    tally.written++; line.begun = true; line.seconds = line.given || Math.max(1.8, line.text.length / 15 + 0.7);
    if (line.test) line.screen = true; else if (line.written && !line.tried.size && !line.hidden) return; show(line, line.seconds + 0.2); if (line.talk) line.talk.left = line.seconds;
  }

  /** The lines of the same talk after this one: `run.js` gives the talk along, and its keys are made as `talk.js` makes them. */
  function following(line) {
    const { talk } = line; if (!talk?.lines || !talk.mission || !line.slot) return [];
    return talk.lines.slice(talk.i + 1, talk.i + 12).map((q) => { const by = q.slice(0, q.indexOf('.')); const key = `dialogue.${talk.mission}.${q}`; return { slot: key, text: words(key), lang: line.lang, voice: casting.voice({ speaker: by, by }, clock) }; });
  }

  /** The time that it really took tells what the next one will take. */
  function learn(line) { if (!line.engine || !line.begun || line.spent < 0.8) return; const p = pace[line.engine.id]; const real = line.spent / secondsOf(line.text, line.lang, line.voice.rate); p[line.lang] += (Math.min(2, Math.max(0.5, real)) - p[line.lang]) * 0.35; }

  /** @param {string} reason `end` heard or read to its end; `next` a line of the same talk came; `cut` a more urgent one; `stopped`; `dropped` never spoken */
  function finish(reason) {
    const line = now; if (!line) return; now = null; mouth.set(0); mouth.free(); if (reason !== 'end') line.engine?.stop();
    since = line.talk && line.rank >= RANKS.story && reason === 'end' ? 0 : Infinity; after = since ? null : line;
    if (line.engine || !line.written) { if (line.talk && !line.talk.done) { if (Number.isFinite(line.talk.left)) line.talk.left = reason === 'end' ? (line.next?.length ? 0 : GAP) : Math.max(HOLD, (line.text.length / 15 + 0.7) * (1 - line.heard / line.seconds)); } else if (reason !== 'next' && reason !== 'cut' && !line.talk) hush(line); }
    if (line.body && line.engine && typeof line.body.talking === 'number' && line.body.talking > 0) line.body.talking = 0.05;
    over(line, reason); if (!now && since > NEXT) advance();
  }
  function over(line, reason) { if (reason === 'dropped') tally.dropped++; else events.emit('voice:end', { id: line.id, speaker: line.speaker, reason }); line.resolve(reason); if (line.test) renew(); }

  /** Whose turn is it? */
  function advance() { if (now || held || asking || !queue.length) { if (!now) duck(false); return; } let best = queue[0]; for (const q of queue) if (q.rank > best.rank) best = q; queue.splice(queue.indexOf(best), 1); begin(best); }

  /** Say it, let it wait, or drop it. */
  function offer(line) {
    if (!line.text) { line.resolve('dropped'); return; }
    if (consent() === undefined && !line.test && !muted() && ctx.game.phase === 'play' && !ctx.time.paused && ctx.uiRoot && engineFor(line.lang)) { ask(line); return; }
    if (asking) { if (line.rank >= asking.line.rank) { over(asking.line, 'dropped'); asking.line = line; } else over(line, 'dropped'); return; }
    if (now) {
      if (line.talk && line.talk === now.talk) { finish2('next'); line.soon = TAPPED; } else if (line.rank > now.rank || theirs(now, line) || line.test) finish2('cut'); else { wait(line); return; }
    } else if (since <= NEXT && after && line.talk !== after.talk && !line.test && !theirs(after, line) && !(after.talk.done && line.rank >= after.rank)) { wait(line); return; }
    begin(line);
  }
  /** Two lines that other systems wrote by themselves, the first of which no voice was tried for: the display is theirs, and the later one stands there. */
  const theirs = (before, line) => before.written && line.written && !before.tried.size && !before.hidden;
  /** It waits for its turn, one line of a talk at a time; a call of the street does not. */
  function wait(line) {
    if (line.talk) { const old = queue.findIndex((q) => q.talk === line.talk); if (old >= 0) over(queue.splice(old, 1)[0], 'dropped'); }
    if (line.rank <= RANKS.street || queue.length > 3) over(line, 'dropped'); else queue.push(line);
    if (!line.written) return; line.hidden = true;                                       // its system has written over the words that stand there
    if (now) show(now, now.engine ? 0 : Math.max(0.1, now.seconds - now.heard) + 0.2, true);
  }
  /** Ends the present line for one that is about to begin. */
  function finish2(reason) { const kept = queue; queue = []; finish(reason); queue = kept; }

  // ---- display, mouth, sound --------------------------------------------------------------------------

  /** Letters that stand on two lines of the display. */
  function room(name) {
    const gauge = ctx.uiRoot?.querySelector?.('.subtitle.gauge'); const wide = gauge?.clientWidth; const size = wide ? parseFloat(getComputedStyle(gauge).fontSize) : 0; const extra = name ? name.length * 0.85 + 3 : 0;
    const most = wide && size ? (2 * (wide - 1.8 * size)) / (size * 0.49) : ctx.input?.view?.layout === 'tall' ? 74 : 190; return Math.max(24, Math.floor(most * 0.9 - extra));
  }
  /** Its words, page after page as they are heard. */
  function show(line, seconds = 0, again = false) {
    const { ui } = ctx.systems; if (!line.screen || !ui?.subtitle) return; const name = words(line.name);
    if (seconds) { line.pages = null; ui.subtitle(name || null, line.text, seconds); return; }
    if (!again || !line.pages) { line.pages = pagesOf(line.text, room(name), line.shape.until); line.page = 0; } line.title = name || null; turn(line);
  }
  function turn(line) { line.until = 6; ctx.systems.ui?.subtitle(line.title, line.pages[line.page].text, 8); }
  function hush(line) { if (line.screen) ctx.systems.ui?.subtitle?.(null, null); }
  /** Whoever counts the seconds of the line himself counts on only when it has been heard. */
  function hold(line) { const { talk, body } = line; if (talk && Number.isFinite(talk.left) && talk.left < HOLD) talk.left = HOLD; if (body && typeof body.talking === 'number' && body.talking < HOLD) body.talking = HOLD; }

  function duck(on) { if (on === ducked) return; ducked = on; ctx.systems.audio?.duck?.(on ? DUCK : 0, on ? Infinity : 0); }

  /** The figure of who speaks. */
  function bodyOf({ body, by, speaker, kind }) {
    const { player, police } = ctx.systems; if (by === 'tico' || body === 'player') return player?.character ?? null;
    if (body) return body.setLocomotion ? body : body.character ?? (body.person?.setLocomotion ? body.person : null);
    if (kind !== 'police' || !police?.officers) return null;
    const c = ctx.camera.position; let best = null; let least = NEAR; const want = String(speaker ?? '').split('.').at(-1);
    for (const o of police.officers) { const d = Math.hypot(o.x - c.x, o.z - c.z) + (o.kind === want ? 0 : 12); if (o.character && !o.down && d < least) { least = d; best = o; } } return best?.character ?? null;
  }
  function near(who) { const p = who?.object3D?.position; if (!p) return false; if (who.object3D.parent && who.object3D.parent !== ctx.systems.characters?.root) return true; const c = ctx.camera?.position; return !c || Math.hypot(p.x - c.x, p.z - c.z) < NEAR; }

  // ---- asking, once ---------------------------------------------------------------------------------------

  function ask(line) {
    asking = { line, card: null };
    asking.card = askCard(ctx, (yes) => {
      const { line: first } = asking; asking = null; config.set('voice.on', yes); if (yes) browser.prime(); page?.refresh?.();
      if (first.talk?.done) { over(first, 'dropped'); return; }
      if (yes || !first.written) { if (now) finish2('cut'); begin(first); } else over(first, 'dropped');
    });
  }

  // ---- the lines of other systems ------------------------------------------------------------------------

  /** `speech`: a line that a system has already written on the display. */
  function heard(o) {
    if (gone) return; const key = String(o.key ?? '');
    offer(make({ speaker: o.speaker, by: o.by, text: o.key, vars: o.vars, rank: o.kind, body: o.body, temper: o.temper, seed: o.seed, talk: o.talk, seconds: o.seconds, id: key || undefined, slot: o.kind === 'story' ? key : null, screen: !o.card, written: true }));
  }

  // ---- settings --------------------------------------------------------------------------------------------

  function status() { return muted() ? 'muted' : engineFor(language())?.id ?? (hosted.resting || (browser.resting && browser.of(language()).length) ? 'resting' : 'none'); }
  /** The note on the page of the sound has changed: open pages look again at every change of a setting. */
  const renew = () => events.emit('config:change', { key: 'voice.engine' });
  const test = () => { if (consent() !== true) config.set('voice.on', true); browser.prime(); void system.say({ speaker: 'voice.line.who', text: 'voice.line.text', rank: 'story', test: true, screen: false }); page?.refresh?.(); renew(); };
  const rows = () => [
    { type: 'toggle', key: 'voice.on', id: 'voice', get: () => consent() === true, set: (v) => { config.set('voice.on', v); if (v) browser.prime(); else quiet('stopped'); } },
    { type: 'action', key: 'voice.test', get note() { return now?.test && !now.engine ? 'voice.line.text' : 'voice.engine.' + status(); }, id: 'voicetest', run: test },
  ];
  /** On the page "Sound" of `audio`, below its own rows; without it on a page of its own. */
  function settings() {
    const { shell } = ctx.game; const sound = shell?._pages?.get?.('audio');
    if (!sound) { page = shell?.page?.('voice', { title: 'voice.on', rows }) ?? null; return; }
    const own = sound.rows; sound.rows = () => [...own(), ...rows()]; const mine = sound.rows; page = { refresh() {}, remove() { if (sound.rows === mine) sound.rows = own; } };
  }

  function quiet(reason) { const all = queue; queue = []; for (const q of all) over(q, 'dropped'); if (now) finish(reason); duck(false); }

  const touched = () => { if (consent() === true) browser.prime(); };

  const system = {
    id: 'voice',

    /**
     * Somebody says a line: it is written on the display and, if the player wants voices, spoken. One at a time.
     * @param {{ speaker: string, text: string, vars?: object, lang?: string, id?: string, rank?: 'story'|'police'|'happening'|'street'|number, name?: string, by?: string, body?: object, seed?: number, temper?: string, screen?: boolean }} o see the document
     * @returns {Promise<'end'|'next'|'cut'|'stopped'|'dropped'>} when it is over
     */
    say(o) { if (!o || typeof o.text !== 'string') throw new TypeError('voice.say needs a text'); const line = make(o); offer(line); return line.over; },
    /** Silence at once, and nobody waits any more. */
    stop() { quiet('stopped'); },
    /** Does he want voices: true, false, or undefined when he has not been asked. */ get on() { return consent(); },
    get speaking() { return now ? { id: now.id, speaker: now.speaker, engine: now.engine?.id ?? 'written', begun: now.begun, share: now.begun ? Math.min(now.heard / now.seconds, 1) : 0 } : null; },
    /** `hosted`, `browser`, `resting`, `none` or `muted`: what would speak now. */ get engine() { return status(); },
    /** 0…1, how far the mouth of the speaker is open. */ get mouth() { return mouth.open; },
    stats: () => ({ ...tally, waiting: queue.length, asking: Boolean(asking), ducked, engine: status(), pace }),

    init() {
      ctx.i18n.register('voice', STRINGS); settings();
      hosted.start?.(globalThis.window?.claude?.use?.bind(window.claude), renew); browser.start?.(renew);
      events.on('speech', heard);
      events.on('game:pause', () => { if (!ctx.time.paused || held || asking || !now || now.test) return; held = true; if (now.engine && !now.engine.pause()) { now.again = now.begun ? now.heard / now.seconds : 0; } });
      events.on('game:resume', () => { if (!held) return; held = false; const line = now; if (!line) { advance(); return; } if (!line.engine) return; if (line.again === undefined) { line.engine.resume(); return; } const done = line.again > 0.7; line.again = undefined; if (done) finish('end'); else { line.tried.delete(line.engine.id); begin(line); } });
      for (const type of ['ui:quit', 'i18n:change', 'game:teleport']) events.on(type, () => { if (type !== 'game:teleport' || !now?.talk) quiet('stopped'); });
      events.on('config:change', ({ key }) => { if ((key === 'audio.on' || key === 'audio.master') && muted()) quiet('stopped'); });
      if (globalThis.document) for (const type of GESTURES) document.addEventListener(type, touched, { capture: true, passive: true });
      ctx.debug.register('voice.stats', () => system.stats()); ctx.debug.register('voice.now', () => system.speaking); ctx.debug.register('voice.say', (text, o = {}) => { void system.say({ speaker: 'voice.line.who', text, ...o }); return system.speaking; }); ctx.debug.register('voice.stop', () => system.stop()); ctx.debug.register('voice.mouth', () => mouth.open);
    },

    /** Real time: a voice does not wait for a slow picture. */
    frame(rdt) {
      clock += rdt; if (asking) { asking.card.frame(); if (ctx.game.phase !== 'play') { asking.card.close(); over(asking.line, 'dropped'); asking = null; } return; }
      if (hosted.busy || browser.busy) { const rested = hosted.resting || browser.resting; if (hosted.busy) hosted.tick(rdt); if (browser.busy) browser.tick(rdt); if (rested && !hosted.resting && !browser.resting) renew(); }
      if (!now && !queue.length && since > NEXT) { if (ducked) duck(false); return; }
      if (held && !now?.test) return;
      if (since <= NEXT) { since += rdt; if (since > NEXT && !now) advance(); }
      for (let i = queue.length - 1; i >= 0; i--) { const q = queue[i]; if ((q.left -= rdt) <= 0 || q.talk?.done) { queue.splice(i, 1); over(q, 'dropped'); } else if (q.talk?.left < HOLD) q.talk.left = HOLD; }
      const line = now; if (!line) return;
      if (line.talk?.done) { finish('stopped'); return; }
      if (line.soon > 0 && (line.soon -= rdt) <= 0) { launch(line); if (now !== line) return; }
      if (line.begun) { line.heard += rdt; line.spent = (line.spent ?? 0) + rdt; }
      if (!line.engine) { mouth.set(openAt(line.shape.open, line.heard / line.seconds)); if (line.heard >= line.seconds) finish('end'); return; }
      const share = line.begun ? Math.min(line.heard / line.seconds, 0.985) : 0; mouth.set(openAt(line.shape.open, share)); hold(line);
      if (line.pages && line.screen) { if (share >= line.pages[line.page].until) { line.page++; turn(line); } else if ((line.until -= rdt) <= 0) turn(line); }
      if (line.spent > line.seconds * 2.5 + 8) { line.engine.stop(); finish('end'); }                                   // it was never told
    },

    dispose() {
      gone = true; if (asking) { asking.card.close(); over(asking.line, 'dropped'); asking = null; } quiet('stopped'); hosted.dispose?.(); browser.dispose?.(); page?.remove?.(); page = null;
      if (globalThis.document) for (const type of GESTURES) document.removeEventListener(type, touched, { capture: true });
    },
  };
  return system;
}
