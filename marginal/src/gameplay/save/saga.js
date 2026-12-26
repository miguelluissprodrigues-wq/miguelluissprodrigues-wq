/**
 * What the saga keeps (docs/STORY.md 2, "What each lead holds in the saved game"; 4.9; 7.4): for each lead the part he has reached and has finished, his figures and his purse of each part;
 * the marbles, one tally for both. The answers themselves are the flags of `missions`. Pure: no game, no DOM. Held and saved by `missions` as `saga`; money in contos, purses in whole escudos or euros.
 */
import { BEGINNING, FIXED, FLAGS } from '../../content/missions/flags.js';

export const LEADS = ['street', 'badge'];
export const PRESENT = 5;
const whole = (v, other = 0) => (Number.isFinite(v) ? Math.round(v) : other);
const fresh = (lead) => ({ part: 0, finished: [], ...BEGINNING[lead], purses: {} });
const known = (part) => Number.isInteger(part) && part >= 1 && part <= PRESENT;

/** What an answer adds to a figure. */
const adds = (flag, answer) => FLAGS[flag]?.number?.[answer] ?? {};

export class Saga {
  constructor() { this.clear(); }

  /** As before the first card: the present, the street, nothing begun. */
  clear() { this.lead = 'street'; this.trial = false; this.marbles = 0; this.leads = { street: fresh('street'), badge: fresh('badge') }; }

  /** Has either story of the past been begun? Otherwise nothing of this is saved, and the save is the one it always was. */
  get begun() { return LEADS.some((l) => this.leads[l].part > 0); }

  /**
   * Another story, or the same one in another part: the purse of the one he leaves is put away.
   * @param {string} lead @param {number} part 1…5 @param {{ from: number, purse: { money: number, currency: string } }} o the part he leaves, and what is in his purse
   * @returns {{ money: number, currency?: string }} the purse he has there: an empty one the first time
   */
  open(lead, part, { from, purse }) {
    if (!LEADS.includes(lead)) throw new RangeError('no such lead: ' + lead); if (!known(part)) throw new RangeError('no such part: ' + part);
    this.leads[this.lead].purses[from] = { money: whole(purse.money), currency: purse.currency }; this.lead = lead;
    const l = this.leads[lead]; if (part < PRESENT) l.part = Math.max(l.part, part);
    return l.purses[part] ?? { money: 0 };
  }

  /** He plays the first mission of the saga again as a new story: the figures begin anew. */
  restart(lead) { const { purses } = this.leads[lead]; this.leads[lead] = { ...fresh(lead), part: 1, purses: { ...purses } }; delete this.leads[lead].purses[1]; if (!this.leads[lead === 'street' ? 'badge' : 'street'].part) this.marbles = 0; }

  _add(lead, figures, sign = 1) {
    for (const [k, v] of Object.entries(figures)) if (k === 'marbles') this.marbles += sign * v; else { const l = this.leads[k in BEGINNING.street ? 'street' : k in BEGINNING.badge ? 'badge' : lead]; l[k] = whole(l[k]) + sign * v; }
  }

  /**
   * A mission of the saga is done. Played again with another answer, the figures follow the new one; they are never added twice.
   * @param {object} mission @param {{ first: boolean, now: Record<string, string>, before: Record<string, string> }} o its answers, by the full name of the flag, and those of the last time
   */
  passed(mission, { first, now, before }) {
    for (const [flag, answer] of Object.entries(now)) { if (!first && before[flag] !== undefined) this._add(mission.lead, adds(flag, before[flag]), -1); if (first || before[flag] !== undefined) this._add(mission.lead, adds(flag, answer)); }
    if (first) this._add(mission.lead, FIXED[mission.id] ?? {});
  }

  /** All missions of a part are done. */
  finish(lead, part) { const l = this.leads[lead]; if (!l.finished.includes(part)) l.finished.push(part); }

  serialize() { return { v: 1, lead: this.lead, marbles: this.marbles, ...(this.trial ? { trial: true } : {}), leads: JSON.parse(JSON.stringify(this.leads)) }; }

  /** Without a part, or with one that nobody can read: the present. @returns {boolean} whether it was read */
  deserialize(data) {
    this.clear(); if (data === undefined || data === null) return true; if (data.v !== 1 || !LEADS.includes(data.lead)) return false;
    this.lead = data.lead; this.marbles = whole(data.marbles); this.trial = data.trial === true;
    for (const lead of LEADS) {
      const from = data.leads?.[lead]; const to = this.leads[lead]; if (!from) continue;
      to.part = known(from.part) ? from.part : 0; to.finished = (from.finished ?? []).filter(known); for (const k of Object.keys(BEGINNING[lead])) to[k] = whole(from[k], to[k]);
      for (const [part, p] of Object.entries(from.purses ?? {})) if (known(Number(part)) && Number.isFinite(p?.money)) to.purses[part] = { money: Math.max(0, whole(p.money)), currency: p.currency === 'PTE' ? 'PTE' : 'EUR' };
    }
    return true;
  }
}

/** What he answered, or the default of the flag. Unknown flag: `RangeError`. @param {Record<string, string>} flags of `missions` */
export function answerOf(flags, flag) { const f = FLAGS[flag]; if (!f) throw new RangeError('no such flag: ' + flag); return f.values.includes(flags[flag]) ? flags[flag] : f.other; }

/** The word about somebody that the choices have left, `null` for nothing in particular. @param {string} of */
export function stanceOf(flags, of) { for (const [id, f] of Object.entries(FLAGS)) if (f.stance?.of === of) return f.stance.by[answerOf(flags, id)] ?? null; throw new RangeError('no such stance: ' + of); }

/** What the first part hands on, with the default for whatever was not played: `{ debt, account, standing, marbles }`. For the parts after it. */
export function inheritance(flags) {
  const out = { ...BEGINNING.street, account: BEGINNING.badge.account, standing: BEGINNING.badge.standing, marbles: 0 };
  for (const id of Object.keys(FLAGS)) for (const [k, v] of Object.entries(adds(id, answerOf(flags, id)))) out[k] += v;
  for (const fixed of Object.values(FIXED)) for (const [k, v] of Object.entries(fixed)) out[k] += v;
  return out;
}
