/**
 * Sound that starts, and says so: on a phone and as the host serves the game (sandboxed frame, content policy). Nothing before a tap; the test button chimes in the
 * tap; the lines of the Sound page are there; where the browser refuses media the sound goes another way; a phone that keeps its session gets the silent player.
 * No iPhone here: the stand-in for its session does what WebKit's source does in a frame without the microphone policy.
 */
import assert from 'node:assert/strict';
import { launch } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';

const SYSTEMS = ['physics', 'freedrive', 'environment', 'terrain', 'vehicles', 'characters', 'audio'];
/** WebKit's session where the page may not have it: takes every value, keeps `auto`. */
const deaf = () => { Object.defineProperty(navigator, 'audioSession', { configurable: true, value: { get type() { return 'auto'; }, set type(v) { window.askedFor = v; } } }); };
const stats = (game) => game.cmd('audio.stats');
const lines = (frame) => frame.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-id=soundreport] [data-line]')].map((d) => [d.dataset.line, d.querySelector('span').textContent])));
const loud = (frame) => frame.waitForFunction(() => /▮▮▮▮/.test(document.querySelector('[data-line=level]')?.textContent || ''));
/** By the timers of the page: no frame is driven here. */
const way = (frame, name) => frame.waitForFunction((w) => { __game.step(1); return __game.ctx.systems.audio.stats().way === w; }, name, { polling: 60 });
/** The peak of what is in the stream that feeds the element, while `act` is done: the sound itself, not the name of a state. */
const LISTEN = 'window.players = []; { const make = document.createElement.bind(document); document.createElement = (tag, ...rest) => { const e = make(tag, ...rest); if (tag === "audio") players.push(e); return e; }; }';
const inStream = async (frame, act) => {
  await frame.evaluate(async () => { const el = players.findLast((e) => e.srcObject && !e.paused); if (!el) throw new Error('no element plays a stream'); const c = window.ear = new AudioContext(); await c.resume(); const a = c.createAnalyser(); a.fftSize = 8192; c.createMediaStreamSource(el.srcObject).connect(a); const b = new Float32Array(8192); window.heard = 0; window.listening = setInterval(() => { a.getFloatTimeDomainData(b); for (const v of b) window.heard = Math.max(window.heard, Math.abs(v)); }, 50); });
  await act(); await frame.waitForFunction(() => window.heard > 0.1); return frame.evaluate(() => { clearInterval(window.listening); window.ear.close(); return window.heard; });
};
const played = (frame, after = 0) => frame.waitForFunction((s) => { const m = /^(?:played|tocou).*?(\d+) s/.exec(document.querySelector('[data-line=tested] span')?.textContent || ''); return m && Number(m[1]) >= s; }, after);
/** All of the report within the window, for the picture. */
const inView = (frame) => frame.evaluate(() => { const r = document.querySelector('[data-id=soundreport]'); r.scrollIntoView({ block: 'end' }); const b = r.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight + 1; });
const openSound = async (game, frame) => {
  await frame.evaluate(() => [...document.querySelectorAll('#app button')].find((b) => /^(Sound|Som)$/.test(b.textContent.trim())).click()); await game.step(2); await frame.waitForSelector('[data-id=soundreport]');
};

for (const [phone, lang] of [[PHONES.pro.tall, 'en'], [PHONES.pro.wide, 'pt']]) {
  await runPhone(phone, { task: 'audio.unlock', page: 'index', manifest: SYSTEMS, quality: 'high', lang, init: `(${deaf})(); ${LISTEN}` }, async ({ game, touch, page, shot }) => {
    let s = await stats(game); assert.equal(s.state, 'waiting'); assert.equal(s.way, 'none'); assert.equal(await page.evaluate(() => document.querySelectorAll('audio').length), 0);
    await touch.tap('#card-menu li:first-child button'); await way(page, 'beside'); s = await stats(game); console.log(lang, s.state, s.way, s.session, s.by, s.error); assert.ok(s.unlocked); assert.equal(s.session, 'refused'); assert.ok(['pointerup', 'touchend', 'click'].includes(s.by), String(s.by)); assert.equal(s.error, ''); assert.equal(await page.evaluate(() => window.askedFor), 'playback');
    await game.step(2); await touch.tap('[data-touch=pause]'); await game.step(2); await openSound(game, page); await game.render(); await page.waitForFunction(() => !document.querySelector('[data-line=level]').textContent.includes('▮'));      // a paused game falls silent
    assert.match((await lines(page)).tested, /^(not tested yet|ainda não testado)$/);
    // Without scrolling: both buttons and every line.
    assert.ok(await page.evaluate(() => ['soundtest', 'soundother', 'soundreport'].every((id) => { const b = document.querySelector(`[data-id=${id}]`).getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })), 'all of it is seen at once');
    await touch.tap('[data-id=soundtest] button'); await loud(page); await shot('sound-page-' + lang);
    // The picture is taken later than the notes: the page still says what became of them.
    await played(page, 5); const l = await lines(page); console.log(l); await shot('sound-page-later-' + lang); assert.ok(!l.level.includes('▮')); assert.match(l.tested, /(peak|pico) −\d+ dB/); assert.ok(l.tested.includes(lang === 'en' ? 'silent player beside it' : 'leitor silencioso ao lado'));
    assert.deepEqual(Object.keys(l), ['tested', 'context', 'clock', 'session', 'way', 'by', 'level', 'volume', 'error', 'page']); assert.ok(l.session.includes('"auto"')); assert.match(l.page, /iOS 17\.4/);
    // Two notes, one after the other, whatever the volume says.
    await page.evaluate(() => __game.ctx.config.set('audio.master', 0)); await page.waitForFunction(() => !document.querySelector('[data-line=level]').textContent.includes('▮')); await touch.tap('[data-id=soundtest] button'); await loud(page); await page.evaluate(() => __game.ctx.config.set('audio.master', 0.9));
    const box = await page.locator('[data-id=soundtest] button').boundingBox(); assert.ok(box.height >= 48 && box.width >= 200, JSON.stringify(box)); assert.ok(await page.evaluate(() => { const r = document.querySelector('[data-id=soundreport]'); return parseFloat(getComputedStyle(r).fontSize) >= 11 && r.scrollWidth <= r.clientWidth + 1; }));
    await touch.tap('[data-id=soundother] button'); await way(page, 'through'); assert.ok((await stats(game)).unlocked); await loud(page); console.log('in the stream', await inStream(page, () => touch.tap('[data-id=soundtest] button'))); await touch.tap('[data-id=soundother] button'); await way(page, 'direct'); await touch.tap('[data-id=soundother] button'); await way(page, 'beside');
    await touch.tap('[data-id=follow] button[data-value=true]'); await way(page, 'direct'); await touch.tap('[data-id=follow] button[data-value=false]'); await way(page, 'beside');
    // Who respects silent mode and hears nothing gets another way, and the switch says so.
    await touch.tap('[data-id=follow] button[data-value=true]'); await way(page, 'direct'); await page.waitForFunction(() => /you chose|escolheu/.test(document.querySelector('[data-line=session]').textContent)); await touch.tap('[data-id=soundother] button'); await way(page, 'beside'); assert.equal(await page.evaluate(() => __game.ctx.config.get('audio.follow')), false); assert.equal(await page.getAttribute('[data-id=follow] button[data-value=false]', 'aria-pressed'), 'true');
    // Away and back in one go: the element plays, and nobody says that it waits.
    await page.evaluate(() => { let now = 'hidden'; Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => now }); document.dispatchEvent(new Event('visibilitychange')); now = 'visible'; document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForTimeout(300); assert.equal(await page.evaluate(() => players.filter((e) => !e.paused).length), 1); await way(page, 'beside'); assert.doesNotMatch((await lines(page)).way, /waits|à espera/); assert.equal((await stats(game)).error, '');
    // Switched off, no player runs; the test sound is heard all the same, and the player goes again with the page.
    const running = () => page.evaluate(() => players.filter((e) => !e.paused).length); assert.equal(await running(), 1); await touch.tap('[data-id=on] button[data-value=false]'); assert.equal(await running(), 0); await touch.tap('[data-id=soundtest] button'); await way(page, 'beside'); await loud(page); assert.equal(await running(), 1); await page.evaluate(() => document.querySelector('[data-id=soundreport]').remove()); await way(page, 'direct'); assert.equal(await running(), 0); await touch.tap('[data-id=on] button[data-value=true]'); await way(page, 'beside'); assert.equal(await running(), 1);
  });
}

// In the menu of `ui`, which takes the page over.
for (const [phone, name] of [[PHONES.pro.tall, 'ui'], [PHONES.iphone.wide, 'ui-wide']]) await runPhone(phone, { task: 'audio.unlock', page: 'index', manifest: [...SYSTEMS, 'ui'], quality: 'high', init: deaf }, async ({ game, touch, page, shot }) => {
  await touch.tap('#card-menu [data-id=play]'); await way(page, 'beside'); await game.step(2); await touch.tap('[data-touch=pause]'); await game.step(2); await touch.tap('#menu [data-id=settings]'); await game.step(2); await touch.tap('#menu [data-id=sound]'); await game.step(2);
  await page.waitForSelector('#menu [data-id=soundreport]'); await touch.tap('#menu [data-id=soundtest] button'); await played(page, 5); await game.render(); await shot('sound-page-' + name); const l = await lines(page); assert.equal(Object.keys(l).length, 10); assert.match(l.tested, /^played, peak −\d+ dB/); assert.equal(l.error, 'none');
});

// As the host serves it, on an iPhone by name, with a policy that lets media in, and with one that does not.
for (const refused of [false, true]) {
  const init = [`(${deaf})();`, LISTEN, 'Object.defineProperty(navigator, "maxTouchPoints", { get: () => 5 });', refused ? 'new MutationObserver((l, o) => { if (!document.head) return; o.disconnect(); const m = document.createElement("meta"); m.httpEquiv = "Content-Security-Policy"; m.content = "media-src \'none\'"; document.head.append(m); }).observe(document, { childList: true, subtree: true });' : ''].join('\n');
  const session = await launch({ task: 'audio.unlock', page: 'index', hosted: true, manifest: SYSTEMS, viewport: { width: 960, height: 540 }, init, context: { userAgent: PHONES.pro.tall.userAgent } }); const { frame, game, problems, shot } = session;
  try {
    assert.equal(await frame.evaluate(() => window.origin), 'null'); assert.equal((await stats(game)).state, 'waiting');
    await frame.click('#card-menu li:first-child button'); await way(frame, refused ? 'through' : 'beside'); const s = await stats(game); console.log('hosted', { refused }, s.way, s.error); assert.ok(s.unlocked);
    await session.page.keyboard.press('Escape'); await game.step(1); await openSound(game, frame); await frame.click('[data-id=soundtest] button'); await loud(frame); if (refused) console.log('in the stream', await inStream(frame, () => frame.click('[data-id=soundtest] button'))); await played(frame, 2); const l = await lines(frame); console.log(l); assert.ok(await inView(frame), 'the lines are in the picture'); await shot('hosted-' + (refused ? 'refused' : 'media'));
    if (refused) assert.match(l.way, /data, blob/); else assert.equal(l.error, 'none'); assert.match(l.page, /in a frame/);
    const own = problems.filter((p) => !p.includes('Blocked pointer lock') && !(refused && /media/i.test(p) && /Content Security Policy/.test(p))); assert.deepEqual(own, []); assert.deepEqual(await game.errors(), []); if (refused) console.log('refused by the policy:', problems.length);
  } finally { await session.abort(); }
}
console.log('audio.unlock: ok');
