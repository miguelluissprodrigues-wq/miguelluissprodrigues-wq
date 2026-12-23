/**
 * Every engine class at idle, 4000 rpm and the redline, and twenty other sounds, rendered in Chromium through the real desk (own car, voices, compressor, last
 * stage) with an `OfflineAudioContext`: finite, audible, not clipped, no click at the start or the end, energy where it belongs. Writes
 * `tests/out/audio/renders.json` and a wave file of each for people with ears.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

const OUT = join(ROOT, 'tests/out/audio');
const CLASSES = ['city_a', 'hatch_a', 'sedan_a', 'coupe_a', 'super_a', 'classic_a', 'van_a', 'bus_a', 'tuk_a', 'scooter_a', 'moto_a'];
/** Sound → limits of its centre of gravity, Hz, as heard behind the desk. */
const OTHERS = {
  'horn.car': [700, 2600], 'horn.bus': [400, 2400], 'skid.hard': [800, 2600], 'skid.loose': [600, 3500], scrape: [1500, 6000], 'roll.cobble': [80, 900], 'impact.metal': [200, 4000], 'impact.heavy': [300, 6000],
  thump: [50, 700], 'siren.glide': [700, 2600], 'step.stone': [900, 6000], 'step.sand': [600, 3500], surf: [60, 1200], gull: [1100, 4500], cicadas: [3000, 7500], crickets: [3000, 6500], thunder: [30, 500], 'bell.church': [250, 1500],
  murmur: [250, 1500], 'ui.passed': [250, 2000], 'shot.pistol': [150, 3500],
};

await run({ task: 'audio.render', sys: '' }, async ({ game }) => {
  await mkdir(OUT, { recursive: true });
  await game.eval(async () => {
    const [cars, voices, graph, bank, index, engines, dsp, { VEHICLES }] = await Promise.all(['cars.js', 'voices.js', 'graph.js', 'bank/index.js', 'index.js', 'bank/engines.js', 'synth/dsp.js', '../content/vehicles.js'].map((p) => import('/src/audio/' + p)));
    const now = (fn) => { dsp.finish(fn()); return Promise.resolve(); };
    const store = new bank.Bank(now); const RATE = 48000;
    window.renderCar = async (type, rpm, throttle, speed, seconds = 1.6) => {
      const context = new OfflineAudioContext(1, seconds * RATE, RATE); const g = new graph.Graph(context, { room: true }); g.master.gain.value = 1; g.glide.game.set(1); const listener = new voices.Listener(); const spec = VEHICLES[type];
      const v = new voices.Voices({ graph: g, bank: store, listener, limit: 11, random: () => 0.5 }); const idle = { bus: 600, tuktuk: 1100, scooter: 1700, moto: 1300 }[spec.class] || 850; const at = rpm === 'idle' ? idle : rpm === 'redline' ? spec.redline * 0.98 : Math.min(rpm, spec.redline * 0.98);
      const vehicle = { alive: true, spec, tuning: { idle, shift: 0.2 }, mass: spec.mass, driver: 'x', state: { speed, rpm: at, gear: 1, throttle, brake: 0, health: 1, horn: false }, input: {}, object3D: { position: { x: 0, y: 0, z: 0 } }, wheels: Array.from({ length: spec.wheels }, () => ({ on: true, slide: 0, omega: speed / 0.3, travel: 0, load: 1, load0: 1, surface: 10 })) };
      const own = new cars.OwnCar({ graph: g, bank: store, voices: v, tier: index.TIERS.high, groupOf: () => 'roll', random: () => 0.5 }, vehicle, false);
      own.gear = 1; for (let i = 0; i < 6; i++) own.update(1 / 60, 0, { wetness: 0, rain: 0, inside: 0 });      // the buffers come at the first call
      for (let t = 0; t < seconds; t += 1 / 60) own.update(1 / 60, t, { wetness: 0, rain: 0, inside: 0 });
      return window.told((await context.startRendering()).getChannelData(0), RATE, at);
    };
    /** Two runs up to the redline and back with the pedal stamped and let go: the engine alone. Clicks are short bursts above 10 kHz, where an engine has nothing. */
    window.renderRun = async (type) => {
      const seconds = 4; const context = new OfflineAudioContext(1, seconds * RATE, RATE); const g = new graph.Graph(context, { room: false }); g.master.gain.value = 1; g.glide.game.set(1); const spec = VEHICLES[type]; const idle = 850; const mute = { play() {}, loop: (name) => ({ name, set() {}, stop() {} }) };
      const vehicle = { alive: true, spec, tuning: { idle, shift: 0.2 }, mass: spec.mass, driver: 'x', state: { speed: 0, rpm: idle, gear: 1, throttle: 0, brake: 0, health: 1 }, input: {}, wheels: [{ on: true, slide: 0, omega: 0, travel: 0, surface: 10 }] };
      const own = new cars.OwnCar({ graph: g, bank: store, voices: mute, tier: index.TIERS.high, groupOf: () => 'roll', random: () => 0.5 }, vehicle, false); for (let i = 0; i < 3; i++) own.update(1 / 60, 0, { wetness: 0, rain: 0, inside: 0 });
      for (let t = 0; t < seconds; t += 1 / 60) { const p = (t % 2) / 2; const up = p < 0.6; Object.assign(vehicle.state, { rpm: idle + (spec.redline * 0.97 - idle) * (up ? p / 0.6 : 1 - (p - 0.6) / 0.4), throttle: up ? 1 : 0, speed: 20 * p }); own.update(1 / 60, t, { wetness: 0, rain: 0, inside: 0 }); }
      const b = (await context.startRendering()).getChannelData(0).slice(); for (let i = 0; i < 3; i++) dsp.finish(dsp.filter(b, RATE, 'highpass', 11000)); const w = 48; const e = []; for (let i = RATE * 0.1 | 0; i + w < b.length; i += w) e.push(dsp.rmsOf(b.subarray(i, i + w)));
      const worst = Math.max(...e); return { worst, median: e.sort((x, y) => x - y)[e.length >> 1] };
    };
    window.renderSound = async (name) => {
      const s = bank.SOUNDS[name]; store.want(name); const seconds = s.loop ? 3 : store.any(name).duration * 1.1 + 0.3; const context = new OfflineAudioContext(1, seconds * RATE, RATE); const g = new graph.Graph(context, { room: true }); g.master.gain.value = 1; const listener = new voices.Listener();
      const v = new voices.Voices({ graph: g, bank: store, listener, limit: 6, random: () => 0.4 });
      if (s.loop) { v.loop(name, { x: 1, y: 0, z: 0 }); v.update(); v.voices[0].strip.amp.gain.setTargetAtTime(0, seconds - 0.4, 0.03); } else v.play(name, { x: 1, y: 0, z: 0, wet: 0.2 });
      return window.told((await context.startRendering()).getChannelData(0), RATE);
    };
    window.told = (b, rate, rpm) => {
      let loud = 0; for (let i = 0; i + 4800 <= b.length; i += 2400) loud = Math.max(loud, dsp.rmsOf(b.subarray(i, i + 4800)));      // the loudest tenth of a second
      const d = dsp.describe(b, rate); let step = 0; for (let i = 1; i < b.length; i++) step = Math.max(step, Math.abs(b[i] - b[i - 1]));
      const pcm = new Int16Array(b.length); for (let i = 0; i < b.length; i++) pcm[i] = Math.max(-1, Math.min(1, b[i])) * 32767; let text = ''; const bytes = new Uint8Array(pcm.buffer); for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return { rpm, bad: d.bad, peak: d.peak, rms: loud, band: d.band, bands: d.bands, top: d.top, centre: d.centre, phone: d.phone, first: Math.abs(b[0]), last: dsp.peakOf(b.slice(-240)), step, pcm: btoa(text) };
    };
  });
  const table = []; const keep = async (name, r) => {
    const pcm = Buffer.from(r.pcm, 'base64'); delete r.pcm; const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(48000, 24); h.writeUInt32LE(96000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
    await writeFile(join(OUT, name.replace(/ /g, '-') + '.wav'), Buffer.concat([h, pcm])); table.push({ name, ...r });
    console.log(name.padEnd(20), `peak ${r.peak.toFixed(2)} rms ${r.rms.toFixed(3)} band ${r.band.join('–')} strongest ${r.top.toFixed(0)} centre ${r.centre.toFixed(0)} phone ${(r.phone * 100).toFixed(0)} %`);
    assert.equal(r.bad, 0, name); assert.ok(r.peak < 0.98, `${name} clips: ${r.peak}`); assert.ok(r.peak > 0.01 && r.rms > 0.0005, `${name} is silent`); assert.ok(r.first < 0.02, `${name} starts with a click`);
  };
  const seen = {};
  for (const type of CLASSES) for (const [label, rpm, throttle, speed] of [['idle', 'idle', 0, 0], ['4000', 4000, 1, 14], ['redline', 'redline', 1, 22]]) {
    const r = await game.eval(([t, n, h, v]) => window.renderCar(t, n, h, v), [type, rpm, throttle, speed]); (seen[type] ||= {})[label] = r; await keep(`${type} ${label}`, r);
  }
  for (const [type, r] of Object.entries(seen)) { assert.ok(r.redline.rms > 1.5 * r.idle.rms, `${type}: louder at the redline than at idle (${r.redline.rms} : ${r.idle.rms})`); }
  for (const type of ['hatch_a', 'super_a']) { const r = await game.eval((t) => window.renderRun(t), type); console.log(type, 'up and down: above 11 kHz', r); assert.ok(r.worst < 0.004, `${type}: a click while the speed changes: ${r.worst}`); }
  // Told apart: the spectra of any two classes differ by more than a tenth of their power, at one speed at least.
  const types = Object.keys(seen); const apart = (a, b) => Math.max(...['idle', '4000', 'redline'].map((k) => a[k].bands.reduce((s, v, i) => s + Math.abs(v - b[k].bands[i]), 0) / 2));
  let least = [1, '']; for (let i = 0; i < types.length; i++) for (let j = i + 1; j < types.length; j++) { const d = apart(seen[types[i]], seen[types[j]]); if (d < least[0]) least = [d, types[i] + ' ' + types[j]]; } console.log('closest pair of engines:', least); assert.ok(least[0] > 0.1, String(least));
  assert.ok(seen.super_a.redline.centre > 1.5 * seen.van_a.redline.centre && seen.bus_a['4000'].centre < seen.scooter_a['4000'].centre);
  for (const [name, [lo, hi]] of Object.entries(OTHERS)) { const r = await game.eval((n) => window.renderSound(n), name); await keep(name, r); assert.ok(r.centre >= lo && r.centre <= hi, `${name}: centre ${r.centre}`); assert.ok(r.last < 0.05, `${name}: does not end softly (${r.last})`); }
  await writeFile(join(OUT, 'renders.json'), JSON.stringify(table, null, 1));
});
console.log('audio.render: ok');
