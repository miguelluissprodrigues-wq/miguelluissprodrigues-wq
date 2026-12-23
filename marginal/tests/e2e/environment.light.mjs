/**
 * The light of the integrated picture at real places: pictures at noon, late afternoon, dusk and night, the strength of the
 * sun against the shade, shadows of clouds, air from the hills, and what it costs: draw calls, memory, texture units.
 * Pictures: tests/out/environment/light-….png. `node environment.light.mjs [tier]`, default all four checks on High and Low.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { decodePng } from '../../src/world/data/index.js';
import { run } from './lib/browser.mjs';

const SYS = 'physics,environment,post,terrain,ocean,buildings,flora,streets,landmarks';
/** x, z, height of the eye, yaw, pitch. */
const PLACES = {
  station: [140, -40, 2, -0.9, -0.05], oldtown: [-13, 188, 2, -0.63, -0.03], marginal: [1286, -488, 1.8, -1.4, -0.05], hills: [-400, -6700, 3, 2.4, -0.05],
};
const HOURS = [13, 18.5, 21, 23];
/** Bytes this system and the shadow map may track, MB. */
const SHARE = { low: 1, medium: 32, high: 45 };

/** A white card, half of it under a roof, on the lit material of the tier: the picture has no tone mapping in it. */
const CARD = `
import * as THREE from 'three';
export default function create(ctx) {
  return {
    id: 'fx',
    init() {
      const m = ctx.gfx.litMaterial({ color: 0xffffff, roughness: 1 });
      const add = (g, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; ctx.scene.add(o); };
      add(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), 0, 300, 0);
      add(new THREE.BoxGeometry(0.4, 40, 60), -14, 320, 0);
    },
  };
}
`;

const wanted = process.argv[2];
for (const quality of wanted ? [wanted] : ['high', 'medium', 'low']) {
  await run({ task: 'environment.light', sys: 'environment,fx', quality, viewport: { width: 320, height: 180 }, files: { 'src/fx/index.js': CARD } }, async ({ game }) => {
    /** Linear light of the scene at a world point of the card, before exposure. */
    const measure = (points) => game.eval((list) => {
      const g = window.__game;
      const { gfx, camera, renderer } = g.ctx;
      g.render();
      return list.map(([x, y, z]) => {
        const v = camera.position.clone().set(x, y, z).project(camera);
        const target = gfx.sceneRT;
        if (!target) return null;
        const data = new Uint16Array(4);
        renderer.readRenderTargetPixels(target, Math.round((v.x + 1) / 2 * target.width), Math.round((v.y + 1) / 2 * target.height), 1, 1, data);
        const half = (h) => (h >> 10 ? 2 ** ((h >> 10) - 25) * (1024 + (h & 1023)) : (h & 1023) * 2 ** -24);
        return 0.2126 * half(data[0]) + 0.7152 * half(data[1]) + 0.0722 * half(data[2]);
      });
    }, points);
    if (quality === 'low') return;                       // drawn straight to the canvas; the unit test covers the ratio
    await game.setTime(13);
    await game.setWeather('clear');
    await game.view({ x: -22, y: 318, z: 0, yaw: 0, pitch: -1.5 });
    await game.step(2);
    // The sun stands in the south-east: the shadow of the wall falls to the west, under the camera.
    const [sun, shade] = await measure([[-30, 300, 0], [-17, 300, 0]]);
    console.log(`${quality} 13:00: sun ${sun.toFixed(3)}, shade ${shade.toFixed(3)}, ratio ${(sun / shade).toFixed(2)}`);
    assert.ok(sun / shade > 4 && sun / shade < 6.5, `sun to shade ${sun / shade}`);
    // Under a broken sky the sun goes and comes as the clouds pass.
    await game.setWeather('cloudy');
    const values = [];
    for (let i = 0; i < 40; i++) {
      await game.eval((n) => { const c = window.__game.ctx; c.systems.environment.rate = 60; window.__game.step(n); }, 20);
      values.push((await measure([[-30, 300, 0]]))[0]);
    }
    const low = Math.min(...values);
    const high = Math.max(...values);
    console.log(`${quality} cloudy: ${low.toFixed(3)} to ${high.toFixed(3)}`);
    assert.ok(high > 1.8 * low, 'no shadow of a cloud came by');
  });
}

if (!existsSync(new URL('../../data/manifest.json', import.meta.url))) {
  console.log('SKIPPED: real world, data/manifest.json does not exist');
} else {
  for (const quality of wanted ? [wanted] : ['high', 'low']) {
    await run({ task: 'environment.light', sys: SYS, world: 'data', at: '140,-40', quality, viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
      const list = Object.entries(PLACES).flatMap(([name, at]) => (quality === 'high' ? HOURS : [13, 21]).map((hour) => [name, at, hour]));
      for (const [name, [x, z, up, yaw, pitch], hour] of list) {
        await game.setTime(hour);
        await game.setWeather('clear');
        await game.teleport(x, z);
        await game.eval((v) => { const g = window.__game; g.view({ ...v, y: Math.max(0, g.ctx.world.heightAt(v.x, v.z)) + v.up }); }, { x, z, up, yaw, pitch });
        await game.settle();
        await game.step(8);
        await game.render();
        const file = await shot(`light-${name}-${hour}-${quality}`);
        const s = await game.stats();
        console.log(`${name} ${hour} ${quality}: ${JSON.stringify(s.calls)}, ${s.triangles.main} + ${s.triangles.shadow} triangles, ${s.gpuMB} MB`);
        assert.ok(s.calls.main <= (quality === 'low' ? 150 : 450) && s.calls.shadow <= 120);
        const p = await decodePng(await readFile(file));
        let sum = 0;
        let burnt = 0;
        for (let i = 0; i < p.data.length; i += p.channels) {
          const l = 0.2126 * p.data[i] + 0.7152 * p.data[i + 1] + 0.0722 * p.data[i + 2];
          sum += l;
          if (l > 252) burnt++;
        }
        const n = p.data.length / p.channels;
        console.log(`  mean ${(sum / n).toFixed(1)}, burnt out ${(100 * burnt / n).toFixed(2)} %`);
        assert.ok(burnt / n < 0.02, 'burnt out');
        if (hour === 13) assert.ok(sum / n > 90 && sum / n < 190, 'noon');
        if (hour === 23) assert.ok(sum / n > 8 && sum / n < 90, 'night');
      }
      const cost = await game.eval(() => {
        const { gfx, renderer } = window.__game.ctx;
        const gl = renderer.getContext();
        const samplers = [gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY, gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D];
        const units = {};
        for (const p of renderer.info.programs) {
          const fragment = gl.getShaderSource(p.fragmentShader);
          let n = 0;
          for (let i = 0; i < gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); i++) {
            const u = gl.getActiveUniform(p.program, i);
            // Not the clouds: they are read at the vertices, which have units of their own.
            if (samplers.includes(u.type) && !u.name.startsWith('uGfxClouds') && new RegExp('\\b' + u.name.replace(/\[.*/, '') + '\\b').test(fragment)) n += u.size;
          }
          const name = p.name || p.type;
          units[name] = Math.max(units[name] || 0, n);
        }
        const MB = {};
        for (const [k, b] of gfx._tracked) if (/^core\.(shadow|envCube|clouds)|^environment/.test(k)) MB[k] = +(b / 1048576).toFixed(2);
        return { units, MB };
      });
      console.log(`${quality}: ${JSON.stringify(cost)}`);
      for (const [name, n] of Object.entries(cost.units)) assert.ok(n <= 16, `${name} binds ${n} textures`);
      const mine = Object.values(cost.MB).reduce((a, b) => a + b, 0);
      assert.ok(mine <= SHARE[quality], `${mine} MB for light, shadows and sky`);
    });
  }
}
