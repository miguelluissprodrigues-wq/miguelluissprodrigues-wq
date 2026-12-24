/**
 * Two pieces of each station, 40 s of each round the first refrain, through the station's desk in an `OfflineAudioContext` at the tier `high`, and one of each on `low`:
 * finite, heard, not clipped, the tempo found again in the sound, the six equally loud, the balance of an idiom where it belongs. Writes the figures to
 * `tests/out/radio/renders.json` and a wave file of one piece a station, for people with ears.
 * And the idents: as loud as the music. And every loudness again through a rough model of a phone's own speaker, which has nothing below 250 Hz.
 *   node tests/e2e/radio.render.mjs [--stems]   with `--stems`: the level of each part by itself, for tuning the desks
 *   node tests/e2e/radio.render.mjs --all       24 s of all 72 pieces, only the loudness on both speakers: for setting `trim`
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';
import { CATALOGUE, STATION_IDS } from '../../src/audio/radio/compose.js';

const PHONE = 250; const OUT = join(ROOT, 'tests/out/radio'); const RATE = 44100; const SECONDS = 40; const STEMS = process.argv.includes('--stems'); const EVERY = process.argv.includes('--all'); const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const wav = (channels) => {
  const n = channels[0].length; const c = channels.length; const b = Buffer.alloc(44 + n * c * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * c * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(c, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * c * 2, 28); b.writeUInt16LE(c * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * c * 2, 40);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, channels[k][i])) * 32767), 44 + (i * c + k) * 2); return b;
};
/** Share of the power below 120 Hz and above 3 kHz, %: what the idiom asks for. */
const BALANCE = { marginal98: { low: [8, 60], high: [1, 25] }, fadoeletrico: { low: [5, 60], high: [0.5, 15] }, baialounge: { low: [3, 50], high: [0.5, 15] }, linhanoite: { low: [25, 85], high: [1, 25] }, ondaatlantica: { low: [10, 65], high: [1, 20] }, classicadacosta: { low: [0, 20], high: [0, 6] } };

// ---- ears ----

/** Power spectra of windows of `size` samples every `hop`: `each(magnitudes², index)`. */
function windows(x, size, hop, each) {
  const w = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size)); const re = new Float64Array(size); const im = new Float64Array(size); const power = new Float64Array(size / 2); const bits = Math.log2(size); const rev = Uint32Array.from({ length: size }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); return r; });
  const cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos(2 * Math.PI * i / size)); const sin = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / size));
  for (let at = 0, k = 0; at + size <= x.length; at += hop, k++) {
    for (let i = 0; i < size; i++) { re[rev[i]] = x[at + i] * w[i]; im[rev[i]] = 0; }
    for (let len = 2; len <= size; len *= 2) { const step = size / len; for (let i = 0; i < size; i += len) for (let j = 0; j < len / 2; j++) { const a = i + j; const b = a + len / 2; const c = cos[j * step]; const s = sin[j * step]; const tr = re[b] * c - im[b] * s; const ti = re[b] * s + im[b] * c; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; } }
    for (let i = 0; i < size / 2; i++) power[i] = re[i] ** 2 + im[i] ** 2; each(power, k);
  }
}
const EDGES = [0, 60, 120, 250, 500, 1000, 3000, 6000, 1e9];
/** Share of the power by band: below 60, 120, 250, 500, 1000, 3000, 6000 Hz, above. */
function bandsOf(x, sr) { const out = Array(EDGES.length - 1).fill(0); windows(x, 4096, 4096, (p) => { for (let i = 1; i < p.length; i++) { const f = i * sr / 4096; let b = 0; while (f >= EDGES[b + 1]) b++; out[b] += p[i]; } }); const all = out.reduce((a, b) => a + b, 0); return out.map((v) => v / all); }

/** Loudness after ITU-R BS.1770: K-weighted, gated, in LUFS. `above`: what is left over a steep high-pass at so many Hz. */
function loudness(channels, sr, above = 0) {
  const biquad = (x, [b0, b1, b2, a1, a2]) => { const y = new Float32Array(x.length); let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0; for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y; };
  const shelf = (() => { const g = 10 ** (3.99984385397 / 20); const q = 0.7071752369554193; const k = Math.tan(Math.PI * 1681.9744509555319 / sr); const vb = g ** 0.499666774155; const a0 = 1 + k / q + k * k; return [(g + vb * k / q + k * k) / a0, 2 * (k * k - g) / a0, (g - vb * k / q + k * k) / a0, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]; })();
  const pass = (() => { const q = 0.5003270373253953; const k = Math.tan(Math.PI * 38.13547087613982 / sr); const a0 = 1 + k / q + k * k; return [1, -2, 1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]; })();
  const cut = (x) => { if (!above) return x; const k = Math.tan(Math.PI * above / sr); for (const q of [0.50979558, 0.60134489, 0.89997622, 2.5629154]) { const a0 = 1 + k / q + k * k; x = biquad(x, [1 / a0, -2 / a0, 1 / a0, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]); } return x; };
  const y = channels.map((c) => biquad(biquad(cut(c), shelf), pass)); const w = Math.round(0.4 * sr); const blocks = []; for (let i = 0; i + w <= y[0].length; i += w >> 2) { let s = 0; for (const c of y) for (let k = i; k < i + w; k++) s += c[k] * c[k]; blocks.push(s / w); }
  const mean = (l) => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length); const db = (v) => -0.691 + 10 * Math.log10(v + 1e-12); const loud = blocks.filter((b) => db(b) > -70); const gate = db(mean(loud)) - 10; return db(mean(loud.filter((b) => db(b) > gate)));
}

/** Tempo from the onsets alone, beats a minute between 50 and 190: where the rises of the spectrum repeat, looked for at one to eight periods,
 * weighed as listeners do, who prefer a beat near 110. */
function tempoOf(x, sr) {
  const hop = 256; const rate = sr / hop; const flux = []; let before = null;
  windows(x, 1024, hop, (p) => { const now = new Float64Array(40); for (let i = 1; i < p.length; i++) now[Math.min(39, Math.floor(6.2 * Math.log2(1 + i / 3)))] += p[i]; for (let i = 0; i < 40; i++) now[i] = Math.log(1e-3 + now[i]); let f = 0; if (before) for (let i = 0; i < 40; i++) f += Math.max(0, now[i] - before[i]); flux.push(f); before = now; });
  const mean = flux.map((_, i) => { const a = flux.slice(Math.max(0, i - 40), i + 41); return a.reduce((s, v) => s + v, 0) / a.length; }); const o = flux.map((v, i) => Math.max(0, v - mean[i])); const most = Math.ceil(8 * 60 / 50 * rate) + 2; const ac = new Float64Array(most); for (let l = 0; l < most; l++) { let s = 0; for (let i = 0; i + l < o.length; i++) s += o[i] * o[i + l]; ac[l] = s / (o.length - l); }
  const at = (l) => { const i = Math.floor(l); return ac[i] + (ac[i + 1] - ac[i]) * (l - i); }; let best = 0; let most2 = -1; for (let bpm = 50; bpm <= 190; bpm += 0.05) { let s = 0; for (let k = 1; k <= 8; k++) s += at(k * 60 / bpm * rate); s *= Math.exp(-0.5 * (Math.log2(bpm / 110) / 0.9) ** 2); if (s > most2) { most2 = s; best = bpm; } } return best;
}

await run({ task: 'radio.render', sys: '' }, async ({ game }) => {
  await mkdir(OUT, { recursive: true });
  await game.eval(async (RATE) => {
    const [{ compose }, { ident }, { Deck, needs }, { INSTRUMENTS, hertz, hall }, { Nodes }, { toBuffer }, { finish }, { TIERS }] = await Promise.all(['radio/compose.js', 'radio/desks.js', 'radio/deck.js', 'radio/instruments.js', 'synth/nodes.js', 'bank/index.js', 'synth/dsp.js', 'radio/index.js'].map((p) => import('/src/audio/' + p)));
    const have = new Map(); const impulse = toBuffer(finish(hall(RATE)), RATE);
    window.radioRender = async ({ station, number, seconds, tier, part = null }) => {
      const call = number < 0; const piece = call ? ident(station) : compose(station, number); for (const k of needs(piece)) if (!have.has(k)) { const [id, p] = k.split(':'); const i = INSTRUMENTS[id]; const r = finish(i.make(i.sr, hertz(Number(p)), Number(p) * 7 + id.length)); have.set(k, { buffer: toBuffer(r.channels, i.sr), start: r.start, end: r.end }); }
      const context = new OfflineAudioContext(2, seconds * RATE, RATE); const nodes = new Nodes(context); const deck = new Deck({ nodes, dest: context.destination, station, sample: (id, p) => have.get(`${id}:${p}`), tier: TIERS[tier], hall: TIERS[tier].hall ? impulse : null }); deck.fader.gain.value = 1;
      const refrain = call ? null : piece.sections.find((s) => s.kind === 'B'); const from = call ? 0 : part === 'refrain' ? refrain.bar0 * piece.bar : part === 'end' ? Math.max(0, Math.floor((piece.length - seconds) / piece.bar)) * piece.bar : Math.max(0, refrain.bar0 - Math.round(16 / piece.bar)) * piece.bar;
      const shown = part && part !== 'end' && part !== 'refrain' ? { ...piece, events: piece.events.filter((e) => e.part === part || (part === 'pump' && e.part === 'kick')) } : piece; deck.play(shown, -from, from); deck.schedule(0, seconds); const b = await context.startRendering();
      const pack = (a) => { const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
      const parts = [...new Set(piece.events.filter((e) => e.at >= from && e.at < from + seconds).map((e) => e.part))];
      return { station, number, tier, bpm: piece.bpm, beats: piece.beats, artist: piece.artist, title: piece.title, from, length: piece.length, parts, highest: deck.seats.highest, stolen: deck.seats.stolen, refused: deck.seats.refused, played: deck.played, missing: deck.missing, pcm: [pack(b.getChannelData(0).slice()), pack(b.getChannelData(1).slice())] };
    };
  }, RATE);
  const table = []; const unpack = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const render = async (o) => {
    const r = await game.eval((q) => window.radioRender(q), { seconds: SECONDS, ...o }); const c = r.pcm.map(unpack); delete r.pcm; let bad = 0; let peak = 0; let sum = 0; for (const a of c) for (const v of a) { if (!Number.isFinite(v)) bad++; peak = Math.max(peak, Math.abs(v)); sum += v * v; }
    return { ...r, bad, peak, rms: Math.sqrt(sum / (2 * c[0].length)), lufs: loudness(c, RATE), phone: loudness(c, RATE, PHONE), channels: c };
  };
  const spread = (l) => Math.max(...l) - Math.min(...l); const middle = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  if (EVERY) {
    const rows = []; for (const station of STATION_IDS) { if (only && only !== station) continue; const l = []; for (let number = 0; number < CATALOGUE; number++) { const { lufs, phone } = await render({ station, number, tier: 'high', part: 'refrain', seconds: 24 }); l.push([lufs, phone]); } const row = [0, 1].map((k) => l.map((v) => v[k])); rows.push(row.map(middle)); console.log(station.padEnd(16), row.map((v, k) => `${k ? 'phone' : 'full'} ${middle(v).toFixed(1)} (${Math.min(...v).toFixed(1)} … ${Math.max(...v).toFixed(1)})`).join('   ')); }
    console.log('apart: full', spread(rows.map((r) => r[0])).toFixed(1), 'phone', spread(rows.map((r) => r[1])).toFixed(1)); return;
  }
  const calls = [];
  for (const station of STATION_IDS) {
    if (only && only !== station) continue;
    for (const [number, tier] of STEMS ? [[0, 'high']] : [[0, 'high'], [1, 'high'], [0, 'low']]) {
      const r = await render({ station, number, tier }); const { channels } = r; delete r.channels; const mono = channels[0].map((v, i) => (v + channels[1][i]) / 2); r.bands = bandsOf(mono, RATE); r.tempo = tempoOf(mono, RATE); const ratio = r.tempo / r.bpm; r.ratio = [1 / 3, 0.5, 1, 2, 3].map((k) => [Math.abs(ratio / k - 1), k]).sort((a, b) => a[0] - b[0])[0];
      if (tier === 'high' && number === 0 && !STEMS) { await writeFile(join(OUT, station + '.wav'), wav(channels)); }
      table.push(r); console.log(`${station.padEnd(16)} ${number} ${tier.padEnd(4)} ${r.bpm} bpm, found ${r.tempo.toFixed(1)} (×${r.ratio[1].toFixed(2)}, off ${(r.ratio[0] * 100).toFixed(2)} %) LUFS ${r.lufs.toFixed(1)} phone ${r.phone.toFixed(1)} rms ${r.rms.toFixed(3)} peak ${r.peak.toFixed(2)} | ${r.bands.map((b) => (b * 100).toFixed(0).padStart(3)).join('')} | voices ${r.highest} stolen ${r.stolen} refused ${r.refused} of ${r.played}`);
      if (STEMS) { for (const part of r.parts) { const s = await render({ station, number, tier, part }); console.log(`   ${part.padEnd(10)} LUFS ${s.lufs.toFixed(1)} rms ${(20 * Math.log10(s.rms / r.rms)).toFixed(1)} dB peak ${s.peak.toFixed(2)}`); } continue; }
      assert.equal(r.bad, 0); assert.equal(r.missing, 0); assert.ok(r.peak < 0.9, `${station} ${number}: peak ${r.peak}`); assert.ok(r.rms > 0.03, `${station}: silent`); assert.ok(r.ratio[0] < 0.02, `${station} ${number}: ${r.bpm} bpm, found ${r.tempo}`); assert.ok(r.highest <= (tier === 'low' ? 16 : 28)); assert.ok(r.refused + r.stolen < r.played * 0.12, `${station} ${tier}: ${r.stolen} stolen, ${r.refused} refused of ${r.played}`);
      const low = 100 * (r.bands[0] + r.bands[1]); const high = 100 * (r.bands[6] + r.bands[7]); const want = BALANCE[station]; assert.ok(low >= want.low[0] && low <= want.low[1] && high >= want.high[0] && high <= want.high[1], `${station} ${number}: ${low.toFixed(1)} % below 120 Hz, ${high.toFixed(1)} % above 3 kHz`);
    }
    if (STEMS) continue;
    // The ident by itself, on the desk of the station.
    const c = await render({ station, number: -1, tier: 'high', seconds: 5 }); calls.push({ station, lufs: c.lufs, phone: c.phone, peak: c.peak }); console.log(`${station.padEnd(16)} ident LUFS ${c.lufs.toFixed(1)} phone ${c.phone.toFixed(1)} peak ${c.peak.toFixed(2)}`);
    assert.equal(c.bad, 0); assert.equal(c.missing, 0); assert.ok(c.peak < 0.9); assert.ok(c.lufs > -20 && c.lufs < -15, `${station}: the ident at ${c.lufs.toFixed(1)} LUFS`);
  }
  await writeFile(join(OUT, 'renders.json'), JSON.stringify({ pieces: table, idents: calls }, null, 1)); if (STEMS) return;
  const means = (key) => STATION_IDS.filter((s) => !only || s === only).map((s) => middle(table.filter((r) => r.station === s && r.tier === 'high').map((r) => r[key]))); const mean = means('lufs'); const phone = means('phone'); console.log('on a phone', phone.map((m) => m.toFixed(1)).join(' ')); assert.ok(spread(phone) < 2.5, 'the stations are not equally loud on a phone: ' + phone); console.log('loudness', mean.map((m) => m.toFixed(1)).join(' ')); assert.ok(Math.max(...mean) - Math.min(...mean) < 2, 'the stations are not equally loud: ' + mean);
});
console.log('radio.render: ok');
