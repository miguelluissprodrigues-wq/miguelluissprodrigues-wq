/**
 * Tells the player why everything goes slowly: at most three fixed steps a frame mean slow motion below twenty frames a second. Once a session, when the game has
 * run below `FEWEST` frames a second for `LONG` seconds and the pace keeper has nothing left that it could take without a pause; the pause menu then has "Lower
 * quality now" (`game.offerQuality`, page of `core/gfx/pace.js`). `docs/systems/freedrive.md`, "Slow machines".
 */
import { TIERS } from '../core/config.js';

const FEWEST = 15;                     // frames a second
const LONG = 5;                        // s of that in a row
const CALM = 1.5;                      // s better than that before the count begins anew: one good frame is no recovery

const told = new WeakSet();            // of games: a system that is built again does not say it twice

export class Struggle {
  /** @param {object} ctx */
  constructor(ctx) { this.ctx = ctx; this.slow = 0; this.good = 0; }

  /** Has the keeper anything left that it could take while the game runs? Only phones have one; elsewhere the tier goes down by itself. */
  spent() {
    const { config, gfx } = this.ctx; const pacer = gfx?.pace?.pacer;
    if (!config.phone || !pacer) return true;
    return pacer.steps(config.quality, config.autoTier).every((s) => pacer.taken.includes(s.id));
  }

  /** Once a drawn frame. @param {number} rdt real s, cut at 0.1 by the loop @returns {boolean} whether it was said now */
  frame(rdt) {
    const { ctx } = this; const { game, time, config } = ctx;
    if (told.has(game)) return false;
    if (game.phase !== 'play' || time.paused || game.covered) { this.slow = this.good = 0; return false; }
    if (rdt > 1 / FEWEST) { this.slow += rdt; this.good = 0; } else if ((this.good += rdt) > CALM) this.slow = 0;
    if (this.slow < LONG) return false;
    if (!this.spent()) { this.slow = LONG - 1; return false; }              // asked once a second, not in every slow frame
    told.add(game);
    const lower = TIERS[TIERS.indexOf(config.quality) - 1];
    if (lower && !game.offer) game.offerQuality?.(lower);
    ctx.events.emit('ui:notify', { text: lower ? 'freedrive.struggle' : 'freedrive.slow', kind: 'warning' });
    return true;
  }
}
