/**
 * The controls, taught when they are needed, for the device in his hands: small cards of `ui.notify`, one after the other, and none for what he does already.
 * Words: `missions.hint.<id>.<kbm|pad|touch>` with `{key}`. Three-free.
 */
export const HINTS = {
  move: { key: 'WASD', base: 'foot', done: (s, me, input, h) => { s.n = (s.n ?? 0) + (me.speed > 1 ? h : 0); return s.n > 1.5; } },
  look: { base: 'foot', done: (s, me, input) => { s.n = (s.n ?? 0) + Math.abs(input.look?.dx ?? 0); return s.n > 1.2; } },
  sprint: { key: 'sprint', base: 'foot', done: (s, me, input, h) => { s.n = (s.n ?? 0) + (me.speed > 5 ? h : 0); return s.n > 1; } },
  map: { base: 'any', wait: 4 },
  enter: { key: 'enterExit', base: 'foot', done: (s, me) => Boolean(me.vehicle) },
  throttle: { key: 'throttle', base: 'vehicle', done: (s, me) => me.speed > 5 },
  brake: { key: 'brake', base: 'vehicle', done: (s, me, input, h) => { s.n = (s.n ?? 0) + (input.axis('brake') > 0.3 ? h : 0); return s.n > 0.4; } },
  handbrake: { key: 'handbrake', base: 'vehicle', done: (s, me, input) => input.down('handbrake') },
  radio: { key: 'radioNext', base: 'vehicle', wait: 5 },
  use: { key: 'interact', base: 'foot', wait: 4 },
  lookback: { key: 'lookBack', base: 'vehicle', wait: 5 },
};

export class Hints {
  /** @param {object} input @param {(text: string, vars: object) => void} show */
  constructor(input, show) { Object.assign(this, { input, show }); this.queue = []; this.now = null; this.pause = 0; this.known = new Set(); }
  set(ids) { this.queue = ids.filter((id) => !this.known.has(id)); this.now = null; this.pause = 1.2; }
  tick(h, me) {
    const at = me.vehicle ? 'vehicle' : 'foot';
    // What he does by himself needs no words.
    for (const q of [this.now, ...this.queue.map((id) => ({ id, s: (this.states ??= {})[id] ??= {} }))]) if (q && (HINTS[q.id].base === at || q.id === 'enter') && HINTS[q.id].done?.(q.s, me, this.input, h)) { this.known.add(q.id); if (this.now === q) { this.now = null; this.pause = 1; } }
    this.queue = this.queue.filter((id) => !this.known.has(id));
    if (this.now) { this.now.t += h; if (this.now.t > (HINTS[this.now.id].wait ?? 9)) { this.now = null; this.pause = 1; } return; }
    if ((this.pause -= h) > 0) return;
    const i = this.queue.findIndex((id) => HINTS[id].base === 'any' || HINTS[id].base === at); if (i < 0) return;
    const [id] = this.queue.splice(i, 1); if (HINTS[id].wait) this.known.add(id);
    this.now = { id, t: 0, s: {} };
    const { device } = this.input; const kind = device === 'touch' ? 'touch' : device === 'gamepad' ? 'pad' : 'kbm'; const { key } = HINTS[id];
    this.show(`missions.hint.${id}.${kind}`, { key: !key ? '' : key === 'WASD' ? 'W A S D' : this.input.glyph(key) });
  }
}
