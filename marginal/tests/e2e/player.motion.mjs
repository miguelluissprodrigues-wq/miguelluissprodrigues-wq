/**
 * How the player's figure moves, in consecutive drawn frames: strips at 60 and 120 frames a second of walking, running, turning, stopping, a kerb, aiming aside and
 * the door of a car, from the side and with the camera of the game, and numbers of the same frames. Parts as arguments: `walk run turn stop kerb aim door bail idle live`; `live`: the page's own
 * loop in real time, as fast as this machine draws it, and with its processor slowed four times.
 * Output: tests/out/player/motion-*.png.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const only = process.argv.slice(2); const part = (n) => !only.length || only.includes(n);
const OUT = new URL('../out/player/', import.meta.url); await mkdir(OUT, { recursive: true });

if (only.join() !== 'live') await run({ task: 'player.motion', sys: 'physics,debugworld,vehicles,characters,player', at: '-160,-240,1.5708', time: 11, quality: 'medium', viewport: { width: 480, height: 360 } }, async ({ game }) => {
  await game.settle(); await game.step(20);
  await game.eval(() => {
    const G = window.__game; const { ctx } = G; const canvas = document.querySelector('canvas'); const P = ctx.systems.player; const { input } = ctx; const sheet = document.createElement('canvas'); const g = sheet.getContext('2d');
    const keys = { x: 0, y: 0, held: new Set() }; const axis = input.axis.bind(input); const down = input.down.bind(input);
    input.axis = (n) => (n === 'moveX' ? keys.x : n === 'moveY' ? keys.y : axis(n)); input.down = (n) => keys.held.has(n) || down(n);
    window.M = {
      P, ctx,
      stick(dx, dz, push = 1) { const { yaw } = G.cmd['player.state'](); keys.y = (dx * Math.sin(yaw) - dz * Math.cos(yaw)) * push; keys.x = (dx * Math.cos(yaw) + dz * Math.sin(yaw)) * push; },
      hold(n, on) { if (on) keys.held.add(n); else keys.held.delete(n); },
      /** `n` frames, every `each`-th of them drawn into a strip. `side`: rad round him from behind, or null: the camera of the game. */
      async strip({ n, each = 1, hz, dir, push = 1, side = Math.PI / 2, dist = 3.4, cols = 8, high = 0.95 }) {
        const w = 240; const h = 270; const shots = Math.ceil(n / each); sheet.width = w * cols; sheet.height = h * Math.ceil(shots / cols); const track = []; const o = P.character.object3D; const c = ctx.camera; const h0 = P.heading;
        for (let i = 0; i < n; i++) {
          if (dir) M.stick(dir[0], dir[1], push); await G.step(1, 1 / hz); o.updateWorldMatrix(true, false); const e = o.matrixWorld.elements;
          track.push({ x: e[12], y: e[13], z: e[14], cx: c.position.x, cy: c.position.y, cz: c.position.z, state: P.state });
          if (i % each) continue;
          const keep = [c.position.clone(), c.quaternion.clone(), o.visible];
          if (side !== null) { const p = P.position; const a = h0 + side; const y = P.vehicle || P.state === 'busy' ? p.y : e[13]; const x = P.vehicle ? p.x : e[12]; const z = P.vehicle ? p.z : e[14]; o.visible = true; c.position.set(x + Math.sin(a) * dist, y + high + 0.25, z - Math.cos(a) * dist); c.lookAt(x, y + high, z); }
          c.updateMatrixWorld(); await G.render(); const k = i / each; const sx = (canvas.width - (canvas.height * w) / h) / 2;
          g.drawImage(canvas, sx, 0, canvas.width - 2 * sx, canvas.height, (k % cols) * w, Math.floor(k / cols) * h, w, h);
          c.position.copy(keep[0]); c.quaternion.copy(keep[1]); o.visible = keep[2]; c.updateMatrixWorld();
        }
        return { url: sheet.toDataURL('image/png'), track };
      },
    };
  });
  const strip = async (name, o) => { const { url, track } = await game.eval((q) => window.M.strip(q), o); await writeFile(new URL(`motion-${name}.png`, OUT), Buffer.from(url.split(',')[1], 'base64')); return track; };
  const place = async (x, z, h) => { await game.eval(() => { window.M.stick(0, 0, 0); for (const n of ['aim', 'sprint']) window.M.hold(n, false); }); await game.cmd('player.place', x, z, h); await game.step(20); };
  const go = (seconds, dir, push = 1) => game.eval(async ([n, d, p]) => { for (let i = 0; i < n; i++) { window.M.stick(d[0], d[1], p); await window.__game.step(1); } }, [Math.round(seconds * 60), dir, push]);
  const even = (t, hz) => { const v = t.slice(1).map((b, i) => Math.hypot(b.x - t[i].x, b.z - t[i].z) * hz); const m = v.reduce((a, b) => a + b) / v.length; return Math.max(...v.map((q) => Math.abs(q - m))) / m; };
  const E = Math.PI / 2;
  for (const hz of [60, 120]) {
    const k = hz / 60;
    if (part('walk')) { await place(-160, -240, Math.PI); await go(1.5, [0, 1], 0.5); const t = await strip(`walk-${hz}`, { n: 60 * k, each: 4 * k, hz, dir: [0, 1], push: 0.5 }); const u = even(t, hz); console.log(hz, 'walk uneven', u.toFixed(4)); assert.ok(u < 0.05); }
    if (part('run')) { await place(-160, -240, Math.PI); await go(1.5, [0, 1]); const t = await strip(`run-${hz}`, { n: 48 * k, each: 3 * k, hz, dir: [0, 1] }); const u = even(t, hz); console.log(hz, 'run uneven', u.toFixed(4)); assert.ok(u < 0.05); if (hz === 60) await strip('run-game', { n: 16, hz, dir: [0, 1], side: null }); }
    if (part('turn')) { await place(-160, -240, Math.PI); await go(1.2, [0, 1]); await strip(`turn-${hz}`, { n: 48 * k, each: 3 * k, hz, dir: [0, -1], side: null }); }
    if (part('stop')) { await place(-160, -240, Math.PI); await go(1.2, [0, 1]); await strip(`stop-${hz}`, { n: 64 * k, each: 4 * k, hz, dir: [0, 0], push: 0 }); }
    if (part('aim')) {
      await place(-160, -240, E); await game.eval(() => window.M.hold('aim', true)); await go(0.5, [0, 0], 0);
      await go(0.8, [0, 1]); await strip(`aside-${hz}`, { n: 48 * k, each: 3 * k, hz, dir: [0, 1], side: 0.5 }); await go(0.8, [-1, 0]); await strip(`back-${hz}`, { n: 48 * k, each: 3 * k, hz, dir: [-1, 0] });
    }
  }
  for (const hz of [60, 120]) {
    const k = hz / 60;
    if (part('kerb')) { await place(-160, -240, E); await go(0.75, [1, 0]); await strip(`kerb-${hz}`, { n: 45 * k, each: 3 * k, hz, dir: [1, 0] }); await place(-60, 122, Math.PI); await go(3.5, [0, 1]); const t = await strip(`stairs-${hz}`, { n: 48 * k, each: 3 * k, hz, dir: [0, 1], side: null }); const y = t.slice(1).map((b, i) => Math.abs(b.cy - t[i].cy)); console.log(hz, 'stairs: camera at most', Math.max(...y).toFixed(3), 'm up or down in a frame'); }
    if (part('door')) {
      await place(-160, -240, 0); await game.eval(() => { const v = window.M.ctx.systems.vehicles.spawn('hatch_a', { x: -157, z: -241, heading: 0, color: 0xC23A2B }); v.free = true; window.car = v; }); await game.step(30);
      await game.eval(() => window.M.P.enter(window.car)); await strip(`door-in-${hz}`, { n: 96 * k, each: 4 * k, hz, side: -E - 0.5, dist: 4.4 }); await strip('door-in-game', { n: 1, hz: 60, side: null }); await game.step(40);
      await game.eval(() => window.M.P.leave()); await strip(`door-out-${hz}`, { n: 64 * k, each: 4 * k, hz, side: -E - 0.5, dist: 4.4 }); await game.eval(() => window.car.despawn?.());
    }
  }
  if (part('idle')) { await place(-160, -240, E); await go(3, [0, 0], 0); await strip('idle', { n: 480, each: 30, hz: 60, side: Math.PI - 0.4, dist: 2.6 }); }
  if (part('bail')) {
    await place(-160, -240, E); await game.eval(() => { const { ctx, P } = window.M; const v = ctx.systems.vehicles.spawn('hatch_a', { x: -160, z: -240, heading: Math.PI / 2, speed: 9 }); v.free = true; window.car = v; P.enter(v, { now: true }); });
    await game.step(6); await game.eval(() => window.M.P.leave()); await strip('bail', { n: 96, each: 6, hz: 60, side: -E, dist: 4.4, high: 0.6 });
  }
});
if (part('live')) await run({ task: 'player.motion', sys: 'physics,debugworld,vehicles,characters,player', at: '-160,-240,3.14159', time: 11, quality: 'low', viewport: { width: 240, height: 180 }, test: false }, async ({ page, game }) => {
  const cdp = await page.context().newCDPSession(page);
  for (const rate of [1, 4]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate }); await game.cmd('player.place', -160, -240, Math.PI);
    const got = await game.eval(() => new Promise((done) => {
      const { ctx } = window.__game; const P = ctx.systems.player; const { input } = ctx; const axis = input.axis.bind(input); input.axis = (n) => (n === 'moveY' ? 1 : axis(n)); window.__game.cmd['player.look'](Math.PI); const o = P.character.object3D; const list = []; const t0 = ctx.time.now;
      const see = () => { list.push([ctx.time.now, o.position.x, o.position.z, ctx.camera.position.x, ctx.camera.position.z, ctx.time.realDt]); if (ctx.time.now - t0 < 5) requestAnimationFrame(see); else { input.axis = axis; done(list); } }; requestAnimationFrame(see);
    }));
    const a = got.filter((f, i) => i && f[0] > got[i - 1][0] && f[0] - got[0][0] > 2); const v = a.slice(1).map((f, i) => Math.hypot(f[1] - a[i][1], f[2] - a[i][2]) / (f[0] - a[i][0])); const m = v.reduce((x, y) => x + y) / v.length; const u = Math.max(...v.map((x) => Math.abs(x - m))) / m;
    const dt = a.map((f) => f[5] * 1000).sort((x, y) => x - y); console.log(`live, processor ${rate} times slower: ${v.length} frames of ${dt[0].toFixed(0)} to ${dt.at(-1).toFixed(0)} ms, ${m.toFixed(2)} m/s, uneven ${u.toFixed(4)}`); assert.ok(v.length > 10 && u < 0.05);
  }
});
console.log('player.motion: done');
