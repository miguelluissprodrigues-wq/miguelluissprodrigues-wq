/**
 * The police give him a chance (docs/systems/police.md, "Arrest"), by keys and by thumb on both phone layouts:
 *   order    level 1 on foot: he reads "Stop! Police!" with the time to choose and why; he stands, and it ends in a word
 *   bar      a hand on him: the bar fills; at half he runs, and it drains; a blow sends the officer reeling; he stands still: three seconds, then the slip
 *   armed    a weapon in his hand before an officer: he reads how to end it, and puts it away
 *   wheel    boxed in at the wheel: the bar, six seconds; he drives off before it is full
 *   search   out of sight: what is left is counted down
 *   CHANCE=desk,pro-tall,iphone-wide   which; HEAT_TIER=low|high. Pictures: tests/out/heat/chance-*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { STRAIGHT, beats, begin, survey } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.CHANCE?.split(','); const part = (name) => !only || only.includes(name); const quality = process.env.HEAT_TIER ?? 'low'; const { beat, end } = beats();

async function session(s, name) {
  const { page, game, touch, shot } = s; await begin(s); await game.setTime(16);
  const see = () => game.eval(() => {
    const e = document.querySelector('#heat-note'); const b = document.querySelector('#heat-box'); const v = document.querySelector('#ui').getBoundingClientRect(); const r = b.getBoundingClientRect(); const over = [];
    for (const o of document.querySelectorAll('#touch button, #hud [data-hud]')) { if (!o.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue; const q = o.getBoundingClientRect(); if (q.width > 1 && r.width > 1 && r.left + 1 < q.right && q.left + 1 < r.right && r.top + 1 < q.bottom && q.top + 1 < r.bottom) over.push(o.dataset.touch ?? o.dataset.arm ?? o.dataset.hud); }
    return { kind: e.hidden ? '' : e.className, text: e.textContent, why: document.querySelector('#heat-why').textContent, fill: Number(/scaleX\(([\d.]+)/.exec(e.querySelector('i').style.transform)?.[1] ?? 0), inside: r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom, over };
  });
  const look = async (id) => { await game.settle(); await game.step(1); await game.render(); await page.waitForTimeout(300); await shot(`chance-${name}-${id}`); const l = await survey(game); assert.deepEqual(l.bad, [], id + ': layout'); const v = await see(); assert.ok(v.inside, JSON.stringify(v)); assert.deepEqual(v.over, [], id); return v; };
  let stick = null;
  const runs = async (on) => { if (!touch) { if (on) { await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW'); } else { await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); } return; } if (!on) { await stick?.up(); stick = null; return; } const { width, height } = page.viewportSize(); const x = width * 0.22; const y = height * (height > width ? 0.82 : 0.72); stick = await touch.down([x, y]); await stick.move([x, y - 70]); };
  const stage = (o) => game.eval(async (v) => { const T = window.__t; await T.stage(v); if (!v.units) T.hold(); }, { ...STRAIGHT, ...o });
  const hand = () => game.eval(() => { const g = window.__game; const T = window.__t; const p = T.at(0, 1.1); g.cmd['heat.set'](2, true); g.cmd['police.officer']('foot', p.x, p.z, T.h - 1.57); });
  const holding = () => game.eval(() => window.__game.ctx.systems.police.holding);

  await beat(name + ' order', async () => {
    await stage({ type: null, units: [['patrol', 17]] }); await game.eval(() => { window.__game.ctx.systems.heat.add('crash', { seen: true }); }); await game.eval(() => window.__t.go(6, () => window.__t.heard('police:order').length > 0)); await game.step(50);
    const v = await look('order'); assert.equal(v.kind, 'order'); assert.ok(v.fill > 0.5 && v.fill < 0.95, JSON.stringify(v)); assert.match(v.text, /Pol[ií]c/); assert.ok(v.why.length > 8, 'why: ' + v.why); console.log('  ', v.text, '|', v.why);
    const over = await game.eval(() => window.__t.go(30, () => window.__game.ctx.systems.heat.level === 0)); assert.ok(over); assert.equal(await game.eval(() => window.__t.paid()), 0); assert.equal(await game.eval(() => window.__t.heard('police:arrest').length), 0); await look('warned');
  });

  await beat(name + ' bar', async () => {
    await stage({ type: null }); await hand(); await game.eval(() => window.__t.go(5, () => window.__game.ctx.systems.police.holding > 0.5, 2)); let v = await look('bar'); assert.equal(v.kind, 'arrest'); assert.ok(v.fill > 0.45 && v.fill < 0.7, JSON.stringify(v)); console.log('  ', v.text, '|', v.why);
    await runs(true); await game.eval(() => window.__t.go(1, () => false, 2)); const less = await holding(); assert.ok(less < 0.4, 'it drains: ' + less); await look('away'); await game.eval(() => window.__t.go(1.5, () => false, 2)); assert.equal(await holding(), 0); await runs(false); assert.equal(await game.eval(() => window.__t.heard('police:arrest').length), 0);
    await stage({ type: null }); await hand(); await game.eval(() => { window.__game.cmd['player.look'](window.__t.h + 1.57, -0.1); }); await game.eval(() => window.__t.go(5, () => window.__game.ctx.systems.police.holding > 0.55, 2));
    if (touch) await touch.tap('[data-touch=attack]'); else { await page.mouse.down(); await game.step(3); await page.mouse.up(); } await game.step(8); const shoved = await holding(); const reel = await game.eval(() => window.__game.ctx.systems.police.officers.some((o) => o.reel > 0)); assert.ok(shoved < 0.25 && reel, JSON.stringify([shoved, reel])); await look('shove');
    await stage({ type: null }); await hand(); const t = await game.eval(async () => { let n = 0; await window.__t.go(9, () => { n += 2 / 60; return window.__t.heard('police:arrest').length > 0; }, 2); return n; }); assert.ok(t > 2.8 && t < 4.2, `${t} s until the arrest`); await game.step(70); await page.waitForTimeout(500); assert.equal(await game.eval(() => Boolean(document.querySelector('[data-hud=slip]'))), true);
    if (touch) await touch.tap('[data-hud=slip] button'); else await page.click('[data-hud=slip] button'); await game.step(40); await game.eval(async () => { await window.__t.free(); window.__game.step(20); });
  });

  await beat(name + ' armed', async () => {
    await stage({ type: null }); await game.eval(() => { const g = window.__game; const T = window.__t; const S = g.ctx.systems; const p = T.at(13, 0.6); g.cmd['heat.set'](2, true); g.cmd['police.officer']('foot', p.x, p.z, T.h + 3.14); S.combat.give(S.player, 'pistol', 60); S.combat.select(S.player, 'pistol'); }); await game.step(20);
    const v = await look('armed'); assert.equal(v.kind, 'armed', JSON.stringify(v)); console.log('  ', v.text, '|', v.why); const line = v.why;
    if (touch) { await touch.tap('[data-arm=weapon]'); await game.step(2); await touch.tap('[data-pick=fists]'); } else await game.eval(() => { const S = window.__game.ctx.systems; S.combat.select(S.player, null); }); await game.step(20);
    const w = await see(); assert.notEqual(w.kind, 'armed'); assert.notEqual(w.why, line); await game.eval(() => { window.__game.ctx.systems.combat.disarm(window.__game.ctx.systems.player, { all: true }); });
  });

  await beat(name + ' wheel', async () => {
    await stage({ units: [['patrol', 9], ['patrol', 17, -3]] }); await game.eval(() => { window.__game.cmd['heat.set'](2, true); }); await game.eval(() => window.__t.go(20, () => window.__game.ctx.systems.police.holding > 0.45, 2)); const v = await look('boxed'); assert.equal(v.kind, 'arrest', JSON.stringify(v));
    const gas = touch ? await touch.down('[data-touch=throttle]') : await page.keyboard.down('KeyW'); await game.eval(() => window.__t.go(3, () => window.__game.ctx.systems.police.holding === 0, 2)); assert.ok(await holding() < 0.1, 'he drives off'); if (touch) await gas.up(); else await page.keyboard.up('KeyW'); assert.equal(await game.eval(() => window.__t.heard('police:arrest').length), 0);
  });

  await beat(name + ' search', async () => {
    await stage({ type: null }); await game.eval(() => { window.__game.ctx.systems.heat.add('carjack', { seen: true }); }); await game.step(20); const why = (await see()).why; await game.eval(() => window.__t.go(8)); const v = await look('search'); assert.match(v.why, /\d+ s/); console.log('  ', why, '|', v.why); await game.eval(() => { window.__game.cmd['heat.set'](0); }); await game.step(5); assert.equal((await see()).why, ''); assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
  });
}
if (part('desk')) await run({ task: 'heat.chance', page: 'index', world: 'data', quality, viewport: { width: 1280, height: 720 } }, (s) => session(s, 'desk'));
for (const [name, phone, lang] of [['pro-tall', PHONES.pro.tall, 'en'], ['iphone-wide', PHONES.iphone.wide, 'pt']]) if (part(name)) await runPhone(phone, { task: 'heat.chance', page: 'index', world: 'data', quality, lang }, (s) => session(s, name));
end();
