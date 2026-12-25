/**
 * Five minutes of pursuit through Cascais and Estoril in the game itself, on the real map with its traffic: two at level 3, then level 4, then level 5. The
 * player's car is driven by a scripted driver who runs from place to place. All the while: nobody is put anywhere, nobody turns on the spot, nobody
 * comes into being in view, nobody stands useless for long. Prints what it costs: calls, triangles, tick, time of `police`.
 *   HEAT_TIER=low|high, HEAT_SECONDS=300. Pictures: tests/out/heat/pursuit-*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { run } from './lib/browser.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const quality = process.env.HEAT_TIER ?? 'low'; const SECONDS = Number(process.env.HEAT_SECONDS ?? 300);
const PLACES = [[1911, -475], [2560, -185], [1700, -700], [975, -484], [139, -45], [-49, 215], [-224, -233], [224, -131]];

await run({ task: 'heat.pursuit', page: 'index', world: 'data', params: { roam: '1' }, quality, manifest: [...new Set([...MANIFEST, 'heat', 'police'])], viewport: { width: 1280, height: 720 } }, async ({ page, game, shot }) => {
  await page.click('#card-menu li:first-child button');
  await page.waitForSelector('#card', { state: 'hidden' });
  await game.step(20); await game.settle(); await game.setTime(17.5);
  // A teleport waits for solid ground, which physics looks for once in ten frames: without a loop somebody has to drive them.
  await game.eval(() => { const g = window.__game; const go = g.teleport; g.teleport = async (...a) => { let done = false; const p = go(...a).finally(() => { done = true; }); while (!done) { g.step(1); await new Promise((q) => setTimeout(q, 0)); } return p; }; });
  await game.eval(async ([places]) => {
    const g = window.__game; const { ctx } = g; const S = ctx.systems; const { roads } = ctx.world;
    const T = window.__p = { jumps: [], spins: [], popped: [], arrests: 0, blocks: 0, spawned: 0, seconds: 0, seen: 0, near: 0, idle: 0, unitSeconds: 0, police: [], tick: [], km: 0, kinds: {}, wrecked: 0, next: 0 };
    const seen = (x, y, z) => {
      const c = ctx.camera; c.updateMatrixWorld(true); const v = c.position.clone().set(x, y + 0.9, z); const d = v.distanceTo(c.position);
      if (d > 170 || v.clone().applyMatrix4(c.matrixWorldInverse).z > 0) return false; v.project(c); if (Math.abs(v.x) > 0.98 || Math.abs(v.y) > 0.98) return false;
      const f = c.position; return !S.physics.raycast({ x: f.x, y: f.y, z: f.z }, { x: x - f.x, y: y + 0.9 - f.y, z: z - f.z }, d - 3, S.physics.GROUPS.STATIC | S.physics.GROUPS.TERRAIN);
    };
    ctx.events.on('police:spawn', ({ unit }) => { T.spawned++; T.kinds[unit.kind] = (T.kinds[unit.kind] ?? 0) + 1; if (!T.quiet && seen(unit.x, unit.y, unit.z)) T.popped.push([unit.kind, Math.round(unit.x), Math.round(unit.z), Math.round(unit.d)]); });
    ctx.events.on('police:block', () => { T.blocks++; }); ctx.events.on('police:arrest', () => { T.arrests++; T.taken = true; });
    const was = new Map();
    T.begin = async (x, z) => {
      T.quiet = true; T.driver?.release(); /* his last car stays behind without a driver, as in the game */ const e = roads.nearestEdge(x, z, { connected: true }); const p = roads.lanePoint(2 * e.edge + e.dir, 0, e.s);
      S.freedrive.drive('coupe_a', { x: p[0], z: p[1], heading: p[2] }); g.step(5); await g.settle();
      T.driver = S.traffic.spawnScripted(S.player.vehicle, { driver: S.player.vehicle.driver });
      const u = S.police.spawnUnit('patrol', { x: p[0] - Math.sin(p[2]) * 25, z: p[1] + Math.cos(p[2]) * 25, heading: p[2] }); void u; T.quiet = false;
    };
    const drive = () => { const [x, z] = places[T.next++ % places.length]; T.going = true; T.driver.driveTo({ x, z }, { speed: 95, lawful: false }).then((ok) => { if (ok) T.going = false; }); };
    T.go = async (seconds, level) => {
      for (let i = 0; i < seconds * 10; i++) {
        if (S.heat.level !== level && !T.taken) { g.cmd['heat.lock'](level); S.heat.sight(true, S.player.position.x, S.player.position.z); }
        if (T.taken) { g.cmd['heat.lock'](null); let k = 0; for (; k < 600 && S.police.arresting; k++) { document.querySelector('#heat-slip button, [data-hud=slip] button')?.click(); g.step(6); await g.settle(); await new Promise((q) => setTimeout(q, 10)); } g.step(3); if (S.police.arresting || S.player.state !== 'foot' || S.heat.level) throw new Error(`not let go after ${k} rounds: ${JSON.stringify([S.police.arresting, S.player.state, S.heat.level])}`); T.taken = false; T.rounds = Math.max(T.rounds ?? 0, k); T.going = false; const [x, z] = places[(T.next + 3) % places.length]; await g.teleport(x, z, 0); await T.begin(x, z); continue; }
        if (!S.player.vehicle || S.player.vehicle.state.wrecked || S.player.vehicle.state.upsideDown) { T.wrecked++; const p = S.player.position; T.going = false; await T.begin(p.x, p.z); }
        S.player.vehicle.damage?.(-1); if (S.player.vehicle.state.health < 0.6) S.player.vehicle.repair();
        if (!T.going || !T.driver.alive) { if (!T.driver.alive) T.driver = S.traffic.spawnScripted(S.player.vehicle, { driver: S.player.vehicle.driver }); drive(); }
        const t0 = performance.now(); g.step(6); T.tick.push((performance.now() - t0) / 6);
        T.seconds += 0.1; T.police.push(g.cmd['police.stats']().tickMs); if (S.heat.state === 'seen') T.seen += 0.1; T.km += Math.abs(S.player.speed) * 0.0001;
        let near = false;
        for (const u of S.police.units) {
          const l = was.get(u); if (u.vehicle.alive && l) {
            const d = Math.hypot(u.x - l.x, u.z - l.z); if (d > 6.6) T.jumps.push([u.kind, u.mode, +d.toFixed(1)]);
            const turn = Math.abs(Math.atan2(Math.sin(u.heading - l.h), Math.cos(u.heading - l.h))); l.spin = d < 0.12 && turn > 0.08 ? l.spin + turn : 0; if (l.spin > 4) { T.spins.push([u.kind, u.mode, u.how]); l.spin = 0; }
            if (u.mode === 'chase') { T.unitSeconds += 0.1; l.still = d < 0.05 && u.how !== 'stop' ? l.still + 0.1 : 0; if (l.still > 8) T.idle += 0.1; if (u.d < 40) near = true; }
            l.x = u.x; l.z = u.z; l.h = u.heading;
          } else was.set(u, { x: u.x, z: u.z, h: u.heading, spin: 0, still: 0 });
        }
        if (near) T.near += 0.1;
        if (i % 6 === 0) await g.settle();
      }
    };
    await g.teleport(1500, -478, 1); T.quiet = true; await T.begin(1500, -478);
  }, [PLACES]);
  let worst = null;
  const pictures = 6; const levels = (process.env.HEAT_LEVELS ?? '3,3,4,4,5,5').split(',').map(Number);
  for (let i = 0; i < pictures; i++) {
    const level = levels[i % levels.length];
    await game.eval(async ([s, l]) => { await window.__p.go(s, l); }, [SECONDS / pictures, level]);
    await game.render(); await game.render();
    const s = await game.stats(); const calls = Object.values(s.calls).reduce((a, b) => a + b, 0);
    const cost = `${level}: ${calls} calls, ${Math.round(Object.values(s.triangles).reduce((a, b) => a + b, 0) / 1000)} k, police ${(await game.eval(() => window.__game.cmd['police.stats']().tickMs)).toFixed(2)} ms`; console.log(cost);
    if (!worst || calls > worst.all) worst = { all: calls, level, calls: s.calls, triangles: s.triangles, gpuMB: s.gpuMB, police: s.ms.police, heat: s.ms.heat };
    await shot(`pursuit-${quality}-${i + 1}-level-${level}`);
  }
  const r = await game.eval(() => { const T = window.__p; const mid = (a, q) => [...a].sort((x, y) => x - y)[Math.floor(a.length * q)]; return { ...T, driver: 0, police: [mid(T.police, 0.5), mid(T.police, 0.95)], tick: [mid(T.tick, 0.5), mid(T.tick, 0.95)], longest: window.__game.cmd['police.stats']().longest }; });
  r.useless = r.idle / r.unitSeconds;
  console.log(JSON.stringify({ seconds: Math.round(r.seconds), km: +r.km.toFixed(1), seen: +(r.seen / r.seconds).toFixed(2), near: +(r.near / r.seconds).toFixed(2), arrests: r.arrests, rounds: r.rounds, blocks: r.blocks, spawned: r.spawned, kinds: r.kinds, wrecked: r.wrecked, useless: +r.useless.toFixed(3), policeMs: r.police, frameMs: r.tick, longest: r.longest }));
  console.log('heaviest frame', JSON.stringify(worst));
  assert.deepEqual(r.popped, [], 'in view'); assert.deepEqual(r.jumps, [], 'put somewhere'); assert.deepEqual(r.spins, [], 'on the spot');
  assert.ok(r.useless < 0.12, `units that stand about: ${r.useless}`); assert.ok(r.seen / r.seconds > 0.4); assert.ok(r.blocks > 0);
  if (quality === 'low') { const t = Object.values(worst.triangles).reduce((a, b) => a + b, 0); assert.ok(worst.all <= 150 && t <= 400000, JSON.stringify(worst)); } else assert.ok(worst.calls.main <= 450 && worst.calls.shadow <= 200 && worst.triangles.main <= 2.2e6, JSON.stringify(worst));
});
console.log('heat.pursuit: done');
