/**
 * People in the real town with everything that is drawn there: the player from the chase camera, on foot and at the wheel, twenty people on the forecourt
 * of the station, somebody beside a car; what a crowd costs on the phone's profile. Part names as arguments: `player crowd car cost`. Skipped without `data/`.
 * CHARACTERS_BEFORE=<folder with an older src/characters and characters.js> draws the same with that; the pictures are then called `before-…`.
 */
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { run } from './lib/browser.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.argv.slice(2); const part = (name) => !only.length || only.includes(name);
const old = process.env.CHARACTERS_BEFORE; const files = {}; const pre = old ? 'before-' : '';
if (old) { for (const f of await readdir(join(old, 'characters'), { recursive: true })) if (f.endsWith('.js')) files['src/characters/' + f] = await readFile(join(old, 'characters', f), 'utf8'); files['src/content/characters.js'] = await readFile(join(old, 'characters.js'), 'utf8'); }
const SYS = 'physics,environment,post,terrain,ocean,buildings,flora,vehicles,characters,streets,player';
const base = { task: 'characters.scene', sys: SYS, at: 'spawn.default', world: 'data', files, viewport: { width: 1280, height: 720 } };
const place = (game) => game.eval(() => { const { ctx } = window.__game; const p = ctx.game.start; return { x: p.x, z: p.z, heading: p.heading, y: ctx.systems.physics.groundAt(p.x, p.z) }; });

if (part('player')) await run({ ...base, quality: 'high', time: 17.5 }, async ({ page, game, shot }) => {
  await game.step(30); await game.settle(); await game.render(); await shot(pre + 'player-stand');
  await page.keyboard.down('KeyW'); await game.step(75); await game.render(); await shot(pre + 'player-walk'); await page.keyboard.down('ShiftLeft'); await game.step(70); await game.render(); await shot(pre + 'player-run');
  await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); await game.step(30);
  await game.eval(() => { const { ctx } = window.__game; const p = ctx.systems.player.position; window.__car = ctx.systems.vehicles.spawn('classic_a', { x: p.x + 2.4, z: p.z, heading: 0 }) ?? null; if (window.__car) window.__car.free = true; });
  await game.step(30); const seated = await game.eval(() => { const { ctx } = window.__game; return ctx.systems.player.enter(window.__car, { now: true }) ?? null; });
  await game.step(60); await game.render(); await shot(pre + 'player-wheel'); console.log('at the wheel:', JSON.stringify(seated), await game.eval(() => window.__game.ctx.systems.player.state));
});

if (part('crowd')) await run({ ...base, quality: 'high', time: 11 }, async ({ game, shot }) => {
  await game.settle(); const s = await place(game); const fx = Math.sin(s.heading); const fz = -Math.cos(s.heading);
  await game.cmd('characters.crowd', { n: 20, who: 'street', x: s.x, z: s.z, radii: [6, 10, 15], from: s.heading - Math.PI / 2 - 0.45, arc: 0.9 });
  await game.view({ x: s.x, y: s.y + 1.7, z: s.z, yaw: s.heading, pitch: -0.06 }); await game.settle(); await game.step(40); await game.render(); await shot(pre + 'street-twenty');
  const st = await game.stats(); const c = await game.cmd('characters.count'); console.log('twenty people', JSON.stringify(c), 'calls', JSON.stringify(st.calls), 'triangles', JSON.stringify(st.triangles), 'MB', st.gpuMB);
  if (!old) assert.ok(st.triangles.shadow <= 350000, 'shadow triangles ' + st.triangles.shadow);
  await game.cmd('characters.clear');
  await game.eval(([x, z, h]) => { const { ctx } = window.__game; ctx.systems.vehicles.spawn('hatch_a', { x, z, heading: h }); }, [s.x + fx * 6, s.z + fz * 6, s.heading + 1.2]);
  await game.cmd('characters.lineup', { who: ['casual', 'policePatrol', 'oldMan'].slice(0, old ? 1 : 3), n: old ? 1 : 3, x: s.x + fx * 4.2, z: s.z + fz * 4.2, heading: s.heading + Math.PI, gap: 1.1, seed: 12 }); await game.step(40); await game.render(); await shot(pre + 'beside-car');
});

if (part('cost') && !old) for (const quality of (process.env.CHARACTERS_TIER || 'high,medium,low').split(',')) await run({ ...base, sys: 'physics,debugworld,characters', quality, time: 13, viewport: { width: 932, height: 430 } }, async ({ game }) => {
  await game.settle(); const s = await place(game); await game.view({ x: s.x, y: s.y + 1.7, z: s.z, yaw: s.heading, pitch: -0.06 }); await game.step(4); await game.render(); const a = await game.stats();
  await game.cmd('characters.crowd', { n: 60, who: 'street', x: s.x, z: s.z, radii: [6, 14, 24, 45], from: s.heading - Math.PI / 2 - 0.6, arc: 1.2 }); await game.step(90); await game.render(); const b = await game.stats();
  const d = {}; for (const k of ['calls', 'triangles']) for (const p of ['main', 'shadow']) d[`${k}.${p}`] = (b[k][p] || 0) - (a[k][p] || 0);
  console.log(`sixty people on ${quality}:`, JSON.stringify(await game.cmd('characters.count')), JSON.stringify(d), 'MB', (b.gpuMB - a.gpuMB).toFixed(1));
  assert.ok(d['triangles.main'] < { high: 200000, medium: 140000, low: 26000 }[quality] && d['triangles.shadow'] < 90000 && d['calls.main'] < 40, JSON.stringify(d));
});
