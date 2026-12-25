/** When the game is saved, and which of two saves counts. Pure. */
export const EVERY = 60;                 // s of play between two autosaves
const AGAIN = 1;                         // s until the next look when it was not the moment

/**
 * The autosave of a running game. `tick` says when to write; `wrote` is told of every write, whoever did it, so that nothing is written twice.
 */
export class Clock {
  constructor() { this.wrote(); }

  /** Something worth keeping has happened: save within so many seconds, as soon as the rules allow. */
  soon(seconds = AGAIN) { this.due = Math.min(this.due, seconds); }

  /** @param {number} dt s of play @param {() => boolean} may is it the moment? Asked only when a save is due. @returns {boolean} write now */
  tick(dt, may) {
    this.since += dt; this.due -= dt;
    if (this.due > 0 && this.since < EVERY) return false;
    if (this.wait > 0 && (this.wait -= dt) > 0) return false;
    if (may()) { this.wait = 0; return true; }
    this.wait = AGAIN;
    return false;
  }

  wrote() { this.since = 0; this.due = Infinity; this.wait = 0; }
}

/**
 * Why the autosave has to wait, or null.
 * @param {{ phase: string, mission: boolean, heat: number, health: number, busy: boolean, roaming?: boolean }} now
 * @param {{ leaving?: boolean }} [o] the page goes away: also under an alert
 */
export function held({ phase, mission, heat, health, busy, roaming = false }, { leaving = false } = {}) {
  if (phase !== 'play') return 'phase';
  if (roaming) return 'roam';                       // the sandbox: nothing of it is kept, the save is the story's
  if (busy) return 'busy';
  if (mission) return 'mission';                    // what counts then is its last checkpoint, and that is saved
  if (!(health > 0)) return 'down';
  return !leaving && heat > 0 ? 'heat' : null;
}

/** Why the player cannot save himself here, or null. `home`: metres to the store on the quay, null when it is not his yet. */
export function refused(now, home, reach = 25) {
  const why = held(now);
  if (why === 'mission' || why === 'heat' || why === 'roam') return why;
  if (why) return 'busy';
  return home === null ? 'locked' : home <= reach ? null : 'away';
}

/**
 * What to do with a slot when the host's store has answered. The newest stamp wins; but a save that another device has written since this session
 * began is never overwritten without a question.
 * @param {{ cloud: number|null, local: number|null, base: number|null, since: number|null }} o stamps: of the copy there, of the one here, of the copy that this
 *   device wrote or read last, of the save this session began from
 * @returns {'none'|'same'|'push'|'ask'}
 */
export function decide({ cloud, local, base, since }) {
  if (cloud === null) return local === null ? 'none' : 'push';
  if (cloud === local) return 'same';
  if (cloud !== base && cloud > (since ?? -Infinity)) return 'ask';
  return local === null ? 'none' : 'push';
}
