/** When something happens and what: seeded, never the same kind twice running, a few in ten minutes of play. Pure. */
export const PACE = {
  first: [35, 60],            // s of play until the first one
  after: [45, 85],            // s after one that he took part in
  passed: [22, 45],           // s after one that he let be
  again: 7,                   // s until the next try when there was no place for any
  mission: 3,                 // while a mission is under way: so many times longer, and only the quiet kinds
};

export class Director {
  /** @param {{ stream(...keys): object }} rng @param {object[]} list the happenings of `src/content/happenings.js` */
  constructor(rng, list) { this.rng = rng; this.list = list; this.reset(); }
  reset() { this.n = 0; this.recent = []; this.wait = this.draw(PACE.first, 'first'); }
  draw([a, b], what) { return a + (b - a) * this.rng.stream('activities', what, this.n).next(); }

  /** Counts down in play. @param {{ busy: boolean, mission: boolean, heat: number }} s @returns {boolean} look for one now */
  tick(h, s) { if (s.busy || s.heat > 0) return false; this.wait -= s.mission ? h / PACE.mission : h; return this.wait <= 0; }

  /** May this one begin now? `s`: `{ mission, foot, clock, rain, people, cars, missing }`. */
  fits(d, s) {
    if (d.id === this.recent[0]) return false;
    if (s.mission && !d.quiet) return false;
    if (d.foot !== undefined && d.foot !== s.foot) return false;
    if (d.dry && s.rain > 0.2) return false;
    if (d.hours) { const [a, b] = d.hours; const c = s.clock; if (a < b ? c < a || c >= b : c < a && c >= b) return false; }
    const need = (o) => Object.values(o ?? {}).filter((q) => !q.extra).length;
    return need(d.people) <= s.people && need(d.cars) <= s.cars;
  }

  /** The kinds to try, best first: by weight, and the longer ago the better. */
  order(s) {
    const r = this.rng.stream('activities', 'pick', this.n);
    return this.list.map((d) => ({ d, u: r.next() })).filter(({ d }) => this.fits(d, s)).map(({ d, u }) => { const i = this.recent.indexOf(d.id); return { d, k: Math.pow(u, 1 / ((d.weight ?? 1) * (i < 0 ? 1 : (i + 1) / 14))) }; }).sort((a, b) => b.k - a.k).map((q) => q.d);
  }
  /** One has begun. */
  began(id) { this.n++; this.recent = [id, ...this.recent.filter((q) => q !== id)].slice(0, 8); }
  ended(joined) { this.wait = this.draw(joined ? PACE.after : PACE.passed, 'gap'); }
  none() { this.wait = PACE.again; }

  serialize() { return { n: this.n, recent: [...this.recent], wait: Math.round(Math.max(this.wait, 0)) }; }
  deserialize(d = {}) { this.reset(); if (Number.isInteger(d.n)) this.n = d.n; const ids = new Set(this.list.map((q) => q.id)); this.recent = (Array.isArray(d.recent) ? d.recent : []).filter((id) => ids.has(id)).slice(0, 8); if (Number.isFinite(d.wait)) this.wait = Math.max(d.wait, 5); }
}
