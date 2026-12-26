/** On foot: where to look for him, how to spread out, what to stand behind when he shoots. Pure, three-free. */
import { FOOT } from '../../content/police.js';

const GOLD = 2.39996;

/** The search round the last place he was seen in: each place is somebody's, the rounds widen, and what is worth looking behind comes first. */
export class Rounds {
  constructor() { this.x = 0; this.z = 0; this.n = 0; this.hides = []; this.done = []; }

  /** @param {{ x, z }} last @param {{ x, z }[]} [hides] places behind things, see `behind` */
  begin(last, hides = []) { this.x = last.x; this.z = last.z; this.n = 0; this.done.length = 0; this.hides = hides.map((q) => ({ x: q.x, z: q.z })).sort((a, b) => far2(a, last) - far2(b, last)); }

  /**
   * The next place for somebody. @param {{ x, z }} o where he is @param {number} most m from the middle @returns {{ x, z, hide: boolean, r: number }}
   */
  next(o, most) {
    if (this.hides.length) { let k = 0; for (let i = 1; i < this.hides.length; i++) if (far2(this.hides[i], o) < far2(this.hides[k], o)) k = i; const [q] = this.hides.splice(k, 1); this.done.push(q); return { ...q, hide: true, r: Math.sqrt(far2(q, this)) }; }
    const i = this.n++; const r = Math.min(Math.max(most, FOOT.ring), FOOT.ring * (1 + Math.floor((Math.sqrt(9 + 8 * i) - 1) / 2) * 0.75)); const a = i * GOLD;      // more places in each round than in the one before
    const q = { x: this.x + Math.sin(a) * r, z: this.z - Math.cos(a) * r }; this.done.push(q); return { ...q, hide: false, r };
  }
}
const far2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

/** The place behind a thing, seen from a point: on its far side, a step off it. @param {{ x, z, heading, hl, hw }} box @param {{ x, z }} from @param {{ x, z }} [out] */
export function behind(box, from, out = {}, off = 0.8) {
  const dx = box.x - from.x; const dz = box.z - from.z; const l = Math.hypot(dx, dz) || 1; const ux = dx / l; const uz = dz / l;
  const fx = Math.sin(box.heading); const fz = -Math.cos(box.heading); const a = Math.abs(ux * fx + uz * fz); const b = Math.abs(ux * fz - uz * fx);
  const r = Math.min(a > 1e-3 ? box.hl / a : Infinity, b > 1e-3 ? box.hw / b : Infinity) + off;                                    // through the box, along the line from him
  out.x = box.x + ux * r; out.z = box.z + uz * r; return out;
}

/**
 * Something to stand behind, from which he is `FOOT.keep` metres away at least where that can be. @param {{ x, z }} o the officer @param {{ x, z }} him @param {object[]} boxes with `hl`, `hw` @param {{ x, z }[]} taken places of the others
 * @returns {{ x, z, box: object } | null}
 */
export function coverFrom(o, him, boxes, taken = []) {
  let best = null; let score = -Infinity; const mine = Math.sqrt(far2(o, him));
  for (const b of boxes) {
    if (b.hl < 1.2 || Math.hypot(b.vx ?? 0, b.vz ?? 0) > 0.8 || far2(b, o) > FOOT.cover ** 2 || far2(b, him) < 25) continue;
    const q = behind(b, him, SPOT); const go = Math.sqrt(far2(q, o)); const d = Math.sqrt(far2(q, him)); if (d > mine + 9 || taken.some((t) => far2(t, q) < 2.2)) continue;
    const w = -go - Math.max(0, FOOT.keep - d) * 0.7 - Math.max(0, d - 26) * 0.4; if (w > score) { score = w; best = { x: q.x, z: q.z, box: b }; }
  }
  return best;
}
const SPOT = {};

/** A place to his side, as far from him as now but not nearer than `FOOT.keep`. @param {1|-1} hand */
export function beside(o, him, hand, out = {}) { const a = Math.atan2(o.x - him.x, him.z - o.z) + hand * FOOT.side; const d = Math.max(FOOT.keep * 0.85, Math.min(24, Math.sqrt(far2(o, him)))); out.x = him.x + Math.sin(a) * d; out.z = him.z - Math.cos(a) * d; return out; }

/** Does a step from `o` to `to` lead into the line between him and one of theirs who fires, or nearer to an armed man than they go? */
export function intoFire(to, him, keep = FOOT.keep * 0.6) { return far2(to, him) < keep * keep; }

/** Two who run after him: the nearest straight at him, the others each on his own side of the way he runs. @param {number} i 0 the nearest @returns {{ x, z }} */
export function fanned(o, him, i, out = {}) {
  const d = Math.sqrt(far2(o, him)); out.x = him.x; out.z = him.z; if (!i || d < 7) return out;
  const hand = i % 2 ? 1 : -1; const v = Math.hypot(him.vx, him.vz); const lead = Math.min(1.2, d / 9); const s = hand * FOOT.spread * Math.min(1, (d - 6) / 10) * Math.ceil(i / 2);
  if (v < 1) { const ux = (him.x - o.x) / d; const uz = (him.z - o.z) / d; out.x -= uz * s; out.z += ux * s; } else { out.x += him.vx * lead - (him.vz / v) * s; out.z += him.vz * lead + (him.vx / v) * s; }
  return out;
}
