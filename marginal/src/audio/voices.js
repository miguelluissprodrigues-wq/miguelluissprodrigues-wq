/**
 * Voices with a place in the world. A fixed number of channel strips (`gain → tone → level → pan`); a sound takes one while it
 * is heard and gives it back. When all are taken the least important one makes room (`weakest`). Loops asked for with `loop`
 * live on as long as their owner wants, and hold a strip only while they are among the loudest.
 */
import { Glide } from './synth/nodes.js';
import { SOUNDS } from './bank/index.js';

export const SPEED_OF_SOUND = 343;
/** Strips kept free for sounds that are fading out because another took their place. */
const SPARE = 2;
const OUT = 0.012;                                    // s, time constant of every early end

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Level at a distance: 1 up to `ref`, then falling with the distance, and to nothing over the last fifth before `max`. */
export function rolloff(d, ref, max) {
  if (d >= max) return 0;
  const g = d <= ref ? 1 : ref / d; const edge = max * 0.8;
  return d > edge ? g * (max - d) / (max - edge) : g;
}

/** Upper limit in Hz of what a distance lets through. */
export const airTone = (d) => Math.max(700, 19000 / (1 + d / 55));

/** Pitch factor for a source that comes nearer at `closing` m/s. */
export const doppler = (closing) => SPEED_OF_SOUND / (SPEED_OF_SOUND - clamp(closing, -90, 90));

/** Index of the voice to take away for one with `score`, or −1 when all present ones matter more. */
export function weakest(voices, score) {
  let k = -1; let low = score;
  for (let i = 0; i < voices.length; i++) if (!voices[i].dying && voices[i].score < low) { low = voices[i].score; k = i; }
  return k;
}

/** Where the ears are. `at` updates it; `speed` ignores jumps of the camera. */
export class Listener {
  constructor() { this.x = 0; this.y = 0; this.z = 0; this.rx = 1; this.ry = 0; this.rz = 0; this.fx = 0; this.fz = -1; this.vx = 0; this.vz = 0; this._set = false; }

  at(camera, dt) {
    const p = camera.position; const q = camera.quaternion;
    if (this._set && dt > 0) {
      const vx = (p.x - this.x) / dt; const vz = (p.z - this.z) / dt; const k = 1 - Math.exp(-dt / 0.12);
      if (Math.hypot(vx, vz) < 120) { this.vx += (vx - this.vx) * k; this.vz += (vz - this.vz) * k; } else { this.vx = 0; this.vz = 0; }
    }
    this.x = p.x; this.y = p.y; this.z = p.z; this._set = true;
    this.rx = 1 - 2 * (q.y * q.y + q.z * q.z); this.ry = 2 * (q.x * q.y + q.w * q.z); this.rz = 2 * (q.x * q.z - q.w * q.y);
    this.fx = -2 * (q.x * q.z + q.w * q.y); this.fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  }

  distance(x, y, z) { return Math.hypot(x - this.x, y - this.y, z - this.z); }

  /** −0.9…0.9; in the middle for what is very close, so that nothing jumps from ear to ear. */
  pan(x, y, z, d) { const s = ((x - this.x) * this.rx + (y - this.y) * this.ry + (z - this.z) * this.rz) / Math.max(d, 0.01); return 0.9 * s * clamp(d / 6, 0, 1); }

  /** Speed in m/s at which something with velocity (vx, vz) comes nearer. */
  closing(x, z, d, vx, vz) { return d < 0.5 ? 0 : -((x - this.x) * (vx - this.vx) + (z - this.z) * (vz - this.vz)) / d; }
}

class Strip {
  constructor(nodes) {
    this.amp = nodes.gain(0); this.tone = nodes.filter('lowpass', 19000, 0.4); this.level = nodes.gain(0); this.pan = nodes.panner(0); this.wet = null;
    this.amp.connect(this.tone); this.tone.connect(this.level); this.level.connect(this.pan);
    this.gTone = new Glide(this.tone.frequency, 0.05, 0.03); this.gLevel = new Glide(this.level.gain, 0.03); this.gPan = new Glide(this.pan.pan, 0.03, 0.02);
    this.gRate = null;
  }
}

class Voice {
  constructor() { this.dying = false; this.score = 0; }
}

export class Voices {
  /** @param {{ graph: object, bank: object, listener: Listener, limit: number, random?: () => number }} o `limit`: strips, those that fade out included */
  constructor({ graph, bank, listener, limit, random = Math.random }) {
    this.graph = graph; this.nodes = graph.nodes; this.bank = bank; this.listener = listener; this.random = random; this.limit = limit; this.open = Math.max(1, limit - SPARE);
    this.voices = []; this.loops = new Set(); this.stolen = 0; this.missed = 0; this.started = 0; this.tally = new Map();
    this.free = Array.from({ length: limit }, () => new Strip(this.nodes));
    for (const s of this.free) if (graph.room) { s.wet = this.nodes.gain(0); s.pan.connect(s.wet); }
  }

  /**
   * One sound. Without `x` and `z` it has no place; without `y` it is as high as the listener.
   * @returns {{ stop(): void }|null} null when it is not made yet, too far, or less important than all that plays
   */
  play(name, { x, y = this.listener.y, z, gain = 1, pitch = 1, delay = 0, bus, wet = 0, priority, far = 1 } = {}) {
    const s = SOUNDS[name]; if (!s) throw new RangeError('unknown sound: ' + name);
    if (s.loop) throw new TypeError(`${name} is endless: use loop()`);
    const flat = s.flat || x === undefined; const buffer = this.bank.any(name, s.variants ? Math.floor(this.random() * s.variants) : 0);
    if (!buffer) return null;
    const near = flat ? 1 : rolloff(this.listener.distance(x, y, z), s.ref, s.max * far); const loud = gain * s.gain * near;
    if (loud < 0.0015) return null;
    const v = this._take(loud * (priority ?? s.priority)); if (!v) return null;
    Object.assign(v, { sound: s, name, flat, x, y, z, vx: 0, vz: 0, gain: gain * s.gain, far, handle: null });
    const rate = pitch * (1 + (s.jitter ?? 0.04) * (this.random() - 0.5) * (s.flat ? 0 : 2));
    this._start(v, buffer, rate, false, bus || s.bus, delay, wet); v.until = v.begin + buffer.duration / rate;
    return { stop: () => this._stop(v) };
  }

  /**
   * An endless sound. The handle changes it at any time: `set({ x, y, z, vx, vz, gain, pitch })`, `stop(seconds?)`. What changes every frame
   * writes `x … pitch` on the handle itself: no object is made for it.
   */
  loop(name, o = {}) {
    const s = SOUNDS[name]; if (!s) throw new RangeError('unknown sound: ' + name);
    if (!s.loop) throw new TypeError(`${name} is a single sound: use play()`);
    const h = {
      name, sound: s, x: o.x, y: o.y ?? this.listener.y, z: o.z, vx: 0, vz: 0, gain: o.gain ?? 1, pitch: o.pitch ?? 1, bus: o.bus || s.bus, wet: o.wet || 0, far: o.far || 1, priority: o.priority ?? s.priority, voice: null, alive: true, fade: 0.08,
      set: (n) => {
        if (n.x !== undefined) h.x = n.x; if (n.y !== undefined) h.y = n.y; if (n.z !== undefined) h.z = n.z; if (n.vx !== undefined) h.vx = n.vx; if (n.vz !== undefined) h.vz = n.vz;
        if (n.gain !== undefined) h.gain = n.gain; if (n.pitch !== undefined) h.pitch = n.pitch; return h;
      },
      stop: (fade = 0.08) => { h.alive = false; h.fade = fade; if (h.voice) this._stop(h.voice, fade / 4); this.loops.delete(h); },
    };
    this.loops.add(h); this.bank.want(name); return h;
  }

  /** A free strip, or that of a lesser voice. @param {boolean} [again] the same loop asked in the frame before: it counts as missed once */
  _take(score, again = false) {
    const live = this.voices.reduce((n, v) => n + (v.dying ? 0 : 1), 0);
    if (live >= this.open) {
      const k = weakest(this.voices, score); if (k < 0) { if (!again) this.missed++; return null; }
      this.stolen++; this._stop(this.voices[k]);
    }
    const strip = this.free.pop(); if (!strip) { if (!again) this.missed++; return null; }
    const v = new Voice(); v.score = score; v.strip = strip; this.voices.push(v); return v;
  }

  _start(v, buffer, rate, loop, bus, delay, wet) {
    const now = this.graph.context.currentTime; const s = v.strip; this.started++; this.tally.set(v.name, (this.tally.get(v.name) || 0) + 1);
    v.begin = now + delay; v.source = this.nodes.source(buffer, { loop, rate }); v.rate = rate; v.until = Infinity; s.gRate = new Glide(v.source.playbackRate, 0.04);
    s.amp.gain.cancelScheduledValues(0); s.amp.gain.value = 0;
    this._place(v, now, true); s.pan.connect(this.graph.buses[bus]);
    if (s.wet) { s.wet.gain.value = wet; if (wet && this.graph.room) s.wet.connect(this.graph.room.input); }
    s.amp.gain.setTargetAtTime(1, v.begin, loop ? 0.02 : 0.0004);
    // Loops of one kind that start together must not run in step.
    v.source.connect(s.amp); if (loop) v.source.start(v.begin, this.random() * buffer.duration); else v.source.start(v.begin);
  }

  _place(v, now, first = false) {
    const s = v.strip; const l = this.listener; let level = v.gain; let pan = 0; let tone = 19000; let rate = v.rate;
    if (!v.flat) {
      const d = l.distance(v.x, v.y, v.z); level *= rolloff(d, v.sound.ref, v.sound.max * v.far); pan = l.pan(v.x, v.y, v.z, d); tone = airTone(d);
      if (v.handle) rate *= doppler(l.closing(v.x, v.z, d, v.vx, v.vz));
    }
    if (first) { s.gLevel.set(level); s.gPan.set(pan); s.gTone.set(tone); s.gRate.set(rate); } else { s.gLevel.to(level, now); s.gPan.to(pan, now); s.gTone.to(tone, now); s.gRate.to(rate, now); }
    return level;
  }

  /** Fade and let go. */
  _stop(v, tau = OUT) {
    if (v.dying || v.gone) return;
    const now = this.graph.context.currentTime; const t = Math.max(now, v.begin); v.dying = true;
    v.strip.amp.gain.cancelScheduledValues(0); v.strip.amp.gain.setTargetAtTime(0, now, tau); v.until = Math.min(v.until, t + tau * 6);
    try { v.source.stop(t + tau * 6); } catch { /* had ended */ }
    if (v.handle) { v.handle.voice = null; v.handle = null; }
  }

  _release(v) {
    v.gone = true; const s = v.strip; this.nodes.drop(v.source); s.pan.disconnect(); s.wet?.disconnect(); if (s.wet) s.pan.connect(s.wet);
    s.gRate = null; this.free.push(s);
  }

  /** Once per frame. */
  update() {
    const now = this.graph.context.currentTime;
    // Loops: the loudest get the strips.
    for (const h of this.loops) {
      const s = h.sound; const flat = s.flat || h.x === undefined; const near = flat ? 1 : rolloff(this.listener.distance(h.x, h.y, h.z), s.ref, s.max * h.far); const loud = h.gain * s.gain * near; const v = h.voice;
      if (v) {
        if (loud < 0.001) { h.quiet = (h.quiet || 0) + 1; if (h.quiet > 20) { this._stop(v, 0.03); continue; } } else h.quiet = 0;
        v.x = h.x; v.y = h.y; v.z = h.z; v.vx = h.vx; v.vz = h.vz; v.gain = h.gain * s.gain; v.rate = h.pitch; v.score = loud * h.priority * 1.25;
      } else if (loud > 0.002) {
        const buffer = this.bank.any(h.name); if (!buffer) continue;
        const n = this._take(loud * h.priority, h.waiting === true); h.waiting = !n; if (!n) continue;
        Object.assign(n, { sound: s, name: h.name, flat, x: h.x, y: h.y, z: h.z, vx: h.vx, vz: h.vz, gain: h.gain * s.gain, far: h.far, handle: h }); h.voice = n; h.quiet = 0;
        this._start(n, buffer, h.pitch, true, h.bus, 0, h.wet);
      } else h.waiting = false;
    }
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const v = this.voices[i];
      if (now > v.until + 0.02) { this._release(v); this.voices.splice(i, 1); if (v.handle) v.handle.voice = null; continue; }
      if (v.dying) continue;
      const level = this._place(v, now); if (!v.handle) v.score = level * v.sound.priority * clamp((v.until - now) * 4, 0.2, 1);
    }
  }

  stopAll() { for (const h of [...this.loops]) h.stop(); for (const v of [...this.voices]) this._stop(v); }

  dispose() {
    for (const v of this.voices) { try { v.source.stop(); } catch { /* not started */ } this._release(v); }
    this.voices.length = 0; for (const h of this.loops) h.voice = null;
    for (const s of this.free) this.nodes.drop(s.amp, s.tone, s.level, s.pan, s.wet);
    this.free.length = 0;
  }
}
