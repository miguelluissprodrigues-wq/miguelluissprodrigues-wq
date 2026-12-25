/**
 * economy — the wallet (docs/systems/missions.md, "Wallet"; docs/systems/era.md, "Money"). Three-free. Emits `money:change { money, delta, reason }`. Saved. No knobs, no hooks.
 * It holds whole escudos until the end of 2001 and whole euros after; what is in it is changed at 200.482 when the year does.
 * Shops, garage and properties come later and go through the same three calls.
 */
import { exchange } from '../era.js';

/** A whole number from 0 up, or an error that names the call. */
function whole(call, amount) {
  if (!Number.isFinite(amount) || amount < 0) throw new RangeError(`economy.${call}: ${amount}`);
  return Math.round(amount);
}

export default function create(ctx) {
  const now = () => ctx.era?.currency ?? 'EUR';
  let money = 0; let currency = now();

  /** @param {number} delta @param {string|{ reason?: string }} why */
  function move(delta, why) {
    if (!delta) return;
    money += delta;
    ctx.events.emit('money:change', { money, delta, reason: (typeof why === 'object' ? why?.reason : why) ?? 'other' });
  }

  /** At the bank: no event, for nothing was earned or lost. */
  function change() {
    if (currency === now()) return;
    money = exchange(money, currency, now()); currency = now();
  }

  return {
    id: 'economy',
    /** Whole escudos or euros, never below 0. */
    get money() { change(); return money; },
    /** `'EUR'` or `'PTE'` */
    get currency() { change(); return currency; },
    /** @param {number} amount in the money of the year @param {string} reason @returns {number} the new sum */
    add(amount, reason) { change(); move(whole('add', amount), reason); return money; },
    can(amount) { change(); return money >= whole('can', amount); },
    /**
     * @param {number} amount in the money of the year @param {string|{ reason?: string, force?: boolean }} [o] `force` (fines, hospital): takes what there is when it is not enough
     * @returns {boolean} whether all of it was paid
     */
    spend(amount, o) {
      change();
      const sum = whole('spend', amount);
      const enough = money >= sum;
      if (enough || o?.force) move(-Math.min(sum, money), o);
      return enough;
    },
    init() {
      ctx.debug?.register('economy.money', () => { change(); return money; });
      ctx.debug?.register('economy.add', (n) => { change(); if (n < 0) move(-Math.min(whole('add', -n), money), 'debug'); else move(whole('add', n), 'debug'); return money; });
    },
    /** Euros are saved as they always were; escudos say so. */
    serialize() { change(); return currency === 'PTE' ? { v: 1, money, currency } : { v: 1, money }; },
    deserialize(data) {
      if (data.v !== 1) throw new Error('economy: unknown save version ' + data.v);
      money = Number.isFinite(data.money) ? Math.max(0, Math.round(data.money)) : 0;
      currency = data.currency === 'PTE' ? 'PTE' : 'EUR';
    },
    dispose() {},
  };
}
