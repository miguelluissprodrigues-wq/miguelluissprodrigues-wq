/** The system `voice` with stand-ins for both engines: consent, ranks, falling from one engine to the next, words in step, the stepping back of the sound, the mouth, silence. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Talk } from '../../src/gameplay/missions/talk.js';
import { B } from '../../src/characters/skeleton.js';
import { browserSpeech, figure, hostedSpeech, rig } from './voice.stand-in.mjs';

const EN = { 'dialogue.m.ze.one': 'You are late. The sea starts at five.', 'dialogue.m.tico.two': 'It is seven in the morning, Father.', 'dialogue.m.ze.three': 'Go. And the horn is not a brake.' };
/** A talk of the real missions on this rig: `run.js` in three lines. */
const talkOn = (r, lines, body = null) => { const talk = new Talk('m', { words: (k) => EN[k], hush: () => r.ctx.systems.ui.subtitle(null, null), say(who, key, seconds) { r.ctx.systems.ui.subtitle(who, key, seconds); r.events.emit('speech', { kind: 'story', by: who, key, seconds, body, talk }); } }, lines); return talk; };

test('off or never asked: nothing is spoken, the lines are left to whoever wrote them', async () => {
  for (const on of [false, undefined]) {
    const hosted = hostedSpeech(); const browser = browserSpeech(); const r = await rig({ on, hosted, browser }); const talk = talkOn(r, ['ze.one', 'tico.two']); if (on === undefined) r.ctx.game.phase = 'title'; await r.go(8, 1 / 30, (h) => talk.tick(h));
    assert.ok(talk.done, 'the talk went on by itself'); assert.deepEqual(hosted.told, []); assert.deepEqual(browser.said, []); assert.deepEqual(r.ducks, []); assert.equal(r.screen.filter(Boolean).length, 2, 'only what the talk wrote'); r.end();
  }
});

test('a talk on the hosting page: one reading, each line as long as it is heard, pages and events with it', async () => {
  const hosted = hostedSpeech(); const r = await rig({ hosted, words: EN }); const who = figure(); const talk = talkOn(r, ['ze.one', 'tico.two', 'ze.three'], who); const tick = (h) => talk.tick(h);
  await r.go(0.1, 1 / 30, tick); assert.equal(hosted.told.length, 1); assert.deepEqual(hosted.last.map((q) => q.text), Object.values(EN), 'all three in one call'); assert.equal(hosted.last[0].language, 'en'); assert.equal(hosted.last[0].voice, 'rounded'); assert.equal(hosted.last[1].voice, 'rounded'); assert.notEqual(hosted.last[0].rate, hosted.last[1].rate);
  assert.deepEqual(r.ducks, [], 'not before it is heard'); hosted.begins(0); await r.go(12, 1 / 30, tick); assert.equal(talk.i, 0, 'the words stand as long as the voice speaks, however slow'); assert.ok(Math.abs(r.ducks[0][0] - 0.602) < 0.001, '8 dB'); assert.equal(r.ducks[0][1], Infinity);
  hosted.begins(1); await r.go(0.1, 1 / 30, tick); assert.equal(talk.i, 1); assert.equal(hosted.told.length, 1, 'not asked for again'); assert.equal(r.voice.speaking.begun, true); await r.go(1, 1 / 30, tick); assert.equal(r.ducks.length, 1, 'it stays low between two lines');
  hosted.begins(2); await r.go(0.5, 1 / 30, tick); hosted.ends(); await r.go(0.9, 1 / 30, tick); assert.ok(talk.done); assert.equal(r.screen.at(-1), null); assert.deepEqual(r.ducks.at(-1), [0, 0]); assert.deepEqual(r.ends().map((e) => e[1]), ['end', 'end', 'end']); assert.equal(r.voice.speaking, null); r.end();
});

test('he goes on by himself: the old line stops at once; who taps through asks for the last one only', async () => {
  const hosted = hostedSpeech(); const r = await rig({ hosted, words: EN }); const talk = talkOn(r, ['ze.one', 'tico.two', 'ze.three']); const tick = (h) => talk.tick(h); await r.go(0.1, 1 / 30, tick); hosted.begins(0); await r.go(0.3, 1 / 30, tick);
  talk.next(); assert.equal(hosted.stops, 1); talk.next(); await r.go(0.5, 1 / 30, tick); assert.equal(hosted.told.length, 2); assert.deepEqual(hosted.last.map((q) => q.text), [EN['dialogue.m.ze.three']]); talk.next(); assert.ok(talk.done); await r.go(0.1); assert.equal(r.voice.speaking, null); assert.equal(hosted.stops, 2); assert.deepEqual(r.ducks.at(-1), [0, 0]); r.end();
});

test('the browser: the best voice, pieces of long lines, letters that say how far it is', async () => {
  const browser = browserSpeech(); const r = await rig({ browser, lang: 'pt' }); const long = 'Uma frase com algumas palavras dentro. '.repeat(8).trim(); void r.voice.say({ speaker: 'Zé', by: 'ze', text: long }); await r.go(0.1);
  assert.ok(browser.words.length >= 2); assert.ok(browser.words.every((u) => u.voice.name === 'Joaquim' && u.pitch < 1 && u.rate < 1 && u.text.length <= 170)); browser.words[0].onstart(); browser.speaking = true; browser.words[1].onboundary({ charIndex: 5 }); await r.go(0.05); assert.ok(r.voice.speaking.share > 0.4); browser.ends(); assert.equal(r.voice.speaking, null); r.end();
});

for (const code of ['not_granted', 'busy', 'rate_limited', 'boom']) test(`from one engine to the next: ${code}`, async () => {
  const hosted = hostedSpeech(); const browser = browserSpeech(); const r = await rig({ hosted, browser, words: EN }); hosted.refuseNext(code); const talk = talkOn(r, ['ze.one']); const tick = (h) => talk.tick(h); await r.go(0.1, 1 / 30, tick);
  assert.equal(browser.last.text, EN['dialogue.m.ze.one'], 'the same line, by the browser'); assert.equal(r.lines().length, 1, 'told once'); browser.begins(); await r.go(6, 1 / 30, tick); assert.ok(!talk.done); browser.ends(); await r.go(0.5, 1 / 30, tick); assert.ok(talk.done);
  if (code !== 'busy') { void r.voice.say({ speaker: 'a', text: 'Again.' }); await r.go(0.05); assert.equal(hosted.told.length, 1, 'left alone for a while'); } r.voice.stop(); await r.go(70); void r.voice.say({ speaker: 'a', text: 'Once more.' }); await r.go(0.05); assert.equal(hosted.told.length, code === 'not_granted' ? 1 : 2); r.end();
});

test('neither can: the line is written for as long as it takes to read, and the talk goes on', async () => {
  const hosted = hostedSpeech(); const browser = browserSpeech(); const r = await rig({ hosted, browser, words: EN }); hosted.refuseNext('busy'); const talk = talkOn(r, ['ze.one']); const tick = (h) => talk.tick(h); await r.go(0.1, 1 / 30, tick); browser.fails('synthesis-failed'); await r.go(1.5, 1 / 30, tick); assert.ok(!talk.done); await r.go(2.6, 1 / 30, tick); assert.ok(talk.done); assert.ok(!r.ducks.some((d) => d[0] > 0)); r.end();
  const q = await rig({ browser: browserSpeech([['Hans', 'de-DE']]) }); let over = null; void q.voice.say({ speaker: 'a', text: 'Nobody here speaks this language.' }).then((x) => { over = x; }); assert.equal(q.voice.engine, 'none'); await q.go(1.7); assert.equal(over, null); assert.equal(q.screen.at(-1)[1], 'Nobody here speaks this language.'); await q.go(1.4); assert.equal(over, 'end'); assert.equal(q.screen.at(-1), null); q.end();
});

test('engines that say nothing are not waited for; a phone that wants a touch gets one', async () => {
  const hosted = hostedSpeech(); const browser = browserSpeech(); const r = await rig({ hosted, browser }); void r.voice.say({ speaker: 'a', text: 'Hello there.' }); await r.go(9.2); assert.equal(browser.last.text, 'Hello there.'); await r.go(3.7); assert.equal(r.voice.speaking.engine, 'written'); r.end();
  const only = browserSpeech(); const s = await rig({ browser: only }); void s.voice.say({ speaker: 'a', text: 'Hello.' }); await s.go(0.05); only.fails('not-allowed'); assert.equal(s.voice.speaking.engine, 'written'); assert.equal(s.voice.engine, 'none'); s.end();
});

test('ranks: story before police before happening before the street; the street never waits', async () => {
  const browser = browserSpeech(); const r = await rig({ browser }); const over = {}; const say = (id, rank) => { void r.voice.say({ id, speaker: id, text: `The words of ${id}.`, rank }).then((x) => { over[id] = x; }); }; const hear = async () => { await r.go(0.05); browser.begins(); await r.go(1); browser.ends(); await r.go(0.05); };
  say('street', 'street'); await r.go(0.05); assert.equal(r.voice.speaking.id, 'street'); say('happening', 'happening'); await r.go(0); assert.equal(r.voice.speaking.id, 'happening'); say('happening2', 'happening'); say('police', 'police'); assert.equal(r.voice.speaking.id, 'police'); say('call', 'street'); say('police2', 'police'); await r.go(0.05); assert.deepEqual(over, { street: 'cut', happening: 'cut', call: 'dropped' });
  await hear(); assert.equal(r.voice.speaking.id, 'police2', 'the police before the happening that came first'); await hear(); assert.equal(r.voice.speaking.id, 'happening2'); say('story', 'story'); assert.equal(r.voice.speaking.id, 'story'); say('late', 'police'); await r.go(4.5); assert.equal(over.late, 'dropped', 'an order is stale after a while'); r.voice.stop(); await r.go(0.05); assert.equal(over.story, 'stopped'); assert.equal(r.voice.speaking, null); r.end();
});

test('a line that must wait gives the display back to the one that is heard; between two lines of a talk nobody cuts in', async () => {
  const browser = browserSpeech(); const r = await rig({ browser, words: { ...EN, 'police.say.foot.order': 'Stop! Police!' } }); const talk = talkOn(r, ['ze.one', 'tico.two']); const tick = (h) => talk.tick(h); await r.go(0.1, 1 / 30, tick); browser.begins(); await r.go(1, 1 / 30, tick);
  r.ctx.systems.ui.subtitle('police.name.foot', 'police.say.foot.order', 3); r.events.emit('speech', { kind: 'police', speaker: 'police.name.foot', key: 'police.say.foot.order', seconds: 3 }); assert.equal(r.screen.at(-1)[1], EN['dialogue.m.ze.one']); browser.ends(); await r.go(0.4, 1 / 30, tick); assert.equal(browser.last.text, EN['dialogue.m.tico.two']); browser.begins(); await r.go(1, 1 / 30, tick); browser.ends(); await r.go(0.9, 1 / 30, tick); assert.ok(talk.done); assert.equal(browser.last.text, 'Stop! Police!', 'now it is their turn'); assert.equal(r.screen.at(-1)[1], 'Stop! Police!'); r.end();
});

test('the mouth opens with the syllables, through the pose alone, and is shut and given back at the end', async () => {
  const hosted = hostedSpeech(); const r = await rig({ hosted }); const who = figure(); const proto = Object.getPrototypeOf(who.anim)._skin; const seen = []; void r.voice.say({ speaker: 'Bia', text: 'A calma da manhã, ao pé da água.', body: who }); await r.go(0.05); who.anim._skin(); assert.equal(who.anim.q[B.jaw * 4], 0, 'shut until something is heard'); hosted.begins();
  await r.go(2, 1 / 60, () => { who.anim._skin(); seen.push(who.anim.q[B.jaw * 4]); }); assert.ok(Math.max(...seen) > 0.6 && Math.min(...seen.slice(10)) < 0.2, 'opens and shuts'); assert.ok(who.anim.dirty); hosted.at(100); hosted.ends(); assert.equal(who.anim._skin, proto); assert.equal(r.voice.mouth, 0);
  const modern = { ...figure(), top: 0, setMouth(x) { this.is = x; this.top = Math.max(this.top, x); } }; void r.voice.say({ speaker: 'Bia', text: 'Ah, a casa.', body: modern }); await r.go(0.05); hosted.begins(); await r.go(0.6); assert.ok(modern.top > 0.3); assert.ok(!Object.hasOwn(modern.anim, '_skin')); hosted.ends(); assert.equal(modern.is, 0);
  const far = figure(80); void r.voice.say({ speaker: 'Bia', text: 'Ah.', body: far }); assert.ok(!Object.hasOwn(far.anim, '_skin')); r.end();
});

test('a pause: the page holds its reading, the browser says the line again; the sound switched off is silence', async () => {
  const hosted = hostedSpeech(); const r = await rig({ hosted }); void r.voice.say({ speaker: 'a', text: 'A line that is long enough to be held.' }); await r.go(0.05); hosted.begins(); await r.go(0.5); r.pause(); const { share } = r.voice.speaking; await r.go(20); assert.equal(hosted.pauses, 1); assert.equal(r.voice.speaking.share, share); r.resume(); assert.equal(hosted.resumes, 1); r.ctx.config.set('audio.on', false); assert.equal(r.voice.speaking, null); void r.voice.say({ speaker: 'a', text: 'Only written.' }); await r.go(0.1); assert.equal(hosted.told.length, 1); assert.equal(r.voice.engine, 'muted'); r.end();
  const browser = browserSpeech(); const s = await rig({ browser }); void s.voice.say({ speaker: 'a', text: 'A line that is long enough to be held.' }); await s.go(0.05); browser.begins(); await s.go(0.5); s.pause(); assert.equal(browser.cancels, 1); await s.go(1); s.resume(); await s.go(0.1); assert.equal(browser.words.length, 2); assert.equal(s.lines().length, 1); s.end();
});

test('the page of the sound has the switch and a line to test; the switch off ends the line', async () => {
  const hosted = hostedSpeech(); const r = await rig({ on: false, hosted }); const rows = r.pages.get('audio').rows(); assert.deepEqual(rows.map((q) => q.key), ['audio.test', 'voice.on', 'voice.test']); assert.equal(rows[2].note, 'voice.engine.hosted'); r.pause(); rows[2].run(); await r.go(0.1); assert.equal(rows[1].get(), true); assert.equal(hosted.told.length, 1, 'also while the game stands'); hosted.begins(); await r.go(0.2); assert.ok(r.voice.speaking.share > 0); rows[1].set(false); assert.equal(r.voice.speaking, null); assert.equal(hosted.stops, 1); r.end(); assert.equal(r.pages.get('audio').rows().length, 1);
});

test('nobody speaks: a frame does nothing', async () => {
  const hosted = hostedSpeech(); const browser = browserSpeech(); const r = await rig({ hosted, browser }); let looks = 0; browser.getVoices = () => { looks++; return browser.list; }; const n = r.told.length; await r.go(5); assert.equal(looks, 0); assert.equal(r.told.length, n); assert.deepEqual(r.ducks, []); assert.deepEqual(r.screen, []); r.end();
});

test('the volume at 0 is silence, also for the page that knows no volume', async () => {
  const hosted = hostedSpeech(); const r = await rig({ hosted }); void r.voice.say({ speaker: 'a', text: 'A line that is under way just now.' }); await r.go(0.05); hosted.begins(); await r.go(0.3); r.ctx.config.set('audio.master', 0.4); assert.ok(r.voice.speaking); r.ctx.config.set('audio.master', 0);
  assert.equal(r.voice.speaking, null); assert.equal(hosted.stops, 1); assert.equal(r.voice.engine, 'muted'); const row = r.pages.get('audio').rows()[2]; assert.equal(row.note, 'voice.engine.muted'); row.run(); void r.voice.say({ speaker: 'a', text: 'Only written.' }); await r.go(0.1); assert.equal(hosted.told.length, 1);
  r.voice.stop(); r.ctx.config.set('audio.master', 0.05); assert.equal(row.note, 'voice.engine.hosted', 'the note of an open page follows'); void r.voice.say({ speaker: 'a', text: 'Heard.' }); assert.equal(hosted.told.length, 2); r.end();
  const s = await rig({ on: undefined, hosted: hostedSpeech() }); s.ctx.uiRoot = {}; s.ctx.config.set('audio.master', 0); void s.voice.say({ speaker: 'a', text: 'Nobody asks now.' }); assert.equal(s.voice.stats().asking, false); s.end();
});

for (const [name, given] of [['he said no', { on: false }], ['no engine', { on: true }], ['the sound is off', { on: true, muted: true }]]) test(`ranks hold for what is only written: ${name}`, async () => {
  const r = await rig({ ...given, hosted: given.muted ? hostedSpeech() : null, words: { p: 'Stop! Police!' } }); if (given.muted) r.ctx.config.set('audio.on', false);
  const over = {}; const say = (id, rank, text = `The words of ${id}.`) => { void r.voice.say({ id, speaker: id, text, rank }).then((x) => { over[id] = x; }); };
  say('story', 'story'); await r.go(0.3); say('call', 'street', 'Hey!'); await r.go(0.05); assert.deepEqual(over, { call: 'dropped' }); assert.equal(r.voice.speaking.id, 'story'); assert.equal(r.screen.at(-1)[0], 'story');
  say('happening', 'happening'); r.ctx.systems.ui.subtitle('foot', 'Stop! Police!', 3); r.events.emit('speech', { kind: 'police', speaker: 'foot', key: 'p', seconds: 2 }); assert.equal(r.screen.at(-1)[0], 'story', 'the display is given back'); assert.ok(r.screen.at(-1)[2] < 2, 'for what is left of its time');
  await r.go(1.8); assert.equal(over.story, 'end'); assert.equal(r.voice.speaking.id, 'p'); assert.equal(r.screen.at(-1)[1], 'Stop! Police!', 'written again when it is their turn'); await r.go(2.1); assert.equal(r.voice.speaking.id, 'happening'); say('order', 'police'); await r.go(0.05); assert.equal(over.happening, 'cut'); r.end();
});

test('without voices the lines that other systems write by themselves stand as those systems want it', async () => {
  const r = await rig({ on: false, words: { ...EN, p: 'Hey!' } }); const talk = talkOn(r, ['ze.one', 'tico.two']); const tick = (h) => talk.tick(h); await r.go(0.5, 1 / 30, tick); r.ctx.systems.ui.subtitle('a', 'Hey!', 2); const n = r.screen.length; r.events.emit('speech', { kind: 'street', speaker: 'a', key: 'p', seconds: 2 }); await r.go(0.3, 1 / 30, tick); assert.equal(r.screen.length, n); assert.equal(r.voice.speaking.id, 'p'); r.end();
});

test('a talk that must wait stands still, and has its turn from its first line', async () => {
  for (const on of [true, false]) { const browser = browserSpeech(); const r = await rig({ on, browser, words: EN }); void r.voice.say({ id: 'x', speaker: 'x', text: 'Another story line is already under way here, and it is long enough.', rank: 'story' }); await r.go(0.1); if (on) browser.begins(); const talk = talkOn(r, ['ze.one', 'tico.two']); const tick = (h) => talk.tick(h); await r.go(4.5, 1 / 30, tick); assert.equal(talk.i, 0); if (on) browser.ends(); await r.go(0.9, 1 / 30, tick); assert.equal(r.voice.speaking.id, 'dialogue.m.ze.one'); assert.equal(talk.i, 0); assert.equal(r.screen.at(-1)[1], EN['dialogue.m.ze.one']); r.end(); }
});

test('in the gap between two lines of a talk an order waits and a call is lost; the reading goes on', async () => {
  const words = { ...EN, 'police.say.foot.order': 'Stop! Police!', p: 'Hey!' }; const order = { kind: 'police', speaker: 'police.name.foot', key: 'police.say.foot.order', seconds: 3 };
  const browser = browserSpeech(); const r = await rig({ browser, words }); const talk = talkOn(r, ['ze.one', 'tico.two']); const tick = (h) => talk.tick(h); await r.go(0.1, 1 / 30, tick); browser.begins(); await r.go(1, 1 / 30, tick); browser.ends(); r.events.emit('speech', order); r.events.emit('speech', { kind: 'street', speaker: 'a', key: 'p', seconds: 2 }); assert.equal(r.voice.speaking, null);
  await r.go(0.5, 1 / 30, tick); assert.equal(browser.last.text, EN['dialogue.m.tico.two']); browser.begins(); await r.go(1, 1 / 30, tick); browser.ends(); await r.go(0.9, 1 / 30, tick); assert.equal(browser.last.text, 'Stop! Police!'); assert.ok(!browser.words.some((u) => u.text === 'Hey!')); assert.ok(!r.ends().some((e) => e[1] === 'cut')); r.end();
  const hosted = hostedSpeech(); const s = await rig({ hosted, words }); const long = talkOn(s, ['ze.one', 'tico.two', 'ze.three']); const step = (h) => long.tick(h); await s.go(0.1, 1 / 30, step); hosted.begins(0); await s.go(1, 1 / 30, step); hosted.begins(1); assert.equal(s.voice.speaking, null); s.events.emit('speech', { kind: 'street', speaker: 'a', key: 'p', seconds: 3 }); await s.go(0.2, 1 / 30, step); assert.equal(s.voice.speaking.id, 'dialogue.m.tico.two'); assert.equal(hosted.told.length, 1, 'one reading'); s.end();
});

test('while the page rests the note says so, and the line to test is written, on the display and on the page', async () => {
  const hosted = hostedSpeech(); const r = await rig({ hosted }); hosted.refuseNext('rate_limited'); void r.voice.say({ speaker: 'a', text: 'Hello there.' }); await r.go(0.2); r.voice.stop(); const row = r.pages.get('audio').rows()[2]; assert.equal(r.voice.engine, 'resting'); assert.equal(row.note, 'voice.engine.resting'); const n = r.screen.length; const asked = () => r.told.filter((e) => e[0] === 'config:change' && e[1].key === 'voice.engine').length; const before = asked();
  row.run(); await r.go(0.1); assert.equal(hosted.told.length, 1); assert.match(r.screen.at(-1)[1], /The sea on one side/); assert.equal(r.screen.length, n + 1); assert.equal(row.note, 'voice.line.text'); assert.ok(asked() > before, 'an open page looks again'); await r.go(6); assert.equal(r.voice.speaking, null); assert.equal(row.note, 'voice.engine.resting'); await r.go(20); assert.equal(row.note, 'voice.engine.hosted'); r.end();
});
