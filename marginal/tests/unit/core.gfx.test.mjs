import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshBasicMaterial, ShaderLib, ShaderChunk, Vector3, Color } from 'three';
import {
  applyExtensions, cloneMaterial, extendMaterial, extensionKeys, litMaterial, wetnessExtension,
} from '../../src/core/gfx/materials.js';
import { Lights, chooseRequests } from '../../src/core/gfx/lights.js';
import { TileMask } from '../../src/core/gfx/tilemask.js';
import { patchFogChunks } from '../../src/core/gfx/glsl.js';
import { acesToneMap } from '../../src/core/gfx/index.js';
import { createEnv } from '../../src/core/gfx/env.js';

const compile = (material) => {
  const name = material.isMeshLambertMaterial ? 'lambert' : 'physical';
  const shader = { uniforms: {}, vertexShader: ShaderLib[name].vertexShader, fragmentShader: ShaderLib[name].fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
};

test('extendMaterial chains, orders by key and shares uniforms', () => {
  const uA = { value: 1 };
  const build = (order) => {
    const m = litMaterial(false, { color: 0xff0000 });
    const ext = {
      a: { key: 't.a', uniforms: { uA }, fragmentColor: '/*A*/', vertexTransform: 'transformed.x += uA;', vertexHead: 'uniform float uA;' },
      b: { key: 't.b', fragmentColor: '/*B*/', fragmentEmissive: '/*E*/', replace: [['opaque_fragment', '/*R*/ #include <opaque_fragment>']] },
    };
    for (const k of order) extendMaterial(m, ext[k]);
    return m;
  };
  const one = build('ab');
  const two = build('ba');
  assert.equal(one.customProgramCacheKey(), two.customProgramCacheKey());
  const s = compile(one);
  assert.deepEqual(s, compile(two));
  assert.equal(s.uniforms.uA, uA);
  const fs = s.fragmentShader;
  assert.ok(fs.indexOf('#include <color_fragment>') < fs.indexOf('/*A*/') && fs.indexOf('/*A*/') < fs.indexOf('/*B*/'));
  assert.ok(fs.indexOf('float roughnessFactor') < fs.indexOf('/*A*/'));
  assert.ok(!fs.includes('<roughnessmap_fragment>'));
  assert.ok(fs.includes('/*R*/') && fs.includes('/*E*/'));
  assert.ok(s.vertexShader.indexOf('<begin_vertex>') < s.vertexShader.indexOf('transformed.x += uA'));
  const { depthMaterial } = one.userData;
  assert.ok(depthMaterial.isMeshDepthMaterial);
  const d = { uniforms: {}, vertexShader: ShaderLib.depth.vertexShader, fragmentShader: ShaderLib.depth.fragmentShader };
  depthMaterial.onBeforeCompile(d);
  assert.ok(d.vertexShader.includes('transformed.x += uA') && d.uniforms.uA === uA);
  assert.equal(JSON.stringify(one.userData), '{}');
});

test('extendMaterial refuses what cannot work', () => {
  assert.throws(() => extendMaterial(litMaterial(false), {}), /key/);
  assert.throws(() => extendMaterial(new MeshBasicMaterial(), { key: 'x' }), /Lambert/);
  assert.throws(() => extendMaterial(litMaterial(false), { key: 'x', replace: [['lights_physical_fragment', '']] }), /may not/);
  const m = extendMaterial(litMaterial(true), { key: 'x' });
  assert.throws(() => extendMaterial(m, { key: 'x' }), /twice/);
  assert.throws(() => applyExtensions({ uniforms: {}, ...ShaderLib.lambert }, [{ key: 'x', replace: [['nowhere();', '']] }]), /nothing to replace/);
});

test('cloneMaterial keeps extensions and defines', () => {
  const m = litMaterial(false, { roughness: 0.3 });
  m.defines.MINE = 1;
  extendMaterial(m, { key: 'k', vertexTransform: '/*V*/' });
  const c = cloneMaterial(m);
  assert.equal(c.roughness, 0.3);
  assert.deepEqual(c.defines, m.defines);
  assert.deepEqual(extensionKeys(c), ['k']);
  assert.equal(c.customProgramCacheKey(), m.customProgramCacheKey());
  assert.ok(c.userData.depthMaterial && c.userData.depthMaterial !== m.userData.depthMaterial);
});

test('litMaterial per tier', () => {
  const warn = console.warn;
  const warnings = [];
  console.warn = (...a) => warnings.push(a.join(' '));
  const low = litMaterial(true, { color: 0x123456, roughness: 0.2, metalness: 1, clearcoat: 1, normalMap: null, transparent: true });
  console.warn = warn;
  assert.ok(low.isMeshLambertMaterial && low.transparent);
  assert.deepEqual(warnings, []);
  const std = litMaterial(false, { roughness: 0.2 });
  assert.ok(std.isMeshStandardMaterial && !std.isMeshPhysicalMaterial);
  assert.ok(litMaterial(false, { clearcoat: 1 }).isMeshPhysicalMaterial);
  extendMaterial(low, wetnessExtension({ uWetness: { value: 0 } }));
  assert.ok(!compile(low).fragmentShader.includes('float roughnessFactor'));
});

test('fog is mixed before tone mapping, once', () => {
  patchFogChunks();
  const once = ShaderChunk.tonemapping_fragment;
  patchFogChunks();
  assert.equal(ShaderChunk.tonemapping_fragment, once);
  assert.ok(once.indexOf('fogColor') < once.indexOf('toneMapping('));
  assert.equal(ShaderChunk.fog_fragment, '');
});

test('light pool: priority, then distance, stable slots, dark when released', () => {
  assert.deepEqual(chooseRequests([
    { priority: 0, distance: 1, slot: -1 }, { priority: 1, distance: 100, slot: -1 }, { priority: 0, distance: 5, slot: -1 },
  ], 2).map((r) => r.distance), [100, 1]);
  assert.equal(chooseRequests([{ priority: 0, distance: 10, slot: 0 }, { priority: 0, distance: 9.5, slot: -1 }], 1)[0].distance, 10);
  const env = createEnv();
  const lights = new Lights();
  lights.setPool(1, 1);
  const eye = new Vector3();
  const near = lights.request({ kind: 'spot' });
  const far = lights.request({ kind: 'spot' });
  near.set({ position: new Vector3(0, 0, -5), direction: new Vector3(1, 0, 0), color: new Color(1, 0, 0), intensity: 10 });
  far.set({ position: new Vector3(0, 0, -50), intensity: 20 });
  lights.update(env, eye);
  const [spot] = lights.pool.spot;
  assert.deepEqual([near.lit, far.lit, spot.intensity, spot.color.g, spot.target.position.x], [true, false, 10, 0, 1]);
  near.release();
  lights.update(env, eye);
  assert.deepEqual([far.lit, spot.intensity], [true, 20]);
  far.release();
  lights.update(env, eye);
  assert.equal(spot.intensity, 0);
  assert.throws(() => lights.request({ kind: 'area' }), RangeError);
});

test('tile mask', () => {
  const m = new TileMask(25, 19);
  m.set('buildings', 3, 2, true);
  assert.equal(m.data[(3 + 2 * 25) * 4 + 1], 255);
  assert.ok(m.get('G', 3, 2) && !m.get('terrain', 3, 2));
  assert.throws(() => m.set('terrain', 25, 0, true), RangeError);
  assert.throws(() => m.set('roads', 0, 0, true), RangeError);
});

test('ACES curve: black stays black, bright goes to white, exposure brightens', () => {
  const at = (v, e) => acesToneMap(new Color(v, v, v), e, new Color()).r;
  assert.ok(at(0, 1) < 0.001);
  assert.ok(at(100, 1) > 0.99);
  assert.ok(at(0.2, 2) > at(0.2, 1));
});
