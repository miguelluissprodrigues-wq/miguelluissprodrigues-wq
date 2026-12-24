/**
 * Radio (DESIGN 6, id `radio`; GAME_DESIGN C7): six invented stations with music that is composed and played by the game itself.
 *
 * Public API: `stations()`, `tune(id)`, `next()`, `prev()`, `current()`, `station`, `playing`, `audition(on)`, `showPlate(on)`, `stats()`: docs/systems/radio.md.
 * Events emitted: `radio:station { station, name }`, `radio:track { station, name, artist, title, length }`.
 * Events consumed: `audio:start`, `game:resume`, `quality:change`, `i18n:change`. Hooks: `frame`, `serialize`, `deserialize`. Knobs per tier: `TIERS`.
 */
import { Nodes } from '../synth/nodes.js';
import { playBuffer } from '../synth/notes.js';
import { CATALOGUE, STATION_IDS, STYLES } from './compose.js';
import { Plate } from './plate.js';
import { Samples } from './samples.js';
import { STRINGS } from './strings.js';
import { Transmitter } from './transmitter.js';
import { LATER, NOW, makerOf } from '../workshop.js';

/** voices: sources that sound at once, at most; doubles: second voices of chords, thirds, octaves; hall: a convolver, else two echoes. */
export const TIERS = {
  low: { voices: 16, doubles: false, hall: false }, medium: { voices: 22, doubles: true, hall: true }, high: { voices: 28, doubles: true, hall: true }, ultra: { voices: 28, doubles: true, hall: true },
};
/** The dial: off, then the stations. */
export const DIAL = ['off', ...STATION_IDS];
const FIRST = STATION_IDS[0];
/** Without a frame for so long a timer places the notes, ms. */
const TICK = 90;

// The rendered notes outlive a change of tier across Low.
let shared = null;

export default function create(ctx) {
  const { events, config } = ctx; const random = Math.random; let tier = TIERS[config.quality] || TIERS.medium;
  let station = FIRST; let audition = false; let plate = null; let page = null; let timer = 0; let context = null; let nodes = null; let ran = 0; let spent = 0; let frames = 0; let burst = false;
  // Pieces and notes are made in the workshop of `audio`, out of the way of the map: a station that is heard first, one that is only set later.
  const maker = makerOf(ctx); const run = (fn, label, idle = false) => maker.run(fn, idle ? LATER : NOW, label); run.hurry = maker.run.hurry && ((p) => maker.run.hurry(p, NOW));
  const transmitter = new Transmitter({ run, samples: null, tier: () => tier, random, onTrack(piece) { const { station: id, artist, title, length } = piece; const { name } = STYLES[id]; plate?.set(name, `${artist} — ${title}`); plate?.say(5); page?.refresh(); events.emit('radio:track', { station: id, name, artist, title, length }); } });

  const vehicle = () => { const v = ctx.systems.player ? ctx.systems.player.vehicle : ctx.systems.freedrive?.car; return v && v.alive !== false && !v.state?.wrecked ? v : null; };
  const inGame = () => !ctx.game.phase || ctx.game.phase === 'play';
  const wanted = () => (station === 'off' || !inGame() ? 'off' : audition || (vehicle() && !ctx.time.paused) ? station : 'off');

  /** Put the radio on the context of `audio`, again whenever that has made another one. */
  function connect() {
    const { audio } = ctx.systems; const c = audio?.context; if (!c || c.state === 'closed') return false; const bus = audio.bus('music'); if (!bus) return false; if (c === context && nodes) return true;
    context = c; nodes = new Nodes(c); transmitter.connect(nodes, bus); return true;
  }

  function work(dt) {
    if (!connect()) return; const t0 = performance.now(); ran = t0; const w = wanted();
    if (w === 'off') { if (transmitter.air) transmitter.off(0.25); } else if (transmitter.air?.station !== w) { transmitter.on(w); }
    if (burst && transmitter.nodes && context.state === 'running') { burst = false; const s = shared.get('static', 60); if (s && w !== 'off') playBuffer(nodes, ctx.systems.audio.bus('music'), { buffer: s.buffer, at: context.currentTime + 0.01, gain: 0.35, release: 0.05 }); }
    transmitter.pump(dt); spent += performance.now() - t0;
  }

  const turn = (by) => { const i = DIAL.indexOf(station); radio.tune(DIAL[(i + by + DIAL.length) % DIAL.length]); };
  const say = () => { plate?.set(station === 'off' ? ctx.t('radio.off') : STYLES[station].name, ''); plate?.say(3); };

  const radio = {
    id: 'radio',
    /** Station that is set, `'off'` for none, whether it is heard or not. */
    get station() { return station; },
    /** Is music heard, or about to be? */
    get playing() { return Boolean(transmitter.air); },
    /** @returns {{ id: string, name: string }[]} in the order of the dial, without `off` */
    stations: () => STATION_IDS.map((id) => ({ id, name: STYLES[id].name })),
    /** Set a station, or `'off'`. @returns {string} the station */
    tune(id) {
      if (!DIAL.includes(id)) throw new RangeError('unknown station: ' + id); if (id === station) return id; station = id; burst = true; say(); page?.refresh();
      events.emit('radio:station', { station: id, name: id === 'off' ? null : STYLES[id].name }); return id;
    },
    next() { turn(1); }, prev() { turn(-1); },
    /** What is on: seconds into the piece and its length; null while nothing plays and during an ident. */
    current() { const p = transmitter.playing(); return p ? { station: p.piece.station, artist: p.piece.artist, title: p.piece.title, at: p.at, length: p.piece.length } : null; },
    /** Play in a menu, too, until `game:resume` or `audition(false)`. */
    audition(on = true) { audition = Boolean(on); },
    /** `false`: another system shows station and track and has the buttons. */
    showPlate(on) { if (plate) plate.shown = Boolean(on); },
    stats() { return { tier, station, ...transmitter.stats(), samples: shared?.count || 0, pending: shared?.pending || 0, megabytes: Math.round((shared?.bytes || 0) / 1e4) / 100, most: Math.round((shared?.highest || 0) / 1e4) / 100, ms: frames ? spent / frames : 0 }; },

    init() {
      ctx.i18n.register('radio', STRINGS); if (shared) shared.use(run); else shared = new Samples(run); transmitter.samples = shared; shared.want(['static:60']);
      // The first piece is written and its notes are made while the game loads.
      if (station !== 'off') transmitter.warm(station);
      plate = new Plate({ root: ctx.uiRoot, t: ctx.t, onNext: () => radio.next(), onPrev: () => radio.prev() });
      page = ctx.game.shell?.page('radio', { title: 'radio.title', rows: () => [
        { type: 'list', key: 'radio.station', id: 'station', options: () => DIAL.map((id) => (id === 'off' ? { value: id, key: 'radio.off' } : { value: id, text: STYLES[id].name })), get: () => station, set: (id) => { radio.tune(id); radio.audition(id !== 'off'); } },
        { type: 'toggle', key: 'radio.preview', note: 'radio.previewNote', id: 'preview', get: () => audition, set: (on) => radio.audition(on) },
      ] }) || null;
      events.on('audio:start', () => connect()); events.on('game:resume', () => { audition = false; }); events.on('i18n:change', () => { plate?.label(); }); events.on('quality:change', () => { const now = TIERS[config.quality] || TIERS.medium; if (now !== tier) { tier = now; transmitter.off(); } });
      // Frames may be slow or stop; the clock of the music does not.
      timer = setInterval(() => { if (performance.now() - ran > TICK) work(0); }, TICK);
      const cmd = (name, fn) => ctx.debug.register('radio.' + name, fn); cmd('stats', () => radio.stats()); cmd('tune', (id) => radio.tune(id)); cmd('current', () => radio.current()); cmd('audition', (on) => radio.audition(on));
      /** Jump within the piece that plays, for tests: seconds from its beginning. */
      cmd('seek', (s) => { const { air } = transmitter; if (!air?.deck) return false; const slot = transmitter.slot(air.station); transmitter.note(air, context.currentTime); transmitter.off(); slot.began = transmitter.clock - s; slot.length = Math.max(slot.length, s + 20); return true; });
    },

    frame(rdt) {
      frames++; const { input } = ctx; const v = inGame() && !ctx.time.paused ? vehicle() : null;
      if (v && input.context === 'vehicle') { if (input.pressed('radioNext')) radio.next(); if (input.pressed('radioPrev')) radio.prev(); }
      plate?.update(rdt, Boolean(v) && input.context === 'vehicle', input.device === 'touch'); work(ctx.time.paused && !audition ? 0 : rdt);
    },

    /** The station, and which piece each one is at. */
    serialize: () => ({ v: 1, station, at: Object.fromEntries(Object.entries(transmitter.dial).map(([id, s]) => [id, s.n])) }),
    deserialize(data) {
      if (data?.v !== 1) return; if (DIAL.includes(data.station)) station = data.station; transmitter.off();
      for (const [id, n] of Object.entries(data.at || {})) if (STATION_IDS.includes(id) && Number.isInteger(n) && n >= 0) transmitter.dial[id] = { n: n % CATALOGUE, began: null, length: 0 };
      if (station !== 'off' && transmitter.samples) transmitter.warm(station);
    },
    dispose() { clearInterval(timer); page?.remove(); page = null; plate?.remove(); plate = null; transmitter.off(0, true); nodes = null; context = null; },
  };
  return radio;
}
