/**
 * What somebody who wants to see how guns work does in his first minute, by real touches on both phone layouts and by mouse: title, Free roam, and he has the whole kit, put away.
 *   card     the card with the controls comes, has room, ticks off what he does, goes, and does not come again
 *   <id>     each firearm: picked from the row, aimed, fired at somebody at 9 m, met where the mark is, loaded again, put away
 *   wheel    from the window: fire and weapon buttons, the row holds what can be fired there
 *   story    New game: no firearm on the quay before mission 1 is done, then the pistol, told, taken by a tap
 *   GUNS=desk,pro-tall,iphone-wide,story   which; GUNS_TIER=low|high. Pictures: tests/out/combat/guns-*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { WEAPONS } from '../../src/content/weapons.js';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { STRAIGHT, beats, begin, light, survey } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.GUNS?.split(','); const part = (name) => !only || only.includes(name); const quality = process.env.GUNS_TIER ?? 'low';
const GUNS = ['pistol', 'revolver', 'smg', 'shotgun', 'rifle']; const { beat, end } = beats();

const combat = (game) => game.cmd('combat.state');
const look = async ({ game, page, shot }, name) => { await game.settle(); await game.step(1); await game.render(); await page.waitForTimeout(350); await shot('guns-' + name); const s = await survey(game);
  // The strip of `ui` with all six weapons reaches, for its second and a half, under a long subtitle on a desktop: theirs to mend (docs/systems/combat.md, "Needs from others").
  const bad = s.bad.filter((b) => b !== 'subtitles over weapon'); if (bad.length < s.bad.length) console.log('   known:', name, 'subtitles over weapon'); assert.deepEqual(bad, [], name + ': layout'); return s; };
/** The card and the row against the buttons under the thumbs and the edges. */
const clear = (game, css) => game.eval((q) => {        // the row may lie over the display for the moment, never over a button
  const e = document.querySelector(q); const r = e.getBoundingClientRect(); const bad = []; if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) bad.push('beyond the edge');
  for (const b of document.querySelectorAll(q.includes('row') ? '#touch button' : '#touch button, #hud [data-hud]')) { if (e.contains(b) || !b.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue; const o = b.getBoundingClientRect(); if (o.width > 1 && r.left + 1 < o.right && o.left + 1 < r.right && r.top + 1 < o.bottom && o.top + 1 < r.bottom) bad.push(b.dataset.touch ?? b.dataset.arm ?? b.dataset.hud); }
  if (e.scrollWidth > e.clientWidth + 1) bad.push('too wide'); return bad;
}, css);

async function session(s, name) {
  const { page, game, touch } = s; const tap = (q) => (touch ? touch.tap(q) : page.click(q));
  await beat(name + ' start', async () => {
    await light(s); const q = '#card-menu [data-id=roam]'; await page.waitForSelector(q); await begin({ light: true, game, page: { click: () => page.click(q), waitForSelector: (...a) => page.waitForSelector(...a) }, touch: touch && { tap: () => touch.tap(q) } });
    assert.equal(await game.eval(() => window.__game.ctx.game.roaming), true, 'free roam');
    const c = await combat(game); assert.deepEqual(c.owned, GUNS); assert.equal(c.arm, null, 'put away');
    await game.step(60); assert.equal(await page.isVisible('#combat .lesson'), true, 'the card'); assert.deepEqual(await clear(game, '#combat .lesson'), []); const v = await look(s, name + '-card'); if (touch) assert.ok(v.touch.includes('weapon'));
  });
  await beat(name + ' guns', async () => {
    await game.setTime(16);
    for (const id of GUNS) {
      await game.eval(async (v) => { const T = window.__t; await T.stage({ ...v, type: null }); T.hold(); const S = window.__game.ctx.systems; S.combat.arsenal(); const q = T.at(9, 1.2); window.foe?.handle.remove(); window.foe?.character.dispose(); const c = S.characters.create({ seed: 41, preset: 'worker' }); c.object3D.position.set(q.x, S.physics.groundAt(q.x, q.z), q.z); c.object3D.rotation.y = -(T.h + Math.PI); const t = window.foe = { position: c.object3D.position, height: c.height, character: c, threat: true, hits: 0, hurt() { this.hits++; return false; } }; t.handle = S.combat.targets.add(t); window.__game.step(20); }, STRAIGHT);
      if (touch) { await tap('[data-arm=weapon]'); await game.step(2); assert.deepEqual(await clear(game, '#touch .arm-row'), []); if (id === 'pistol') { await game.render(); await page.waitForTimeout(200); await s.shot('guns-' + name + '-row'); } await tap(`[data-pick=${id}]`); } else for (let i = 0; i < 8 && (await combat(game)).arm?.id !== id; i++) { await page.keyboard.press('KeyQ'); await game.step(4); }
      await game.step(30); assert.equal((await combat(game)).arm?.id, id, 'in his hand');
      const sight = () => (touch ? null : game.eval(() => { const f = window.foe; window.__t.sight(f.position.x, f.position.y + 1.2, f.position.z); }));
      if (touch) await tap('[data-arm=aim]'); else await page.mouse.down({ button: 'right' }); await game.step(24); await sight(); if (id === 'pistol') await look(s, name + '-aim');
      const finger = touch ? await touch.down('[data-touch=attack]') : (await page.mouse.down(), null); let seen = false;
      for (let i = 0; i < 30; i++) { await game.step(2); await sight(); if (!seen && await game.eval(() => window.__t.heard('combat:shot').length > 0)) { seen = true; await look(s, `${name}-${id}`); } }
      if (finger) await finger.up(); else await page.mouse.up(); await game.step(4);
      const r = await game.eval(() => ({ shots: window.__t.heard('combat:shot').length, hits: window.foe.hits, wounds: window.foe.character.injury?.wounds.length ?? null })); console.log('  ', id, JSON.stringify(r)); assert.ok(r.shots > 0 && r.hits >= Math.min(r.shots, 1) && r.hits >= r.shots * 0.6, JSON.stringify(r));
      if (touch) await tap('[data-arm=reload]'); else await page.keyboard.press('KeyR'); await game.step(200); const { arm } = await combat(game); assert.ok(arm.clip === WEAPONS[id].clip || WEAPONS[id].single, JSON.stringify(arm));
      if (!touch) await page.mouse.up({ button: 'right' }); await game.step(5);
    }
    await game.step(180); assert.equal(await page.isVisible('#combat .lesson'), false, 'the card has gone');
    if (touch) { await tap('[data-hud=weapon] .chip'); await game.step(2); assert.equal(await page.isVisible('#touch .arm-row'), true, 'the box opens the row, too'); await tap('[data-pick=fists]'); await game.step(5); assert.equal((await combat(game)).arm, null); assert.equal(await page.isVisible('[data-arm=weapon]'), true, 'the button stays'); }
  });
  await beat(name + ' wheel', async () => {
    if (!touch) { await page.mouse.up(); await page.mouse.up({ button: 'right' }); }
    await game.eval(async (v) => { const T = window.__t; await T.stage({ ...v, type: 'hatch_a' }); T.hold(); window.__game.ctx.systems.combat.arsenal(); }, STRAIGHT); await game.step(40);
    assert.equal(await page.isVisible('#combat .lesson'), true, 'a card for the wheel'); assert.deepEqual(await clear(game, '#combat .lesson'), []); await look(s, name + '-wheel');
    if (touch) { await tap('[data-arm=weapon]'); await game.step(2); assert.deepEqual(await clear(game, '#touch .arm-row'), []); assert.deepEqual(await page.$$eval('[data-pick]', (l) => l.map((e) => e.dataset.pick)), ['pistol', 'smg']); await tap('[data-pick=smg]'); }
    const finger = touch ? await touch.down('[data-arm=fire]') : (await page.mouse.down(), null); await game.step(40); if (finger) await finger.up(); else await page.mouse.up(); assert.ok(await game.eval(() => window.__t.heard('combat:shot').length > 0));
    assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
  });
}

/** New game: the quay is empty until mission 1 is done; then the case with the pistol lies there, is told and marked, and he takes it by a tap. */
async function story(s) {
  const { game, page, touch } = s;
  await beat('story quay', async () => {
    await begin(s); const there = () => game.eval(async () => { const g = window.__game; const a = g.ctx.world.anchor('meet.fish_quay'); await g.teleport(a.x, a.z, a.heading ?? 0); await g.settle(); g.step(150); const S = g.ctx.systems; return { guns: S.combat.pickups.list.filter((p) => p.item === 'pistol').map((p) => ({ id: p.id, x: p.x, z: p.z })), owned: g.cmd['combat.state']().owned, mark: S.ui.markers().some((m) => (m.id ?? m[0]) === 'combat.first') }; });
    const early = await there(); assert.deepEqual(early.guns, []); assert.deepEqual(early.owned, []);
    await game.eval(() => { const g = window.__game; window.notes = []; g.ctx.events.on('ui:notify', (e) => window.notes.push(e.text)); g.cmd['missions.leave'](); g.cmd['missions.pass']('regresso'); }); const now = await there(); assert.equal(now.guns.length, 1, JSON.stringify(now)); const [p] = now.guns; assert.equal(p.id, 'quay.pistol'); assert.ok((await game.eval(() => window.notes)).includes('combat.lies')); await look(s, 'story-told');
    await game.eval((q) => { const g = window.__game; g.cmd['player.place'](q.x + 1.2, q.z, -1.57); g.cmd['player.look'](-1.57, -0.3); g.step(30); }, p); await look(s, 'story-case'); await touch.tap('[data-touch=interact]'); await game.step(100); assert.deepEqual((await combat(game)).owned, ['pistol']); assert.equal(await page.isVisible('#combat .lesson'), true, 'the card'); await look(s, 'story-armed'); assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
  });
}

if (part('desk')) await run({ task: 'combat.guns', page: 'index', world: 'data', quality, params: { roam: '0' }, viewport: { width: 1280, height: 720 } }, (s) => session(s, 'desk'));
for (const [name, phone, lang] of [['pro-tall', PHONES.pro.tall, 'en'], ['iphone-wide', PHONES.iphone.wide, 'pt']]) if (part(name)) await runPhone(phone, { task: 'combat.guns', page: 'index', world: 'data', quality, lang, params: { roam: '0' } }, (s) => session(s, name));
if (part('story')) await runPhone(PHONES.pro.tall, { task: 'combat.guns', page: 'index', world: 'data', quality, params: { roam: '0' } }, story);
end();
