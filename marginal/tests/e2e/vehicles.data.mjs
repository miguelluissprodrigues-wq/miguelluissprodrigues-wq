/** A drive through the real town, when its data is there. */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const has = (path) => access(new URL('../../' + path, import.meta.url)).then(() => true, () => false);
const VISUAL = 'src/vehicles/visual/index.js';
if (!await has('data/manifest.json')) {
  console.log('SKIPPED: data/manifest.json does not exist');
} else {
  const files = await has(VISUAL) ? {} : { [VISUAL]: 'export const createVehicleVisual = null;' };
  await run({
    task: 'vehicles.data', sys: 'physics,debugworld,vehicles', at: 'spawn.default', world: 'data', quality: 'low', time: 17,
    viewport: { width: 1280, height: 720 }, files,
  }, async ({ game, shot }) => {
    const go = await game.eval(async () => {
      const { laneRoute } = await import(new URL('../../src/vehicles/autodrive.js', location.href).href);
      const g = window.__game;
      const { world } = g.ctx;
      const { x, z } = g.ctx.game.start;
      const from = world.roads.nearestEdge(x, z, { classMask: ~(1 << world.ids.roadClass.driveway), excludeFlags: world.roads.flagMask('private', 'garage') });
      const p = world.roads.lanePoint(2 * from.edge + (from.dir || 0), 0, from.s);
      const id = g.cmd['vehicles.spawn']('hatch_a', p[0], p[1], p[2], { y: world.roads.heightAlong(from.edge, from.s) });
      const far = world.places.anchors;
      // Where a route turns back between the two carriageways of a road its points double back within a
      // metre, and no car can stay on them: ways with such a place are left out, so that the limit below
      // holds everywhere without an exception.
      const doublesBack = (pts) => {
        for (let i = 1; i < pts.length - 1; i++) {
          const ax = pts[i][0] - pts[i - 1][0]; const az = pts[i][1] - pts[i - 1][1];
          let along = 0;
          for (let k = i + 1; k < pts.length && along < 6; k++) {
            const bx = pts[k][0] - pts[k - 1][0]; const bz = pts[k][1] - pts[k - 1][1];
            along += Math.hypot(bx, bz);
            if (ax * bx + az * bz < -0.87 * Math.hypot(ax, az) * Math.hypot(bx, bz)) return true;
          }
        }
        return false;
      };
      let best = null;                                // the furthest anchor within 0.8 to 1.7 km of driving
      for (let i = 0; i < far.kind.length; i++) {
        const to = { x: far.xz[2 * i], z: far.xz[2 * i + 1] };
        const d = Math.hypot(to.x - x, to.z - z);
        if (d < 250 || d > 1000 || (best && d < best.d)) continue;
        const pts = laneRoute(world, { x: p[0], z: p[1] }, to);
        if (!pts || doublesBack(pts)) continue;
        let length = 0;
        for (let k = 1; k < pts.length; k++) length += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        if (length > 800 && length < 1700) best = { d, length, anchor: i, end: pts.at(-1), ...to };
      }
      return { id, best, points: best && g.cmd['vehicles.driveTo'](id, best.x, best.z, { speed: 45 }) };
    });
    assert.ok(go.points > 50, JSON.stringify(go));
    console.log(`${Math.round(go.best.length)} m to anchor ${go.best.anchor}, ${go.points} points`);
    let s;
    let worst = 0;
    for (let k = 0; k < 120; k++) {
      s = await game.eval(async (id) => {
        const g = window.__game;
        for (let i = 0; i < 4; i++) {
          const p = g.cmd['vehicles.state'](id);
          g.ctx.stream.setFocus(p.x, p.z);
          await g.settle();
          g.step(30);
        }
        return { ...g.cmd['vehicles.state'](id), progress: g.cmd['vehicles.progress'](id) };
      }, go.id);
      if (k === 8 || k === 24) {
        await game.eval(async (id) => {
          const g = window.__game;
          const p = g.cmd['vehicles.state'](id);
          const x = p.x - Math.sin(p.heading) * 7;
          const z = p.z + Math.cos(p.heading) * 7;
          g.view({ x, z, y: Math.max(p.y, g.ctx.world.heightAt(x, z)) + 2.6, yaw: p.heading, pitch: -0.17 });
          await g.settle();
          g.step(1);
          g.render();
        }, go.id);
        await shot('town-' + k);
        console.log(JSON.stringify(await game.stats()));
      }
      assert.ok(s.health > 0.98 && !s.upsideDown, JSON.stringify(s));
      worst = Math.max(worst, s.progress ? s.progress.worst : 0);
      assert.ok(worst < 1.8, `${worst.toFixed(2)} m off its lane: ${JSON.stringify(s)}`);      // as on the fixture
      if (!s.progress || s.progress.done) break;
    }
    console.log(`ended, at most ${worst.toFixed(2)} m off`, JSON.stringify(s));
    const [ex, ez] = go.best.end;
    assert.ok(!s.progress || s.progress.done, `after four minutes at point ${s.progress?.next} of ${go.points}`);
    assert.ok(Math.hypot(s.x - ex, s.z - ez) < 8, `stopped ${Math.hypot(s.x - ex, s.z - ez).toFixed(1)} m from the end`);
  });
}
