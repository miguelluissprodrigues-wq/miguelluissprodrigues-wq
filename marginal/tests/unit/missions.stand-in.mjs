/** Stand-in for `stage.js`: the game as the verbs see it, set by the test. Holds no tests. */
export const H = 1 / 60;
export const car = (o = {}) => ({ x: 0, z: 0, heading: 0, alive: true, ...o, state: { speed: 0, health: 1, onGround: 4, wrecked: false, stalled: false } });

export class FakeStage {
  constructor() { this.at = { x: 0, z: 0, speed: 0, vehicle: null }; this.cars = {}; this.people = {}; this.uses = []; this.piles = []; this.carrying = false; this.chased = []; this.dismissed = []; this.reached = new Set(); this.sent = []; this.level = 0; this.arranged = []; this.covered = []; this.brought = {}; this.parked = {}; this.cleared = 0; this.lines = []; this.time = 18; }
  me() { return this.at; } spot(s) { return typeof s === 'string' ? { x: 0, z: 0, heading: 0 } : s; } par() { return 100; } sight() { return true; } heat() { return this.level; }
  vehicle(k) { return this.cars[k] ?? null; } whereis(k) { const c = this.cars[k]; return c && { x: c.x, z: c.z }; } back(k) { return this.whereis(k); } headingOf(v) { return v.heading; }
  actor(k) { return this.people[k] ?? this.at; } send(k, to) { this.sent.push([k, to]); } guard(g) { return { ...g, remove() {} }; }
  pile(at, n) { const p = { at, n, set(k) { p.n = k; }, remove() { p.gone = true; } }; this.piles.push(p); return p; }
  use(o, prompt, run, when = () => true) { const u = { prompt, run, when }; this.uses.push(u); return () => { this.uses = this.uses.filter((q) => q !== u); }; }
  press(prompt) { const u = this.uses.find((q) => q.prompt === prompt && q.when()); u?.run(); return Boolean(u); }
  carry(on) { this.carrying = on; } sound() {} hints(l) { this.hinted = l; }
  chase(keys, target, k) { this.chased.push(k); } dismiss(k) { this.dismissed.push(k); } drive(k) { this.reached.delete(k); this.driven = k; } arrived(k) { return this.reached.delete(k); } halt() {}
  put(at, key) { this.at = { ...this.at, x: at.x, z: at.z, vehicle: key ? this.cars[key] : null }; } seat(k) { this.at.vehicle = this.cars[k]; } unseat() { this.at.vehicle = null; }
  choose() { return Promise.resolve(this.answer); }
  words(k) { return k; } say(who, key) { this.lines.push(who && key); } scene() { this.locked = true; return () => { this.locked = false; }; }
  cover(on) { this.covered.push(on); return Promise.resolve(); } arrange(p) { this.arranged.push(p); for (const k of Object.keys(p.vehicles ?? {})) this.cars[k] ??= car(); this.at.vehicle = p.in ? this.cars[p.in] : null; return Promise.resolve(); } world(w) { this.town = w; } clock() { return this.time; }
  park(k) { this.cars[k] ??= car(); this.parked[k] = true; } driver(k) { this.cars[k] ??= car({ z: 90 }); } bring(k, a) { this.brought[k] = a; this.people[k] = { x: 0, z: 0 }; } away(k) { delete this.brought[k]; } clear() { this.cleared++; this.brought = {}; }
}
