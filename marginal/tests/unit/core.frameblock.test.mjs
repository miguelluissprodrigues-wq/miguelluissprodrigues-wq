/** The block of shared values: its layout and how it gets into the sources. That WebGL sees the same layout is checked by `tests/perf/gfx.frame.mjs --check`. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, FrameBlock, LAMPS, shareFrame, std140 } from '../../src/core/gfx/frameblock.js';
import { ShaderMaterial, MeshStandardMaterial, OrthographicCamera, Camera, Scene } from 'three';
import { TIER_KNOBS } from '../../src/core/config.js';
import { checkMaterial, claimNames } from '../../src/core/gfx/sharednames.js';

const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\n#define SHADER_NAME x\n';

test('offsets follow std140', () => {
  const { size, at } = std140([['a', 'float'], ['b', 'vec3'], ['c', 'float'], ['d', 'vec2'], ['e', 'S', 2], ['f', 'mat4'], ['g', 'vec4', 3]], { S: [['p', 'vec3'], ['q', 'float'], ['r', 'vec2']] });
  assert.deepEqual([at.a.offset, at.b.offset, at.c.offset, at.d.offset, at.e.offset, at.e.stride, at.f.offset, at.g.offset, size], [0, 4, 7, 8, 12, 8, 28, 44, 56]);
  assert.deepEqual(at.e.inner, { p: 0, q: 3, r: 4 });
});

test('a declaration of a shared name goes, whatever stands with it', () => {
  const out = shareFrame(`${HEAD}uniform highp float uTime;\nuniform vec3 uCamPos, own;\nuniform SunLight sunLights[ 1 ];\nstruct SunLight {\n vec3 direction;\n vec3 color;\n};\nprecision highp sampler2DArray;\nvoid main() { gl_FragColor = vec4(own * uTime, 1.0); }`);
  assert.ok(!/uniform\s+(highp\s+)?float\s+uTime/.test(out));
  assert.ok(out.includes('uniform vec3 own;'));
  assert.ok(!/uniform SunLight/.test(out));
  assert.equal(out.split('struct SunLight ').length, 2, 'three\'s struct has made room for the one before the block');
  assert.equal(out.split('uniform GfxFrame').length, 2);
  assert.ok(out.indexOf('uniform GfxFrame') > out.lastIndexOf('precision highp int'));
  assert.ok(out.indexOf('uniform GfxFrame') < out.indexOf('own;'));
});

test('a source that shares nothing stays as it is', () => {
  const source = `${HEAD}uniform sampler2D tDiffuse;\nuniform vec4 uOwn[2];\nvoid main() {}`;
  assert.equal(shareFrame(source), source);
});

test('a source in the old language stays as it is', () => {
  const source = 'precision highp float;\nuniform float uTime;\nvoid main() {}';
  assert.equal(shareFrame(source), source);
});

test('names that only look alike stay uniforms', () => {
  const source = `${HEAD}uniform float uTimes;\nuniform float uTime2;\nvoid main() {}`;
  assert.equal(shareFrame(source), source);
});

test('there is room for the lamps of every tier', () => {
  for (const [tier, k] of Object.entries(TIER_KNOBS)) assert.ok(k.spotLights <= LAMPS && k.pointLights <= LAMPS, tier);
  assert.equal(new Set(FIELDS.map(([n]) => n)).size, FIELDS.length);
});

test('a value of one\'s own under any shared name is told of, once a material is drawn', () => {
  const uTime = { value: 0 }; const haze = { value: new Float32Array(12) };
  claimNames(new Set(FIELDS.map(([n]) => n)), { uTime, uGfxHaze: haze });
  const told = [];
  const { error } = console;
  console.error = (text) => told.push(text);
  const check = (m, uniforms = m.uniforms) => { told.length = 0; checkMaterial(m, uniforms); return told.length; };
  const fragmentShader = 'uniform float fogDensity; void main() {}';
  try {
    const own = (uniforms, more) => new ShaderMaterial({ uniforms, fragmentShader, ...more });
    assert.equal(check(own({ uTime, uMine: { value: 1 } })), 0);
    assert.equal(check(own({ uTime: { value: 0 } })), 1, 'equal by chance is not the same');
    const wired = own({ uTime: { value: 3 } });
    wired.onBeforeCompile = () => {};
    assert.equal(check(wired), 1);
    assert.equal(check(own({ fogDensity: { value: 1 } })), 1);
    assert.equal(check(own({ fogDensity: { value: 1 } }, { fog: true })), 0, 'three writes it itself');
    assert.equal(check(own({ fogColor: { value: 1 } })), 0, 'not in the shader');
    assert.equal(check(new MeshStandardMaterial(), { fogDensity: { value: 1 }, uGfxHaze: { value: haze.value } }), 0, 'three\'s own copies');
  } finally {
    console.error = error;
    claimNames(null, null);
  }
});

test('a bare camera passes, and a failure leaves the scene of whoever was drawing', () => {
  const gl = { UNIFORM_BUFFER: 1, DYNAMIC_DRAW: 2, shaderSource() {}, createBuffer: () => ({}), bindBuffer() {}, bufferData() {}, bindBufferBase() {}, bufferSubData() {} };
  const drawn = [];
  const renderer = {
    getContext: () => gl, state: { buffers: { depth: { getReversed: () => true } } }, renderBufferDirect() {},
    render(scene, camera) { drawn.push(camera); scene.inner?.(); },
  };
  const block = new FrameBlock(renderer, { uniforms: {} });
  block._fill = () => {};
  const camera = new Camera();
  renderer.render(new Scene(), camera);
  assert.deepEqual(drawn, [camera]);
  const eye = new OrthographicCamera();
  const world = new Scene();
  world.inner = () => {
    block._fill = (c) => { if (c !== eye) throw new Error('no'); };
    assert.throws(() => renderer.render(new Scene(), camera), /no/);
  };
  renderer.render(world, eye);
  assert.equal(eye.reversedDepth, true);
  assert.deepEqual([block._scene, block.camera], [world, eye]);
});
