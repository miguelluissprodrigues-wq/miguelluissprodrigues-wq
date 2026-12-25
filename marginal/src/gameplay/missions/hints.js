/**
 * The controls, taught when they are needed, for the device in his hands: small cards of `ui.notify`, one after the other, and none for what he does already.
 * Words: `missions.hint.<id>.<kbm|pad|touch>` with `{key}`. Three-free.
 */
export const HINTS = {
  move: { key: 'WASD', base: 'foot', done: (s, me, input, h) => { s.n = (s.n ?? 0) + (me.speed > 1 ? h : 0); return s.n > 1.5; } },
  look: { base: 'foot', done: (s, me, input) => { s.n = (s.n ?? 0) + Math.abs(input.look?.dx ?? 0); return s.n > 1.2; } },
  sprint: { key: 'sprint', base: 'foot', done: (s, me, input, h) => { s.n = (s.n ?? 0) + (me.speed > 5 ? h : 0); return s.n > 1; } },
  map: { base: 'any', wait: 6 },
  enter: { key: 'enterExit', base: 'foot', done: (s, me) => Boolean(me.vehicle) },
  throttle: { key: 'throttle', base: 'vehicle', done: (s, me) => me.speed > 5 },
  brake: { key: 'brake', base: 'vehicle', done: (s, me, input, h) => { s.n = (s.n ?? 0) + (input.axis('brake') > 0.3 ? h : 0); return s.n > 0.4; } },
  handbrake: { key: 'handbrake', base: 'vehicle', done: (s, me, input) => input.down('handbrake') },
  radio: { key: 'radioNext', base: 'vehicle', wait: 6 },
  use: { key: 'interact', base: 'foot', wait: 6 },
  lookback: { key: 'lookBack', base: 'vehicle', wait: 6 },
};

export class Hints {
  /** @param {object} input @param {(text: string, vars: object) => void} show @param {() => void} [hide] take the card down */
  constructor(input, show, hide = () => {}) { Object.assign(this, { input, show, hide }); this.queue = []; this.states = {}; this.now = null; this.pause = 0; this.known = new Set(); }
  set(ids) { this.close(); this.queue = ids.filter((id) => !this.known.has(id)); this.pause = 1.2; }
  close() { if (this.now) this.hide(); this.now = null; }
  /** The controls are taken away: the open card goes, and comes again afterwards. */
  rest() { if (!this.now) return; const { id } = this.now; this.close(); this.known.delete(id); this.queue.unshift(id); this.pause = 1; }
  does(id, s, at, me, h) { const q = HINTS[id]; return Boolean(q.done) && (q.base === at || id === 'enter') && q.done(s, me, this.input, h); }
  tick(h, me) {
    const at = me.vehicle ? 'vehicle' : 'foot';
    // What he does by himself needs no words.
    if (this.now && this.does(this.now.id, this.now.s, at, me, h)) { this.known.add(this.now.id); this.close(); this.pause = 1; }
    for (let i = this.queue.length - 1; i >= 0; i--) { const id = this.queue[i]; if (this.known.has(id) || this.does(id, this.states[id] ??= {}, at, me, h)) { this.known.add(id); this.queue.splice(i, 1); } }
    if (this.now) { this.now.t += h; if (this.now.t > (HINTS[this.now.id].wait ?? 9)) { this.close(); this.pause = 1; } return; }
    if ((this.pause -= h) > 0 || !this.queue.length) return;
    const i = this.queue.findIndex((id) => HINTS[id].base === 'any' || HINTS[id].base === at); if (i < 0) return;
    const [id] = this.queue.splice(i, 1); if (HINTS[id].wait) this.known.add(id);
    this.now = { id, t: 0, s: {} };
    const { device } = this.input; const kind = device === 'touch' ? 'touch' : device === 'gamepad' ? 'pad' : 'kbm'; const { key } = HINTS[id];
    this.show(`missions.hint.${id}.${kind}`, { key: !key ? '' : key === 'WASD' ? 'W A S D' : this.input.glyph(key) });
  }
}
