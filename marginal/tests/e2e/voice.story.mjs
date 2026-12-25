/**
 * Voices in the game with the whole manifest on the real map; the engines are stand-ins that the test plays by hand.
 *   desk   the hosting page's speech: "Hear the voices?" by key at the first line, then the first talk of the first mission line by line, in English and in Portuguese
 *   tall   the browser's own speech on the phone upright, by thumb, both languages; the Sound page
 *   wide   the phone on its side: the hosting page refuses, the browser takes over, both languages; "no" is silence
 *   street an order of the police; a call of a passer-by (desktop, free roam)
 *   VOICE=desk,tall,wide,street   some parts only. Pictures: tests/out/voice/. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { DIALOGUE } from '../../src/content/dialogue/index.js';
import { MANIFEST } from '../../src/systems.manifest.js';
import { REGISTRY } from '../../src/systems.registry.js';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.VOICE?.split(','); const part = (n) => !only || only.includes(n);
const all = new Set([...MANIFEST, 'voice']); const manifest = REGISTRY.map((r) => r.id).filter((id) => all.has(id));
const PLAY = '#card-menu li:first-child button'; const LINES = ['graca.thin', 'tico.lorry', 'graca.seized', 'tico.how', 'graca.work', 'graca.van'];

/** Both engines, in the page: `window.__sp`. `hosted`: is there one; `refuse`: the code with which it refuses everything. */
function engines({ hosted, refuse, browser }) {
  const on = {}; const sp = window.__sp = { host: [], say: [], events: [], cancels: 0, stops: 0 };
  if (hosted) {
    window.claude = { ...(window.claude ?? {}), use: async (n) => (n !== 'tts' ? null : {
      speak(l) { sp.host.push(l.map((q) => ({ ...q }))); return refuse ? Promise.reject(Object.assign(new Error(refuse), { code: refuse })) : Promise.resolve(); }, stop: async () => { sp.stops++; }, pause: async () => {}, resume: async () => {},
      onLine(f) { on.line = f; }, onPosition(f) { on.at = f; }, onState(f) { on.state = f; },
    }) };
  }
  const synth = { speaking: false, pending: false, getVoices: () => (browser ? [{ name: 'Joana', lang: 'pt-PT' }, { name: 'Joaquim', lang: 'pt-PT' }, { name: 'Daniel', lang: 'en-GB' }, { name: 'Kate', lang: 'en-GB' }] : []), addEventListener() {}, removeEventListener() {}, resume() {}, pause() {},
    speak(u) { if (!u.text.trim()) { sp.primed = (sp.primed ?? 0) + 1; return; } sp.say.push(u); synth.pending = true; }, cancel() { sp.cancels++; const u = synth.now; synth.now = null; synth.speaking = synth.pending = false; u?.onerror?.({ error: 'canceled' }); } };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synth }); window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  /** What is being asked for now, begun and ended by hand, whichever engine has it. */
  sp.begin = () => { const e = window.__game.ctx.systems.voice.speaking?.engine; if (e === 'browser') { synth.now = sp.say.at(-1); synth.pending = false; synth.speaking = true; synth.now.onstart?.(); } else { const l = sp.host.at(-1); sp.i = sp.of === l ? sp.i + 1 : 0; sp.of = l; on.line?.({ line: sp.i, id: l[sp.i].id }); } };
  sp.end = () => { if (synth.now) { const u = synth.now; synth.now = null; synth.speaking = false; u.onend?.(); } else if (sp.of && sp.i === sp.of.length - 1) on.state?.({ state: 'idle', reason: 'ended' }); else sp.begin(); };
}

const words = (game) => game.eval(() => { const e = document.querySelector('#hud [data-hud=subtitles]'); return e?.classList.contains('on') ? { who: e.querySelector('b').textContent, text: e.querySelector('.two span').textContent } : null; });
const now = (game) => game.cmd('voice.now'); const picture = async ({ game, shot }, n) => { await game.settle(); await game.render(); await shot(n); };
const untilSo = async (game, seconds, test, what) => { for (let t = 0; t < seconds; t += 1 / 6) { if (await test()) return; await game.eval(async () => { __game.step(10); await new Promise((r) => { setTimeout(r, 5); }); }); if (Math.round(t * 6) % 6 === 0) await game.settle(); } assert.fail('never came: ' + what); };

/** To the step of the talk, and up to her. */
async function comeUp(game) {
  await untilSo(game, 60, () => game.eval(() => { const c = __game.cmd['missions.state'](); return c.current?.step === 'graca' && c.current.state === 'play' && Boolean(c.target); }), 'the step');
  await game.eval(async () => { const q = __game.cmd['missions.state']().target; await __game.teleport(q.x, q.z + 2.4, 0, q.y); });
}

/** The first talk, line by line, as an engine reads it at its own pace. @returns {Promise<object[]>} what the engine was asked for */
async function talk(s, lang, name) {
  const { game } = s; const text = (l) => { const [who, id] = l.split('.'); return DIALOGUE[lang].regresso[who][id]; };
  await game.eval((l) => { const { ctx } = __game; __sp.events.length = 0; ctx.i18n.setLanguage(l); void ctx.systems.missions.start('regresso', { step: 'graca', exact: true }); }, lang);
  await comeUp(game);
  await untilSo(game, 25, async () => (await now(game))?.id === 'dialogue.regresso.graca.thin', 'the first line of the talk'); const voices = [];
  for (const [i, line] of LINES.entries()) {
    const id = 'dialogue.regresso.' + line; await untilSo(game, 3, async () => (await now(game))?.id === id, id); let w = await words(game); assert.ok(w && text(line).startsWith(w.text), `${line}: ${JSON.stringify(w)}`); assert.equal(w.who, line.startsWith('tico') ? 'Tico' : 'Tia Graça');
    if ((await now(game)).engine !== 'hosted' || i === 0) { await game.step(20); await game.eval(() => __sp.begin()); }
    const spoken = await now(game); assert.ok(spoken.begun, line); voices.push(spoken.engine);
    // Heard for longer than anybody needs to read it: the words stay, to the last page; the mouth moves; everything else steps back.
    const mouth = await game.eval(async () => { let most = 0; let least = 1; const { voice, characters } = __game.ctx.systems; const f = characters.list.find((c) => Object.hasOwn(c.anim, '_skin')); for (let k = 0; k < 150; k++) { __game.step(2); most = Math.max(most, voice.mouth); least = Math.min(least, voice.mouth); if (k % 30 === 0) await null; } return { most, least, body: f?.preset ?? null, ducked: voice.stats().ducked }; });
    assert.ok(mouth.most > 0.4 && mouth.least < 0.2, `${line}: the mouth ${JSON.stringify(mouth)}`); assert.equal(mouth.body, line.startsWith('tico') ? 'tico' : 'tiaGraca'); assert.ok(mouth.ducked);
    w = await words(game); assert.equal((await now(game))?.id, id, `${line} is still heard`); assert.ok(w && text(line).endsWith(w.text), `${line}: the last page ${JSON.stringify(w)}`);
    if (i === 2) { await picture(s, `${name}-${lang}`); }
    await game.eval(() => __sp.end()); await game.step(1); assert.notEqual((await now(game))?.id, id, `${line} is over with its sound`);
  }
  await untilSo(game, 3, async () => (await game.cmd('missions.state')).current?.step === 'van', 'the step after the talk'); return voices;
}
const errors = async (game) => assert.deepEqual((await game.cmd('voice.stats')).failed, {});
const book = (game) => game.eval(() => { for (const t of ['voice:line', 'voice:end']) __game.ctx.events.on(t, (e) => __sp.events.push([t, e.id, e.reason ?? e.speaker])); });
const asked = async (s) => { await untilSo(s.game, 40, () => s.page.locator('#voice .voice-card').isVisible(), 'the question'); await s.game.step(4); };

if (part('desk')) await run({ task: 'voice.story', page: 'index', world: 'data', viewport: { width: 1024, height: 576 }, manifest, params: { roam: '0' }, init: `(${engines})({ hosted: true })` }, async (s) => {
  const { game, page } = s; await page.click(PLAY); await book(game); await asked(s); assert.equal(await game.eval(() => __sp.host.length), 0, 'nothing before he said yes'); await picture(s, 'desk-ask'); const clock = await game.eval(() => __game.ctx.time.now); await game.step(30); assert.equal(await game.eval(() => __game.ctx.time.now), clock, 'the game waits for the answer');
  await page.keyboard.press('Enter'); await game.step(3); assert.equal(await page.locator('#voice').count(), 0); assert.equal(await game.eval(() => __game.ctx.config.get('voice.on')), true); assert.equal(await game.eval(() => __sp.host[0][0].text), DIALOGUE.en.regresso.tico.home, 'the line that brought the question is the first one heard');
  assert.deepEqual([...new Set(await talk(s, 'en', 'desk'))], ['hosted']); const reading = (text) => game.eval((t) => __sp.host.filter((l) => l[0].text === t).at(-1), text); const asks = await reading(DIALOGUE.en.regresso.graca.thin); assert.equal(asks.length, 6, 'one reading for the whole talk'); assert.notEqual(asks[0].voice, asks[1].voice);
  assert.deepEqual([...new Set(await talk(s, 'pt', 'desk'))], ['hosted']); const pt = await reading(DIALOGUE.pt.regresso.graca.thin); assert.ok(pt.every((q) => q.language === 'pt-PT')); assert.notEqual(pt[0].rate, pt[1].rate); await errors(game); console.log('desk: ok');
});

if (part('tall')) await runPhone(PHONES.pro.tall, { task: 'voice.story', page: 'index', world: 'data', lang: 'pt', manifest, params: { roam: '0' }, init: `(${engines})({ browser: true })` }, async (s) => {
  const { game, page, touch } = s; await touch.tap(PLAY); await book(game); await asked(s); await picture(s, 'tall-ask'); for (const b of await page.locator('#voice button').all()) { const r = await b.boundingBox(); assert.ok(r.height >= 48 && r.x >= 0 && r.x + r.width <= 430, JSON.stringify(r)); }
  await touch.tap('#voice [data-answer=yes]'); await game.step(3); assert.ok(await game.eval(() => __sp.primed > 0 || __sp.say.length > 0), 'something was spoken inside the touch');
  assert.deepEqual([...new Set(await talk(s, 'pt', 'tall'))], ['browser']); const say = await game.eval(() => __sp.say.map((u) => [u.voice.name, u.lang, u.pitch])); assert.ok(say.some((q) => q[0] === 'Joana') && say.some((q) => q[0] === 'Joaquim') && say.every((q) => q[1] === 'pt-PT'));
  assert.deepEqual([...new Set(await talk(s, 'en', 'tall'))], ['browser']); await errors(game);
  await game.eval(() => __game.ctx.systems.ui.openPause('audio')); await game.step(4); await touch.reach?.('[data-id=voicetest]'); await picture(s, 'tall-sound'); const n = await game.eval(() => __sp.say.length); await touch.tap('[data-id=voicetest]'); await game.step(6); assert.equal(await game.eval(() => __sp.say.length), n + 1, 'the line to test'); await game.eval(() => { __sp.begin(); __sp.end(); }); await game.step(2);
  // The volume at 0 is silence; the open page says so, and shows the words of the line to test.
  const note = () => page.locator('[data-id=voicetest] small').textContent(); await game.eval(() => __game.ctx.config.set('audio.master', 0)); await game.step(2); assert.match(await note(), /volume/); await touch.tap('[data-id=voicetest]'); await game.step(6); assert.equal(await game.eval(() => __sp.say.length), n + 1, 'nothing is spoken'); assert.match(await note(), /The sea on one side/); await picture(s, 'tall-silent'); await game.eval(() => __game.ctx.systems.voice.stop()); await game.step(2); assert.match(await note(), /volume/); await game.eval(() => __game.ctx.config.set('audio.master', 0.9)); await game.step(2); assert.match(await note(), /browser/); console.log('tall: ok');
});

if (part('wide')) await runPhone(PHONES.pro.wide, { task: 'voice.story', page: 'index', world: 'data', manifest, params: { roam: '0' }, init: `(${engines})({ hosted: true, refuse: 'not_granted', browser: true })` }, async (s) => {
  const { game, touch } = s; await touch.tap(PLAY); await book(game); await asked(s); await picture(s, 'wide-ask'); await touch.tap('#voice [data-answer=yes]'); await game.step(4); assert.equal(await game.eval(() => __sp.host.length), 1);
  assert.deepEqual([...new Set(await talk(s, 'en', 'wide'))], ['browser']); assert.deepEqual([...new Set(await talk(s, 'pt', 'wide'))], ['browser']); assert.equal(await game.eval(() => __sp.host.length), 1, 'he turned it off: never asked again'); assert.deepEqual((await game.cmd('voice.stats')).failed, { not_granted: 1 });
  const n = await game.eval(() => { __game.ctx.config.set('voice.on', false); void __game.ctx.systems.missions.start('regresso', { step: 'graca', exact: true }); return __sp.say.length; }); await comeUp(game); await untilSo(game, 60, async () => (await game.cmd('missions.state')).current?.step === 'van', 'the talk by itself, without a voice'); assert.equal(await game.eval(() => __sp.say.length), n); console.log('wide: ok');
});

if (part('street')) await run({ task: 'voice.story', page: 'index', world: 'data', viewport: { width: 1024, height: 576 }, manifest, params: { roam: '1' }, init: `(${engines})({ browser: true })` }, async (s) => {
  const { game, page } = s; await page.click(PLAY); await book(game); await game.eval(() => { __game.ctx.config.set('voice.on', true); }); await game.step(60); await game.settle(); await game.step(60);
  // A call of the street: something frightens those who stand near.
  await untilSo(game, 60, () => game.eval(() => { const { peds, player, voice } = __game.ctx.systems; if (__sp.say.length) return true; const p = player.position; if (peds.nearest(p.x, p.z, 9)) peds.alarm(p.x, p.z, { severity: 3 }); else if (peds.list.length < 60) for (let i = 0; i < 4; i++) peds.spawnScripted('casual', { x: p.x + 4 + i, z: p.z + 3 }).release(); return Boolean(voice.speaking); }), 'a call');
  const call = await now(game); assert.match(call.id, /^peds\.shout\./); assert.equal(call.engine, 'browser'); await game.eval(() => __sp.begin()); await game.step(20); await picture(s, 'street-call'); const text = await game.eval(() => __sp.say.at(-1).text); assert.equal((await words(game)).text, text); await game.eval(() => __sp.end()); await game.step(3);
  // An order: an officer sees him while he is wanted.
  await game.eval(() => { const { cmd, ctx } = __game; const p = ctx.systems.player.position; ctx.systems.peds.clearArea(p.x, p.z, 60, 120); cmd['police.officer']('foot', p.x + 7, p.z, -Math.PI / 2); cmd['heat.set'](1, true); });
  await untilSo(game, 20, async () => (await now(game))?.id?.startsWith('police.say.'), 'an order'); const order = await now(game); assert.match(order.id, /^police\.say\.\w+\.(foot|order)$/); await game.step(3); await game.eval(() => __sp.begin()); await game.step(20); const mouth = await game.eval(() => { let most = 0; for (let i = 0; i < 60; i++) { __game.step(1); most = Math.max(most, __game.ctx.systems.voice.mouth); } return most; }); assert.ok(mouth > 0.3); await picture(s, 'street-order'); assert.match((await words(game)).text, /Police/); await game.eval(() => __sp.end()); await game.step(3);
  const told = await game.eval(() => __sp.events.filter((e) => e[0] === 'voice:line').map((e) => e[1])); console.log('street: ok', told);
});
