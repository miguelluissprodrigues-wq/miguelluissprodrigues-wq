/**
 * era — which year it is, and what follows from it (docs/systems/era.md; GAME_DESIGN C17, STORY 5 and 7.4). Before all other systems: the world is dressed for the
 * year before they read it. `ctx.era` is there from its `init` on and outlasts a change of tier; without this system it is undefined: read `ctx.era?.…`.
 *
 * Emits `era:change { year, month, day, part, id, before }` when the date was set (not at midnight). Saved. No knobs; per frame one comparison.
 */
import { EURO_FROM, MASKS, MONEY, NUMBERS, PARTS, RATE } from '../content/eras.js';
import { TODAY, dateOf, dayOf, partOf, split, toDay, lastOf } from './era/calendar.js';
import { putBoards } from './era/boards.js';
import { Card } from './era/card.js';
import { Dress } from './era/dress.js';
import { STRINGS } from './era/strings.js';

const EURO = dayOf(EURO_FROM);
const UNTIL = new Map(MASKS.map((m) => [m.id, dayOf(m.until)]));
const gone = (id, day) => partOf(day).id !== 'now' && day < UNTIL.get(id);
/** Ids of what was not built on a day. */
export const masksOn = (day) => MASKS.filter((m) => gone(m.id, day)).map((m) => m.id);
const currencyOn = (day) => (day < EURO ? 'PTE' : 'EUR');

/** Another money: whole escudos or whole euros. */
export function exchange(sum, from, to) {
  if (from === to) return sum;
  return Math.round(to === 'PTE' ? sum * RATE : sum / RATE);
}

/** One for a page: the state, and all that others read. `base` is the ctx that every system's own one inherits from. */
class Era {
  constructor(base) {
    this._base = base; this._set = TODAY; this._at = 1; this._shown = { day: NaN, is: null, part: null, lang: undefined, words: '' }; this._busy = null; this._own = false;
    this.dress = new Dress(base.world); this.card = new Card(base);
  }

  // ---- the date ---------------------------------------------------------------------------------------

  /** Days since 1 January 1970. The calendar goes on with the days of the game and stands still on the last day of a part. */
  get today() {
    const day = this._set + Math.max(0, (this._base.time?.day ?? 1) - this._at);
    return Math.min(day, Math.max(this._set, lastOf(partOf(this._set))));
  }

  /** Made anew when the day is another one: reading the year costs a comparison and no memory. */
  get _date() {
    const day = this.today; const d = this._shown;
    if (d.day !== day) { d.day = day; d.is = split(day); d.part = partOf(day); d.lang = undefined; d.words = ''; }
    return d;
  }

  get year() { return this._date.is.year; }

  /** 1…12 */
  get month() { return this._date.is.month; }

  get day() { return this._date.is.day; }

  /** 0 Sunday … 6 */
  get weekday() { return this._date.is.weekday; }

  /** 1…5 */
  get part() { return this._date.part.part; }

  /** `'1987' '1996' '2002' '2011' 'now'` */
  get id() { return this._date.part.id; }

  /** @param {number|string} part 1…5 or an id */
  is(part) { return this.part === part || this.id === part; }

  /** The date for the display, `12 jun 1987`; empty today, whose display shows none. */
  written() {
    if (this.id === 'now') return '';
    const { t, i18n } = this._base; const d = this._date;
    if (!d.words || d.lang !== i18n?.lang) { d.lang = i18n?.lang; d.words = t('era.date', { d: d.is.day, m: t('era.month.' + d.is.month), y: d.is.year }); }
    return d.words;
  }

  // ---- figures ----------------------------------------------------------------------------------------

  /** A figure of `NUMBERS` for the year. Today: 1 for factors, 0 for additions. @param {string} name @param {number} [other] for a name that is not in the table */
  number(name, other) {
    const row = NUMBERS[name];
    if (row) return row[this.part - 1];
    if (other === undefined) throw new RangeError('era: no such number: ' + name);
    return other;
  }

  /** A row of `MONEY` for the part, in its own money; null where the present has no such figure. `money('fines')[level]` */
  money(kind) { const row = MONEY[this.part - 1]; if (!(kind in row)) throw new RangeError('era: no such sum: ' + kind); return row[kind]; }

  /** `'PTE'` until the end of 2001, `'EUR'` after. */
  get currency() { return currencyOn(this._set); }

  /** A sum of one money in the money of the year, whole. */
  convert(sum, from = 'EUR') { return exchange(sum, from, this.currency); }

  /** How a sum of the years of the escudo is spoken: `5 contos`, `um conto`, `500 paus`. */
  spoken(sum) {
    const { t, i18n } = this._base;
    if (sum === 1000) return t('era.conto');
    return sum >= 1000 && sum % 500 === 0 ? t('era.contos', { n: i18n.number(sum / 1000, sum % 1000 ? 1 : 0) }) : t('era.paus', { n: i18n.number(sum) });
  }

  /** Was it there already? `'marina' 'motorway' 'ring' 'shopping' 'cabin'` */
  built(id) { if (!UNTIL.has(id)) throw new RangeError('era: no such mask: ' + id); return !gone(id, this._set); }

  // ---- change -----------------------------------------------------------------------------------------

  /** True while the town changes: the date is the new one, the systems are being built. */
  get changing() { return this._busy !== null; }

  /**
   * Another date, behind a cut. Within a part, and wherever nothing was built in between, it is a number that changes and the promise is resolved at once. Otherwise every
   * system is built anew, as on a change of tier across Low (saved parts are kept, a mission under way is not: call it between missions).
   * @param {string|number|{ year, month, day }} date see `toDay` @param {{ card?: boolean }} [o] card: the card of the part, by default when the part is another one
   * @returns {Promise<boolean>} whether the world is another one; rejects without such a date, or while another change is under way
   */
  async set(date, { card } = {}) {
    const day = toDay(date);
    if (this._busy) throw new Error('era: a change is under way');
    const before = { part: this.part, id: this.id };
    const show = card ?? partOf(day).part !== before.part;
    if (show) void this.card.show(partOf(day), true);
    let other = false;
    try { other = await this._go(day, this._base.time?.day ?? 1); } catch (error) { this.card.remove(); throw error; }
    this.card.let();
    const { year, month, part, id } = this;
    this._base.events.emit('era:change', { year, month, day: this.day, part, id, before });
    return other;
  }

  /** For `save`: the year of a save, or of a new game, before its parts are given out. No card, no event unless the world changes. */
  async open(data) {
    const it = readable(data) ? data : { day: TODAY, at: 1 };
    if (await this._go(it.day, it.at)) this._base.events.emit('era:change', { year: this.year, month: this.month, day: this.day, part: this.part, id: this.id, before: null });
  }

  async _go(day, at) {
    const now = () => { this._set = day; this._at = at; this._money(); };
    if (masksOn(day).join(' ') === this.dress.worn) { now(); return false; }
    const { game, world } = this._base; const at0 = game.subject?.(); const stood = () => Boolean(at0 && this.dress.regionAt(at0.x, at0.z)); const before = stood();
    this._busy = game.reinit(() => { now(); this.dress.wear(masksOn(day)); });
    this._own = true;                                 // what is saved on the way through is the day before
    try {
      await this._busy;
      // On a quay that is not there yet, or in a field on which there are houses now: to the station.
      const to = (before || stood()) && world.anchor('spawn.default');
      if (to) await game.teleport(to.x, to.z, to.heading, to.y);
    } finally { this._busy = null; this._own = false; }
    return true;
  }

  /** `ui/format.js` reads it there. */
  _money() { const { i18n } = this._base; if (i18n) i18n.currency = this.currency === 'PTE' ? 'PTE' : undefined; }

  /** The first system of the page: the year of the save must be known before any other system looks at the world. */
  _begin(day, at) { this._set = day; this._at = at; this._money(); this.dress.wear(masksOn(day)); }
}

const readable = (d) => Boolean(d) && d.v === 1 && Number.isInteger(d.day) && Number.isInteger(d.at) && d.day >= dayOf(PARTS[0].from) && d.day < TODAY + 40000;

/** What core will apply to the systems in a moment: the save of this start, as `main.js` finds it. */
function awaited({ game }) {
  const hot = globalThis.window?.claude?.hot?.data;
  if (game.roaming) return null;
  const save = hot && hot.v && hot.systems ? hot : game.loadSave?.();
  return readable(save?.systems?.era) ? save.systems.era : null;
}

/** `?year=1987` on a developer's machine: a part's id or a date. */
function asked() {
  const { location } = globalThis; if (!location || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname ?? '')) return null;
  const year = new URLSearchParams(location.search).get('year');
  return year ? toDay(year) : null;
}

export default function create(ctx) {
  const proto = Object.getPrototypeOf(ctx); const base = proto && proto !== Object.prototype ? proto : ctx;
  const era = base.era ??= new Era(base);
  let late = null; let away = null;
  return {
    id: 'era',
    init() {
      ctx.i18n.register('era', STRINGS);
      if (!era.begun) {
        era.begun = true;
        const from = awaited(ctx); const day = asked();
        if (day !== null) era._begin(day, ctx.time.day); else if (from) era._begin(from.day, from.at); else era._begin(TODAY, 1);
        era.fixed = day !== null;
      } else era._money();
      const boards = era.dress.boards.filter((b) => b.main === MASKS[0].roads.names[0]);      // the ring has none
      if (boards.length && ctx.gfx && ctx.scene) away = putBoards(ctx, boards);
      // A save that nobody had announced: once more, with the year it says.
      ctx.events.on('game:ready', () => { if (!late) return; const { day, at } = late; late = null; queueMicrotask(() => { era._go(day, at).catch((error) => ctx.debug.error('era', error, 'late')); }); });
      const { debug } = ctx;
      debug.register('era.set', (date, o) => era.set(date, o));
      debug.register('era.state', () => ({ date: dateOf(era.today), year: era.year, month: era.month, day: era.day, weekday: era.weekday, part: era.part, id: era.id, currency: era.currency, masks: era.dress.worn, hidden: [...era.dress.hidden], boards: era.dress.boards.length, changing: era.changing }));
      debug.register('era.card', (part = era.part) => { void era.card.show(PARTS[part - 1]); });
    },
    frame(rdt) { era.card.frame(rdt); },
    serialize: () => ({ v: 1, day: era.today, at: ctx.time.day }),
    deserialize(data) {
      if (era._own || era.fixed) { era.fixed = false; return; }
      if (!readable(data)) throw new Error('era: unknown save version or date');
      if (masksOn(data.day).join(' ') === era.dress.worn) { era._set = data.day; era._at = data.at; era._money(); } else late = { day: data.day, at: data.at };
    },
    dispose() { away?.(); away = null; },
  };
}
