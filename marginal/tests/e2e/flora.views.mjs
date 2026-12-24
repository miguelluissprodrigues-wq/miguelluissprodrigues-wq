/**
 * The places the look of plants is judged by, on the real world with everything around them: dappled shade on a road
 * and a car, palms on the seafront, a pine wood, a villa street, hedges from close by, a lawn, a hill of scrub, and the low sun through leaves.
 *
 *   node tests/e2e/flora.views.mjs                     all views on High, budgets checked
 *   FLORA_VIEWS=lawn,avenue FLORA_TIER=ultra FLORA_SIZE=2233x1030 FLORA_NAME=after node tests/e2e/flora.views.mjs
 *   FLORA_OVERDRAW=1 FLORA_SIZE=640x360 FLORA_VIEWS=wood node tests/e2e/flora.views.mjs     how often a pixel is shaded, as numbers and pictures; slow
 *   FLORA_PHONE=1 FLORA_TIER=ultra FLORA_VIEWS=wood node tests/e2e/flora.views.mjs      as a phone draws it, the whole frame checked too
 */
import assert from 'node:assert/strict';
import { access, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

/** Eye h metres above the ground; yaw = compass, pitch: degrees; t: hour; car: metres ahead of the eye, metres to the right. */
const VIEWS = {
  avenue: { x: 1394, z: -992, h: 2.3, yaw: 159, pitch: -6, t: 14, car: [9, 0] },
  shade: { x: 1494, z: -1482, h: 2.3, yaw: 214, pitch: -8, t: 12, car: [8, 0] },
  palms: { x: 4386, z: 662, h: 2.2, yaw: 107, pitch: 2, t: 17 },
  wood: { x: -4750, z: -1500, h: 1.75, yaw: 60, pitch: 2, t: 16 },
  villa: { x: 1412, z: -935, h: 1.75, yaw: 172, pitch: 0, t: 15 },
  bougain: { x: 379, z: -826, h: 1.75, yaw: 178, pitch: 2, t: 16 },
  birre: { x: -2258, z: -1900, h: 1.8, yaw: 3, pitch: 0, t: 15 },
  lawn: { x: 1911, z: -475, h: 1.7, yaw: 190, pitch: -14, t: 13 },
  dusk: { x: 4308, z: 365, h: 1.75, yaw: 287, pitch: 5, t: 20 },
  lawndusk: { x: 1911, z: -475, h: 1.7, yaw: 292, pitch: -6, t: 20 },
  under: { x: -4743, z: -1504, h: 1.75, yaw: 60, pitch: 35, t: 16 },
  scrub: { x: -4560, z: -2750, h: 2, yaw: 30, pitch: -2, t: 17 },
  hedge: { x: 1918.4, z: -1322.4, h: 1.7, yaw: 16, pitch: -6, t: 15 },
  corner: { x: 2144.7, z: -1837.2, h: 1.7, yaw: 72, pitch: -10, t: 15 },
  hedgeend: { x: 915, z: -863.5, h: 1.7, yaw: 317, pitch: -12, t: 15 },
  hill: { x: -4100, z: -5600, h: 60, yaw: 200, pitch: -12, t: 15 },
};
const env = process.env;

/**
 * Runs in the page: how often the shaders of flora run on a pixel. Everything solid lies in the depth buffer; then flora is drawn piece by
 * piece in its own order (twenty triangles of an instance at a time, pictures by the 25), every piece twice: once with all
 * of its cards, cut-away parts too, which adds a layer wherever the depth test lets it, and once as it is, for the depth. So `runs` counts what
 * a renderer with an early depth test shades (a little more: a piece does not hide itself), `kept` what is left of that after the cut, `cut` the
 * part of `kept` that has been through an alpha test: neither wood nor grass nor the cores of the crowns.
 */
async function overdraw() {
  const { WebGLRenderTarget } = await import('three');
  const { ctx } = window.__game;
  const { renderer, gfx, scene, camera } = ctx;
  const flora = scene.getObjectByName('flora');
  const own = [];
  flora.traverse((o) => { if (o.isMesh && o.visible && o.geometry.instanceCount) own.push(o); });
  own.sort((a, b) => a.renderOrder - b.renderOrder || a.id - b.id);
  const W = Math.floor(gfx.width * gfx.pixelRatio); const H = Math.floor(gfx.height * gfx.pixelRatio);
  const target = new WebGLRenderTarget(W, H);       // bytes: every layer adds 10 of 255
  const back = []; const made = new Map();
  const lay = () => { renderer.render(scene, camera); };
  const variant = (material, kind) => {
    const id = material.uuid + kind;
    if (made.has(id)) return made.get(id);
    const m = gfx.cloneMaterial(material);
    const before = m.onBeforeCompile; const key = m.customProgramCacheKey();
    m.onBeforeCompile = (shader, r) => {
      before(shader, r);
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', 'gl_FragColor = vec4(10.0 / 255.0, 0.0, 0.0, 1.0);').replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '');
      if (kind === 'cut') {
        const share = key.includes('flora.grass') ? '0.0' : key.includes('flora.mesh') ? 'float(floraLeafy > 0.5 && vFloraC2.w < 0.5)' : '1.0';
        shader.fragmentShader = shader.fragmentShader.replace('vec4(10.0 / 255.0, 0', `vec4(${share} * 10.0 / 255.0, 0`);
      }
      if (kind === 'runs') shader.fragmentShader = shader.fragmentShader.replaceAll('discard;', '{}');
    };
    m.customProgramCacheKey = () => key + kind;
    m.blending = 2; m.transparent = false;
    m.depthWrite = kind === 'depth';
    m.colorWrite = kind !== 'depth';
    made.set(id, m);
    return m;
  };
  const { background } = scene;
  const { autoClear } = renderer;
  scene.background = null;
  renderer.autoClear = false;
  renderer.shadowMap.needsUpdate = false;
  const colour = [];
  scene.traverse((o) => {
    if (!o.material || own.includes(o)) return;
    for (const m of [o.material].flat()) if (m.colorWrite) { m.colorWrite = false; colour.push(m); }
  });
  const shown = own.map((o) => o.visible);
  const result = {};
  for (const kind of ['runs', 'kept', 'cut']) {
    own.forEach((o) => { o.visible = false; });
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    lay();
    const others = [];
    for (const o of scene.children) if (o.visible && o !== flora && !o.isLight && !(o.children[0] && o.children[0].isLight)) { o.visible = false; others.push(o); }
    const by = {};
    const total = () => {
      const data = new Uint8Array(4 * W * H);
      renderer.readRenderTargetPixels(target, 0, 0, W, H, data);
      let sum = 0;
      for (let i = 0; i < W * H; i++) sum += data[4 * i] / 10;
      return sum / (W * H);
    };
    for (const o of own) {
      const was = total();
      const { material, geometry: g } = o;
      const { iA, iB } = g.attributes;
      const n = g.instanceCount;
      const [a, b] = [iA.array.slice(), iB.array.slice()];
      const few = o.name.startsWith('flora.close') || o.name.startsWith('flora.near');
      const at = few ? 1 : o.name === 'flora.grass' ? n : 25;
      const parts = few ? Math.ceil(g.index.count / 60) : 1;
      const third = few ? 60 : g.index.count;
      o.visible = true;
      for (let k = 0; k < n; k += at) {
        const m = Math.min(at, n - k);
        for (const [t, from] of [[iA, a], [iB, b]]) {
          t.array.set(from.subarray(4 * k, 4 * (k + m)));
          t.clearUpdateRanges();
          t.addUpdateRange(0, 4 * m);
          t.needsUpdate = true;
        }
        g.instanceCount = m;
        for (let q = 0; q < parts; q++) {
          g.setDrawRange(q * third, third);
          for (const pass of [kind, 'depth']) {
            o.material = variant(material, pass);
            lay();
          }
        }
      }
      o.visible = false;
      const group = o.name.split('.')[1];
      by[group] = (by[group] || 0) + total() - was;
      o.material = material;
      g.setDrawRange(0, Infinity);
      g.instanceCount = n;
      for (const [t, from] of [[iA, a], [iB, b]]) {
        t.array.set(from);
        t.clearUpdateRanges();
        t.needsUpdate = true;
      }
    }
    for (const o of others) o.visible = true;
    own.forEach((o, i) => { o.visible = shown[i]; });
    const data = new Uint8Array(4 * W * H);
    renderer.readRenderTargetPixels(target, 0, 0, W, H, data);
    renderer.setRenderTarget(null);
    let sum = 0; let covered = 0; let most = 0;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const c = canvas.getContext('2d');
    const image = c.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const layers = Math.round(data[4 * (y * W + x)] / 10);
      if (layers) { covered++; sum += layers; most = Math.max(most, layers); }
      const o = 4 * ((H - 1 - y) * W + x);
      image.data[o] = image.data[o + 1] = image.data[o + 2] = Math.min(255, layers * 25);
      image.data[o + 3] = 255;
    }
    c.putImageData(image, 0, 0);
    result[kind] = { mean: sum / Math.max(1, covered), share: covered / (W * H), most, frame: sum / (W * H), by, png: canvas.toDataURL('image/png') };
  }
  scene.background = background;
  renderer.autoClear = autoClear;
  for (const m of colour) m.colorWrite = true;
  for (const m of made.values()) m.dispose();
  target.dispose();
  return result;
}
const quality = env.FLORA_TIER || 'high';
const phone = !!env.FLORA_PHONE;
const [width, height] = (env.FLORA_SIZE || (phone ? '932x430' : '1280x720')).split('x').map(Number);
const names = (env.FLORA_VIEWS || Object.keys(VIEWS).join()).split(',');
const prefix = env.FLORA_NAME || 'view';
/** Share of flora in the frame that a view may cost: calls, triangles, and triangles in one cascade of the shadows (they are drawn in turns). */
const MOST = { low: [16, 40e3, 0], medium: [30, 420e3, 25e3], high: [30, 900e3, 46e3], ultra: phone ? [30, 900e3, 46e3] : [34, 1400e3, 64e3] }[quality];
/** DESIGN A.7 for the main pass and the shadows of a whole frame; vehicles, people and landmarks are not in these frames and need the rest. */
const FRAME = { triangles: 2.2e6, shadow: quality === 'ultra' ? 400e3 : 350e3, others: 300e3 };

const there = await access(join(ROOT, 'data/manifest.json')).then(() => true, () => false);
if (!there) console.log('no data/: nothing to look at');
else {
  await run({
    task: 'flora.views', touch: phone, sys: env.FLORA_SYS || 'physics,environment,post,terrain,ocean,buildings,flora,vehicles,streets', world: 'data', quality: phone ? 'medium' : quality,
    at: '1406,-992', viewport: { width, height },
  }, async ({ game, shot }) => {
    if (phone) {
      // Tests never run as a phone by themselves: say so, then enter the tier anew.
      await game.eval(() => { window.__game.ctx.config.phone = true; });
      await game.setQuality(quality);
      await game.settle();
    }
    // What has not been in view yet is drawn once with size 0, as behind the loading screen.
    await game.step(20);
    await game.render();
    for (const name of names) {
      const v = VIEWS[name];
      const rad = Math.PI / 180;
      await game.setTime(v.t);
      await game.teleport(v.x, v.z, 0);
      await game.settle();
      const y = v.h + await game.eval(([x, z]) => window.__game.ctx.world.heightAt(x, z), [v.x, v.z]);
      if (v.car) {
        await game.eval(([x, z, yaw, ahead, side]) => {
          const { ctx } = window.__game;
          if (window.__car) window.__car.despawn();
          window.__car = ctx.systems.vehicles?.spawn('hatch_a', {
            x: x + Math.sin(yaw) * ahead + Math.cos(yaw) * side, z: z - Math.cos(yaw) * ahead + Math.sin(yaw) * side, heading: yaw, color: 0x9FB4C4, parked: true,
          });
        }, [v.x, v.z, v.yaw * rad, ...v.car]);
      }
      await game.view({ x: v.x, z: v.z, y, yaw: v.yaw * rad, pitch: (v.pitch || 0) * rad });
      await game.settle();
      await game.step(12);
      await game.render();
      await shot(`${prefix}-${quality}${phone ? '-phone' : ''}-${name}`);
      const all = await game.stats();
      if (env.FLORA_OVERDRAW) {
        const o = await game.eval(overdraw);
        for (const kind in o) {
          await writeFile(join(ROOT, `tests/out/flora/${prefix}-${quality}${phone ? '-phone' : ''}-${name}-${kind}.png`), Buffer.from(o[kind].png.split(',')[1], 'base64'));
          const { mean, share, most, frame, by } = o[kind];
          console.log(`${quality} ${name}: flora ${{ runs: 'shades', kept: 'covers', cut: 'covers with cut-out leaves' }[kind]} a pixel ${mean.toFixed(2)} times where it is (${(100 * share).toFixed(0)} % of the picture), most ${most}; ${frame.toFixed(2)} on the whole picture: ${Object.entries(by).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}`);
          if (kind === 'cut') assert.ok(mean <= 2, `${name}: ${mean} layers of cut-out leaves`);
        }
      }
      assert.deepEqual(await game.cmd('flora.check'), []);
      const c = await game.cmd('flora.count');
      await game.cmd('flora.show', false);
      await game.step(1);
      await game.render();
      const rest = await game.stats();
      await game.cmd('flora.show', true);
      const of = (kind, stage) => all[kind][stage] - rest[kind][stage];
      const cost = [of('calls', 'main'), of('triangles', 'main'), c.shadowTriangles];
      console.log(`${quality} ${name}: flora ${cost[0]} + ${of('calls', 'shadow')} calls, ${cost[1]} + ${cost[2]} triangles; frame ${all.calls.main} + ${all.calls.shadow} + ${all.calls.post}, `
        + `${all.triangles.main} + ${all.triangles.shadow}, ${all.gpuMB} MB; ${JSON.stringify({ ...c, species: undefined, capacity: undefined })}`);
      assert.equal(c.dropped, 0, name);
      if (quality !== 'ultra' || phone) {
        assert.ok(all.triangles.main <= FRAME.triangles - FRAME.others, `${name}: ${all.triangles.main} triangles in the frame`);
        assert.ok(all.triangles.shadow <= FRAME.shadow, `${name}: ${all.triangles.shadow} triangles of shadows`);
      }
      cost.forEach((n, i) => assert.ok(n <= MOST[i], `${name}: ${n}, at most ${MOST[i]}`));
    }
  });
}
