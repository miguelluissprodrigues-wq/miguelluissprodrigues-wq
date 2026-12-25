/**
 * Ten minutes of play as they come, with nothing begun by hand: he walks from the station through the old town to the bay, takes a car along the Marginal to Estoril and back, talks to whom he meets and joins what he comes
 * upon for a moment. Counted: what begins, whom he gets to know, whether anything appears or vanishes in view (asked again here, with a ray of its own), what a frame costs.
 *   ACT_SEED=1   another town      ACT_MINUTES=10
 * SKIPPED without `data/`. Pictures: tests/out/activities/walk-<n>.png
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { REGISTRY } from '../../src/systems.registry.js';
import { run } from './lib/browser.mjs';
import { player } from './activities.player.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const all = new Set([...MANIFEST, 'activities']); const manifest = REGISTRY.map((r) => r.id).filter((id) => all.has(id)); const minutes = Number(process.env.ACT_MINUTES ?? 10);

await run({ task: 'activities.walk', page: 'index', world: 'data', quality: process.env.ACT_TIER ?? 'low', manifest, viewport: { width: 640, height: 360 }, init: player, params: process.env.ACT_SEED ? { seed: process.env.ACT_SEED } : {} }, async ({ page, game, shot }) => {
  page.on('console', (m) => { if (m.type() === 'error') console.log('PAGE', m.text().slice(0, 300)); });
  await page.click('#card-menu li:first-child button'); await page.waitForSelector('#card', { state: 'hidden' }); await page.exposeFunction('__shot', async (name) => { await shot(name); }); await game.setTime(10.5);
  await game.eval((minutes) => {
    const g = window.__game; const { ctx } = g; const S = ctx.systems; const A = window.__act; A.take(); const w = window.__walk = { seconds: 0, ms: [], popped: [], done: false, legs: 0, error: null }; const P = S.peds; const real = P.spawnScripted; const seen = (p) => { const c = ctx.camera; const dx = p.x - c.position.x; const dz = p.z - c.position.z; const l = Math.hypot(dx, dz); const e = c.matrixWorld.elements; const y = ctx.world.heightAt(p.x, p.z) + 1.2; const dy = y - c.position.y; const depth = -(e[8] * dx + e[9] * dy + e[10] * dz); const side = Math.abs(e[0] * dx + e[1] * dy + e[2] * dz); if (l > 120 || depth <= 0 || side > depth * Math.tan((c.fov * Math.PI) / 360) * c.aspect) return false; const d = { x: dx, y: dy, z: dz }; return !S.physics.raycast({ ...c.position }, d, Math.hypot(dx, dy, dz) - 0.7, S.physics.GROUPS.STATIC | S.physics.GROUPS.TERRAIN); };
    P.spawnScripted = (preset, o) => { if (/^activities/.test(o.name ?? '') && seen(o)) w.popped.push([o.name, Math.round(o.x), Math.round(o.z)]); return real.call(P, preset, o); };
    const u = S.activities.update; S.activities.update = (h) => { const t = performance.now(); u(h); w.ms.push(performance.now() - t); };
    /** One step of the clock counts. */ const step = g.step; g.step = (n = 1, dt) => { const t = ctx.time.now; const r = step(n, dt); w.seconds += ctx.time.now - t; return r; };
    const out = () => w.seconds > minutes * 60; const met = () => A.heard.filter((e) => e[0] === 'acquaintance:met').length;
    const greet = async () => { const L = g.cmd['activities.locals'](); for (const [id, l] of L.here) { if (L.of(id).met || S.player.vehicle) continue; const p = l.actor.position; if (Math.hypot(p.x - S.player.position.x, p.z - S.player.position.z) > 45) continue; if (await A.use(() => l.actor.position, '.talk', 30)) { await A.frames(6); await A.beat('walk-met-' + id); const b = document.querySelector('#activities .talk.on') && [...document.querySelectorAll('#activities [data-answer]')].at(-1); b?.click(); await A.frames(5); } } };
    const busy = async () => { const s = S.activities.active(); if (!s || s.joined || S.player.vehicle || w.last === s.id + met()) return; const p = S.player.position; if (Math.hypot(s.x - p.x, s.z - p.z) > 100) return; w.last = s.id + met(); await A.walkTo(() => S.activities.active(), () => { const a = S.activities.active(); return !a || a.id !== s.id || Math.hypot(a.x - S.player.position.x, a.z - S.player.position.z) < 5; }, 30, { sprint: true }); await A.frames(60); await A.beat('walk-' + s.id); };
    const walk = async (id) => { const a = typeof id === 'string' ? ctx.world.anchor(id) : id; w.legs++; for (let i = 0; i < 40 && !out(); i++) { let near = false; await A.walkTo(() => a, () => { near = Math.hypot(a.x - S.player.position.x, a.z - S.player.position.z) < 5; return near || out(); }, 7); await greet(); await busy(); if (near) return; } };
    const drive = async (id) => { const a = ctx.world.anchor(id); w.legs++; await A.drive(a, out, 150, { speed: 50, lawful: true, r: 25 }); };
    void (async () => { try { while (!out()) { await walk('meet.oldtown_square'); await walk('meet.view_bay'); await walk('meet.fish_quay'); await walk('meet.view_bay'); await walk('meet.sprint_start'); if (out()) break; await A.car('hatch_a'); await drive('meet.drop_layby'); await drive('activity.taxi_estoril'); await drive('meet.drop_beach'); S.player.leave(); await A.frames(60); await walk('meet.beach_tamariz'); await walk('meet.estoril_gardens'); await A.car('hatch_a'); await drive('meet.station'); S.player.leave(); await A.frames(60); } } catch (e) { w.error = String(e?.stack ?? e); } w.done = true; })();
  }, minutes);
  for (let told = 0; ;) { await new Promise((r) => { setTimeout(r, 5000); }); const w = await game.eval(() => ({ seconds: window.__walk.seconds, done: window.__walk.done, error: window.__walk.error, legs: window.__walk.legs, heard: window.__act.heard.length })); if (w.seconds - told > 60) { told = w.seconds; console.log(Math.round(w.seconds) + ' s', JSON.stringify(w)); } if (w.done) { assert.equal(w.error, null); break; } }
  const r = await game.eval(() => { const w = window.__walk; const ms = w.ms.sort((a, b) => a - b); return { seconds: w.seconds, popped: w.popped, mean: ms.reduce((a, b) => a + b, 0) / ms.length, p95: ms[Math.floor(ms.length * 0.95)], max: ms.at(-1), heard: window.__act.heard.filter((e) => e[0].startsWith('a')), log: window.__game.cmd['activities.log']().filter((l) => l.seen) }; });
  const kinds = new Set(r.heard.filter((e) => e[0] === 'activity:start').map((e) => e[1].id)); const met = r.heard.filter((e) => e[0] === 'acquaintance:met').map((e) => e[1].id);
  console.log(`${Math.round(r.seconds)} s: ${[...kinds].join(', ')}; met ${met.join(', ')}; ms a frame ${r.mean.toFixed(3)}, 95 % ${r.p95.toFixed(3)}, most ${r.max.toFixed(1)}`); console.log(JSON.stringify(r.heard)); console.log('in view', JSON.stringify(r.popped), JSON.stringify(r.log));
  const order = r.heard.filter((e) => e[0] === 'activity:start').map((e) => e[1].id); for (let i = 1; i < order.length; i++) assert.notEqual(order[i], order[i - 1]); assert.deepEqual(r.popped, []); assert.deepEqual(r.log, []); if (minutes >= 10) { assert.ok(kinds.size >= 4, 'four kinds at least'); assert.ok(met.length >= 2, 'two acquaintances'); }
});
