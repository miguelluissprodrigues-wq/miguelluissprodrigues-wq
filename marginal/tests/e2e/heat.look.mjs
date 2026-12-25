/**
 * Pictures of the police in the game itself (`index.html`, the real map): every kind of officer beside its vehicle by day and by night, and a moment of
 * levels 4 and 5 (the lower ones: heat.game.mjs). Pictures: tests/out/heat/*.png, for a person to judge; checked here: nothing of it breaks, draw calls stay in the budget.
 *   HEAT_LOOK=kinds,levels,night   some parts only; HEAT_LEVELS=4,5; HEAT_TIER=high|low. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { run } from './lib/browser.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.HEAT_LOOK?.split(',');
const part = (name) => !only || only.includes(name);
const systems = [...new Set([...MANIFEST, 'heat', 'police'])];
const quality = process.env.HEAT_TIER ?? 'high';

await run({ task: 'heat.look', page: 'index', world: 'data', params: { roam: '1' }, quality, manifest: systems, viewport: { width: 1280, height: 720 } }, async ({ page, game, shot }) => {
  await page.click('#card-menu li:first-child button');
  await page.waitForSelector('#card', { state: 'hidden' });
  await game.step(20); await game.settle();
  // A teleport waits for solid ground, which physics looks for once in ten frames: without a loop somebody has to drive them.
  await game.eval(() => { const g = window.__game; const go = g.teleport; g.teleport = async (...a) => { let done = false; const p = go(...a).finally(() => { done = true; }); while (!done) { g.step(1); await new Promise((q) => setTimeout(q, 0)); } return p; }; });
  if (part('kinds')) {
    for (const [hour, name] of [[13, 'day'], ...(part('night') ? [[22.5, 'night']] : [])]) {
      await game.setTime(hour);
      const views = await game.eval(async () => {
        const g = window.__game; const { ctx } = g; const { police, vehicles, traffic, physics, player } = ctx.systems; const { world } = ctx;
        const a = world.anchor('meet.sprint_start') ?? world.anchor('spawn.default');
        await g.teleport(a.x, a.z, a.heading, a.y); await g.settle();
        g.cmd['police.clear'](); g.cmd['traffic.force'](0); traffic.clearArea(a.x, a.z, 60); window.release = police.suspend('look');
        window.stage = [];
        const h = a.heading; const at = (r, f) => ({ x: a.x + Math.cos(h) * r + Math.sin(h) * f, z: a.z + Math.sin(h) * r - Math.cos(h) * f });
        const out = [];
        ['patrol', 'traffic', 'detective', 'intervention'].forEach((kind, i) => {
          const p = at(-10 + i * 6, 14);
          const u = police.spawnUnit(kind, { ...p, y: physics.groundAt(p.x, p.z, a.y + 2), heading: h + Math.PI * 0.82 });
          u.mode = 'free'; u.siren = true;
          for (const [k, d] of [[-1.7, 3.4], [-2.6, 3.7]].slice(0, kind === 'traffic' ? 1 : 2)) { const q = at(-10 + i * 6 + k, 14 - d); g.cmd['police.officer'](kind, q.x, q.z, h + Math.PI); }
          out.push(kind);
        });
        const f = at(12, 10); g.cmd['police.officer']('foot', f.x, f.z, h + Math.PI);
        const me = at(-1, -4); g.cmd['player.place'](me.x, me.z, h);
        const c = at(0.5, -1.5); window.cam = { x: c.x, y: a.y + 2.6, z: c.z, yaw: h, pitch: -0.12 }; window.at = at; window.h = h; window.ay = a.y;
        return out;
      });
      assert.equal(views.length, 4);
      await game.step(50);
      await game.eval(async () => { await window.__game.settle(); });
      for (const [k, r, f, turn, pitch] of name === 'day' ? [['all', 1, -3, 0, -0.1], ['left', -10.5, 4.6, 0.12, -0.12], ['mid', -1, 4.6, 0.1, -0.12], ['right', 8, 4.2, 0.1, -0.1]] : [['all', 1, -3, 0, -0.1]]) {
        await game.eval(([r2, f2, t, p]) => { const q = window.at(r2, f2); return window.__game.view({ x: q.x, y: window.ay + 2, z: q.z, yaw: window.h + t, pitch: p }); }, [r, f, turn, pitch]);
        await game.settle(); await game.step(2); await game.render(); await shot(`${quality === 'high' ? '' : quality + '-'}kinds-${name}-${k}`);
      }
      await game.eval(() => window.__game.view(null));
      await game.eval(() => { window.__game.cmd['police.clear'](); window.release(); });
    }
  }
  if (part('levels')) {
    // Levels 4 and 5 by day and by night: vans, a road block with spikes, the helicopter with its light; at 5 also the streets round him closed.
    for (const level of (process.env.HEAT_LEVELS ?? '4,5').split(',').map(Number)) for (const [hour, name] of [[17, 'day'], [22.5, 'night']]) {
      await game.setTime(hour);
      const r = await game.eval(async (lvl) => {
        const g = window.__game; const { ctx } = g; const S = ctx.systems; const { roads } = ctx.world;
        g.cmd['police.clear'](); g.cmd['heat.set'](0); await g.teleport(1660, -394, 1.55); await g.settle(); g.cmd['traffic.force'](0); S.traffic.clearArea(1660, -394, 700);
        const e = roads.nearestEdge(1660, -394, { connected: true, heading: 1.55, headingTol: 1.2 }); const p = roads.lanePoint(2 * e.edge + e.dir, 0, e.s);
        S.freedrive.drive('coupe_a', { x: p[0], z: p[1], heading: p[2] }); g.step(5); const car = S.player.vehicle; car.setSpeed(16);
        for (const [k, b, s] of [['patrol', 14, 0], ['intervention', 24, 0], ['detective', 13, 3.2]]) S.police.spawnUnit(k, { x: p[0] - Math.sin(p[2]) * b + Math.cos(p[2]) * s, z: p[1] + Math.cos(p[2]) * b + Math.sin(p[2]) * s, heading: p[2] }).vehicle.setSpeed(16);
        g.cmd['heat.set'](lvl, true); g.cmd['vehicles.driveTo'](car.id, 2560, -185, { speed: 60, analogue: true });
        // For the picture nobody pushes or encloses him: he would be standing among them with a slip in his hand.
        const { RESPONSE } = await import(new URL('src/content/police.js', document.baseURI).href); Object.assign(RESPONSE[lvl], { box: false, pit: false });
        const walk = async (seconds, until) => { for (let i = 0; i < seconds * 10; i++) { g.step(6); if (i % 6 === 0) await g.settle(); if (until()) return true; } return false; };
        await walk(26, () => S.police.helicopter && Math.hypot(S.police.helicopter.x - S.player.position.x, S.police.helicopter.z - S.player.position.z) < 40 && (lvl < 5 || S.police.blocks.some((b) => b.exit)));
        g.cmd['police.block'](75); g.step(12); window.walk = walk; const q = S.police.blocks.at(-1); return { heli: Boolean(S.police.helicopter), block: q && [q.x, q.z, q.width], blocks: g.cmd['police.stats']().blocks, units: g.cmd['police.stats']().units.map((u) => u.kind + ' ' + u.mode), level: S.heat.level };
      }, level);
      console.log(level, name, JSON.stringify(r)); if (level === 5) assert.ok(r.blocks.some((b) => b.exit), 'a street round him is closed');
      assert.ok(r.heli && r.level === level, 'the helicopter is over him');
      await game.step(2); await game.render(); await game.render(); await shot(`${quality === 'high' ? '' : quality + '-'}level-${level}-${name}`);
      const s = await game.stats(); console.log('level', level, name, JSON.stringify([s.calls, s.triangles, s.gpuMB, s.ms.police]));
      if (quality === 'low') { const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0); assert.ok(sum(s.calls) <= 150 && sum(s.triangles) <= 4e5, JSON.stringify(s)); } else assert.ok(s.calls.main <= 450 && s.calls.shadow <= 200 && s.triangles.main <= 2.2e6, JSON.stringify(s));
      const at = await game.eval(() => {                         // from the side: the helicopter and its light; then the block from before it
        const { player, police } = window.__game.ctx.systems; const p = player.position; const h = police.helicopter; const b = police.blocks.at(-1); const x = police.blocks.find((o) => o.exit);
        return { x: x && { x: x.x, y: x.y, z: x.z, heading: x.heading }, p: { ...p }, h: h && { x: h.x, y: h.y, z: h.z }, b: b && { x: b.x, y: b.y, z: b.z, heading: b.heading } };
      });
      if (at.h) { const x = at.h.x - 24; const z = at.h.z + 14; const y = at.h.y - 13; await game.view({ x, y, z, yaw: Math.atan2(at.h.x - x, z - at.h.z), pitch: 0.36 }); await game.settle(); await game.render(); await shot(`${quality === 'high' ? '' : quality + '-'}level-${level}-${name}-helicopter`); }
      for (const [b, what] of [[at.b, 'block'], [at.x, 'exit']]) if (b) { const s2 = Math.sin(b.heading); const c2 = Math.cos(b.heading); await game.view({ x: b.x - s2 * 19 - c2 * 1.5, y: b.y + 3.4, z: b.z + c2 * 19 - s2 * 1.5, yaw: b.heading, pitch: -0.14 }); await game.settle(); await game.render(); await shot(`${quality === 'high' ? '' : quality + '-'}level-${level}-${name}-${what}`); }
      await game.eval(() => { window.__game.view(null); window.__game.cmd['heat.set'](0); window.__game.cmd['police.clear'](); });
    }
  }
});
console.log('heat.look: done');
