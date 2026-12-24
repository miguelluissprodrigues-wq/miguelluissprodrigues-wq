/**
 * economy — the wallet (docs/systems/missions.md, "Wallet"). Three-free. Emits `money:change { money, delta, reason }`. Saved. No knobs, no hooks.
 * Shops, garage and properties come later and go through the same three calls.
 */

/** A whole number of euros from 0 up, or an error that names the call. */
function euros(call, amount) {
  if (!Number.isFinite(amount) || amount < 0) throw new RangeError(`economy.${call}: ${amount}`);
  return Math.round(amount);
}

export default function create(ctx) {
  let money = 0;

  /** @param {number} delta @param {string|{ reason?: string }} why */
  function move(delta, why) {
    if (!delta) return;
    money += delta;
    ctx.events.emit('money:change', { money, delta, reason: (typeof why === 'object' ? why?.reason : why) ?? 'other' });
  }

  return {
    id: 'economy',
    /** Whole euros, never below 0. */
    get money() { return money; },
    /** @param {number} amount € @param {string} reason @returns {number} the new sum */
    add(amount, reason) { move(euros('add', amount), reason); return money; },
    can: (amount) => money >= euros('can', amount),
    /**
     * @param {number} amount € @param {string|{ reason?: string, force?: boolean }} [o] `force` (fines, hospital): takes what there is when it is not enough
     * @returns {boolean} whether all of it was paid
     */
    spend(amount, o) {
      const sum = euros('spend', amount);
      const enough = money >= sum;
      if (enough || o?.force) move(-Math.min(sum, money), o);
      return enough;
    },
    init() {
      ctx.debug?.register('economy.money', () => money);
      ctx.debug?.register('economy.add', (n) => (n < 0 ? move(-Math.min(euros('add', -n), money), 'debug') : move(euros('add', n), 'debug'), money));
    },
    serialize: () => ({ v: 1, money }),
    deserialize(data) {
      if (data.v !== 1) throw new Error('economy: unknown save version ' + data.v);
      money = Number.isFinite(data.money) ? Math.max(0, Math.round(data.money)) : 0;
    },
    dispose() {},
  };
}
