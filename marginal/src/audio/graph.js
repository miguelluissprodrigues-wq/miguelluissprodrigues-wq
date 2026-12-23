/**
 * The mixing desk: one per `AudioContext`.
 *
 *   vehicles ┐
 *   world ───┼→ outside (dulled when the listener sits in a car) ┐
 *   ambience ┘                                                    ├→ game (pause, duck) → effects ┐
 *   player ──→ cabin tone ────────────────────────────────────────┤                              ├→ master → compressor → clip → out
 *   reverb send → room ───────────────────────────────────────────┘                              │
 *   ui ──────────────────────────────────────────────→ effects of the menus ─────────────────────┤
 *   music ──→ duck → volume of the music ─────────────────────────────────────────────────────────┘
 */
import { Glide, Nodes } from './synth/nodes.js';
import { createReverb, impulseResponse } from './synth/space.js';
import { toBuffer } from './bank/index.js';

export const BUSES = ['player', 'vehicles', 'world', 'ambience', 'ui', 'music'];

/** Transfer curve of the last stage: straight up to 0.75, then bent, never above 0.97. */
export function clipCurve(n = 2049) {
  return Float32Array.from({ length: n }, (_, i) => { const x = (2 * i) / (n - 1) - 1; const m = Math.abs(x); return m < 0.75 ? x : Math.sign(x) * (0.75 + 0.22 * Math.tanh((m - 0.75) / 0.22)); });
}

export class Graph {
  /** @param {BaseAudioContext} context @param {{ room?: boolean }} [o] `room`: with a reverb for the street */
  constructor(context, { room = true } = {}) {
    this.context = context; const n = this.nodes = new Nodes(context);
    this.buses = Object.fromEntries(BUSES.map((id) => [id, n.gain(1)]));
    this.master = n.gain(0); this.outside = n.filter('lowpass', 20000, 0.5); this.outsideLevel = n.gain(1); this.cabin = n.filter('lowpass', 20000, 0.5);
    this.game = n.gain(1); this.duckGain = n.gain(1); this.effects = n.gain(1); this.menus = n.gain(1); this.musicDuck = n.gain(1); this.music = n.gain(1);
    // The compressor's own make-up gain lifts everything by some 4 dB: `trim` takes some of it back.
    this.compressor = n.compressor({ threshold: -15, knee: 14, ratio: 3.2, attack: 0.004, release: 0.18 }); this.trim = n.gain(0.86); this.clip = n.shaper(clipCurve());
    const b = this.buses;
    for (const id of ['vehicles', 'world', 'ambience']) b[id].connect(this.outside);
    this.outside.connect(this.outsideLevel); this.outsideLevel.connect(this.game); b.player.connect(this.cabin); this.cabin.connect(this.game);
    this.game.connect(this.duckGain); this.duckGain.connect(this.effects); this.effects.connect(this.master);
    b.ui.connect(this.menus); this.menus.connect(this.master); b.music.connect(this.musicDuck); this.musicDuck.connect(this.music); this.music.connect(this.master);
    this.master.connect(this.compressor); this.compressor.connect(this.trim); this.trim.connect(this.clip); this.clip.connect(context.destination);
    this.room = null; if (room) this.addRoom();
    this.glide = {
      master: new Glide(this.master.gain, 0.06), game: new Glide(this.game.gain, 0.07), duck: new Glide(this.duckGain.gain, 0.12), musicDuck: new Glide(this.musicDuck.gain, 0.12),
      effects: new Glide(this.effects.gain, 0.04), menus: new Glide(this.menus.gain, 0.04), music: new Glide(this.music.gain, 0.04),
      outside: new Glide(this.outside.frequency, 0.08), outsideLevel: new Glide(this.outsideLevel.gain, 0.08), cabin: new Glide(this.cabin.frequency, 0.08),
    };
  }

  /** The reverb of a street between houses, short and dark. */
  addRoom() {
    const { sampleRate } = this.context;
    this.room = createReverb(this.nodes, this.outsideLevel, toBuffer(impulseResponse({ seconds: 1.1, sampleRate, damp: 3200, channels: 2 }), sampleRate), 0.32);
  }

  /** How far the listener is inside a vehicle, 0…1. */
  interior(k, now) {
    this.glide.outside.to(20000 * (900 / 20000) ** k, now); this.glide.outsideLevel.to(1 - 0.45 * k, now); this.glide.cabin.to(20000 * (2600 / 20000) ** k, now);
  }

  dispose() {
    const n = this.nodes; this.room?.dispose();
    n.drop(...Object.values(this.buses), this.master, this.outside, this.outsideLevel, this.cabin, this.game, this.duckGain, this.effects, this.menus, this.musicDuck, this.music, this.compressor, this.trim, this.clip);
  }
}
