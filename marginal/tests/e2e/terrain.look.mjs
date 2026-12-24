/**
 * Pictures of the ground for a person to judge, budgets of A.7 per tier, `surfaceLook`, and on the real world
 * the time the surface maps of Cascais centre take.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

const VIEWPORT = { width: 1280, height: 720 };

/** Look from `up` metres above the ground; time is a sun position, because there is no environment system here. */
async function look(game, shot, name, { x, z, up, yaw, pitch }, light = 'noon') {
  await game.eval(([v, kind]) => {
    const { ctx } = window.__game;
    const { env } = ctx;
    const [azimuth, height, colour, power, wet] = { noon: [215, 56, [1, 0.94, 0.84], 3.4, 0], golden: [265, 11, [1, 0.68, 0.38], 2.6, 0], rain: [215, 56, [0.9, 0.95, 1], 0.7, 1] }[kind];
    const r = Math.PI / 180;
    env.sunDir.set(Math.sin(azimuth * r) * Math.cos(height * r), Math.sin(height * r), -Math.cos(azimuth * r) * Math.cos(height * r));
    env.key.dir.copy(env.sunDir);
    env.key.color.setRGB(...colour);
    env.key.intensity = power;
    env.weather.wetness = wet;
    env.weather.rain = wet;
    window.__game.view({ x: v.x, y: Math.max(ctx.world.heightAt(v.x, v.z), 0) + v.up, z: v.z, yaw: v.yaw, pitch: v.pitch });
  }, [{ x, z, up, yaw, pitch }, light]);
  await game.settle();
  await game.step(1);
  await game.settle();
  await game.step(1);
  await game.render();
  await shot(name);
  assert.deepEqual(await game.cmd('terrain.check'), [], name);
  const s = await game.stats();
  console.log(`${name}: ${s.calls.main} calls, ${s.triangles.main} triangles, ${s.gpuMB} MB, ${s.ms.terrain} ms`);
  return s;
}

for (const quality of ['low', 'high']) {
  await run({ task: 'terrain.look', sys: 'terrain', quality, viewport: VIEWPORT, at: '-160,161' }, async ({ game, shot }) => {
    const views = quality === 'low'
      ? { street: [{ x: -130, z: 161, up: 1.6, yaw: -1.55, pitch: -0.1 }], roundabout: [{ x: -160, z: 200, up: 30, yaw: 0, pitch: -0.7 }] }
      : {
        junction: [{ x: -160, z: -232, up: 6, yaw: 0, pitch: -0.35 }], roundabout: [{ x: -160, z: 200, up: 30, yaw: 0, pitch: -0.7 }],
        plaza: [{ x: -122, z: 214, up: 1.7, yaw: -1.57, pitch: -0.2 }, 'golden'], beach: [{ x: -200, z: 232, up: 2, yaw: -1.9, pitch: -0.15 }],
        pool: [{ x: -211, z: -304, up: 5, yaw: 0, pitch: -0.5 }], rain: [{ x: -130, z: 161, up: 1.6, yaw: -1.55, pitch: -0.15 }, 'rain'],
        high: [{ x: 0, z: 300, up: 400, yaw: 0.2, pitch: -0.8 }],
      };
    for (const [name, [view, light]] of Object.entries(views)) {
      const s = await look(game, shot, `${quality}-${name}`, view, light);
      assert.ok(s.calls.main <= 12, `${name}: ${s.calls.main} calls`);
      if (quality === 'low') assert.ok(s.triangles.main <= 90000 && s.gpuMB <= 80, name);
    }

    // What the ground costs: texture units of its programs, `discard` only where basins are cut out, one shared library.
    const cost = await game.eval(() => {
      const { ctx } = window.__game;
      const gl = ctx.renderer.getContext();
      const samplers = new Set([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_ARRAY_SHADOW, gl.SAMPLER_CUBE_SHADOW,
        gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D, gl.INT_SAMPLER_2D_ARRAY, gl.UNSIGNED_INT_SAMPLER_2D_ARRAY]);
      const out = { discards: 0, most: 0, vertex: 0, decals: 0, matlib: ctx.gfx._tracked.get('matlib') / 1048576 };
      for (const p of ctx.renderer.info.programs) {
        const source = gl.getShaderSource(p.fragmentShader);
        if (!source.includes('uTerIds') && !source.includes('vDecKind')) continue;
        // The limit of 16 holds for each stage: what only the vertices read is counted apart.
        let units = 0;
        let vertex = 0;
        for (let i = 0; i < gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); i++) {
          const u = gl.getActiveUniform(p.program, i);
          if (!samplers.has(u.type)) continue;
          if (new RegExp(`\\b${u.name.replace(/\[.*/, '')}\\b`).test(source)) units += u.size;
          else vertex += u.size;
        }
        out.most = Math.max(out.most, units);
        out.vertex = Math.max(out.vertex, vertex);
        if (source.includes('vDecKind')) out.decals = units;
        else if (source.includes('#define TER_HOLES')) out.discards++;
        else if (/^\s*#ifdef TER_HOLES\s*\n\s*if \(hole\) discard;/m.test(source) === false) throw new Error('the near material has changed: look for its discard');
      }
      return { ...out, count: window.__game.cmd['terrain.count']() };
    });
    console.log(`${quality}: at most ${cost.most} texture units in the fragment shader, ${cost.vertex} more in the vertex shader, decals ${cost.decals}; library ${cost.matlib.toFixed(1)} MB; decals ${JSON.stringify(cost.count.decals)}`);
    assert.ok(cost.most > 5 && cost.most <= 10, `${cost.most} texture units: 16 is the limit, and light maps are still to come`);
    assert.ok(cost.vertex <= 6, `${cost.vertex} texture units in the vertex shader`);
    assert.ok(cost.discards <= 1);
    assert.ok(cost.count.decals.quads > 0 && cost.count.decals.triangles > 50 && cost.count.decals.growths === 0, 'decals');

    // A raised pavement and a deck painted like the ground, one class per material and one per vertex.
    const looks = await game.eval(async () => {
      const { BoxGeometry, BufferAttribute, Mesh } = await import('three');
      const { ctx } = window.__game;
      const { terrain } = ctx.systems;
      const y = ctx.world.heightAt(-100, 158);
      const slab = new Mesh(new BoxGeometry(8, 0.4, 8), terrain.surfaceMaterial('pavement'));
      slab.position.set(-104, y + 0.4, 158);
      const g = new BoxGeometry(8, 0.4, 8, 2, 1, 1);
      const cls = new Float32Array(g.attributes.position.count);
      for (let i = 0; i < cls.length; i++) cls[i] = ctx.world.ids.surface[Math.floor(i / 6) % 2 ? 'cobble' : 'asphalt'];
      g.setAttribute('aSurface', new BufferAttribute(cls, 1));
      const deck = new Mesh(g, terrain.surfaceMaterial(null));
      deck.position.set(-94, y + 0.4, 158);
      for (const m of [slab, deck]) { m.name = 'look'; ctx.scene.add(m); }
      const l = terrain.surfaceLook('plaza');
      let refused = false;
      refused = ['lava', 'toString', 'constructor', '', undefined].every((name) => {
        try { terrain.surfaceLook(name); } catch (e) { return e instanceof RangeError; }
        return false;
      });
      return { id: l.id, rough: l.roughness, colour: l.color.r > l.color.b, refused };
    });
    assert.deepEqual(looks, { id: 12, rough: 0.72, colour: true, refused: true });
    if (quality === 'low') await look(game, shot, `${quality}-surfaceLook`, { x: -99, z: 172, up: 5, yaw: 0, pitch: -0.4 });
    else await game.render();
    await game.eval(() => { for (const m of window.__game.ctx.scene.children.filter((o) => o.name === 'look')) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); } });
  });
}

if (!existsSync(join(ROOT, 'data/manifest.json'))) {
  console.log('SKIPPED on the real world: data/manifest.json does not exist');
} else {
  await run({ task: 'terrain.look', sys: 'terrain', quality: 'high', world: 'data', viewport: VIEWPORT, at: 'spawn.default' }, async ({ game, shot }) => {
    // Surface maps of Cascais centre: canvas, upload and copy for each quadrant around the old town.
    const times = await game.eval(async () => {
      const { ctx, cmd } = window.__game;
      const out = [];
      for (const [x, z] of [[-250, 250], [250, 250], [-250, -250], [-750, 250], [250, -250]]) {
        await window.__game.teleport(x, z, 0);
        const p = cmd['terrain.count']().paint;
        const t = ctx.world.tileAt(x, z);
        out.push(`t_${t.ix}_${t.iz}: ${p.polygons} polygons, ${['paint', 'upload', 'copy'].map((k) => `${k} ${p[k].toFixed(1)} ms`).join(', ')}`);
      }
      return out;
    });
    console.log('last map built at\n  ' + times.join('\n  '));
    const views = {
      'cascais-bay': [{ x: 137, z: 167, up: 30, yaw: -2.2, pitch: -0.3 }], 'old-town': [{ x: 2, z: 420, up: 1.7, yaw: 0.3, pitch: -0.12 }],
      'marginal-estoril': [{ x: 1286, z: -488, up: 1.7, yaw: -1.4, pitch: -0.1 }, 'golden'], 'guincho-dunes': [{ x: -4600, z: -3700, up: 12, yaw: 0.6, pitch: -0.2 }],
      suburb: [{ x: -1029, z: -905, up: 30, yaw: 0.5, pitch: -0.35 }], 'town-rain': [{ x: 30, z: 60, up: 4, yaw: 0.9, pitch: -0.15 }, 'rain'],
      'cascais-high': [{ x: 0, z: 600, up: 400, yaw: 0.2, pitch: -0.6 }],
    };
    for (const [name, [view, light]] of Object.entries(views)) {
      const s = await look(game, shot, `real-${name}`, view, light);
      assert.ok(s.calls.main <= 12, `${name}: ${s.calls.main} calls`);
    }
  });
}
