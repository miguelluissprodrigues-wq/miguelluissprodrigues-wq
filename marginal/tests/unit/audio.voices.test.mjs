/** Voices, envelopes and the engine player on a stand-in for WebAudio: who gets a voice, and that everything is taken apart again. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Graph, clipCurve } from '../../src/audio/graph.js';
import { Listener, Voices, airTone, doppler, rolloff, weakest } from '../../src/audio/voices.js';
import { OtherCars, OwnCar, engineLevel, loadMix, tyreState, engineRuns } from '../../src/audio/cars.js';
import { TIERS, impactSound, volume } from '../../src/audio/index.js';
import { Beds } from '../../src/audio/ambience.js';
import { Steps, stepSound, struck } from '../../src/audio/steps.js';
import { Town } from '../../src/audio/town.js';
import { playNoise, playTone } from '../../src/audio/synth/notes.js';
import { createDelay } from '../../src/audio/synth/space.js';
import { Glide, Nodes } from '../../src/audio/synth/nodes.js';
import { ENGINES } from '../../src/audio/bank/engines.js';

// ---- the stand-in ----

/** A stand-in for WebAudio in Node: nodes that can be connected and dropped, parameters that remember their events, sources that end. */
class Param {
  constructor(value) { this._v = value; this.events = []; this.count = 0; }
  get value() { return this._v; }
  set value(v) { this._v = v; }
  _add(e) { if (!Number.isFinite(e.value ?? 0) || !Number.isFinite(e.time)) throw new TypeError('not a number'); this.events.push(e); this.count++; }
  setValueAtTime(value, time) { this._add({ type: 'set', value, time }); }
  linearRampToValueAtTime(value, time) { this._add({ type: 'ramp', value, time }); }
  exponentialRampToValueAtTime(value, time) { if (value === 0) throw new RangeError('zero'); this._add({ type: 'ramp', value, time }); }
  setTargetAtTime(value, time, tau) { this._add({ type: 'target', value, time, tau }); }
  cancelScheduledValues(time) { this.events = this.events.filter((e) => e.time < time); }
  /** Value at a time when all events are targets. */
  at(t) { let v = this._v; let from = 0; let goal = v; let tau = 1; for (const e of this.events) { if (e.time > t) break; v = goal + (v - goal) * Math.exp(-(e.time - from) / tau); from = e.time; goal = e.value; tau = e.tau || 1e-6; } return goal + (v - goal) * Math.exp(-(t - from) / tau); }
  last() { return this.events.length ? this.events.at(-1).value : this._v; }
}
class Node {
  constructor(context, params = {}) { this.context = context; this.out = new Set(); for (const [k, v] of Object.entries(params)) this[k] = new Param(v); }
  connect(to) { this.out.add(to); return to; }
  disconnect() { this.out.clear(); }
}
class Source extends Node {
  start(at = 0) { if (this.started !== undefined) throw new Error('started twice'); this.started = at; this.context.sources.add(this); }
  stop(at = 0) { if (this.started === undefined) throw new Error('not started'); this.stopped = at; }
  get end() { const natural = this.loop || !this.buffer ? Infinity : this.started + this.buffer.duration / (this.playbackRate?.value || 1); return Math.min(natural, this.stopped ?? Infinity); }
}
class FakeContext {
  constructor() { this.currentTime = 0; this.sampleRate = 48000; this.destination = new Node(this); this.sources = new Set(); this.state = 'running'; }
  createGain() { return new Node(this, { gain: 1 }); }
  createBiquadFilter() { return new Node(this, { frequency: 350, Q: 1, gain: 0, detune: 0 }); }
  createStereoPanner() { return new Node(this, { pan: 0 }); }
  createChannelSplitter() { return new Node(this); }
  createDelay() { return new Node(this, { delayTime: 0 }); }
  createConvolver() { return new Node(this); }
  createWaveShaper() { return new Node(this); }
  createDynamicsCompressor() { return new Node(this, { threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 }); }
  createBufferSource() { return new Source(this, { playbackRate: 1, detune: 0 }); }
  createOscillator() { return new Source(this, { frequency: 440, detune: 0 }); }
  advance(dt) { this.currentTime += dt; for (const s of [...this.sources]) if (s.end <= this.currentTime) { this.sources.delete(s); s.onended?.(); } }
  playing() { return this.sources.size; }
}
const fakeBuffer = (duration, numberOfChannels = 1) => ({ duration, numberOfChannels, sampleRate: 32000, length: duration * 32000 });

/** What the audio system reads of a vehicle. */
function fakeVehicle(cls) {
  const four = cls !== 'moto' && cls !== 'scooter';
  return {
    alive: true, parked: false, driver: null, mass: cls === 'bus' ? 10800 : 1300, spec: { class: cls, redline: 7000, mass: cls === 'bus' ? 10800 : 1300, wheels: four ? 4 : 2, service: null, dims: { wheelRadius: 0.31, width: 1.8, height: 1.4, length: 4.2 } }, tuning: { idle: 850, shift: 0.15 },
    state: { speed: 0, rpm: 850, gear: 1, throttle: 0, brake: 0, horn: false, health: 1, wrecked: false, stalled: false, inWater: false }, input: { throttle: 0, lights: undefined },
    object3D: { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } }, wheels: Array.from({ length: four ? 4 : 2 }, () => ({ on: true, slide: 0, omega: 0, travel: 0, load: 3000, load0: 3000, surface: 10 })),
  };
}

const bankOf = (seconds = 0.5) => ({ any: () => fakeBuffer(seconds), get: () => fakeBuffer(seconds), want() {}, engine: (id, { speeds }) => speeds.map((rpm) => ({ rpm, buffer: fakeBuffer(1, 2) })) });
function desk(limit = 8, room = false) {
  const context = new FakeContext(); const graph = new Graph(context, { room }); const listener = new Listener();
  return { context, graph, listener, bank: bankOf(), voices: new Voices({ graph, bank: bankOf(), listener, limit, random: () => 0.5 }) };
}

test('level, tone and pitch by distance and speed', () => {
  assert.equal(rolloff(3, 6, 100), 1);
  assert.equal(rolloff(12, 6, 100), 0.5);
  assert.equal(rolloff(100, 6, 100), 0);
  assert.ok(rolloff(90, 6, 100) < 6 / 90 && rolloff(90, 6, 100) > 0);
  assert.ok(airTone(200) < airTone(20) && airTone(1e5) === 700);
  assert.ok(doppler(30) > 1.09 && doppler(30) < 1.11 && doppler(-30) < 0.93 && doppler(0) === 1);
});

test('the listener: right is right, and what comes nearer comes nearer', () => {
  const l = new Listener(); const camera = { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
  l.at(camera, 0.016);
  assert.ok(l.pan(10, 0, 0, 10) > 0.8 && l.pan(-10, 0, 0, 10) < -0.8 && Math.abs(l.pan(0, 0, -10, 10)) < 1e-9);
  camera.quaternion = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };          // a quarter turn to the left: facing −X, right is −Z
  l.at(camera, 0.016); assert.ok(l.pan(0, 0, -10, 10) > 0.8);
  assert.ok(l.closing(0, -50, 50, 0, 20) > 19.9);
  camera.position = { x: 900, y: 0, z: 0 }; l.at(camera, 0.016); assert.equal(l.vx, 0, 'a jump of the camera is no speed');
});

test('the least important voice makes room, and only for a more important one', () => {
  const v = [{ score: 0.5 }, { score: 0.1 }, { score: 0.05, dying: true }, { score: 0.9 }];
  assert.equal(weakest(v, 0.3), 1);
  assert.equal(weakest(v, 0.08), -1);
});

test('single sounds: the limit holds, the strongest stay, all nodes come back', () => {
  const { context, graph, voices } = desk(6); const rest = graph.nodes.live;
  for (let i = 0; i < 30; i++) voices.play('impact.metal', { x: 60 - i, y: 0, z: 0 });
  assert.ok(voices.voices.length <= 6); assert.ok(voices.stolen > 0);
  const near = Math.max(...voices.voices.filter((v) => !v.dying).map((v) => v.x)); assert.ok(near < 60, 'far ones gave way');
  voices.play('step.hard', { x: 23, y: 0, z: 0 }); assert.ok(voices.missed > 0, 'a far step takes nobody’s place');
  for (let i = 0; i < 80; i++) { context.advance(0.05); voices.update(); }
  assert.equal(voices.voices.length, 0); assert.equal(voices.free.length, 6); assert.equal(graph.nodes.live, rest); assert.equal(graph.nodes.sources, 0);
  assert.equal(context.playing(), 0);
});

test('a loop that finds no strip is missed once, not once a frame', () => {
  const { voices } = desk(4); for (let i = 0; i < 6; i++) voices.play('impact.metal', { x: 2, y: 0, z: 0 });
  const before = voices.missed; const h = voices.loop('siren.glide', { x: 120, y: 0, z: 0, gain: 0.1 }); for (let i = 0; i < 20; i++) voices.update();
  assert.equal(h.voice, null); assert.equal(voices.missed, before + 1); h.stop();
});

test('every start and every stop has an envelope', () => {
  const { context, graph, voices } = desk(4);
  const h = voices.loop('horn.car', { x: 3, y: 0, z: 0 }); voices.update();
  const v = voices.voices[0]; const { gain } = v.strip.amp;
  assert.equal(gain.events[0].type, 'target'); assert.equal(gain.events[0].value, 1);
  context.advance(0.5); voices.update(); h.stop(); const stop = v.source.stopped;
  assert.equal(gain.events.at(-1).value, 0); assert.ok(stop > context.currentTime + 0.04, 'the source ends after the fade');
  assert.ok(gain.at(stop) < 0.02, 'and is silent then: ' + gain.at(stop));
  for (let i = 0; i < 10; i++) { context.advance(0.05); voices.update(); }
  assert.equal(voices.voices.length, 0); assert.equal(graph.nodes.sources, 0);
});

test('a place without a height counts at the height of the ears', () => {
  const { voices } = desk(4); assert.ok(voices.play('bell', { x: 5, z: 2 })); assert.ok(Number.isFinite(voices.voices[0].strip.level.gain.value) && voices.voices[0].score > 0);
});

test('a loop keeps its handle while it has no voice', () => {
  const { context, voices } = desk(4); const h = voices.loop('siren.glide', { x: 5000, y: 0, z: 0 }); voices.update(); assert.equal(voices.voices.length, 0);
  h.set({ x: 20 }); voices.update(); assert.equal(voices.voices.length, 1);
  h.set({ x: 5000 }); for (let i = 0; i < 40; i++) { context.advance(0.05); voices.update(); } assert.equal(voices.voices.length, 0);
  h.set({ x: 20 }); voices.update(); assert.equal(voices.voices.length, 1); h.stop(); assert.equal(voices.loops.size, 0);
});

test('the same names are refused in the wrong way', () => {
  const { voices } = desk(4); assert.throws(() => voices.play('horn.car'), TypeError); assert.throws(() => voices.loop('thump'), TypeError); assert.throws(() => voices.play('nothing'), RangeError);
});

test('parameters: small changes cost nothing, the list of events stays short', () => {
  const p = new FakeContext().createGain().gain; const g = new Glide(p, 0.03);
  g.to(0.5, 0); const n = p.count; g.to(0.5004, 0); assert.equal(p.count, n);
  for (let i = 0; i < 5000; i++) g.to(0.2 + 0.1 * (i % 7), i / 60); assert.ok(p.events.length <= 62, String(p.events.length));
  g.to(NaN, 1); assert.ok(Number.isFinite(g.last));
});

test('the player’s engine: loops of one crank angle, blended by speed, load by the throttle', () => {
  const { context, graph, voices, bank } = desk(8); const rest = graph.nodes.live; const vehicle = fakeVehicle('coupe');
  const own = new OwnCar({ graph, bank, voices, tier: TIERS.high, groupOf: () => 'roll', random: () => 0.5 }, vehicle, false); const sky = { wetness: 0, rain: 0, inside: 0 };
  const drive = (n, o) => { Object.assign(vehicle.state, o); for (let i = 0; i < n; i++) { context.advance(1 / 60); own.update(1 / 60, context.currentTime, sky); voices.update(); } };
  drive(60, { rpm: 850, throttle: 0 }); assert.equal(own.layers.length, 5); assert.ok(own.weights[0] > 0.95);
  drive(60, { rpm: 6800, throttle: 1, speed: 30 });          // below the limiter, which cuts the engine in and out
  assert.ok(own.weights[4] > 0.95, String(own.weights)); assert.ok(own.gOn.last > 0.95 && own.gOff.last < 0.3);
  const starts = new Set(own.layers.map((l) => l.src.started)); assert.equal(starts.size, 1, 'started together');
  const turned = own.layers.map((l) => l.src.playbackRate.last() * l.rpm); assert.ok(Math.max(...turned) - Math.min(...turned) < 1e-6 * turned[0], 'and turning together');
  const loud = own.gPower.last; drive(60, { rpm: 900, throttle: 0, speed: 0 }); assert.ok(own.gPower.last < 0.5 * loud);
  drive(30, { rpm: 0, wrecked: true }); assert.equal(own.gPower.last, 0);
  assert.ok(own.sources <= TIERS.high.layers + 5);
  own.dispose(); voices.stopAll(); for (let i = 0; i < 40; i++) { context.advance(0.1); voices.update(); } assert.equal(graph.nodes.live, rest); assert.equal(context.playing(), 0);
});

test('the engine map: louder with speed and with load; the two channels', () => {
  for (let i = 1; i <= 10; i++) { assert.ok(engineLevel(i / 10, 0.5) > engineLevel((i - 1) / 10, 0.5)); assert.ok(engineLevel(0.5, i / 10) > engineLevel(0.5, (i - 1) / 10)); }
  assert.ok(engineLevel(1, 1) <= 1.1); const [on, off] = loadMix(1); assert.ok(on > 0.99 && off < 0.3); const idle = loadMix(0); assert.ok(idle[0] < 0.2 && idle[1] === 1);
  for (const e of Object.values(ENGINES)) assert.ok(e.loud > 0.5 && e.loud < 1.3);
});

test('tyres: grip is silent, a slide is not, a parked car never is', () => {
  const v = fakeVehicle('hatch'); v.state.speed = 20; for (const w of v.wheels) Object.assign(w, { slide: 0.6, omega: 65 });
  assert.equal(tyreState(v, () => 'roll').amount, 0); v.wheels[2].slide = 2.4; assert.ok(tyreState(v, () => 'roll').amount > 0.8);
  v.state.speed = 0; v.wheels[2].omega = 0; assert.equal(tyreState(v, () => 'roll').amount, 0); assert.equal(tyreState(v, () => 'soft').group, 'soft');
});

test('other cars: the nearest get a voice, within the limit; engines without a driver are off', () => {
  const { context, graph, listener, bank, voices } = desk(8); const rest = graph.nodes.live; const others = new OtherCars({ graph, bank, voices, listener, tier: TIERS.high, groupAt: () => 'roll' });
  const list = Array.from({ length: 12 }, (_, i) => { const v = fakeVehicle(i % 2 ? 'hatch' : 'bus'); v.object3D.position.x = 10 + 9 * i; v.driver = 'dummy'; v.state.speed = 10; return v; });
  const idle = fakeVehicle('hatch'); idle.object3D.position.x = 1; idle.parked = true; list.push(idle); assert.equal(engineRuns(idle), false);
  let most = 0; for (let i = 0; i < 300; i++) { context.advance(1 / 60); for (const v of list) if (!v.parked) v.object3D.position.x -= 0.3; others.update(1 / 60, context.currentTime, list, null, false); most = Math.max(most, others.sources); }
  assert.ok(others.slots.length > 0 && most <= TIERS.high.cars * (TIERS.high.carLayers + 1)); assert.ok(!others.slots.some((s) => s.vehicle === idle));
  list[3].state.horn = true; list[3].object3D.position.x = 10; others.update(1 / 60, context.currentTime, list, null, false); voices.update(); assert.ok(voices.voices.some((v) => v.name === 'horn.car'));
  others.dispose(); voices.stopAll(); for (let i = 0; i < 20; i++) { context.advance(0.1); voices.update(); } assert.equal(graph.nodes.live, rest); assert.equal(context.playing(), 0);
});

test('the parts together never use more sources than the tier allows', () => {
  for (const [name, t] of Object.entries(TIERS)) assert.ok(t.layers + 5 + t.cars * (t.carLayers + 1) + t.beds + t.shots <= t.voices, name);
  assert.ok(TIERS.low.voices <= 24 && TIERS.high.voices <= 40);
});

test('beds come and go without leaving anything behind', () => {
  const { context, graph, bank } = desk(4); const rest = graph.nodes.live; const beds = new Beds({ graph, bank, tier: TIERS.low }); const all = { surf: 1, lap: 0.5, hum: 0.6, murmur: 0.4, cicadas: 0.3, crickets: 0.2, wind: 0.1, pines: 0.1, rain: 0 }; const none = Object.fromEntries(Object.keys(all).map((k) => [k, 0]));
  beds.update(0, all); assert.equal(beds.sources, TIERS.low.beds); for (let i = 0; i < 100; i++) { context.advance(0.1); beds.update(context.currentTime, none); } assert.equal(beds.sources, 0); assert.equal(graph.nodes.live, rest);
});

test('blows: a touch, a crash and a wreck are different sounds; a kerb is none of them', () => {
  assert.equal(impactSound(0.2, 'static'), null); assert.equal(impactSound(1, 'static').name, 'impact.light'); assert.equal(impactSound(4, 'vehicle').name, 'impact.metal'); assert.equal(impactSound(12, 'static').name, 'impact.heavy');
  assert.equal(impactSound(1, 'prop').name, 'impact.prop'); assert.equal(impactSound(1, 'character').name, 'impact.body'); assert.equal(impactSound(2, 'static', true).name, 'thump'); assert.equal(volume(0), 0); assert.equal(volume(1), 1); assert.ok(volume(0.5) < 0.4);
});

test('steps: once per foot, by the ground', () => {
  assert.equal(stepSound('plaza'), 'step.stone'); assert.equal(stepSound('sand'), 'step.sand'); assert.equal(stepSound('lawn'), 'step.grass'); assert.equal(stepSound('sea'), 'step.water');
  assert.ok(struck(0.45, 0.52) && struck(0.98, 0.03) && !struck(0.1, 0.2) && !struck(0.6, 0.7));
  const played = []; const steps = new Steps({ voices: { play: (n) => played.push(n) }, listener: new Listener(), surfaceAt: () => 'asphalt', tier: TIERS.high, random: () => 0.9 });
  const who = { key: {}, x: 0, y: 0, z: 0, speed: 1.4, character: { anim: { phase: 0, clip: null, frozen: false } } };
  for (let i = 0; i < 600; i++) { who.character.anim.phase = (who.character.anim.phase + 1.4 / 1.38 / 60) % 1; steps.update(1 / 60, who, null); }
  assert.ok(played.length >= 19 && played.length <= 21, String(played.length)); assert.ok(played.every((n) => n === 'step.hard'));
});

test('the player lands once, on the ground or in the water, and is heard swimming', () => {
  const played = []; const steps = new Steps({ voices: { play: (n, o) => played.push([n, o.gain]) }, listener: new Listener(), surfaceAt: () => 'gravel', tier: TIERS.high, random: () => 0.9 }); const names = () => played.splice(0).map(([n]) => n);
  const who = { key: {}, x: 0, y: 0, z: 0, speed: 0, character: { anim: { phase: 0, clip: null, frozen: false } } }; const { anim } = who.character; const run = (seconds, clip) => { anim.clip = clip ? { name: clip } : null; for (let i = 0; i < seconds * 60; i++) steps.update(1 / 60, who, null); };
  run(0.2, 'jump'); assert.deepEqual(names(), ['cloth']); steps.land(0, 0, 0, 4.2, false); const [[, soft]] = played; run(0.5, 'land'); assert.deepEqual(names(), ['land', 'step.gravel'], 'event and clip are one landing');
  steps.land(0, 0, 0, 9, false); assert.ok(played[0][1] > 1.3 * soft, 'harder from higher up'); run(0.4, null); assert.deepEqual(names(), ['land', 'step.gravel'], 'without a clip, too');
  run(0.3, 'land'); assert.deepEqual(names(), ['land'], 'a clip without an event: down from a wall'); steps.land(0, 0, 0, 5, true); assert.deepEqual(names(), ['splash']);
  who.speed = 1.5; run(6, 'swim'); const n = names(); assert.ok(n.length >= 7 && n.length <= 9 && n.every((x) => x === 'stroke'), n.join(' ')); who.speed = 0; run(4, 'tread'); assert.ok(names().length >= 4);
});

test('bells: a new hour or a clock that was set ends the strokes of the last one', () => {
  const world = { places: { facilities: { count: 2, kind: [7, 7], xz: [50, 0, 0, 90], y: [0, 0] } }, ids: { facilityKind: { church: 7 } } }; let rung = 0;
  const town = new Town({ ctx: { world, systems: {} }, voices: { play: () => rung++ }, listener: new Listener() }); const run = (s) => { for (let i = 0; i < s * 60; i++) town.update(1 / 60); };
  town.hour(12); run(30); assert.equal(rung, 24); town.hour(12); run(6); rung = 0; town.hour(13); run(30); assert.equal(rung, 2); town.hour(11); town.hush(); run(30); assert.equal(rung, 2);
});

test('loops are changed on the handle, without an object, or with set', () => {
  const { voices } = desk(4); const h = voices.loop('siren.glide', { x: 5, y: 0, z: 0 }); h.gain = 0.5; h.x = 7; voices.update(); assert.equal(voices.voices[0].x, 7); h.set({ gain: 0.25, y: undefined }); assert.deepEqual([h.gain, h.x, h.y], [0.25, 7, 0]);
});

test('notes of the toolkit take themselves apart', () => {
  const context = new FakeContext(); const nodes = new Nodes(context); const bus = context.createGain(); const echo = createDelay(nodes, bus, { time: 0.3 }); const rest = nodes.live;
  playTone(nodes, bus, { at: 0.1, duration: 0.4, freq: 220, detune: [-6, 6], cutoff: 1200, sweep: 4000, pan: 0.3, send: 0.2, sendTo: echo.input, vibrato: { rate: 5, cents: 12 } });
  const n = playNoise(nodes, bus, { at: 0.1, duration: 0.05, buffer: fakeBuffer(1), cutoff: 8000, filter: 'highpass' }); assert.ok(nodes.live > rest && n.end > 0.1);
  const long = playTone(nodes, bus, { at: 0, duration: 20, freq: 110 }); long.stop(0.5); assert.ok(long.end < 0.6);
  for (let i = 0; i < 20; i++) context.advance(0.1); assert.equal(nodes.live, rest); assert.equal(nodes.sources, 0); echo.dispose(); assert.equal(nodes.live, 0);
});

test('the last stage never lets a sample reach full scale', () => { const c = clipCurve(); assert.ok(Math.max(...c) < 0.98 && Math.min(...c) > -0.98); assert.ok(Math.abs(c[1024]) < 1e-6); });
