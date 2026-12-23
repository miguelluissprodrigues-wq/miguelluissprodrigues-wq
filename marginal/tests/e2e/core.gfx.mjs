/** Shared graphics state in use: shadows, extensions on instanced and batched meshes, light pool, extra renders. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const SCENE = `
import * as THREE from 'three';
export default function create(ctx) {
  const group = new THREE.Group();
  group.name = 'fx';
  let target, second, lamp;
  return {
    id: 'fx',
    init() {
      const { gfx } = ctx;
      const y = 14;
      const lift = { value: 1.5 };
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2),
        gfx.registerMaterial(gfx.litMaterial({ color: 0xcfc6b0, roughness: 0.9 })));
      ground.position.set(445, y, -296);
      ground.receiveShadow = true;
      const stripes = gfx.extendMaterial(gfx.litMaterial({ color: 0xffffff, roughness: 0.6 }), {
        key: 'fx.stripes', uniforms: { uLift: lift },
        vertexHead: 'uniform float uLift;', vertexTransform: 'transformed.x += uLift * step(0.0, transformed.y);',
        fragmentColor: 'diffuseColor.rgb = mix(vec3(0.77, 0.41, 0.25), vec3(0.95), step(0.5, fract(vGfxWorldPos.y)));\\n#ifdef STANDARD\\nroughnessFactor *= 0.5;\\n#endif',
        fragmentEmissive: 'totalEmissiveRadiance += vec3(0.0, 0.0, 0.02);',
      });
      const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 4, 2), gfx.registerMaterial(stripes), 3);
      boxes.customDepthMaterial = stripes.userData.depthMaterial;
      for (let i = 0; i < 3; i++) boxes.setMatrixAt(i, new THREE.Matrix4().makeTranslation(436 + i * 7, y + 2, -312));
      boxes.castShadow = boxes.receiveShadow = true;
      const batch = new THREE.BatchedMesh(2, 100, 200, gfx.cloneMaterial(stripes));
      const ball = batch.addGeometry(new THREE.IcosahedronGeometry(1.5));
      batch.setMatrixAt(batch.addInstance(ball), new THREE.Matrix4().makeTranslation(437, y + 1.5, -303));
      batch.setMatrixAt(batch.addInstance(ball), new THREE.Matrix4().makeTranslation(445, y + 1.5, -303));
      batch.castShadow = true;
      batch.customDepthMaterial = batch.material.userData.depthMaterial;
      group.add(ground, boxes, batch);
      ctx.scene.add(group);
      target = new THREE.WebGLRenderTarget(64, 64);
      second = new THREE.PerspectiveCamera(60, 1, 0.3, 500);
      second.position.set(445, y + 3, -290);
      lamp = gfx.lights.request({ kind: 'spot', priority: 1 });
      lamp.set({ position: new THREE.Vector3(452, y + 6, -300), direction: new THREE.Vector3(0, -1, 0), color: new THREE.Color(1, 0.6, 0.2), intensity: 900, distance: 30, angle: 0.5 });
    },
    preRender() { ctx.gfx.requestSceneRender({ camera: second, target, label: 'fx.mirror' }); },
    get lit() { return lamp.lit; },
  };
}
`;

for (const quality of ['low', 'high']) {
  await run({
    task: 'core.gfx', sys: 'fx', at: '445,-296', quality, viewport: { width: 960, height: 540 }, files: { 'src/fx/index.js': SCENE },
  }, async ({ game, shot }) => {
    await game.view({ x: 445, y: 21, z: -286, yaw: 0, pitch: -0.3 });
    await game.step(1);
    await game.render();
    await shot('gfx-' + quality);
    const s = await game.stats();
    console.log(quality, JSON.stringify(s));
    const high = quality === 'high';
    assert.equal(s.calls.shadow > 0, high);
    assert.equal(s.triangles.main, 2 + 36 + 40);
    assert.equal(s.calls.main, 3);
    assert.ok(s.calls.aux > 0 && s.triangles.aux >= 2);
    assert.equal(s.calls.post, high ? 1 : 0);
    assert.equal(await game.eval(() => window.__game.ctx.systems.fx.lit), high);
    await game.eval(() => { window.__game.ctx.env.weather.wetness = 1; window.__game.ctx.env.fogDensity = 0.03; });
    await game.render();
    await shot('gfx-wet-' + quality);
  });
}
