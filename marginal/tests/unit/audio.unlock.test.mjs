/**
 * The start of the sound against stand-ins for everything an iPhone may do: never running, running without a clock, refusing to make a context, calls that
 * interrupt, a session that cannot be set (missing, or ignored without an error as WebKit does in a frame), media that is refused or stands still; and the
 * whole system on a browser that lacks one optional feature after another.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Meter, STRINGS, Trial, chime, levelText, platformOf, report } from '../../src/audio/diagnose.js';
import { AGAIN, Route, STALL, hasSwitch, silence } from '../../src/audio/route.js';
import { EVENTS, PATIENCE, Unlock } from '../../src/audio/unlock.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const DESKTOP = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const tick = () => new Promise((r) => { setImmediate(r); });

// ---- the stand-ins ----

class Param {
  constructor(value) { this.value = value; }
  setValueAtTime(v) { this.value = v; } linearRampToValueAtTime(v) { this.value = v; } exponentialRampToValueAtTime(v) { this.value = v; } setTargetAtTime(v) { this.value = v; } cancelScheduledValues() {}
}
class Node {
  constructor(context, params = {}) { this.context = context; this.out = new Set(); for (const [k, v] of Object.entries(params)) this[k] = new Param(v); }
  connect(to) { if (!to) throw new TypeError('no node'); this.out.add(to); return to; }
  disconnect(to) { if (to) this.out.delete(to); else this.out.clear(); }
  start(at) { this.context.started.push({ node: this, at }); } stop() {}
}
/** Is there a way from one node to another? */
const leads = (from, to, seen = new Set()) => from === to || (!seen.has(from) && (seen.add(from), [...(from?.out || [])].some((n) => leads(n, to, seen))));

/** A context with a clock of the test. `world.obeys`: does `resume` work; `world.moves`: does the clock move while it runs. */
const contextOf = (world) => class {
  constructor(o) {
    world.made = (world.made || 0) + 1; world.given = o; if (world.throws > 0) { world.throws--; throw Object.assign(new Error('no more sound'), { name: 'NotSupportedError' }); } if (world.noOptions && o) throw new TypeError('no options here');
    this.sampleRate = world.sampleRate || 48000; this.state = 'suspended'; this.currentTime = 0; this.started = []; this.destination = new Node(this); this.handlers = new Set(); world.contexts.push(this); this.calls = [];
    for (const k of world.lacks || []) this[k] = undefined;
  }
  _go(state) { if (this.state === state) return; this.state = state; for (const f of [...this.handlers]) f(); }
  resume() { this.calls.push('resume'); if (world.obeys(this)) { this._go('running'); return Promise.resolve(); } return world.never ? new Promise(() => {}) : Promise.reject(Object.assign(new Error('not now'), { name: 'InvalidStateError' })); }
  suspend() { this.calls.push('suspend'); this._go('suspended'); return Promise.resolve(); }
  close() { this.calls.push('close'); this.state = 'closed'; return Promise.resolve(); }
  addEventListener(type, f) { this.handlers.add(f); } removeEventListener(type, f) { this.handlers.delete(f); }
  createBuffer(c, length, sampleRate) { return { length, sampleRate, duration: length / sampleRate }; }
  createGain() { return new Node(this, { gain: 1 }); } createOscillator() { return new Node(this, { frequency: 440, detune: 0 }); } createBufferSource() { return new Node(this, { playbackRate: 1, detune: 0 }); }
  createBiquadFilter() { return new Node(this, { frequency: 350, Q: 1, gain: 0, detune: 0 }); } createStereoPanner() { return new Node(this, { pan: 0 }); } createChannelSplitter() { return new Node(this); } createDelay() { return new Node(this, { delayTime: 0 }); }
  createConvolver() { return new Node(this); } createWaveShaper() { return new Node(this); } createDynamicsCompressor() { return new Node(this, { threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 }); }
  createAnalyser() { return Object.assign(new Node(this), { getFloatTimeDomainData: (d) => d.fill(world.level || 0), getByteTimeDomainData: (d) => d.fill(128 + 128 * (world.level || 0)) }); }
  createMediaStreamDestination() { return Object.assign(new Node(this), { stream: { of: this } }); }
};

/** An `<audio>`. `world.media(el)` says what `play` does: `'plays'`, `'stands'`, or the error that it gives. */
const elementOf = (world) => () => {
  const el = {
    currentTime: 0, paused: true, on: {}, attributes: {}, setAttribute(k, v) { this.attributes[k] = v; }, removeAttribute(k) { delete this[k]; }, load() {}, addEventListener(type, f) { this.on[type] = f; },
    play() { this.plays = (this.plays || 0) + 1; const how = world.media(this); if (how instanceof Error) return Promise.reject(how); this.paused = false; this.runs = how === 'plays'; return Promise.resolve(); },
    pause() { if (this.paused) return; this.paused = true; this.on.pause?.(); },
  };
  if (!world.noSrcObject) el.srcObject = null; world.elements.push(el); return el;
};
const kindOf = (el) => (el.srcObject ? 'stream' : String(el.src).split(':')[0]);
const refusal = (name) => Object.assign(new Error('refused'), { name });
/** WebKit's `navigator.audioSession` in a frame that may not use the microphone: it takes every value and keeps its own. */
const deaf = () => ({ get type() { return 'auto'; }, set type(v) { /* ignored, without a word */ } });

function phone(o = {}) {
  const world = { contexts: [], elements: [], obeys: () => true, moves: () => true, media: () => 'plays', t: 1000, seen: true, choice: 'auto', follow: false, on: true, nav: { userAgent: IPHONE, maxTouchPoints: 5, audioSession: deaf() }, ready: [], lost: [], timers: [], ...o };
  const fails = []; const make = elementOf(world);
  const route = new Route({ navigator: world.nav, make: () => { if (world.noElement) throw new Error('no element'); return make(); }, choice: () => world.choice, follow: () => world.follow, on: () => world.on, now: () => world.t, fail: (w, e) => machine.fail(w, e) });
  const machine = new Unlock({
    Context: 'Context' in o ? o.Context : contextOf(world), route, visible: () => world.seen, now: () => world.t, later: (f, ms) => { world.timers.push({ f, at: world.t + ms }); }, active: () => world.active?.(),
    ready: (c) => world.ready.push(c), lost: (c) => world.lost.push(c),
  });
  /** Time goes by, 50 ms at a time, with looks as the frames of the game take them. */
  const wait = async (ms, frames = true) => {
    for (let i = 0; i < ms; i += 50) {
      world.t += 50; for (const c of world.contexts) if (c.state === 'running' && world.moves(c)) c.currentTime += 0.05; for (const e of world.elements) if (!e.paused && e.runs) e.currentTime = (e.currentTime + 0.05) % 4;
      for (const k of world.timers.splice(0)) if (k.at <= world.t) k.f(); else world.timers.push(k);
      if (frames && i % 200 === 0) machine.check(); await tick();
    }
  };
  /** One tap as a browser tells of it: three events in one go. */
  const tap = async () => { for (const type of ['pointerup', 'touchend', 'click']) machine.gesture(type); await tick(); };
  return { world, machine, route, wait, tap, fails, get c() { return machine.context; }, get el() { return route.el; } };
}

// ---- the machine ----

test('a tap starts it, and only a clock that moves counts', async () => {
  const p = phone(); assert.equal(p.machine.state, 'waiting'); assert.deepEqual(EVENTS, ['pointerup', 'touchend', 'click', 'keydown']);
  p.world.moves = () => false; await p.tap(); assert.equal(p.c.state, 'running'); assert.equal(p.world.contexts.length, 1); assert.ok(p.world.ready.length >= 1);
  assert.ok(p.c.started.some((s) => s.at === 0), 'the one-sample buffer'); assert.equal(p.machine.unlocked, false, 'it says that it runs');
  p.world.moves = () => true; await p.wait(300, false); assert.equal(p.machine.unlocked, true, 'found by its own looks, without a frame'); assert.ok(p.machine.well);
  const { length } = p.c.calls; await p.tap(); assert.equal(p.c.calls.length, length, 'a tap in a running game does nothing'); assert.equal(p.machine.error, '');
});

test('which event did it: the first that the browser counts', async () => {
  let n = 0; const p = phone({ active: () => n++ > 0, obeys: () => n > 1 }); await p.tap(); await p.wait(200); assert.equal(p.machine.by.type, 'touchend'); assert.equal(p.machine.unlocked, true);
});

test('a context that runs as soon as it is made is started like any other', async () => {
  const p = phone(); const { Context } = p.machine; p.machine.Context = class extends Context { constructor(o) { super(o); this.state = 'running'; } }; await p.tap(); await p.wait(300); assert.equal(p.machine.by.type, 'pointerup'); assert.ok(p.c.started.some((s) => s.at === 0)); assert.ok(p.machine.well);
});

test('never running: every tap asks again, harder each time, and the page is told', async () => {
  for (const never of [true, false]) {
    const p = phone({ obeys: () => false, never }); await p.tap(); await p.wait(5000); assert.equal(p.machine.unlocked, false); assert.equal(p.machine.state, 'suspended'); assert.equal(p.world.contexts.length, 1);
    await p.tap(); await p.wait(PATIENCE + 100); assert.ok(!p.c.calls.includes('suspend')); await p.tap(); await p.wait(PATIENCE + 100); assert.ok(p.c.calls.includes('suspend'), 'off and on again'); await p.tap(); assert.equal(p.world.contexts.length, 2, 'then a new one'); assert.equal(p.world.contexts[0].state, 'closed'); assert.deepEqual(p.world.lost, [p.world.contexts[0]]);
    if (!never) assert.match(p.machine.error, /resume: InvalidStateError/);
    p.world.obeys = () => true; await p.tap(); await p.wait(300); assert.ok(p.machine.well, 'and it recovers when the phone lets it');
  }
});

test('running without a clock: off and on, then a new context', async () => {
  const p = phone({ moves: (c) => p.world.contexts.indexOf(c) === 1 }); await p.tap(); await p.wait(3000); assert.ok(p.machine.stuck); assert.ok(!p.machine.well);
  await p.tap(); assert.equal(p.c.calls.filter((k) => k === 'suspend').length, 1); assert.equal(p.c.calls.at(-1), 'resume'); assert.equal(p.world.contexts.length, 1); await p.wait(3000); assert.ok(p.machine.stuck); await p.tap(); assert.equal(p.world.contexts.length, 2); await p.wait(500); assert.ok(p.machine.well && !p.machine.stuck);
});

test('a context that cannot be made: tried without options, then again with later taps, never thrown', async () => {
  let p = phone({ throws: 6 }); await p.tap(); assert.equal(p.machine.state, 'refused'); assert.match(p.machine.error, /context: NotSupportedError: no more sound/); assert.equal(p.c, null); await p.tap(); await p.wait(300); assert.equal(p.machine.unlocked, true); assert.equal(p.machine.denied, false);
  p = phone({ noOptions: true }); await p.tap(); assert.equal(p.world.contexts.length, 1); assert.equal(p.world.given, undefined);
  p = phone({ throws: Infinity }); for (let i = 0; i < 40; i++) await p.tap(); assert.ok(p.world.made <= 50, 'it is left alone at some time: ' + p.world.made);
  p = phone({ Context: undefined }); await p.tap(); assert.equal(p.machine.state, 'none');
  p = phone(); p.machine.ready = () => { throw new Error('the desk'); }; await p.tap(); await p.wait(300); assert.equal(p.machine.error, 'start: Error: the desk'); assert.ok(p.machine.unlocked, 'the context runs all the same');
});

test('a call, and back; the lock screen; a hidden page is left alone', async () => {
  const p = phone(); await p.tap(); await p.wait(500); const c = p.c;
  p.world.obeys = () => false; c._go('interrupted'); await p.wait(100); assert.equal(p.machine.state, 'interrupted'); assert.ok(c.calls.filter((k) => k === 'resume').length > 1, 'asked at once'); assert.ok(!p.machine.well);
  p.world.obeys = () => true; await p.tap(); await p.wait(300); assert.equal(c.state, 'running'); assert.ok(p.machine.well); assert.equal(p.world.contexts.length, 1);
  p.world.seen = false; p.machine.look(); assert.ok(p.el.paused, 'the silent player stands while the page is hidden'); await c.suspend(); assert.equal(c.state, 'suspended', 'nobody wakes it there'); await p.tap(); assert.equal(c.state, 'suspended');
  p.world.t += 60000; p.world.seen = true; p.machine.look(); await tick(); assert.ok(!p.el.paused); await p.tap(); await p.wait(400); assert.ok(p.machine.well); assert.equal(p.route.way, 'beside'); assert.equal(p.world.contexts.length, 1, 'a long absence is no clock that stands');
});

// ---- the way out ----

test('a session that can be set: that, and straight out', async () => {
  const p = phone(); p.world.nav.audioSession = { type: 'auto' }; await p.tap(); await p.wait(500); assert.equal(p.world.nav.audioSession.type, 'playback'); assert.equal(p.route.way, 'session'); assert.equal(p.world.elements.length, 0); assert.ok(leads(p.route.input, p.c.destination));
});

test('a session that ignores its setter, or none: a silent player beside it, and the sound straight out', async () => {
  for (const session of [deaf(), undefined, { get type() { throw new Error('no'); } }]) {
    const p = phone(); p.world.nav.audioSession = session; await p.tap(); assert.equal(p.route.way, 'direct', 'not claimed before its clock moves'); await p.wait(400);
    assert.equal(p.route.session, session ? 'refused' : 'none'); assert.equal(p.route.way, 'beside'); assert.equal(kindOf(p.el), 'data'); assert.ok(p.el.loop && !p.el.muted); assert.ok(leads(p.route.input, p.c.destination)); assert.equal(p.world.elements.length, 1);
  }
});

test('elsewhere no player is started', async () => {
  const p = phone({ nav: { userAgent: DESKTOP, maxTouchPoints: 0 } }); await p.tap(); await p.wait(500); assert.equal(p.world.elements.length, 0); assert.equal(p.route.way, 'direct'); assert.ok(p.machine.well);
  assert.ok(hasSwitch({ userAgent: IPHONE })); assert.ok(hasSwitch({ userAgent: 'Macintosh', maxTouchPoints: 5 })); assert.ok(!hasSwitch({ userAgent: 'Macintosh', maxTouchPoints: 0 })); assert.ok(!hasSwitch({ userAgent: 'Android', maxTouchPoints: 5 })); assert.ok(!hasSwitch(null));
});

test('media refused: file, then blob, then the stream that loads nothing, then straight', async () => {
  const p = phone({ media: (el) => (kindOf(el) === 'stream' ? 'plays' : refusal('NotSupportedError')) }); await p.tap(); await p.wait(500); assert.deepEqual(Object.keys(p.route.failed), ['data', 'blob']); assert.equal(p.route.way, 'through'); assert.ok(!leads(p.route.input, p.c.destination), 'not twice'); assert.ok(leads(p.route.input, p.route._node)); assert.ok(p.machine.well);
  for (const how of [{ media: () => refusal('NotSupportedError') }, { noElement: true }, { media: (el) => (kindOf(el) === 'stream' ? 'stands' : refusal('NotSupportedError')) }, { media: () => 'stands' }, { noSrcObject: true, media: () => refusal('NotSupportedError') }, { lacks: ['createMediaStreamDestination'], media: () => refusal('NotSupportedError') }]) {
    const q = phone(how); await q.tap(); for (let i = 0; i < 5; i++) { await q.wait(STALL + 1000); await q.tap(); } assert.equal(q.route.way, 'direct'); assert.ok(leads(q.route.input, q.c.destination), 'heard'); assert.equal(q.el, null); assert.deepEqual(Object.keys(q.route.failed), ['data', 'blob', 'stream']); assert.ok(q.machine.well);
  }
});

test('not allowed in this event: asked again in the next, and not for ever', async () => {
  let n = 0; let p = phone({ media: () => (++n < 3 ? refusal('NotAllowedError') : 'plays') }); await p.tap(); await p.tap(); await p.tap(); await p.wait(400); assert.equal(p.route.way, 'beside'); assert.deepEqual(p.route.failed, {});
  p = phone({ media: () => refusal('NotAllowedError') }); for (let i = 0; i < 30; i++) { await p.tap(); await p.wait(100); } assert.equal(p.route.way, 'direct'); assert.equal(Object.keys(p.route.failed).length, 3); assert.ok(p.machine.well);
});

test('a stream that stops playing gives the sound back; a pause from outside waits for the next tap', async () => {
  const p = phone({ choice: 'through' }); await p.tap(); await p.wait(400); assert.equal(p.route.way, 'through'); p.el.pause(); assert.ok(leads(p.route.input, p.c.destination)); assert.equal(p.route.way, 'direct'); assert.ok(!p.machine.well); await p.tap(); await p.wait(400); assert.equal(p.route.way, 'through'); assert.ok(!leads(p.route.input, p.c.destination));
  p.el.runs = false; await p.wait(STALL + 1500); assert.equal(p.route.failed.stream.includes('clock stands'), true); assert.ok(leads(p.route.input, p.c.destination)); await p.wait(500); assert.equal(p.route.way, 'beside', 'and the next way takes over');
});

test('the player may let the switch rule, and choose a way', async () => {
  const p = phone({ follow: true }); p.world.nav.audioSession = { type: 'auto' }; await p.tap(); await p.wait(300); assert.equal(p.world.nav.audioSession.type, 'ambient'); assert.equal(p.route.way, 'direct'); assert.equal(p.world.elements.length, 0);
  p.world.follow = false; p.route.again(); assert.equal(p.route.way, 'session'); p.world.choice = 'beside'; p.route.again(); await p.wait(300); assert.equal(p.route.way, 'beside'); p.world.follow = true; p.route.again(); assert.equal(p.route.way, 'direct'); assert.equal(p.el, null); assert.ok(p.world.elements.every((e) => e.paused));
});

test('an interruption is no fault of the silent player, whatever its kind and whether or not it tells of a pause', async () => {
  const p = phone(); await p.tap(); await p.wait(500); p.world.obeys = () => false; p.c._go('interrupted'); p.el.runs = false; await p.wait(20000); assert.deepEqual(p.route.failed, {}); assert.equal(kindOf(p.el), 'data');
  p.world.obeys = () => true; p.world.elements.forEach((e) => { e.runs = true; }); await p.tap(); await p.wait(500); assert.deepEqual(p.route.failed, {}); assert.equal(p.route.way, 'beside'); assert.ok(p.machine.well);
});

test('what only stood still is tried again: after an interruption, when the page is seen again, and after a while; what was refused is not', async () => {
  const stalled = async (o) => { const p = phone({ media: () => 'stands', ...o }); await p.tap(); for (let i = 0; i < 4; i++) { await p.wait(4500); await p.tap(); } assert.equal(p.route.way, 'direct'); assert.equal(Object.keys(p.route.failed).length, 3); p.world.media = () => 'plays'; return p; };
  let p = await stalled(); p.world.obeys = () => false; p.c._go('interrupted'); await p.wait(300); p.world.obeys = () => true; await p.tap(); await p.wait(300); await p.tap(); await p.wait(500); assert.equal(p.route.way, 'beside'); assert.equal(kindOf(p.el), 'data');
  p = await stalled(); p.world.seen = false; p.machine.look(); p.world.seen = true; p.machine.look(); await p.tap(); await p.wait(500); assert.equal(p.route.way, 'beside');
  p = await stalled(); await p.tap(); await p.wait(500); assert.equal(p.route.way, 'direct', 'not at once'); await p.wait(AGAIN); await p.tap(); await p.wait(500); assert.equal(p.route.way, 'beside'); const { el } = p; await p.wait(AGAIN); await p.tap(); assert.equal(p.el, el, 'and one that plays is left alone');
  // One that never moves is asked less and less often.
  p = await stalled(); p.world.media = () => 'stands'; const before = p.world.elements.length; for (let i = 0; i < 60; i++) { await p.wait(5000); await p.tap(); } assert.ok(p.world.elements.length - before <= 6, String(p.world.elements.length - before)); assert.ok(leads(p.route.input, p.c.destination));
  // Stood still once, cannot even be made the next time: that is a refusal, and the end of it.
  p = await stalled(); p.world.noElement = true; await p.wait(AGAIN); await p.tap(); assert.equal(p.route.way, 'direct'); assert.deepEqual(p.route.stalls, {}); assert.equal(Object.keys(p.route.failed).length, 3); assert.ok(p.machine.well);
  p = phone({ media: () => refusal('NotSupportedError') }); await p.tap(); await p.wait(500); const { length } = p.world.elements; p.world.obeys = () => false; p.c._go('interrupted'); await p.wait(AGAIN + 1000); p.world.obeys = () => true; await p.tap(); await p.wait(300); await p.tap(); assert.equal(p.world.elements.length, length);
});

test('a pause that is told of after the element plays again means nothing', async () => {
  const p = phone(); await p.tap(); await p.wait(500); const late = p.el.on.pause; p.el.on.pause = () => {}; p.world.seen = false; p.machine.look(); assert.ok(p.el.paused); p.world.seen = true; p.machine.look(); late(); assert.ok(!p.route.waiting); await p.wait(500); assert.ok(p.machine.well); assert.equal(p.route.way, 'beside');
});

test('switched off: no player and the ambient session; switched on, all is back', async () => {
  for (const settable of [false, true]) {
    const p = phone({ on: false }); if (settable) p.world.nav.audioSession = { type: 'auto' }; const type = () => p.world.nav.audioSession.type; await p.tap(); await p.wait(500); assert.equal(p.world.elements.length, 0); assert.equal(p.route.way, 'direct'); assert.ok(p.machine.well); if (settable) assert.equal(type(), 'ambient');
    p.world.on = true; p.route.renew(); await p.wait(500); assert.equal(p.route.way, settable ? 'session' : 'beside'); if (settable) assert.equal(type(), 'playback');
    p.world.on = false; p.route.renew(); assert.equal(p.el, null); assert.ok(p.world.elements.every((e) => e.paused)); assert.equal(p.route.way, 'direct'); if (settable) assert.equal(type(), 'ambient');
  }
});

test('a new context takes the way out with it', async () => {
  const p = phone({ choice: 'through' }); await p.tap(); await p.wait(400); const old = p.c; await old.close(); await p.tap(); await p.wait(400); assert.notEqual(p.c, old); assert.equal(p.route.way, 'through'); assert.equal(p.route.input.context, p.c); assert.ok(p.world.elements[0].paused);
});

test('the silent file is one', () => {
  const b = silence(1, 8000); assert.equal(b.length, 16044); assert.equal(String.fromCharCode(...b.subarray(0, 4), ...b.subarray(8, 16)), 'RIFFWAVEfmt '); const v = new DataView(b.buffer); assert.equal(v.getUint32(4, true), 16036); assert.equal(v.getUint32(40, true), 16000); assert.ok(b.subarray(44).every((x) => x === 0));
});

// ---- the lines ----

test('the lines tell the four causes apart, in both languages', async () => {
  assert.deepEqual(Object.keys(STRINGS.en).sort(), Object.keys(STRINGS.pt).sort());
  for (const lang of ['en', 'pt']) {
    const t = (key, vars) => { const s = STRINGS[lang][key.replace('audio.', '')]; assert.ok(s !== undefined, key); return s.replace(/\{(\w+)\}/g, (all, k) => { assert.ok(k in vars, all); return vars[k]; }); };
    const lines = (p, o = {}) => Object.fromEntries(report({ machine: p.machine, route: p.route, trial: new Trial(), peak: 0.2, on: true, master: 0.9, framed: true, ...o }, t).map(([id, , value]) => [id, value])); const say = (k) => STRINGS[lang][k];
    let p = phone(); let l = lines(p); assert.equal(l.context, say('state.waiting')); assert.equal(l.by, say('nobody'));
    await p.tap(); await p.wait(500); l = lines(p); assert.ok(l.context.includes('48000 Hz')); assert.ok(l.session.includes('"auto"')); assert.equal(l.way, say('way.beside')); assert.ok(l.by.startsWith('pointerup') && l.level.includes('▮')); assert.equal(l.error, say('nothing')); assert.ok(l.page.startsWith('iOS 18.1, web view'));
    p = phone({ obeys: () => false }); await p.tap(); await p.wait(500); l = lines(p); assert.ok(l.context.startsWith(say('state.suspended'))); assert.equal(l.clock, say('idle')); assert.match(l.error, /resume/);
    p = phone({ moves: () => false }); await p.tap(); await p.wait(3000); l = lines(p, { on: false, peak: 0 }); assert.equal(l.clock, say('stands')); assert.ok(l.volume.includes(say('muted'))); assert.ok(!l.level.includes('▮'));
    p = phone({ throws: 99 }); await p.tap(); l = lines(p); assert.equal(l.context, say('state.refused')); assert.match(l.error, /no more sound/);
  }
  assert.equal(levelText(1).split('▮').length - 1, 10); assert.ok(levelText(0.1).startsWith('−20 dB')); assert.equal(platformOf({ userAgent: DESKTOP }), 'Linux, Chrome 140');
});

test('the last test is remembered: played, how loud, which way, how long ago; or not played', async () => {
  const t = (key, vars = {}) => STRINGS.en[key.replace('audio.', '')].replace(/\{(\w+)\}/g, (all, k) => vars[k]);
  const p = phone(); const trial = new Trial(() => p.world.t); const line = () => report({ machine: p.machine, route: p.route, trial, peak: 0, on: true, master: 1, framed: false }, t)[0]; const run = async (ms, peak) => { for (let i = 0; i < ms; i += 100) { await p.wait(100); trial.look(peak, p.route.way); } };
  assert.deepEqual(line(), ['tested', 'Last test', 'not tested yet']); await p.tap(); trial.begin(p.c, p.c.currentTime + 1.2, p.route.way); assert.match(line()[2], /^playing now/);
  await run(600, 0.355); await run(900, 0.01); await run(10500, 0); assert.equal(line()[2], 'played, peak −9 dB, 12 s ago · straight, silent player beside it'); trial.look(1, 'direct'); assert.equal(trial.peak, 0.355);
  trial.begin(p.c, p.c.currentTime + 1.2, 'direct'); await run(2000, 0); assert.match(line()[2], /^played, peak −∞ dB, 2 s ago/, 'nothing came out, and that is said'); trial.begin(p.c, p.c.currentTime + 1.2, 'direct'); await p.wait(2000); trial.look(0, 'direct'); assert.equal(trial.state, 'unmeasured');
  p.world.moves = () => false; trial.begin(p.c, p.c.currentTime + 1.2, 'direct'); await run(4000, 0.3); assert.match(line()[2], /^NOT PLAYED/); p.world.moves = () => true; await run(1500, 0.3); assert.equal(trial.state, 'played', 'late, but played');
  trial.begin(null, 0, 'none', true); assert.equal(line()[2], 'FAILED, 0 s ago');
});

test('silent mode respected is said, and a way counts as chosen only while it is the way', async () => {
  const t = (key) => key.replace('audio.', ''); const row = (p, id) => report({ machine: p.machine, route: p.route, trial: new Trial(), peak: 0, on: true, master: 1, framed: false }, t).find(([k]) => k === id)[2];
  const p = phone({ follow: true, choice: 'through' }); await p.tap(); await p.wait(400); assert.equal(row(p, 'way'), 'way.direct'); assert.equal(row(p, 'session'), 'session.refused · following'); p.world.follow = false; p.route.again(); await p.wait(400); assert.equal(row(p, 'way'), 'way.through · chosen'); assert.equal(row(p, 'session'), 'session.refused');
  p.world.choice = 'beside'; p.world.media = (el) => (kindOf(el) === 'stream' ? 'plays' : refusal('NotSupportedError')); p.route.again(); await p.wait(1000); assert.equal(row(p, 'way'), 'way.through · failed');
});

test('chime and meter', async () => {
  const p = phone({ level: 0.25 }); await p.tap(); const { length } = p.c.started; const end = chime(p.c, p.route.input, 0.1); assert.equal(p.c.started.length - length, 6); assert.ok(end > 1 && end < 2);
  for (const lacking of [false, true]) { let t = 0; const m = new Meter(() => t); m.on(p.c, p.route.input); if (lacking) { m.off(); const c = Object.create(p.c, { createAnalyser: { value: () => { const a = p.c.createAnalyser(); a.getFloatTimeDomainData = undefined; return a; } } }); m.on(c, p.route.input); } m.look(); assert.equal(m.peak, 0.25); p.world.level = 0; t = 900; m.look(); assert.equal(m.peak, 0.25); t = 1100; m.look(); assert.equal(m.peak, 0); p.world.level = 0.25; }
});

// ---- the whole system ----

test('the system starts on a browser that lacks one thing after another', async () => {
  const { default: create } = await import('../../src/audio/index.js');
  const cases = { nothing: {}, 'the prefix is needed': { prefix: true }, options: { noOptions: true }, createStereoPanner: { lacks: ['createStereoPanner'] }, createMediaStreamDestination: { lacks: ['createMediaStreamDestination'] }, createConvolver: { lacks: ['createConvolver'] }, createWaveShaper: { lacks: ['createWaveShaper'], desk: false }, createDynamicsCompressor: { lacks: ['createDynamicsCompressor'], desk: false }, createAnalyser: { lacks: ['createAnalyser'] }, addEventListener: { lacks: ['addEventListener', 'removeEventListener'] }, audioSession: { session: undefined }, userActivation: { userActivation: undefined }, media: { noElement: true }, 'a sound rate of 48 kHz': { sampleRate: 24000 } };
  for (const [what, o] of Object.entries(cases)) {
    const world = { contexts: [], elements: [], obeys: () => true, moves: () => true, media: () => 'plays', ...o }; const handlers = {}; const Context = contextOf(world); const registered = {}; const told = []; let page = null;
    const make = elementOf(world); const globals = {
      AudioContext: o.prefix ? undefined : Context, webkitAudioContext: o.prefix ? Context : undefined, AudioBuffer: class { constructor(b) { Object.assign(this, b); this.duration = b.length / b.sampleRate; } copyToChannel() {} },
      navigator: { userAgent: IPHONE, maxTouchPoints: 5, audioSession: 'session' in o ? o.session : deaf(), userActivation: 'userActivation' in o ? undefined : { isActive: true } },
      document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {}, getElementById: () => null, querySelector: () => null, createElement: () => { if (o.noElement) throw new Error('no media'); return make(); } },
      window: { addEventListener: (type, f) => { handlers[type] = f; }, removeEventListener: (type) => { delete handlers[type]; } },
    };
    const before = Object.fromEntries(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)])); for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
    try {
      // Every case gets the module anew: the context outlives the system.
      const { default: fresh } = what === 'nothing' ? { default: create } : await import('../../src/audio/index.js?' + encodeURIComponent(what)); const values = {};
      const ctx = {
        events: { on() {}, emit: (type) => told.push(type) }, config: { quality: 'high', get: (k, d) => values[k] ?? d, set: (k, v) => { values[k] = v; } }, world: { classes: { surface: [] }, heightAt: () => 0, surfaceAt: () => 0 }, flags: { mobile: true, test: true }, systems: {}, time: { clock: 12, paused: true, dt: 0 },
        i18n: { register: (ns, s) => { registered[ns] = s; } }, t: (k) => k, scheduler: { add: () => new Promise(() => {}) }, debug: { register() {} }, game: { phase: 'title', shell: { page: (id, p) => { page = p; return { remove() {}, refresh() {} }; } } }, camera: { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } },
      };
      const audio = fresh(ctx); audio.init(); assert.equal(audio.context, null); assert.equal(audio.stats().state, 'waiting');
      for (const type of ['pointerup', 'touchend', 'click']) handlers[type]({ type }); await tick();
      assert.equal(audio.context.state, 'running', what); assert.equal(audio.wanted, true); if (o.desk !== false) { assert.ok(told.includes('audio:start'), what); assert.equal(audio.stats().error.replace(/^player \w+: .*/, ''), what === 'createConvolver' ? audio.stats().error : '', what); } else assert.match(audio.stats().error, /^desk: /);
      audio.context.currentTime += 0.1; for (let i = 0; i < 30; i++) audio.frame(1 / 60); audio.context.currentTime += 0.1; for (let i = 0; i < 30; i++) audio.frame(1 / 60); assert.ok(audio.stats().unlocked, what); assert.equal(audio.running, o.desk !== false);
      const n = audio.context.started.length; const rows = page.rows(); assert.ok(rows.some((r) => r.id === 'soundother') && rows.some((r) => r.key === 'audio.follow')); rows.find((r) => r.id === 'soundtest').run(); assert.equal(audio.context.started.filter((s) => s.node.frequency).length >= 6 && audio.context.started.length > n, true, 'the test sound: ' + what);
      assert.deepEqual(rows.slice(0, 2).map((r) => r.id), ['soundtest', 'soundother']); values['audio.follow'] = true; rows.find((r) => r.id === 'soundother').run(); assert.equal(values['audio.follow'], false, 'he hears nothing: silent mode is no longer respected');
      for (let i = 0; i < 4; i++) rows.find((r) => r.id === 'soundother').run(); assert.ok(['auto', 'beside', 'through', 'direct'].includes(values['audio.route'])); await tick(); await new Promise((r) => { setTimeout(r, 130); }); audio.dispose(); assert.equal(Object.keys(handlers).length, 0);
    } finally { for (const [k, d] of Object.entries(before)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } }
  }
});
