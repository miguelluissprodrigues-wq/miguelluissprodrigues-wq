/** The sounds themselves, made in Node: sane samples, seams of the loops, engines at their firing rate, the table of the ambience. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bank, FIRST, SOUNDS, render } from '../../src/audio/bank/index.js';
import { ENGINES, ENGINE_OF, firingRate, layerSpeeds, layerWeights, renderEngine } from '../../src/audio/bank/engines.js';
import { HORN_OF } from '../../src/audio/bank/road.js';
import { BEDS, DARK, PEOPLE, TRAFFIC, ambienceMix, curve } from '../../src/audio/ambience.js';
import { strokes } from '../../src/audio/town.js';
import { GROUND } from '../../src/audio/cars.js';
import { describe as look, filter, finish, noise, spectrum } from '../../src/audio/synth/dsp.js';
import { impulseResponse } from '../../src/audio/synth/space.js';
import { VEHICLES } from '../../src/content/vehicles.js';
import { STRINGS } from '../../src/audio/strings.js';
import { readFileSync } from 'node:fs';

const classes = JSON.parse(readFileSync(new URL('../../tools/pipeline/overrides/classes.json', import.meta.url)));

test('every sound: finite, audible, not clipped, silent at both ends or a loop without a seam', () => {
  for (const [name, s] of Object.entries(SOUNDS)) {
    const channels = finish(render(name)); assert.ok(channels.length === 1 || channels.length === 2, name);
    for (const c of channels) {
      const d = look(c, s.sr); assert.equal(d.bad, 0, name); assert.ok(d.peak <= 0.96, `${name} peak ${d.peak}`); assert.ok(d.rms > 0.02, `${name} rms ${d.rms}`);
      if (s.loop) {
        let step = 0; for (let i = 1; i < c.length; i++) step = Math.max(step, Math.abs(c[i] - c[i - 1])); assert.ok(Math.abs(c[0] - c[c.length - 1]) <= step * 1.05, `${name}: seam`);
      } else assert.ok(Math.abs(c[0]) < 0.12 && Math.abs(c[c.length - 1]) < 0.02, `${name}: ends ${c[0]} ${c[c.length - 1]}`);
    }
  }
});

test('sounds are made in small slices, and only once', async () => {
  const jobs = []; const bank = new Bank((fn) => { jobs.push(fn); return Promise.resolve(); }, { wrap: (channels) => ({ channels }) });
  assert.equal(bank.get('tick'), null); bank.want('tick'); assert.equal(jobs.length, 1);
  finish(jobs[0]()); assert.ok(bank.get('tick').channels); assert.ok(bank.bytes > 0);
  await Promise.resolve(); await Promise.resolve();
  assert.equal(bank.any('gull', 3), null); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(bank.pending, 0); bank.get('gull', 3); assert.equal(jobs.length, 3, 'a job that was dropped is asked for again');
  let steps = 0; for (const x of render('surf')) { void x; steps++; } assert.ok(steps > 100);
  for (const n of FIRST) assert.ok(SOUNDS[n], n);
});

test('every class of vehicle has an engine and a horn, every surface a ground', () => {
  for (const v of Object.values(VEHICLES)) { assert.ok(ENGINES[ENGINE_OF[v.class]], v.class); assert.ok(SOUNDS[HORN_OF[v.class]], v.class); }
  for (const s of classes.surface) assert.ok(GROUND[s.name], s.name);
});

/** Power within ± 2 % of a frequency, as a share of the whole. */
function share(buf, sr, f) { const { power, hz } = spectrum(buf, sr, 16384); let sum = 0; let near = 0; power.forEach((p, i) => { sum += p; if (Math.abs(i * hz - f) < Math.max(0.02 * f, 1.6 * hz)) near += p; }); return near / sum; }

test('engine loops: the partials of the firing rate, at idle, 4000 and the redline', () => {
  const idle = { bus: 600, tuktuk: 1100, scooter: 1700, moto: 1300 };
  for (const [cls, id] of Object.entries(ENGINE_OF)) {
    const e = ENGINES[id]; const { redline } = Object.values(VEHICLES).find((v) => v.class === cls);
    for (const rpm of [idle[cls] || 850, Math.min(4000, redline * 0.8), redline]) {
      const r = finish(renderEngine(e, rpm, { redline })); assert.ok(Math.abs(r.rpm - rpm) < rpm * 0.03, `${id} ${rpm} → ${r.rpm}`);
      const on = r.channels[0]; const f = firingRate(e, r.rpm);
      // The first harmonics of the firing rate and of the cycle hold the power: nothing lies between the lines of the cycle.
      const cycle = r.rpm / 120; const { power, hz } = spectrum(on, r.sampleRate, 16384); let total = 0; let lines = 0;
      power.forEach((p, i) => { const h = i * hz; if (h < 30 || h > 1500) return; total += p; const off = Math.abs(h / cycle - Math.round(h / cycle)) * cycle; if (off <= 2 * hz) lines += p; });
      assert.ok(lines / total > 0.55, `${id} ${Math.round(rpm)}: ${(lines / total).toFixed(2)} on the lines of the cycle`);
      if (e.cyl >= 3 && rpm > 3000) { let s = 0; for (let k = 1; k <= 12; k++) s += share(on, r.sampleRate, k * f); assert.ok(s > 0.35, `${id} ${Math.round(rpm)}: ${s.toFixed(2)} on the harmonics of ${f.toFixed(0)} Hz`); }
      for (const c of r.channels) { const d = look(c, r.sampleRate); assert.equal(d.bad, 0); assert.ok(d.peak < 0.93 && d.rms > 0.1); assert.ok(d.phone > 0.1, `${id} ${rpm}: a telephone gives back ${d.phone}`); }
      assert.ok(look(on, r.sampleRate).centre > look(r.channels[1], r.sampleRate).centre, `${id}: brighter under load`);
    }
  }
});

test('blend of the engine loops', () => {
  const s = layerSpeeds(850, 7000, 5); assert.equal(s.length, 5); assert.ok(Math.abs(s[4] - 6300) < 1);
  for (const rpm of [400, 850, 1500, 3000, 6300, 7000]) { const w = layerWeights(s, rpm); assert.ok(Math.abs(w.reduce((a, b) => a + b) - 1) < 1e-9); assert.ok(w.filter((x) => x > 0).length <= 2); }
  assert.equal(layerWeights(s, 850)[0], 1); assert.deepEqual(layerWeights([2000], 5000), [1]);
});

const BAY = { sea: 14, exposure: 0.12, green: 0.05, forest: 0, town: 0.9, road: 0.3, height: 6 }; const GUINCHO = { sea: 28, exposure: 1, green: 0.3, forest: 0, town: 0, road: 0.2, height: 5 }; const HILLS = { sea: 1e4, exposure: 0, green: 0.8, forest: 0.6, town: 0, road: 0.05, height: 140 };
const at = (hour, o = {}) => ({ hour, wind: 4, rain: 0, cloud: 0.1, fog: 0, ...o });
test('the ambience follows place, hour and weather', () => {
  const all = [BAY, GUINCHO, HILLS].flatMap((p) => [3, 9, 15, 21, 23.5].flatMap((h) => [at(h), at(h, { rain: 0.8, cloud: 1, wind: 9 })].map((s) => ambienceMix(p, s)))); for (const m of all) for (const b of BEDS) assert.ok(m[b] >= 0 && m[b] <= 1.001, b + m[b]);
  assert.ok(ambienceMix(GUINCHO, at(15)).surf > 2.5 * ambienceMix(BAY, at(15)).surf); assert.ok(ambienceMix(GUINCHO, at(15, { wind: 11 })).surf > ambienceMix(GUINCHO, at(15, { wind: 2 })).surf);
  assert.ok(ambienceMix(BAY, at(15)).lap > ambienceMix(GUINCHO, at(15)).lap); assert.ok(ambienceMix(BAY, at(20.5)).murmur > 3 * ambienceMix(BAY, at(3)).murmur); assert.equal(ambienceMix(HILLS, at(20)).murmur, 0);
  assert.ok(ambienceMix(HILLS, at(15)).cicadas > 0.5); assert.equal(ambienceMix(HILLS, at(23)).cicadas, 0); assert.equal(ambienceMix(BAY, at(15)).cicadas, 0); assert.ok(ambienceMix(HILLS, at(15, { rain: 0.8 })).cicadas === 0);
  assert.ok(ambienceMix(HILLS, at(23)).crickets > 0.4); assert.equal(ambienceMix(HILLS, at(12)).crickets, 0); assert.ok(ambienceMix(HILLS, at(12, { wind: 9 })).pines > 0.4); assert.equal(ambienceMix(BAY, at(12)).pines, 0);
  assert.equal(ambienceMix(BAY, at(12)).rain, 0); assert.ok(ambienceMix(BAY, at(12, { rain: 0.8 })).rain > 0.6);
});
test('curves of the day', () => { assert.ok(curve(TRAFFIC, 8.5) > 0.99 && curve(TRAFFIC, 3) < 0.1 && curve(PEOPLE, 20.5) > 0.99 && curve(DARK, 23) > 0.95 && curve(DARK, 12) === 0); assert.ok(Math.abs(curve(TRAFFIC, 23.999) - curve(TRAFFIC, 0)) < 0.01); });
test('bells', () => { assert.equal(strokes(12), 12); assert.equal(strokes(13), 1); assert.equal(strokes(22), 10); assert.equal(strokes(3), 0); assert.equal(strokes(23), 0); });

test('filters and rooms', () => {
  const n = finish(noise(new Float32Array(32768), 4)); const low = look(finish(filter(Float32Array.from(n), 32000, 'lowpass', 300)), 32000); const high = look(finish(filter(Float32Array.from(n), 32000, 'highpass', 4000)), 32000); assert.ok(low.centre < 400 && high.centre > 5000);
  const ir = impulseResponse({ seconds: 0.8, sampleRate: 24000 }); assert.equal(ir.length, 2); let e = 0; for (const v of ir[0]) e += v * v; assert.ok(Math.abs(e - 1) < 1e-3); const m = ir[0].length; const part = (a, b) => ir[0].slice(a, b).reduce((s, v) => s + v * v, 0); assert.ok(part(0, m / 2) > 50 * part(m / 2, m)); assert.throws(() => finish(filter(n, 100, 'nothing', 1)), RangeError);
});
test('strings in both languages', () => { assert.deepEqual(Object.keys(STRINGS.en), Object.keys(STRINGS.pt)); });
