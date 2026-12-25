/** The mouth of whoever speaks. `character.setMouth(0…1)` where `characters` has it; until then the jaw bone, on the way from the pose to the skin, for this one person and only while he speaks. */
import { B } from '../../characters/skeleton.js';

const JAW = B.jaw * 4;

export class Mouth {
  constructor() { this.open = 0; this.who = null; this.anim = null; }

  /** @param {object|null} character of `characters` */
  take(character) {
    if (character === this.who) return; this.free(); if (!character?.alive) return; this.who = character; if (typeof character.setMouth === 'function') return;
    const { anim } = character; if (!anim?.q || typeof anim._skin !== 'function') return;
    this.anim = anim; const skin = anim._skin; const mouth = this;
    anim._skin = function speaking() { this.q[JAW] = mouth.open; skin.call(this); };
  }

  /** @param {number} open 0…1 */
  set(open) { this.open = open; const { who, anim } = this; if (!who) return; if (!who.alive) { this.free(); return; } if (anim) anim.dirty = true; else who.setMouth?.(open); }

  free() { const { who, anim } = this; this.open = 0; this.who = this.anim = null; if (anim) { delete anim._skin; anim.dirty = true; } else if (who?.alive) who.setMouth?.(0); }
}
