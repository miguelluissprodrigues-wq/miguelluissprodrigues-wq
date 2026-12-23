/**
 * What traffic costs on phones: Low on a common phone in both orientations, High on the reference phone, at the busiest places of the
 * real map, with and without the vehicles; a tap-free system, so nothing to touch. Skipped without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { PHONES, runPhone } from './lib/phone.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const SYS = 'physics,environment,post,terrain,ocean,buildings,flora,streets,vehicles,characters,traffic';
const PLACES = [['station', 100, -100], ['oldtown', -49, 215], ['marginal', 1505, -486]];
for (const [phone, quality, places] of [[PHONES.iphone.tall, 'low', PLACES], [PHONES.iphone.wide, 'low', PLACES], [PHONES.pro.wide, 'high', PLACES.slice(2)]]) {
  await runPhone(phone, { task: 'traffic.phone', sys: SYS, world: 'data', at: '1505,-486', time: 18.5, quality }, async ({ game, shot }) => {
    for (const [name, x, z] of places) {
      await game.setTime(18.5); await game.teleport(x, z, 0); await game.settle(); await game.step(900);
      const view = await game.eval(({ x, z }) => {
        const { ctx, cmd } = window.__game; const { roads } = ctx.world; let best = null;
        for (const e of roads.edgesNear(x, z, 60)) for (let s = 6; s < roads.edges.length[e] && ctx.systems.traffic._net.usable[e]; s += 25) for (const turn of [0, Math.PI]) {
          const p = roads.pointAlong(e, s); if (Math.hypot(p[0] - x, p[1] - z) > 90) continue; const h = p[2] + turn;
          const v = { x: p[0], y: roads.heightAlong(e, s) + 2.6, z: p[1], yaw: h, pitch: -0.06 };
          ctx.camera.position.set(v.x, v.y, v.z); ctx.camera.rotation.set(v.pitch, -h, 0, 'YXZ'); ctx.camera.updateMatrixWorld(true);
          const c = cmd['traffic.visible'](90); const k = c.moving * 2 + c.parked; if (!best || k > best.k) best = { k, v };
        }
        return best.v;
      }, { x, z });
      await game.view(view); await game.settle(); await game.step(4); await game.render();
      const seen = await game.cmd('traffic.visible'); const t = await game.cmd('traffic.stats'); const a = await game.stats(); await shot(`${phone.name}-${quality}-${name}`);
      await game.cmd('traffic.force', 0); await game.cmd('traffic.clear', x, z, 3000); await game.step(4); await game.render(); const b = await game.stats(); await game.cmd('traffic.force', null);
      const sum = (o) => o.main + o.shadow + o.post; const calls = sum(a.calls) - sum(b.calls); const triangles = sum(a.triangles) - sum(b.triangles);
      console.log(phone.name, quality, name, 'seen', JSON.stringify(seen), 'cars', t.cars, 'real', t.real, 'parked', t.parked, `traffic: ${calls} calls, ${triangles} triangles, ${(a.gpuMB - b.gpuMB).toFixed(1)} MB; all: ${sum(a.calls)} calls, ${sum(a.triangles)} triangles, ${a.gpuMB.toFixed(0)} MB; ms tick ${t.tickMs.toFixed(2)} frame ${t.frameMs.toFixed(2)}`);
      if (quality === 'low') assert.ok(triangles <= 50000, `${triangles} triangles: over the 50 k of A.7`);
      assert.ok(seen.moving + seen.parked > 0, 'an empty street');
    }
  });
}
