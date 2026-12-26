/**
 * What he has instead of the alert while he plays the badge (docs/STORY.md 6): suspicion, five eyes that open by quarters, and standing, 0 to 100, what the force owes him. Never what he did, only what was seen, heard or does not add up.
 * Pure, three-free; days are given to it. `heat.badge` is one of these, or null.
 */
import { BADGE, DEEDS } from '../../content/police.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** Crimes of CRIMES that anybody else would be chased for: what they are for him. Everything not named: `drive`. */
const MEANS = { punch: 'force', assault: 'force', threat: 'nothing', carjack: 'nothing', hitAndRun: 'bystander', killing: 'bystander', explosion: 'bystander', gunfire: 'round', officerDown: 'bystander', officerPunch: 'force', policeRammed: 'force', policeWrecked: 'force' };

export class Badge {
  /** @param {{ eyes?: number, standing?: number, change?: (e: { eyes, prev, standing, reason, by }) => void }} [o] */
  constructor({ eyes = 0, standing = 40, change = () => {} } = {}) { this.quarters = Math.round(clamp(eyes, 0, 5) * 4); this.standing = clamp(standing, 0, 100); this.change = change; /** What is open against him, the latest last. */ this.reasons = []; this.suspended = false; }

  /** Whole eyes that are open. */
  get eyes() { return Math.floor(this.quarters / 4); }
  /** Do they treat him as one of them? */
  get trusted() { return !this.suspended && this.eyes < 5; }
  /** Are the car and its lamp still his? They are withdrawn with the fourth eye. */
  get lamp() { return !this.suspended && this.eyes <= BADGE.colleague; }

  /**
   * @param {string} deed a key of DEEDS @param {{ seen?: boolean, by?: string }} [o] `seen`: did anybody see it (only some deeds ask); `by`: who, for the line that says why @returns {number} the eyes now
   */
  mark(deed, { seen = true, by = '' } = {}) {
    const d = DEEDS[deed]; if (!d) throw new RangeError('badge: no deed ' + deed); if (this.suspended) return this.eyes; const prev = this.eyes; const was = this.standing;
    if (d.standing && (!d.saw || seen || d.standing < 0)) this.standing = clamp(this.standing + d.standing, 0, 100);
    if (d.eyes && (!d.saw || seen)) {
      // Whoever is well thought of has the benefit of the doubt: an eye takes twice as much.
      this.quarters = clamp(this.quarters + d.eyes * 4 * (d.eyes > 0 && was > 60 ? 0.5 : 1), 0, 20); if (d.eyes > 0) { this.reasons.push(deed); if (this.reasons.length > 8) this.reasons.shift(); }
    }
    if (this.eyes >= 5) this.suspended = true;
    if (this.eyes !== prev || this.standing !== was) this.change({ eyes: this.eyes, prev, standing: this.standing, reason: deed, by });
    return this.eyes;
  }

  /** An alert that anybody else would have got. @param {string} kind of CRIMES */
  crime(kind, seen) { return this.mark(MEANS[kind] ?? 'drive', { seen }); }

  /** A whole month without taking: down to two eyes, never below; once an inquiry is open time does nothing. */
  month() { if (this.eyes < 4 && this.quarters > 8) { const prev = this.eyes; this.quarters = Math.max(8, this.quarters - 4); this.change({ eyes: this.eyes, prev, standing: this.standing, reason: 'month', by: '' }); } }

  /** After the suspension: three eyes stay open. */
  back() { this.suspended = false; this.quarters = Math.min(this.quarters, 12); }

  serialize() { return { v: 1, quarters: this.quarters, standing: this.standing, reasons: [...this.reasons], suspended: this.suspended }; }
  /** @param {object} d of `serialize` @param {boolean} [jump] into another part of the story: suspicion halved, a third of the standing */
  static from(d, change, jump = false) { const b = new Badge({ change }); if (d?.v !== 1) return b; b.quarters = clamp(Math.round(d.quarters * (jump ? 0.5 : 1)) || 0, 0, 20); b.standing = clamp(d.standing * (jump ? 1 / 3 : 1) || 0, 0, 100); b.reasons = [...(d.reasons ?? [])]; b.suspended = Boolean(d.suspended) && !jump; return b; }
}
