/**
 * Small tools for live WebAudio nodes: counted creation, so that a leak shows as a number, and parameters that move
 * without clicks.
 */

/** Creates nodes of one context and counts those that have not been dropped. */
export class Nodes {
  constructor(context) { this.context = context; this.live = 0; this.made = 0; this.sources = 0; }

  _count(node) { this.live++; this.made++; return node; }

  gain(value = 1) { const n = this._count(this.context.createGain()); n.gain.value = value; return n; }

  filter(type, frequency, q = 0.707, gain = 0) {
    const n = this._count(this.context.createBiquadFilter());
    n.type = type; n.frequency.value = frequency; n.Q.value = q; n.gain.value = gain; return n;
  }

  /** Left and right, −1…1. */
  panner(value = 0) { const n = this._count(this.context.createStereoPanner()); n.pan.value = value; return n; }
  splitter(channels) { return this._count(this.context.createChannelSplitter(channels)); }
  delay(most) { return this._count(this.context.createDelay(most)); }
  convolver(buffer) { const n = this._count(this.context.createConvolver()); n.normalize = false; n.buffer = buffer; return n; }
  compressor(o) { const n = this._count(this.context.createDynamicsCompressor()); for (const [k, v] of Object.entries(o)) n[k].value = v; return n; }
  shaper(curve) { const n = this._count(this.context.createWaveShaper()); n.curve = curve; return n; }

  /** @param {AudioBuffer} buffer @param {{ loop?: boolean, rate?: number }} [o] */
  source(buffer, { loop = false, rate = 1 } = {}) {
    const n = this._count(this.context.createBufferSource());
    n.buffer = buffer; n.loop = loop; n.playbackRate.value = rate; this.sources++; return n;
  }

  /** @param {string|PeriodicWave} wave */
  oscillator(wave, frequency) {
    const n = this._count(this.context.createOscillator());
    if (typeof wave === 'string') n.type = wave; else n.setPeriodicWave(wave);
    n.frequency.value = frequency; this.sources++; return n;
  }

  /** Stop and disconnect for good. A source that is only disconnected would run on unheard. */
  drop(...nodes) {
    for (const n of nodes) {
      if (!n || n._gone) continue;
      n._gone = true; this.live--;
      if (typeof n.stop === 'function') { this.sources--; try { n.stop(); } catch { /* never started, or ended */ } }
      try { n.disconnect(); } catch { /* was not connected */ }
    }
  }
}

/** Every so many changes the list of past events of a parameter is emptied: not every browser forgets them by itself. */
const TIDY = 60;

/**
 * An `AudioParam` that glides to its values: `to(value, now)`. A value as good as the last one costs nothing.
 */
export class Glide {
  /** @param {AudioParam} param @param {number} tau s, time constant @param {number} [eps] smallest change, share of the value */
  constructor(param, tau = 0.03, eps = 0.004) { this.param = param; this.tau = tau; this.eps = eps; this.last = param.value; this.n = 0; }

  to(value, now, tau = this.tau) {
    if (!Number.isFinite(value)) return;
    const d = Math.abs(value - this.last);
    if (d <= this.eps * Math.max(Math.abs(this.last), Math.abs(value)) || d < 1e-5) return;
    this.last = value;
    if (++this.n >= TIDY) { this.n = 0; this.param.cancelScheduledValues(0); }
    this.param.setTargetAtTime(value, now, tau);
  }

  /** At once, for a node that is not heard yet. */
  set(value) { this.param.cancelScheduledValues(0); this.param.value = value; this.last = value; this.n = 0; }
}
