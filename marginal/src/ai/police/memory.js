/**
 * What the force remembers: for each offence a plate, the kind and colour of the vehicle, his clothes, as far as somebody saw them, for a time that depends on the offence. Another vehicle, other clothes and new paint
 * shorten it. And whom a bent officer has taken money from. Pure, three-free; `tick` moves it on.
 */
import { CRIMES, MEMORY } from '../../content/police.js';

/** How he looks now: `{ plate, type, color, clothes }`, vehicle fields null on foot. */
export class Memory {
  constructor(tune = MEMORY) { this.tune = tune; this.list = []; this.givers = new Map(); }

  /**
   * Somebody in authority saw, or was told of, an offence.
   * @param {{ plate: string|null, type: string|null, color: number|null, clothes: string|null }} look only what was seen: null for the rest @param {string} kind of CRIMES @param {number} [level] of the alert
   */
  note(look, kind, level = CRIMES[kind].level) {
    if (!look.plate && !look.type && !look.clothes) return null;
    const { tune } = this; const left = tune.seconds[Math.min(5, Math.max(1, level))];
    let r = this.list.find((q) => (look.plate ? q.plate === look.plate : !q.plate && q.clothes === look.clothes));
    if (r) { r.left = Math.max(r.left, left) * (left >= r.left ? 1 : tune.again); r.left = Math.min(r.left, tune.seconds[5] * tune.again); r.level = Math.max(r.level, level); r.clothes = look.clothes ?? r.clothes; r.type = look.type ?? r.type; r.color = look.color ?? r.color; if (CRIMES[kind].points >= CRIMES[r.kind].points) r.kind = kind; return r; }
    r = { plate: look.plate, type: look.type, color: look.color, clothes: look.clothes, kind, level, left };
    this.list.push(r);
    if (this.list.length > tune.most) this.list.splice(this.list.reduce((k, q, i, a) => (q.left < a[k].left ? i : k), 0), 1);
    return r;
  }

  /** @param {number} h s @param {object} look as he is now */
  tick(h, look) {
    const { tune, list } = this;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i]; let k = 1;
      if (r.plate && look.plate !== r.plate) k *= tune.other;
      if (r.clothes && look.clothes !== r.clothes) k *= tune.clothes;
      r.left -= h * k; if (r.left <= 0) list.splice(i, 1);
    }
  }

  /**
   * Would they know him, as he looks now? The gravest record that fits. @param {object} look
   * @returns {{ by: 'plate'|'car'|'face', record: object } | null} `car`: another plate on the same kind of vehicle in the same colour; `face`: his clothes, only seen from near
   */
  knows(look) {
    let best = null;
    for (const r of this.list) {
      const by = look.plate && r.plate === look.plate ? 'plate' : look.type && r.type === look.type && r.color === look.color ? 'car' : r.clothes && look.clothes === r.clothes ? 'face' : null;
      if (by && (!best || r.level > best.record.level || (r.level === best.record.level && rank(by) < rank(best.by)))) best = { by, record: r };
    }
    return best;
  }

  /** New paint, new plates: nobody knows the vehicle any more; what they know of him himself fades sooner. */
  respray() { const { tune, list } = this; for (let i = list.length - 1; i >= 0; i--) { const r = list[i]; if (!r.plate && !r.type) continue; r.plate = r.type = r.color = null; r.left *= tune.paint; if (!r.clothes) list.splice(i, 1); } }

  /** That matter is settled. */
  drop(record) { const i = this.list.indexOf(record); if (i >= 0) this.list.splice(i, 1); }

  /** He gave an officer money. @param {string} who his kind and seed */
  paid(who, sum) { const g = this.givers.get(who) ?? { times: 0, sum: 0 }; g.times++; g.sum += sum; this.givers.set(who, g); }

  clear() { this.list.length = 0; }
}
const rank = (by) => (by === 'plate' ? 0 : by === 'car' ? 1 : 2);
