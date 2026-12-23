/**
 * The sea on the fixture: the shader on the GPU gives the heights of `heightAt`, no sea bed or debug
 * plane shows through, the surface follows the camera across a teleport, draw calls and triangles.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodePng } from '../../src/world/data/png.js';
import { run } from './lib/browser.mjs';

/** Heights from the vertex shader's own functions, drawn into a float target, beside `heightAt`. */
async function compareHeights() {
  const { ctx } = window.__game;
  const { ShaderMaterial, WebGLRenderTarget, FloatType, NearestFilter, Scene, OrthographicCamera, Mesh, PlaneGeometry } = await import('three');
  const root = window.__MARGINAL_ROOT__;
  const { waveGlsl } = await import(root + 'src/world/ocean/waves.js');
  const { shoreGlsl } = await import(root + 'src/world/ocean/shoremap.js');
  const sea = ctx.scene.getObjectByName('ocean.sea');
  const N = 32;
  const target = new WebGLRenderTarget(N, N, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
  const material = new ShaderMaterial({
    uniforms: sea.material.uniforms, toneMapped: false, depthTest: false,
    vertexShader: 'void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }',
    fragmentShader: `uniform vec4 uWaves[12]; uniform vec4 uSurf; uniform vec3 uCamPos; uniform vec2 uFade; ${shoreGlsl} ${waveGlsl}
void main() {
  vec2 i = floor(gl_FragCoord.xy);
  vec2 p = vec2(-390.0 + i.x * 31.0, 215.0 + i.y * 9.0);
  float d;
  vec4 s = seaShore(p, d);
  // Last: as the vertex shader draws it from here.
  float r = distance(p, uCamPos.xz);
  float drawn = d > -1.2 && r * uFade.y < 0.95 ? seaHeight(p.x, p.y, d, s.r, s.g, s.a, r * uFade.x) * (1.0 - smoothstep(0.6, 0.95, r * uFade.y)) : 0.0;
  gl_FragColor = vec4(seaHeight(p.x, p.y, d, s.r, s.g, s.a, 0.0), d, s.r, drawn);
}`,
  });
  const scene = new Scene();
  const mesh = new Mesh(new PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const { renderer } = ctx;
  renderer.setRenderTarget(target);
  renderer.render(scene, new OrthographicCamera());
  const out = new Float32Array(4 * N * N);
  renderer.readRenderTargetPixels(target, 0, 0, N, N, out);
  renderer.setRenderTarget(null);
  let worst = 0;
  let where = null;
  let highest = 0;
  let worstDrawn = 0;
  let between = 0;                                  // points where the drawn sea is lower than the full one but not flat
  let flat = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const h = ctx.systems.ocean.heightAt(-390 + i * 31, 215 + j * 9);
      const e = Math.abs(h - out[4 * (i + j * N)]);
      if (e > worst) {
        worst = e;
        const at = ctx.debug.cmd['ocean.at'](-390 + i * 31, 215 + j * 9);
        where = { i, j, gpu: [...out.subarray(4 * (i + j * N), 4 * (i + j * N) + 3)], h, depth: at.depth, exposure: at.exposure };
      }
      highest = Math.max(highest, Math.abs(h));
      const drawn = ctx.systems.ocean.drawnHeightAt(-390 + i * 31, 215 + j * 9);
      worstDrawn = Math.max(worstDrawn, Math.abs(drawn - out[4 * (i + j * N) + 3]));
      if (drawn !== 0 && Math.abs(drawn - h) > 0.01) between++;
      if (drawn === 0 && Math.abs(h) > 0.01) flat++;
    }
  }
  target.dispose();
  material.dispose();
  mesh.geometry.dispose();
  return { worst, highest, where, worstDrawn, between, flat };
}

/** Pixels in the picture that look at sea deeper than 0.7 m, and those of them that are magenta. */
function magentaAtSea(png, view, world, aspect) {
  const { width, height, channels, data } = png;
  const tan = Math.tan(Math.PI / 6);
  let sea = 0;
  let bad = 0;
  for (let j = 0; j < height; j += 3) {
    for (let i = 0; i < width; i += 3) {
      const u = (2 * (i + 0.5) / width - 1) * tan * aspect;
      const v = (1 - 2 * (j + 0.5) / height) * tan;
      const dy = Math.sin(view.pitch) + v * Math.cos(view.pitch);
      const f = Math.cos(view.pitch) - v * Math.sin(view.pitch);
      if (dy > -0.01) continue;
      const t = -view.y / dy;
      const x = view.x + t * (f * Math.sin(view.yaw) + u * Math.cos(view.yaw));
      const z = view.z + t * (-f * Math.cos(view.yaw) + u * Math.sin(view.yaw));
      if (x < -390 || x > 590 || z > 390 || world.heightAt(x, z) > -0.7) continue;
      // Not behind land.
      let free = true;
      for (let k = 0.05; k < 1 && free; k += 0.05) free = world.heightAt(view.x + (x - view.x) * k, view.z + (z - view.z) * k) < view.y * (1 - k);
      if (!free) continue;
      sea++;
      const p = channels * (i + j * width);
      if (data[p] > 190 && data[p + 1] < 90 && data[p + 2] > 190) bad++;
    }
  }
  return { sea, bad };
}

const { loadFromDisk } = await import('../lib/node-world.mjs');
const world = await loadFromDisk();

for (const quality of ['low', 'high']) {
  await run({ task: 'ocean.sea', sys: 'physics,debugworld,ocean', quality, viewport: { width: 640, height: 360 } }, async ({ game, shot }) => {
    // Its own plane at y = 0 would fight with ours.
    assert.equal(await game.cmd('debugworld.show', 'sea', false), true);
    await game.view({ x: 100, y: 5, z: 330, yaw: 2.6, pitch: -0.1 });
    await game.settle();
    await game.step(90);
    await game.render();

    const heights = await game.eval(compareHeights);
    assert.ok(heights.highest > 0.2 && heights.worst < 0.004, JSON.stringify(heights));
    console.log(`${quality}: ${JSON.stringify(heights)}`);
    assert.ok(heights.worstDrawn < 0.004 && heights.between > 20, JSON.stringify(heights));
    assert.equal(heights.flat > 300, quality === 'low', JSON.stringify(heights));

    // Ground in glaring magenta: none of it may show where the water is more than ankle-deep.
    await game.eval(async () => {
      const { MeshBasicMaterial } = await import('three');
      const glare = new MeshBasicMaterial({ color: 0xff00ff, toneMapped: false, fog: false });
      const own = new Map();
      window.__glare = (on) => {
        if (on) {
          window.__game.ctx.scene.traverse((o) => {
            if (o.isMesh && /^(lod[01]\.|farTerrain)/.test(o.name) && !/buildings/.test(o.parent.name)) own.set(o, o.material);
          });
        }
        for (const [o, material] of own) o.material = on ? glare : material;
        if (!on) own.clear();                       // their owner disposes of them
      };
    });
    const views = {
      beach: { x: -200, y: 2.2, z: 262, yaw: 2.6, pitch: -0.05 },
      cliff: { x: 180, y: 25, z: -100, yaw: 2.7, pitch: -0.2 },
      high: { x: 0, y: 300, z: 60, yaw: 2.4, pitch: -0.5 },
    };
    for (const [name, view] of Object.entries(views)) {
      await game.view(view);
      await game.settle();
      await game.step(3);
      if (quality === 'high') await game.eval(() => window.__glare(true));
      await game.render();
      if (quality === 'high') {
        await game.eval(() => window.__glare(false));
        const png = await decodePng(await readFile(await shot('glare-' + name)));
        const { sea, bad } = magentaAtSea(png, view, world, 640 / 360);
        assert.ok(sea > 800, `${name}: ${sea} samples of sea`);
        assert.equal(bad, 0, `${name}: the sea bed shows in ${bad} of ${sea}`);
      }
    }

    // Across a teleport the mesh is around the camera at once, on its grid.
    const centre = () => game.eval(() => {
      const { ctx } = window.__game;
      const c = ctx.scene.getObjectByName('ocean.sea').material.uniforms.uCentre.value;
      return { x: c.x, z: c.y, dx: c.x - ctx.camera.position.x, dz: c.y - ctx.camera.position.z };
    });
    for (const [x, z] of [[-380, 230], [560, -560], [70, 200]]) {
      await game.teleport(x, z, 2.5);
      await game.step(1);
      await game.render();
      const c = await centre();
      assert.ok(Math.abs(c.dx) <= 8 && Math.abs(c.dz) <= 8, JSON.stringify(c));
      assert.ok(c.x % 8 === 0 && c.z % 8 === 0);
    }

    // The cost: with and without us.
    const withSea = await game.stats();
    await game.cmd('ocean.show', false);
    await game.render();
    const without = await game.stats();
    await game.cmd('ocean.show', true);
    const calls = withSea.calls.main - without.calls.main;
    const triangles = withSea.triangles.main - without.triangles.main;
    console.log(`${quality}: ocean ${calls} draw calls, ${triangles} triangles, ${withSea.ms.ocean} ms; frame ${JSON.stringify(withSea.calls)}, ${withSea.gpuMB} MB`);
    assert.ok(calls <= 3 && withSea.calls.shadow === without.calls.shadow);
    assert.ok(triangles <= (quality === 'low' ? 10000 : 200000));

    // Commands, and queries far from everything.
    assert.equal(await game.cmd('ocean.waves', 0), 0);
    assert.equal(await game.cmd('ocean.at', 300, 300).then((a) => Math.abs(a.height) < 0.05), true);
    assert.equal(await game.cmd('ocean.waves', 1), 1);
    assert.deepEqual(await game.cmd('ocean.wind', 12, 0), [12, 0]);
    assert.equal(await game.cmd('ocean.wind'), null);
    assert.equal(await game.cmd('ocean.wireframe', true), true);
    await game.render();
    await game.cmd('ocean.wireframe', false);
    const q = await game.eval(() => {
      const { ocean } = window.__game.ctx.systems;
      const n = [0, 0, 0];
      return { land: [ocean.heightAt(-160, -250), ocean.depthAt(-160, -250)], deep: ocean.depthAt(550, 350), same: ocean.normalAt(400, 200, n) === n, n, out: ocean.heightAt(1e5, 1e5), runUp: ocean.runUp, e: ocean.exposureAt(550, 390) };
    });
    assert.deepEqual(q.land, [0, 0]);
    assert.ok(Math.abs(q.deep - 15) < 0.02 && q.same && Math.abs(Math.hypot(...q.n) - 1) < 1e-9 && q.n[1] > 0.9);
    assert.ok(Math.abs(q.out) < 3 && q.runUp > 0.1 && q.runUp < 0.5 && q.e > 0.2);
  });
}
