/**
 * The story on the reference phone, upright and on its side, by thumb: the opening, a talk gone on by tapping, a failure and its card, the log in the pause menu, a tile read and closed;
 * then the page loaded again: "Continue" goes on at the last checkpoint. PHONE=tall|wide one layout. Pictures: tests/out/missions/phone-*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { REGISTRY } from '../../src/systems.registry.js';
import { PHONES, runPhone } from './lib/phone.mjs';
import { pilot } from './missions.pilot.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const all = new Set([...MANIFEST, 'ui', 'landmarks', 'heat', 'police', 'combat', 'missions', 'economy']); const manifest = REGISTRY.map((r) => r.id).filter((id) => all.has(id));
const PLAY = '#card-menu li:first-child button';

for (const way of ['tall', 'wide'].filter((w) => !process.env.PHONE || process.env.PHONE === w)) {
  await runPhone(PHONES.pro[way], { task: 'missions.phone', page: 'index', world: 'data', quality: 'low', lang: way === 'tall' ? 'pt' : 'en', manifest, init: pilot }, async ({ game, touch, shot, page }) => {
    const state = () => game.cmd('missions.state'); const picture = async (n) => { await game.settle(); await game.render(); await shot(`phone-${way}-${n}`); };
    /** Frames until the mission is at a step (null: any) and can be played. */
    const until = (step = null, seconds = 20) => game.eval(([want, t]) => window.__pilot.until(() => { const c = window.__game.cmd['missions.state']().current; return c?.state === 'play' && (!want || c.step === want); }, t), [step, seconds]);
    const start = async () => { await touch.tap(PLAY); await page.waitForSelector('#card', { state: 'hidden' }); await game.eval(() => window.__pilot.take()); };
    /** A place that a thumb can hit, inside the view. */
    const reach = (sel) => page.locator(sel).evaluateAll((list) => list.filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, in: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 }; }));
    await start(); await game.step(45); await picture('0-caption');
    assert.ok(await until()); await game.step(150); await picture('1-opening'); assert.equal((await state()).current.step, 'walk');

    // The last twenty metres on foot, as he would come: no skip into the talk, which would put him on her toes.
    await game.eval(async () => { const g = window.__game; const c = window.__pilot.before(g.cmd['missions.state']().target, 20); await g.teleport(c.x, c.z, 0, c.y); }); assert.ok(await until('graca')); await game.eval(() => window.__pilot.until(() => { const t = window.__game.cmd['missions.state']().target; if (t) window.__pilot.walk({ x: t.x, z: t.z }); return window.__game.ctx.input.context === 'dialog'; }, 20)); await game.eval(() => window.__pilot.free());
    await game.step(40); await picture('2-talk'); const heads = await game.cmd('missions.heads'); assert.ok(heads?.every((h) => h.front && Math.abs(h.x) < 0.95 && Math.abs(h.y) < 0.8 && h.clear > 0.4), 'both in the picture ' + JSON.stringify(heads)); const line = () => game.eval(() => document.querySelector('#hud .words, #hud [class*=sub]')?.textContent ?? ''); const said = await line(); assert.equal(await game.eval(() => [...document.querySelectorAll('#hud .note:not(.out)')].filter((e) => /olegar|thumb|Arrasta|Drag|manípulo|stick/.test(e.textContent)).length), 0, 'no lesson about controls that are away');
    const v = page.viewportSize(); let taps = 0; while ((await state()).current?.step === 'graca' && taps < 12) { await touch.tap([v.width * 0.5, v.height * 0.3]); await game.step(3); taps++; }
    assert.ok(taps <= 7, `six lines, ${taps} taps (${said})`); assert.equal((await state()).current.step, 'van');

    await game.cmd('missions.fail', 'missions.fail.strayed'); await game.step(40); await picture('3-returned');
    const retry = page.locator('button:visible, [role=button]:visible').filter({ hasText: /Retry|Repetir/ }).first(); const b = await retry.boundingBox(); assert.ok(b.height >= 44 && b.width >= 44, JSON.stringify(b)); await touch.tap([b.x + b.width / 2, b.y + b.height / 2]);
    assert.ok(await until()); assert.equal((await state()).current.step, 'van');

    await game.eval(() => window.__game.ctx.systems.ui.openPause('missions')); await game.step(4); await picture('4-log'); assert.ok((await reach('#ui button, #card button')).length > 0); await game.eval(() => window.__game.ctx.systems.ui.closePause());
    await game.step(5); await game.cmd('missions.tile', 'notes1925'); await game.step(10); await picture('5-tile');
    for (const q of await reach('#missions .sheet button')) assert.ok(q.in && q.h >= 48, JSON.stringify(q)); await touch.tap('#missions .sheet button'); await game.step(5); assert.deepEqual((await state()).tiles, ['notes1925']);

    await game.eval(() => window.__game.ctx.game.autosave()); await page.reload(); await page.waitForFunction(() => window.__game?.ctx.game.phase === 'title', null, { timeout: 180000 }); await game.eval(() => window.__game.ready.then(() => null));
    await start(); assert.ok(await until()); await game.step(120); const s = await state(); assert.equal(s.current.state, 'play', s.reason); assert.equal(s.current.id, 'regresso'); assert.equal(s.current.step, 'van'); assert.deepEqual(s.tiles, ['notes1925']); await game.step(60); await picture('6-continued');
    console.log(`${way}: ${taps} taps through the talk; ok`);
  });
}
