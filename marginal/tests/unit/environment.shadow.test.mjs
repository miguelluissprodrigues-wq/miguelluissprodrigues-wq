/** Cascades of the sun's shadow: what is drawn when, and that every point in reach has a cascade. Chunk patches. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, ShaderChunk, ShaderLib, ShaderMaterial, Vector3, Vector4 } from 'three';
import { SHADOWS } from '../../src/env/shadows.js';
import { patchFogChunks } from '../../src/core/gfx/glsl.js';
import { hazeUniform } from '../../src/core/gfx/haze.js';
import { cloudPicture } from '../../src/core/gfx/lightchunks.js';
import { CascadeShadow, due } from '../../src/core/gfx/shadows.js';

function setup(tier, y = 1.7) {
  const shadow = new CascadeShadow();
  shadow.configure(SHADOWS[tier], 8192);
  shadow.createMap(false);
  const view = new PerspectiveCamera(60, 2233 / 1030, 0.3, 60000);
  view.position.set(1000, y, -500);
  view.updateMatrixWorld();
  view.updateProjectionMatrix();
  return { shadow, view };
}
const sun = new Vector3(0.4, 0.7, 0.5).normalize();
const faces = (shadow) => {
  shadow.begin();
  const list = Array.from({ length: shadow.getViewportCount() }, (_, i) => shadow._cameras.indexOf(shadow.getCamera(i)));
  shadow.end();
  return list;
};

test('the first frame draws all cascades, then they take turns, the near one always', () => {
  const { shadow, view } = setup('high');
  shadow.prepare(sun, view, false);
  assert.deepEqual(faces(shadow), [0, 1, 2]);
  assert.equal(shadow.getViewportCount(), 3, 'all of them when the lights are set up');
  const drawn = [0, 0, 0];
  for (let i = 0; i < 40; i++) {
    shadow.prepare(sun, view, false);
    const list = faces(shadow);
    for (const f of list) drawn[f]++;
    assert.ok(list.length < 3);
    // One rectangle covers what is drawn and nothing that is held.
    const { scissor } = shadow.map;
    const size = shadow.mapSize.x;
    for (let f = 0; f < 3; f++) {
      const at = shadow._cascadeData[f].x * size;
      assert.equal(at >= scissor.x && at < scissor.x + scissor.z, list.includes(f));
    }
  }
  assert.deepEqual(drawn, [40, 20, 10]);
  assert.deepEqual([0, 1, 2, 3].map((n) => due([1, 2, 4], n)), [[true, true, false], [true, false, false], [true, true, false], [true, false, true]]);
});

test('a paused game keeps its maps while the view stands, but for one drawing in thirty', () => {
  const { shadow, view } = setup('high');
  for (let i = 0; i < 4; i++) shadow.prepare(sun, view, false);
  const drawn = [];
  for (let i = 0; i < 31; i++) { shadow.prepare(sun, view, false, true); drawn.push(shadow._faces.length); }
  assert.deepEqual([drawn.slice(0, 29).every((n) => n === 0), drawn[29], drawn[30]], [true, 3, 0]);
  view.position.x += 0.1;
  view.updateMatrixWorld();
  shadow.prepare(sun, view, false, true);
  assert.ok(shadow._faces.length > 0, 'the view has moved');
});

test('a jump of the camera or a step of the light draws them all', () => {
  const { shadow, view } = setup('high');
  for (let i = 0; i < 3; i++) shadow.prepare(sun, view, false);
  view.position.x += 500;
  view.updateMatrixWorld();
  shadow.prepare(sun, view, false);
  assert.deepEqual(faces(shadow), [0, 1, 2]);
  shadow.prepare(sun, view, false);
  shadow.prepare(new Vector3(0.41, 0.7, 0.5).normalize(), view, false);
  assert.deepEqual(faces(shadow), [0, 1, 2]);
});

test('every visible point in reach lies in the cascade meant for it, while driving and turning', () => {
  for (const [tier, y] of [['high', 1.7], ['high', 60], ['ultra', 1.7], ['medium', 1.7]]) {
    const { shadow, view } = setup(tier, y);
    const { splits } = SHADOWS[tier];
    const p = new Vector4();
    for (let n = 0; n < 30; n++) {
      view.position.x += 0.6;                          // 130 km/h at 60 frames a second
      view.rotation.y += 0.01;
      view.updateMatrixWorld();
      shadow.prepare(sun, view, false);
      for (let i = 0; i < splits.length; i++) {
        for (const depth of [i ? splits[i - 1] : 0.4, splits[i] * 0.97]) {
          for (const [x, yy] of [[-1, -1], [1, -1], [0, 0], [1, 1], [-1, 1]]) {
            const h = Math.tan(Math.PI / 6) * depth;
            p.set(x * h * view.aspect, yy * h, -depth, 1).applyMatrix4(view.matrixWorld).applyMatrix4(shadow.getMatrix(i));
            for (const v of [p.x, p.y, p.z]) assert.ok(v >= 0 && v <= 1, `${tier} cascade ${i} at ${depth} m, frame ${n}: ${[p.x, p.y, p.z]}`);
          }
        }
      }
    }
  }
});

test('texels: fine near the camera, and steady', () => {
  const { shadow, view } = setup('high');
  shadow.prepare(sun, view, false);
  const [near, middle, far] = shadow.texels;
  assert.ok(near < 0.054 && middle < 0.2 && far < 0.8, String(shadow.texels));
  for (let i = 0; i < 20; i++) {
    view.rotation.y += 0.13;
    view.updateMatrixWorld();
    shadow.prepare(sun, view, false);
    assert.deepEqual(shadow.texels, [near, middle, far]);
  }
  assert.equal(shadow.bytes, 1024 * 3 * 1024 * 3);
  shadow.configure(SHADOWS.high, 4096);
  assert.ok(shadow.mapSize.x * 3 <= 4096, 'a small device');
});

test('a camera that opens and closes with speed: few sizes of texel, no cascade off its turn, nothing left out', () => {
  const { shadow, view } = setup('high');
  const { splits } = SHADOWS.high;
  const drawn = [0, 0, 0];
  const sizes = [new Set(), new Set(), new Set()];
  const p = new Vector4();
  for (let n = 0; n < 600; n++) {
    view.fov = 60 + 8 * Math.sin((n / 300) * 2 * Math.PI);  // twice there and back in ten seconds
    view.position.z -= 0.5;
    view.updateProjectionMatrix();
    view.updateMatrixWorld();
    shadow.prepare(sun, view, false);
    for (const i of faces(shadow)) drawn[i]++;
    shadow.texels.forEach((t, i) => sizes[i].add(t));
    for (let i = 0; i < 3; i++) {
      const depth = splits[i] * 0.97;
      const h = Math.tan((view.fov * Math.PI) / 360) * depth;
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        p.set(x * h * view.aspect, y * h, -depth, 1).applyMatrix4(view.matrixWorld).applyMatrix4(shadow.getMatrix(i));
        for (const v of [p.x, p.y, p.z]) assert.ok(v >= 0 && v <= 1, `cascade ${i}, frame ${n}: ${[p.x, p.y, p.z]}`);
      }
    }
  }
  for (const s of sizes) assert.ok(s.size <= 20, `${s.size} sizes`);
  assert.equal(drawn[0], 600);
  assert.ok(drawn[1] <= 304 && drawn[2] <= 156, `drawn ${drawn}`);
  // At rest again the texels are not left much larger than a fresh start would make them.
  view.fov = 60;
  view.updateProjectionMatrix();
  for (let i = 0; i < 8; i++) shadow.prepare(sun, view, false);
  const fresh = setup('high');
  fresh.shadow.prepare(sun, fresh.view, false);
  shadow.texels.forEach((t, i) => assert.ok(t < fresh.shadow.texels[i] * 1.17, `cascade ${i}`));
});

test('the chunks: haze and cloud shade reach every lit material, by reference', () => {
  patchFogChunks();
  for (const name of ['physical', 'lambert', 'standard', 'basic']) {
    assert.equal(ShaderLib[name].uniforms.uGfxHaze.value, hazeUniform.value, name);
    assert.equal(ShaderLib[name].uniforms.uGfxClouds.value.clone(), cloudPicture);
  }
  assert.equal(ShaderChunk.lights_fragment_begin.split('if ( directLight.visible ) { RE_Direct(').length, 5);
  for (const lamp of ['point', 'spot']) assert.ok(ShaderChunk.lights_fragment_begin.includes(`directLight.visible = ${lamp}Light.color != vec3( 0.0 );`), 'lamps that are out');
  assert.ok(ShaderChunk.lights_fragment_maps.includes('#include <gfx_surround_fragment>'));
  const other = new ShaderMaterial({ fragmentShader: `${ShaderChunk.fog_pars_fragment} void main() {}` });
  const shader = { uniforms: other.uniforms, vertexShader: other.vertexShader, fragmentShader: other.fragmentShader };
  other.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uGfxHaze, hazeUniform);
});

test('what a pixel pays for light: four comparisons a cascade, two cascades at most, one read for matt surfaces', () => {
  patchFogChunks();
  const pars = ShaderChunk.shadowmap_pars_fragment;
  const filter = pars.slice(pars.indexOf('float gfxSoftShadow('), pars.indexOf('float getSunShadow('));
  assert.equal(filter.split('texture( shadowMap').length - 1, 4);
  const choice = pars.slice(pars.indexOf('float getSunShadow('), pars.indexOf('#if NUM_POINT_LIGHT_SHADOWS > 0', pars.indexOf('float getSunShadow(')));
  assert.equal(choice.split('gfxSoftShadow(').length - 1, 1);
  const fair = pars.slice(pars.indexOf('float gfxFairShadow('), pars.indexOf('float gfxSoftShadow('));
  assert.equal(fair.split('texture( shadowMap').length - 1, 2, 'Medium');
  assert.ok(choice.includes('uGfxPlain > 0.5 ? gfxFairShadow('));
  assert.ok(choice.includes('if ( rest < 1.0 ) share = 1.0;'), 'the second cascade is the last');
  assert.ok(ShaderChunk.lights_fragment_maps.includes('if ( material.roughness > 0.8 ) iblRadiance = iblIrradiance'));
  assert.deepEqual(['medium', 'high', 'ultra'].map((t) => SHADOWS[t].soft), [1, 3, 3]);
  const { shadow } = setup('medium');
  assert.equal(shadow.radius, 1, 'reaches the shader as shadowRadius');
});
