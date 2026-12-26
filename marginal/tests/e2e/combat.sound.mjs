/**
 * Every firearm's shot as the player hears it, through the real voices and the real desk (`OfflineAudioContext`): between houses, in the open, and from 250 m. Its three layers are there
 * each by itself, nothing clips, the far one comes late and dull; then a reload of each. Waves for people with ears and `shots.json`: tests/out/combat/sound/.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

const OUT = join(ROOT, 'tests/out/combat/sound'); const GUNS = ['pistol', 'revolver', 'smg', 'shotgun', 'rifle'];
const wave = (text) => { const pcm = Buffer.from(text, 'base64'); const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(48000, 24); h.writeUInt32LE(96000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40); return Buffer.concat([h, pcm]); };

await run({ task: 'combat.sound', sys: '' }, async ({ game }) => {
  await mkdir(OUT, { recursive: true });
  await game.eval(async () => {
    const [voices, graph, bank, dsp] = await Promise.all(['voices.js', 'graph.js', 'bank/index.js', 'synth/dsp.js'].map((p) => import('/src/audio/' + p))); const [{ Report }, { lend, GUNS }, { Action }, { WEAPONS }] = await Promise.all(['/src/gameplay/combat/report.js', '/src/gameplay/combat/sounds.js', '/src/gameplay/combat/action.js', '/src/content/weapons.js'].map((p) => import(p)));
    lend(); const store = new bank.Bank((fn) => { dsp.finish(fn()); return Promise.resolve(); }); for (const n of [...Object.keys(GUNS), 'empty']) for (let i = 0; i < (bank.SOUNDS[n].variants ?? 1); i++) store.want(n, i); const RATE = 48000;
    const desk = (seconds) => { const context = new OfflineAudioContext(1, seconds * RATE, RATE); const g = new graph.Graph(context, { room: true }); g.master.gain.value = 1; g.glide.game.set(1); const listener = new voices.Listener(); listener.y = 1.6; return { context, listener, v: new voices.Voices({ graph: g, bank: store, listener, limit: 11, random: () => 0.4 }) }; };
    const told = (b) => { const d = dsp.describe(b, RATE); let on = 0; const floor = d.peak * 0.05; while (on < b.length && Math.abs(b[on]) < floor) on++; let loud = 0; for (let i = 0; i + 2400 <= b.length; i += 1200) loud = Math.max(loud, dsp.rmsOf(b.subarray(i, i + 2400))); const pcm = new Int16Array(b.length); for (let i = 0; i < b.length; i++) pcm[i] = Math.max(-1, Math.min(1, b[i])) * 32767; let text = ''; const bytes = new Uint8Array(pcm.buffer); for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); return { bad: d.bad, peak: d.peak, loud, centre: d.centre, phone: d.phone, begins: on / RATE, pcm: btoa(text) }; };
    /** @param {'street'|'open'} place @param {number} metres he stands off @param {string|null} only one of the layers: 'blast' 'works' 'gun.' answer @param {number} times rounds, at the pace of the weapon */
    window.shot = async (id, place, metres, only = null, times = 1) => {
      const { context, listener, v } = desk(2.6 + 0.2 * times); const walls = [7, 9, 24, 60]; let k = 0; const names = [];
      const r = new Report({ physics: { GROUPS: { STATIC: 1 }, raycast: () => (place === 'street' && walls[k++ % 4] < 42 ? { distance: walls[(k - 1) % 4] } : null) }, has: (n) => n in bank.SOUNDS, sound: (name, p, o) => { const layer = name.includes('blast') ? 'blast' : name.includes('works') ? 'works' : 'answer'; names.push(layer); return only && layer !== only ? {} : v.play(name, { x: p.x, y: p.y, z: p.z, ...o, delay: (o.delay ?? 0) + r.clock }); } });
      for (let i = 0; i < times; i++) { r.shot(id, WEAPONS[id].sound, { x: 0.3, y: 1.45, z: -metres }, listener); r.tick(WEAPONS[id].held ?? WEAPONS[id].every); } return { names, ...told((await context.startRendering()).getChannelData(0)) };
    };
    window.load = async (id) => { const def = WEAPONS[id]; const { context, listener, v } = desk(def.reload + 0.8); let at = 0; const r = new Report({ physics: null, has: (n) => n in bank.SOUNDS, sound: (name, p, o) => v.play(name, { x: p.x, y: p.y, z: p.z, ...o, delay: at }) }); const a = new Action(id); let n = 0; for (; at < def.reload; at += 1 / 60) { a.frame(1 / 60, 0, at / def.reload); if (a.told) { n++; r.hands(a.told, { x: 0.2, y: 1.2, z: -1 }, true); } } return { n, ...told((await context.startRendering()).getChannelData(0)) }; };
  });
  const table = {}; const keep = async (name, r) => { const { pcm, ...rest } = r; await writeFile(join(OUT, name + '.wav'), wave(pcm)); table[name] = rest; console.log('  ' + name.padEnd(22), `peak ${r.peak.toFixed(2)} loud ${r.loud.toFixed(3)} centre ${Math.round(r.centre)} Hz begins ${r.begins.toFixed(3)} s`); assert.equal(r.bad, 0, name); assert.ok(r.peak > 0.02 && r.peak <= 1, `${name}: peak ${r.peak}`); return rest; };
  for (const id of GUNS) {
    const street = await keep(id + '-street', await game.eval((w) => window.shot(w, 'street', 1), id)); const open = await keep(id + '-open', await game.eval((w) => window.shot(w, 'open', 1), id)); assert.deepEqual([...new Set(street.names)].sort(), ['answer', 'blast', 'works']); assert.equal(new Set(open.names).size, 3);
    const solo = {}; for (const layer of ['blast', 'works', 'answer']) solo[layer] = await keep(`${id}-street-${layer}`, await game.eval(([w, l]) => window.shot(w, 'street', 1, l), [id, layer])); const away = await game.eval((w) => window.shot(w, 'open', 1, 'answer'), id);
    assert.ok(solo.blast.loud > 2 * solo.works.loud && solo.works.loud > 0.004, `${id}: the mechanism is heard under the blast ${JSON.stringify(solo)}`); assert.ok(solo.answer.loud > 0.02 * solo.blast.loud && solo.answer.loud < 0.9 * solo.blast.loud, id + ': the street answers'); assert.ok(solo.answer.begins > solo.blast.begins + 0.02 && away.begins > solo.answer.begins + 0.1, `${id}: at once between houses, later in the open ${solo.answer.begins} ${away.begins}`); assert.ok(away.centre < solo.answer.centre, id + ': and lower');
    const far = await keep(id + '-250m', await game.eval((w) => window.shot(w, 'open', 250), id)); assert.ok(far.begins > 0.7 && far.begins < 0.8, `${id}: 250 m are 0.73 s, ${far.begins}`); assert.ok(far.centre < 0.97 * solo.blast.centre && far.centre < 1750 && far.loud < 0.3 * solo.blast.loud, `${id}: dull and faint ${far.centre} ${solo.blast.centre}`);
    const loading = await game.eval((w) => window.load(w), id); await keep(id + '-reload', loading); assert.ok(loading.n >= (id === 'shotgun' ? 1 : 3), id);
  }
  for (const id of ['smg', 'rifle']) await keep(id + '-burst', await game.eval((w) => window.shot(w, 'street', 1, null, 10), id));
  assert.ok(new Set(GUNS.map((id) => Math.round(table[id + '-open'].centre / 60))).size >= 4, 'each kind its own colour'); await writeFile(join(OUT, 'shots.json'), JSON.stringify(table, null, 1));
});
console.log('combat.sound: done');
