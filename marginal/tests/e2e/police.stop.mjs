/**
 * The stop of GAME_DESIGN C11 as a player meets it: `index.html`, the real map, by keys and by thumb on both phone layouts; each beat with its outcome and its pictures.
 *   papers   a check while he drives: signal, "pull over" with the place, he brakes; the officer at the window, the card; papers; the patrol drives off
 *   fine     an offence twice: a word, then €60 from the wallet
 *   money    refused by one who goes by the book: alert 2 and why
 *   off      he drives off from the window: alert 2
 *   pocket   on foot with a firearm put away: he is searched, a fine, no arrest
 *   hand     on foot with it in his hand: "Drop the weapon!", he puts it away, and the bar begins
 *   cut      a pursuit on the real streets: one follows, another is before him at a junction
 *   spoken   (desktop) the lines of the officer with a voice: temper and figure come with them
 *   POLICE=desk,pro-tall,iphone-wide   which; STOP=papers,cut  some beats; HEAT_TIER=low|high. Pictures: tests/out/police/. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { CAR } from '../lib/police-words.mjs';
import { STRAIGHT, beats, begin, survey } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.POLICE?.split(','); const part = (name) => !only || only.includes(name); const some = process.env.STOP?.split(','); const quality = process.env.HEAT_TIER ?? 'low'; const { beat: every, end } = beats();

async function session(s, name) {
  const { page, game, touch, shot } = s; const beat = (id, fn) => (!some || some.includes(id) ? every(`${name} ${id}`, fn) : undefined);
  await begin(s); await game.setTime(16.5);
  await game.eval(() => {
    const T = window.__t; const { ctx, cmd } = window.__game; const { police } = ctx.systems; T.said = []; T.stops = []; T.cuts = []; T.temper = null; void cmd;
    ctx.events.on('police:order', () => { if (T.temper) { police.stop.temper = T.temper; if (police.stop.officer) police.stop.officer.temper = T.temper; } });
    ctx.events.on('speech', (e) => { if (e.kind === 'police') T.said.push({ key: e.key, temper: e.temper ?? null, body: Boolean(e.body?.character), words: ctx.t(e.key, e.vars) }); }); ctx.events.on('police:stop', (e) => T.stops.push({ ...e })); ctx.events.on('police:cut', ({ unit, x, z, spare }) => T.cuts.push({ id: unit.id, x, z, spare }));
  });
  /** What the panel and the card show, and what lies on them. */
  const see = () => game.eval(() => {
    const v = document.querySelector('#ui').getBoundingClientRect(); const b = document.querySelector('#heat-box').getBoundingClientRect(); const note = document.querySelector('#heat-note'); const ask = document.querySelector('#heat-ask'); const over = [];
    for (const o of document.querySelectorAll('#touch button, #hud [data-hud], #combat .lesson')) { if (!o.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue; const q = o.getBoundingClientRect(); if (q.width > 1 && b.width > 1 && b.height > 1 && b.left + 1 < q.right && q.left + 1 < b.right && b.top + 1 < q.bottom && q.top + 1 < b.bottom) over.push(o.dataset.touch ?? o.dataset.arm ?? o.dataset.hud ?? o.dataset.combat); }
    const l = document.querySelector('#combat .lesson');
    return { lesson: !l || l.hidden ? 'none' : l.checkVisibility({ visibilityProperty: true }) ? 'shown' : 'waits', note: note.hidden ? '' : note.className, text: note.hidden ? '' : note.textContent, why: document.querySelector('#heat-why').textContent, card: ask.hidden ? '' : ask.textContent, buttons: [...ask.querySelectorAll('button')].map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.answer, w: Math.round(r.width), h: Math.round(r.height), cut: e.scrollWidth > e.clientWidth + 1 }; }), over, inside: b.height < 2 || (b.left >= v.left && b.right <= v.right && b.top >= v.top && b.bottom <= v.bottom), rect: [b.left, b.top, b.right, b.bottom].map(Math.round) };
  });
  const look = async (id) => { await game.settle(); await game.step(1); await game.render(); await page.waitForTimeout(300); await shot(`stop-${name}-${id}`); const l = await survey(game); assert.deepEqual(l.bad, [], id + ': layout'); const v = await see(); assert.ok(v.inside, JSON.stringify(v)); assert.deepEqual(v.over, [], `${id}: ${JSON.stringify(v)}`); for (const b of v.buttons) assert.ok(b.h >= 47 && !b.cut, JSON.stringify(b)); return v; };
  const stage = (temper, o) => game.eval(async ([t, v]) => { const T = window.__t; T.temper = t; T.said.length = T.stops.length = 0; await T.stage(v); }, [temper, { ...STRAIGHT, ...o }]);
  const go = (seconds, test, every = 3) => game.eval(([n, f, e]) => window.__t.go(n, f ? new Function('S', `return () => (${f});`)(window.__game.ctx.systems) : undefined, e), [seconds, test, every]);
  const asked = async () => { assert.ok(await go(32, "S.police.stop?.phase === 'ask'"), JSON.stringify(await game.eval(() => window.__game.cmd['police.stats']()))); };
  const answer = async (id, i) => { if (touch) await touch.tap(`#heat-ask [data-answer=${id}]`); else await page.keyboard.press('Digit' + i); await game.step(2); };
  const over = () => go(16, '!S.police.stop'); const now = () => game.eval(() => ({ level: window.__game.ctx.systems.heat.level, paid: window.__t.paid(), stops: window.__t.stops, said: window.__t.said.map((e) => e.key), arrests: window.__t.heard('police:arrest').length, crimes: window.__t.heard('heat:crime').map((e) => e.kind) }));
  let foot = null; const pedal = async (key, on) => { if (touch) { if (on) foot = await touch.down(`[data-touch=${key === 'KeyW' ? 'throttle' : 'brake'}]`); else { await foot?.up(); foot = null; } } else await page.keyboard[on ? 'down' : 'up'](key); };

  await beat('papers', async () => {
    await stage('easy', { speed: 11, units: [['patrol', 24]] }); await pedal('KeyW', true); await go(0.5); assert.equal(await game.eval(() => window.__game.cmd['police.check']()), true); await go(1.2); const v = await look('order'); assert.equal(v.note, 'order', JSON.stringify(v)); assert.match(v.text, /\d+ m/); console.log('  ', v.text);
    assert.equal((await now()).level, 0); await pedal('KeyW', false); await pedal('KeyS', true); await go(6, 'Math.abs(S.player.speed) < 0.4'); await pedal('KeyS', false); await go(9, 'S.police.officers.some((o) => o.unit)'); await go(1.6); await look('walks'); await asked(); const c = await look('card'); assert.deepEqual(c.buttons.map((b) => b.id), ['papers', 'talk', 'money']); console.log('  ', c.card, c.rect.join()); await answer('papers', 1); assert.ok(await over()); const n = await now(); assert.equal(n.stops[0]?.act, 'pass'); assert.equal(n.paid, 0); assert.equal(n.level, 0); assert.ok(await go(24, "S.police.units.every((u) => u.mode !== 'stop') && !S.police.officers.some((o) => o.unit) && S.police.units.some((u) => u.v > 2)"), 'they get in'); assert.ok(await go(20, 'S.police.units.every((u) => u.d > 32)'), 'they drive off'); await look('gone'); assert.equal((await see()).card, '');
  });
  await beat('fine', async () => {
    await game.eval(() => { window.__t.was = window.__t.paid(); }); await stage('book', { units: [['patrol', 15]] }); await game.eval(() => { window.__game.ctx.systems.heat.add('speeding', { seen: true }); }); await asked(); const first = await see(); await answer('papers', 1); assert.ok(await over()); let n = await now(); assert.equal(n.stops[0].act, 'warn', first.card); const paid = n.paid;
    await stage('book', { units: [['patrol', 15]] }); await game.eval(() => { window.__game.ctx.systems.heat.add('redLight', { seen: true }); }); await asked(); const c = await look('fine'); assert.match(c.card, /60/); await answer('papers', 1); await go(5, 'S.heat.level === 0'); await look('fined'); assert.ok(await over()); n = await now(); assert.equal(n.stops[0].act, 'fine'); assert.equal(n.paid - paid, 60); assert.equal(n.level, 0); assert.equal(n.arrests, 0);
  });
  await beat('money', async () => { await stage('book', { units: [['patrol', 15]] }); await game.eval(() => { window.__game.ctx.systems.heat.add('redLight', { seen: true }); }); await asked(); await answer('money', 3); await go(8, 'S.heat.level === 2'); const v = await look('refused'); const n = await now(); assert.equal(n.level, 2); assert.ok(n.crimes.includes('bribe')); assert.ok(n.said.some((k) => k.startsWith('police.talk.book.refuse'))); void v; assert.match(await game.eval(() => document.querySelector('#heat-why').textContent), /2/); });
  await beat('off', async () => { await stage('nervous', { units: [['patrol', 15]] }); await game.eval(() => { window.__game.ctx.systems.heat.add('redLight', { seen: true }); }); await asked(); await pedal('KeyW', true); assert.ok(await go(9, 'S.heat.level === 2')); await pedal('KeyW', false); const n = await now(); assert.ok(n.crimes.includes('failToStop')); assert.equal((await see()).card, ''); await look('flight'); });
  const armed = (now) => game.eval((n) => { const { combat, player } = window.__game.ctx.systems; combat.give(player, 'pistol', 40); combat.select(player, n ? 'pistol' : null); }, now);
  await beat('pocket', async () => { let fined = false; for (let k = 0; k < 4 && !fined; k++) { await stage('book', { type: null, units: [['patrol', 13]] }); await armed(false); await game.eval(() => { window.__game.ctx.systems.heat.add('punch', { seen: true }); }); await asked(); const c = k ? await see() : await look('foot'); assert.match(c.card, touch && name === 'iphone-wide' ? /até 120/ : /up to €120/); if (!k) console.log('  ', c.card, 'lesson', c.lesson); const before = (await now()).paid; await answer('papers', 1); assert.ok(await over()); const n = await now(); assert.ok(n.paid - before <= 120, 'never more than the card said'); const lines = await game.eval(() => window.__t.said.filter((e) => e.key === 'police.both' || e.key.startsWith('police.talk')).map((e) => e.words)); assert.ok(lines.length); for (const l of lines) assert.doesNotMatch(l, CAR[name === 'iphone-wide' ? 'pt' : 'en']); if (!k) { console.log('  ', lines.join(' | ')); await game.eval(() => { window.__game.cmd['heat.set'](0); }); await go(8, '!S.police.stop'); await go(1.5); const after = await see(); if (c.lesson === 'waits') assert.equal(after.card || after.note || after.why ? 'waits' : 'shown', after.lesson, 'the lesson is back'); console.log('   lesson', c.lesson, '→', after.lesson); } assert.ok(['fine', 'warn'].includes(n.stops[0].act)); assert.equal(n.arrests, 0); if (n.said.some((q) => q.includes('.pocket'))) { fined = true; assert.equal(n.paid - before, 120); } } assert.ok(fined, 'found in four looks'); });
  await beat('hand', async () => {
    await stage('book', { type: null, units: [['patrol', 13]] }); await armed(true); await game.step(20); await game.eval(() => { window.__game.ctx.systems.heat.add('crash', { seen: true }); }); assert.ok(await go(8, 'S.police.stop?.drop > 0')); await go(0.6); const v = await look('drop'); assert.match(v.note, /^armed/); console.log('  ', v.text);
    if (touch) { await touch.tap('[data-arm=weapon]'); await game.step(2); await touch.tap('[data-pick=fists]'); } else await game.eval(() => { const { combat, player } = window.__game.ctx.systems; combat.select(player, null); }); await game.step(5); assert.ok(await go(16, 'S.police.holding > 0.4')); const b = await look('bar'); assert.equal(b.note, 'arrest'); const n = await now(); assert.equal(n.level, 1); assert.ok(n.crimes.includes('carried')); await game.eval(() => { window.__game.cmd['heat.set'](0); });
  });
  await beat('cut', async () => {
    // He drives through the town with one patrol behind him; another is in a side street that comes out on his way some hundred metres on. Nobody tells it where to go.
    const r = await game.eval(async () => {
      const T = window.__t; const g = window.__game; const { ctx } = g; const S = ctx.systems; const { roads } = ctx.world; const { nodes, edges } = roads; const spots = [];
      for (const [x, z, heading, tx, tz] of [[975, -484, 1.5, 1700, -700], [1911, -475, 1.5, 139, -45]]) {
        const START = { x, z, heading }; const near = roads.nearestEdge(x, z, { connected: true, heading, headingTol: 1.2 }); const at = roads.lanePoint(2 * near.edge + near.dir, 0, near.s); const way = roads.route({ x: at[0], z: at[1], heading: at[2] }, { x: tx, z: tz }); const on = new Set([...way.edges].map((q) => q >> 1)); let m = 0;
        for (const w of way.edges) { m += edges.length[w >> 1]; const n = roads.endNode(w); if (m < 170 || m > 420) continue; for (let k = nodes.adjStart[n]; k < nodes.adjStart[n + 1]; k++) { const de = nodes.adj[k] ^ 1; const e = de >> 1; const l = edges.length[e]; if (on.has(e) || !roads.isPermitted(de) || l < 25 || !roads.isConnected(e)) continue; const q = roads.lanePoint(de, 0, de & 1 ? Math.min(l - 4, 100) : Math.max(4, l - 100)); spots.push({ x: q[0], z: q[1], heading: q[2], a: m, START, to: [tx, tz] }); } }
      }
      if (!spots.length) return { spots: 0 }; let out = null;
      for (const o of spots) {
        const { START, to } = o; await T.stage({ ...START, speed: 11, units: [['patrol', 22]] }); T.hold(); T.cuts.length = 0; const u = S.police.spawnUnit('patrol', { x: o.x, z: o.z, heading: o.heading }); g.cmd['heat.set'](3, true); for (const q of S.police.units) q.mode = 'chase'; const d = S.traffic.spawnScripted(S.player.vehicle, { driver: S.player.vehicle.driver }); d.driveTo({ x: to[0], z: to[1] }, { speed: 50, lawful: false }); let there = null; let least = Infinity; let how = null;
        for (let i = 0; i < 330 && !there; i++) { if (i % 5 === 0) S.heat.sight(true, S.player.position.x, S.player.position.z); for (const q of S.police.units) if (q.mode === 'leave') q.mode = 'chase'; g.step(6); if (i % 8 === 0) await g.settle(); await Promise.resolve(); const h = S.player.heading; const c = S.player.position; const ahead = (u.x - c.x) * Math.sin(h) - (u.z - c.z) * Math.cos(h); least = Math.min(least, u.d); how = u.how; if (u.how === 'wait' && ahead > 12) there = { d: Math.round(u.d), ahead: Math.round(ahead), after: +(i / 10).toFixed(1) }; }
        let met = Infinity; let front = false; if (there) for (let i = 0; i < 160; i++) { g.step(6); if (i % 5 === 0) S.heat.sight(true, S.player.position.x, S.player.position.z); if (u.d < met) { met = u.d; const h = S.player.heading; const c = S.player.position; front = (u.x - c.x) * Math.sin(h) - (u.z - c.z) * Math.cos(h) > 0; } if (i % 8 === 0) await g.settle(); await Promise.resolve(); if (met < 16 && S.player.speed < 3) break; }
        d.stop(); d.release(); out = { spots: spots.length, a: Math.round(o.a), cuts: T.cuts.filter((c) => c.id === u.id).length, there, met: Math.round(met), front, how, follower: S.police.units.some((q) => q !== u && q.d < 60), speed: Math.round(S.player.speed) }; T.come(); if (there && met < 45) break;
      }
      return out;
    }); console.log('  ', JSON.stringify(r)); await game.render(); await page.waitForTimeout(250); await shot(`stop-${name}-cut`); assert.ok(r.there, 'nobody was there before him'); assert.ok(r.cuts > 0 && r.met < 45, 'and he came past'); assert.ok(r.follower, 'the other one stayed behind him'); await game.eval(() => { window.__game.cmd['heat.set'](0); window.__game.cmd['police.clear'](); });
  });
  if (!touch) await beat('spoken', async () => {
    await game.eval(() => { const g = window.__game; const T = window.__t; T.voiced = []; g.ctx.events.on('voice:line', (e) => T.voiced.push({ text: e.text, engine: e.engine, who: e.voice?.who ?? null, rate: e.voice?.rate })); g.ctx.config.set('voice.on', true); });
    for (const temper of ['bent', 'nervous']) { await stage(temper, { units: [['patrol', 15]] }); await game.eval(() => { window.__t.voiced.length = 0; window.__game.ctx.systems.heat.add('redLight', { seen: true }); }); await asked(); await answer('talk', 2); await over(); const v = await game.eval(() => ({ said: window.__t.said, voiced: window.__t.voiced })); const lines = v.said.filter((e) => e.key.startsWith('police.talk') || e.key === 'police.both'); assert.ok(lines.length >= 2 && lines.every((e) => e.temper === temper && e.body), JSON.stringify(lines)); assert.ok(v.voiced.length >= 2, JSON.stringify(v)); console.log('  ', JSON.stringify(v.voiced.slice(0, 3))); }
  });
  assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
}
if (part('desk')) await run({ task: 'police.stop', page: 'index', world: 'data', params: { roam: '1' }, quality, viewport: { width: 1280, height: 720 } }, (s) => session(s, 'desk'));
for (const [name, phone, lang] of [['pro-tall', PHONES.pro.tall, 'en'], ['iphone-wide', PHONES.iphone.wide, 'pt']]) if (part(name)) await runPhone(phone, { task: 'police.stop', page: 'index', world: 'data', params: { roam: '1' }, quality, lang }, (s) => session(s, name));
end();
