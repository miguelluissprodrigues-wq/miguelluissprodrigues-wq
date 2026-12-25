/** Placing notes: on a stand-in for WebAudio. Never in the past, no heap after a stop, never more voices than allowed, nothing left over; and the instruments. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hall } from '../../src/audio/radio/hall.js';
import { Nodes } from '../../src/audio/synth/nodes.js';
import { describe, finish, work } from '../../src/audio/synth/dsp.js';
import { CATALOGUE, STATION_IDS, compose } from '../../src/audio/radio/compose.js';
import { Deck, Seats, needs } from '../../src/audio/radio/deck.js';
import { ident } from '../../src/audio/radio/desks.js';
import { INSTRUMENTS, hertz, sampleFor } from '../../src/audio/radio/instruments.js';
import { ROOM, Samples } from '../../src/audio/radio/samples.js';
import { AHEAD, FAR, Transmitter } from '../../src/audio/radio/transmitter.js';
import { DIAL, TIERS } from '../../src/audio/radio/index.js';
import { STRINGS } from '../../src/audio/radio/strings.js';

// ---- the stand-in ----
class Param {
  constructor(value) { this.value = value; this.events = 0; }
  _add(v, t) { if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0) throw new TypeError(`not a number: ${v} at ${t}`); this.events++; }
  setValueAtTime(v, t) { this._add(v, t); } linearRampToValueAtTime(v, t) { this._add(v, t); } setTargetAtTime(v, t, tau) { this._add(v, t); this._add(tau, 0); } cancelScheduledValues() { this.events = 0; }
}
class Node { constructor(c, params = {}) { this.context = c; for (const [k, v] of Object.entries(params)) this[k] = new Param(v); } connect(to) { return to; } disconnect() {} }
class Source extends Node {
  start(at) { this.at = at; const c = this.context; if (at < c.currentTime - 1e-9) c.past++; c.starts.push(at); c.sources.add(this); }
  stop(at) { this.end = at ?? 0; }
}
class Context {
  constructor() { this.currentTime = 0; this.sampleRate = 48000; this.state = 'running'; this.sources = new Set(); this.starts = []; this.past = 0; }
  createGain() { return new Node(this, { gain: 1 }); } createBiquadFilter() { return new Node(this, { frequency: 350, Q: 1, gain: 0 }); } createStereoPanner() { return new Node(this, { pan: 0 }); } createDelay() { return new Node(this, { delayTime: 0 }); } createConvolver() { return new Node(this); } createWaveShaper() { return new Node(this); }
  createDynamicsCompressor() { return new Node(this, { threshold: 0, knee: 0, ratio: 1, attack: 0, release: 0 }); } createBufferSource() { return new Source(this, { playbackRate: 1 }); }
  advance(dt) { this.currentTime += dt; for (const s of [...this.sources]) { const own = s.loop ? Infinity : s.at + s.buffer.duration / s.playbackRate.value; if (Math.min(s.end, own) <= this.currentTime) { this.sources.delete(s); s.onended?.(); } } }
  sounding() { let n = 0; for (const s of this.sources) if (s.at <= this.currentTime && s.end > this.currentTime) n++; return n; }
}
const buffer = (duration) => ({ duration });
const sample = (id) => (INSTRUMENTS[id].kind === 'loop' ? { buffer: buffer(1.4), start: 0.3, end: 1.4 } : { buffer: buffer(INSTRUMENTS[id].fixed ? 0.4 : 2.2) });
const deckFor = (station, tier = TIERS.high) => { const context = new Context(); const nodes = new Nodes(context); return { context, nodes, deck: new Deck({ nodes, dest: new Node(context), station, sample, tier, hall: tier.hall ? {} : null }) }; };
/** Jobs that are done at the next `settle`; samples without the work of making them. */
function rig(tier = TIERS.high, quick = true) {
  const jobs = []; const run = (fn) => new Promise((resolve, reject) => { jobs.push(() => { try { const g = fn(); let r = g.next(); while (!r.done) r = g.next(); resolve(r.value); } catch (e) { reject(e); } }); });
  const settle = async () => { for (let i = 0; i < 30; i++) { while (jobs.length) jobs.shift()(); await Promise.resolve(); await Promise.resolve(); } };
  const samples = new Samples(run, { wrap: (c, sr) => ({ duration: c[0].length / sr }) }); if (quick) { samples.want = (keys) => { for (const k of keys) samples._have.set(k, sample(k.split(':')[0])); }; samples.wantHall = () => { samples.impulse = { buffer: {} }; }; }
  const context = new Context(); const nodes = new Nodes(context); const told = []; const t = new Transmitter({ run, samples, tier: () => tier, random: () => 0.5, onTrack: (p) => told.push(p) }); t.connect(nodes, new Node(context)); return { t, context, nodes, settle, told, samples };
}

test('seats: the least important gives way, never more than there are', () => {
  const s = new Seats(3); const log = []; const v = (at, end, k) => { if (!s.ask(at, k)) return false; s.sit({ at, end, k, stop(t) { log.push([k, t]); this.end = t; } }); return true; };
  assert.ok(v(0, 5, 5) && v(0, 5, 3) && v(0, 5, 9)); assert.equal(v(1, 2, 2), false, 'less important than all'); assert.ok(v(1, 6, 5)); assert.deepEqual(log, [[3, 1]]); assert.ok(v(5.5, 7, 1), 'free again'); assert.equal(s.highest, 3); assert.equal(s.refused, 1); assert.equal(s.stolen, 1);
});

test('a whole piece of each station: in time, in the limit of voices on every tier, all nodes back', () => {
  for (const station of STATION_IDS) for (const tier of [TIERS.high, TIERS.low]) {
    const { context, nodes, deck } = deckFor(station, tier); const piece = compose(station, 1); deck.play(piece, 0.1); const want = piece.events.filter((e) => tier.doubles || !e.double).length; let most = 0; let nodesMost = 0;
    while (context.currentTime < piece.length + 4) { deck.schedule(context.currentTime, context.currentTime + 0.25); context.advance(1 / 60); most = Math.max(most, context.sounding()); nodesMost = Math.max(nodesMost, nodes.live); }
    assert.ok(most <= tier.voices && deck.seats.highest <= tier.voices, `${station}: ${most}`); assert.equal(context.past, 0); assert.equal(deck.skipped, 0); assert.equal(deck.missing, 0); assert.equal(deck.played + deck.seats.refused, want); assert.ok(deck.seats.stolen + deck.seats.refused < want * 0.12, `${station} ${tier.voices}: ${deck.seats.stolen} stolen, ${deck.seats.refused} refused of ${want}`);
    assert.equal(nodes.sources, 0); assert.ok(nodesMost < 190, `${station}: ${nodesMost} nodes`); deck.dispose(); assert.equal(nodes.live, 0, station);
  }
});

test('frames that come late: nothing in the past, no heap, the beat stays where it was', () => {
  const { context, deck } = deckFor('linhanoite'); const piece = compose('linhanoite', 0); deck.play(piece, 0); const run = (s) => { for (let t = 0; t < s; t += 1 / 60) { deck.schedule(context.currentTime, context.currentTime + 0.25); context.advance(1 / 60); } };
  run(40); context.starts.length = 0; context.currentTime += 3; const now = context.currentTime; deck.schedule(now, now + 0.25); const at = context.starts.filter((t) => t < now + 0.01).length; assert.ok(at <= 8, at + ' notes at once'); assert.ok(deck.skipped > 20, 'what was missed is left out: ' + deck.skipped); assert.equal(context.past, 0);
  run(2); const kicks = piece.events.filter((e) => e.part === 'kick').map((e) => e.at); assert.ok(kicks.filter((t) => t > now + 0.3 && t < now + 1.8).every((t) => context.starts.some((s) => Math.abs(s - t) < 1e-9)), 'on the old beat');
});

test('a context that stands still gets nothing, and goes on where it was', () => {
  const { context, deck } = deckFor('marginal98'); deck.play(compose('marginal98', 0), 0); for (let i = 0; i < 600; i++) { deck.schedule(context.currentTime, context.currentTime + 0.25); context.advance(1 / 60); } const n = context.starts.length; deck.schedule(context.currentTime, context.currentTime + 0.25); const m = context.starts.length;
  for (let i = 0; i < 1000; i++) deck.schedule(context.currentTime, context.currentTime + 0.25); assert.equal(context.starts.length, m); assert.ok(m - n < 12); assert.equal(deck.skipped, 0);
});

test('one hour: pieces and idents follow each other, no piece returns before ten others, the number of nodes stays', async () => {
  for (const station of ['ondaatlantica', 'classicadacosta']) {
    const { t, context, nodes, settle, told } = rig(); t.on(station); await settle(); const live = []; let k = 0;
    while (context.currentTime < 3600) { t.pump(1 / 20); context.advance(1 / 20); if (++k % 20 === 0) await settle(); if (k % 200 === 0) live.push(nodes.live); }
    assert.ok(told.length >= 16, station + ': ' + told.length); const n = told.map((p) => p.number); for (let i = 0; i < n.length; i++) for (let j = i + 1; j < Math.min(n.length, i + 11); j++) assert.notEqual(n[i], n[j]); const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length; const a = mean(live.slice(10, 180)); const b = mean(live.slice(-170)); assert.ok(Math.abs(b - a) < 0.15 * a && Math.max(...live) < 200, `${station}: nodes ${a.toFixed(0)} → ${b.toFixed(0)}, most ${Math.max(...live)}`);
    assert.equal(context.past, 0); const s = t.stats(); assert.equal(s.skipped, 0); assert.equal(s.missing, 0); t.off(); for (let i = 0; i < 40; i++) { t.pump(0.05); context.advance(0.05); } assert.equal(nodes.live, 3, 'only the hall stays, for the next station'); assert.equal(context.sources.size, 0);
  }
});

test('the dial: a station goes on while others play, begins a few seconds in, at a bar', async () => {
  const { t, context, settle, told } = rig(); const run = async (s) => { for (let i = 0; i < s * 20; i++) { t.pump(0.05); context.advance(0.05); if (i % 10 === 0) await settle(); } };
  t.on('baialounge'); await run(3); const first = t.playing(); assert.ok(first.at > 2 && first.at < 14, String(first.at)); const { piece } = first; t.on('linhanoite'); await run(20); assert.equal(t.playing().piece.station, 'linhanoite'); t.on('baialounge'); await run(2); const again = t.playing(); assert.equal(again.piece.number, piece.number); assert.ok(Math.abs(again.at - first.at - 22) < piece.bar + 1, `${first.at} → ${again.at}`);
  t.on('linhanoite'); await run(200); t.on('baialounge'); await run(2); assert.notEqual(t.playing().piece.number, piece.number, 'that piece is over by now'); assert.deepEqual(told.map((p) => p.station), ['baialounge', 'linhanoite', 'baialounge', 'linhanoite', 'linhanoite', 'baialounge'].slice(0, told.length));
  t.off(); assert.equal(t.playing(), null);
});

test('placed further ahead when the calls come slowly', async () => { const { t, context, settle } = rig(); t.on('marginal98'); await settle(); t.pump(0); assert.equal(t.ahead, AHEAD); for (let i = 0; i < 20; i++) { t.pump(0.3); context.advance(0.3); } assert.ok(t.ahead > 0.5 && t.ahead <= FAR); assert.equal(context.past, 0); assert.equal(t.stats().skipped, 0); });

test('a new context: the old nodes are forgotten, the piece goes on', async () => { const { t, settle } = rig(); t.on('marginal98'); await settle(); t.pump(0); assert.ok(t.playing()); const c = new Context(); const n = new Nodes(c); t.connect(n, new Node(c)); assert.equal(t.playing(), null); t.on('marginal98'); await settle(); t.pump(0); assert.ok(t.playing() && n.live > 0); });

test('instruments: finite, equally loud, in tune, loops without a step, made in slices', () => {
  const cents = (b, sr, hz) => { const P = sr / hz; const k = Math.max(4, Math.round(0.12 * hz)); const c = k * P; const off = Math.round(0.1 * sr); const W = Math.round(0.12 * sr); const v = []; const lo = Math.floor(c - 0.45 * P) - 1; for (let L = lo; L <= c + 0.45 * P + 1; L++) { let s = 0; let a = 0; let d = 0; for (let i = off; i < off + W; i++) { s += b[i] * b[i + L]; a += b[i] ** 2; d += b[i + L] ** 2; } v.push(s / Math.sqrt(a * d + 1e-20)); } let i = 1; for (let j = 1; j < v.length - 1; j++) if (v[j] > v[i]) i = j; return 1200 * Math.log2(c / (lo + i + (v[i - 1] - v[i + 1]) / (2 * (v[i - 1] - 2 * v[i] + v[i + 1]) || 1))); };
  let worst = 0;
  for (const [id, inst] of Object.entries(INSTRUMENTS)) for (const n of inst.notes) {
    const g = inst.make(inst.sr, hertz(n), n * 7 + id.length); let r; let w = work.done; do { r = g.next(); assert.ok(work.done - w < 450000, `${id}: a slice of ${work.done - w}`); w = work.done; } while (!r.done);
    for (const c of r.value.channels) { const d = describe(c, inst.sr); assert.equal(d.bad, 0, id); assert.ok(d.peak <= 0.96 && d.peak > 0.05, `${id} ${n}: ${d.peak}`); }
    const c = r.value.channels[0]; if (inst.kind === 'loop') { const a = Math.round(r.value.start * inst.sr); const b = Math.round(r.value.end * inst.sr); let step = 0; for (let i = a; i < b - 1; i++) step = Math.max(step, Math.abs(c[i + 1] - c[i])); assert.ok(b <= c.length && Math.abs(c[a] - c[b - 1]) <= step * 1.1, `${id} ${n}: a step at the seam`); } else assert.ok(Math.abs(c.at(-1)) < 0.01, id + ' ends softly');
    if (!inst.fixed && !['pad', 'bow', 'lead', 'soft', 'saw'].includes(id)) { const off = Math.abs(cents(c, inst.sr, hertz(n))); worst = Math.max(worst, off); assert.ok(off < 6, `${id} ${n}: ${off.toFixed(1)} cents`); }
  }
  console.log('worst tuning', worst.toFixed(1), 'cents'); assert.equal(sampleFor('kick', null), 60); assert.ok(Math.abs(sampleFor('piano', 60) - 60) <= 2);
});

test('memory: every piece fits, and going round the dial stays below 12 MB', async () => {
  const size = new Map(); const bytes = (key) => { if (!size.has(key)) { const [id, n] = key.split(':'); const i = INSTRUMENTS[id]; const r = finish(i.make(i.sr, hertz(Number(n)), 1)); size.set(key, r.channels.length * r.channels[0].length * 4); } return size.get(key); };
  let most = 0; const hall = 1.7 * 48000 * 8; for (const id of STATION_IDS) for (let n = 0; n < CATALOGUE; n++) { const all = new Set([...needs(compose(id, n)), ...needs(compose(id, (n + 1) % CATALOGUE)), ...needs(ident(id))]); most = Math.max(most, hall + [...all].reduce((s, k) => s + bytes(k), 0)); } console.log('most for a piece and the next', (most / 1e6).toFixed(1), 'MB'); assert.ok(most < 12e6, String(most));
  const { t, context, settle, samples } = rig(TIERS.high, false); for (const id of [...STATION_IDS, ...STATION_IDS]) { t.on(id); for (let i = 0; i < 20; i++) { t.pump(0.05); context.advance(0.05); await settle(); } assert.ok(t.playing(), id); } assert.ok(samples.highest < 12e6 && samples.bytes <= ROOM, `${samples.highest}`); assert.equal(t.stats().missing, 0); assert.equal(samples.failed, 0);
});

test('tiers, dial, strings', () => { assert.equal(TIERS.low.voices, 16); assert.equal(TIERS.high.voices, 28); assert.deepEqual(DIAL, ['off', ...STATION_IDS]); assert.deepEqual(Object.keys(STRINGS.en).sort(), Object.keys(STRINGS.pt).sort()); });

test('warmed before anybody listens: the first station plays at the first call', async () => {
  const { t, settle, told } = rig(); const kinds = []; const { run } = t; t.run = (fn, label, idle) => { kinds.push([label, Boolean(idle)]); return run(fn, label, idle); };
  t.warm('marginal98'); await settle(); assert.deepEqual(kinds, [['radio.piece', true]]); assert.equal(t.air, null); t.on('marginal98'); await Promise.resolve(); await Promise.resolve(); assert.equal(kinds.length, 1, 'not written twice'); t.pump(0); assert.ok(t.playing()); assert.equal(told.length, 1);
});

test('who listens does not wait behind idle work: what is still to be done is asked for again', async () => {
  const jobs = []; const t = new Transmitter({ run: (fn, label, idle = false) => { jobs.push([label, idle]); return new Promise(() => {}); }, samples: null, tier: () => TIERS.high, random: () => 0.5, onTrack() {} }); t.warm('linhanoite'); t.on('linhanoite'); assert.deepEqual(jobs, [['radio.piece', true], ['radio.piece', false]]);
  const asked = []; const s = new Samples((fn, label, idle) => { asked.push(idle); return new Promise(() => {}); }); s.want(['kick:60'], true); s.want(['kick:60'], true); s.want(['kick:60']); s.want(['kick:60']); assert.deepEqual(asked, [true, false]);
  s.wantHall(48000, true); s.wantHall(48000, true); s.wantHall(48000); s.wantHall(48000); assert.deepEqual(asked, [true, false, true, false]);
});

test('an echo of another sample rate is brought to that of the context: the convolver never refuses it', () => {
  const had = globalThis.AudioBuffer; globalThis.AudioBuffer = class { constructor({ numberOfChannels, length, sampleRate }) { Object.assign(this, { numberOfChannels, length, sampleRate, duration: length / sampleRate }); this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length)); } getChannelData(c) { return this.data[c]; } copyToChannel(a, c) { this.data[c].set(a.subarray(0, this.length)); } };
  try {
    class Strict extends Node { set buffer(b) { if (b.sampleRate !== this.context.sampleRate) throw new Error('NotSupportedError'); this.b = b; } get buffer() { return this.b; } }
    for (const [from, to] of [[48000, 44100], [44100, 48000], [48000, 48000], [16000, 48000]]) {
      const context = new Context(); context.sampleRate = to; context.createConvolver = () => new Strict(context); const nodes = new Nodes(context);
      const echo = new AudioBuffer({ numberOfChannels: 2, length: from, sampleRate: from }); for (let c = 0; c < 2; c++) echo.getChannelData(c).forEach((_, i, a) => { a[i] = Math.exp(-i / from * 6) * (1 + c); });
      const hall = new Hall(nodes, echo); while (!hall.ready) hall.grow(); assert.equal(hall.parts.length, 5); let sum = 0; for (const [room] of hall.parts) for (const v of room.buffer.getChannelData(1)) sum += v;
      const want = echo.getChannelData(1).reduce((a, v) => a + v, 0); assert.ok(Math.abs(sum / want - 1) < 0.01, `${from} → ${to}: ${sum / want}`);
    }
  } finally { globalThis.AudioBuffer = had; }
});
