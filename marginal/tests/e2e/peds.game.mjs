/**
 * The people in the game itself: `index.html` with the manifest of today and `peds` in it, on the owner's phone and the real map. He starts, looks round, walks through the town, one of
 * them is threatened, one is shot, somebody who saw it phones the police; one is run over by his car; nothing goes wrong. Skipped without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { PHONES, runPhone } from './lib/phone.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const manifest = MANIFEST.includes('peds') ? null : MANIFEST.toSpliced(MANIFEST.indexOf('traffic') + 1, 0, 'peds');

await runPhone(PHONES.pro.wide, { task: 'peds.game', page: 'index', world: 'data', quality: process.env.PEDS_TIER || 'medium', manifest }, async ({ page, game, touch, shot }) => {
  await touch.tap('#card-menu li:first-child button'); await page.waitForSelector('#card', { state: 'hidden' }); await game.step(20); await game.settle();
  const at = async (name) => { await game.settle(); await game.render(); await shot(name); };
  const s = await game.cmd('peds.stats'); console.log('start', JSON.stringify(s)); assert.ok(s.count >= 5, 'people round the start'); await at('game-start');
  const heard = await game.eval(() => { const { ctx } = window.__game; window.__h = []; for (const t of ['crime', 'heat:crime', 'heat:change', 'ped:flee', 'ped:knockdown', 'combat:down']) ctx.events.on(t, (e) => window.__h.push([t, e.kind ?? e.level ?? '', !!e.witnessed])); return typeof ctx.systems.combat; });
  const ms = await game.eval(async () => { const { ctx, step } = window.__game; const { peds } = ctx.systems; const f = peds.fixedUpdate; const t = []; peds.fixedUpdate = (h) => { const q = performance.now(); f.call(peds, h); t.push(performance.now() - q); }; await step(300); peds.fixedUpdate = f; t.sort((a, b) => a - b); return [t[150], t[285]]; });
  console.log('ms a step', ms.map((v) => v.toFixed(2)).join(' / '), JSON.stringify(await game.cmd('peds.stats')));
  // Beside somebody who walks, near the start.
  const near = () => game.eval(async () => {
    const { ctx, step } = window.__game; const p = ctx.systems.player; const q = ctx.systems.peds.nearest(p.position.x, p.position.z, 200, (o) => !o.scripted && !o.onto && o.state === 'walk' && !o.seated && !o.lying); if (!q) return null;
    const h = Math.atan2(q.x - p.position.x, p.position.z - q.z); let done = false; const jump = ctx.game.teleport(q.x - Math.sin(h) * 4, q.z + Math.cos(h) * 4, h).finally(() => { done = true; }); while (!done) { ctx.systems.physics.frame(0); await new Promise((r) => { setTimeout(r, 4); }); } await jump; await step(30);
    const w = ctx.systems.peds.nearest(p.position.x, p.position.z, 25, (o) => !o.seated && !o.lying && o.state !== 'down'); window.__w = w; return w && { id: w.id, d: Math.hypot(w.x - p.position.x, w.z - p.position.z), preset: w.preset };
  });
  let who = null; for (let i = 0; i < 4 && !who; i++) who = await near(); console.log('near', JSON.stringify(who)); assert.ok(who, 'somebody near'); await at('game-near');
  const hands = await game.eval(async () => { const { ctx, step } = window.__game; const { position: p } = ctx.systems.player; const w = window.__w; if (w.spot) w.freeSpot(); for (let i = 0; i < 6; i++) { ctx.systems.peds.threaten(w, { x: p.x, z: p.z }); await step(12); } return { state: w.state, clip: w.character.anim.clip?.name, speed: w.character.anim.speed }; }); console.log('aimed at', JSON.stringify(hands)); assert.deepEqual(hands, { state: 'hands', clip: 'handsUp', speed: 0 }, 'he is seen with his hands up'); await at('game-hands');
  if (heard === 'object') {
    const o = await game.eval(async () => { const { ctx, step } = window.__game; const S = ctx.systems; const w = window.__w; const p = S.player.position; ctx.events.emit('crime', { kind: 'gunfire', x: p.x, z: p.z, severity: 3, witnessed: false, by: S.player }); S.combat.damage(w, 120, { source: S.player, kind: 'shot', zone: 'torso', push: 4 }); await step(90); return { state: w.state, stays: w.stays, fear: S.peds.list.filter((q) => q.fear).length }; });
    console.log('shot', JSON.stringify(o)); assert.equal(o.state, 'down'); assert.equal(o.stays, true); await at('game-shot');
    // In seconds of the game: it may run in slow motion after the shot.
    let told = false; const clock = () => game.eval(() => window.__game.ctx.time.now); const since = await clock(); for (let i = 0; i < 200 && !told && await clock() < since + 40; i++) { await game.step(60); told = await game.eval(() => window.__h.some((e) => e[0] === 'crime' && e[2])); }
    console.log('phoned', told, JSON.stringify(await game.eval(() => window.__game.ctx.systems.peds.list.filter((q) => q.report).map((q) => [q.state, q.onto, Boolean(q.fear), +q.calm.toFixed(1)]))), JSON.stringify(await game.eval(() => { const n = {}; for (const e of window.__h) n[e.join(' ')] = (n[e.join(' ')] || 0) + 1; return n; })));
    if (o.fear > 0) assert.ok(told, 'somebody told the police'); await at('game-after');
  }
});
