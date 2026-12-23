/** The wave model: shader formula and CPU formula agree, zero mean, bounded, steady under wind changes. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_WAVES, SWELL_WAVES, WaveState, slopeVariance, waveGlsl, whitecapCover } from '../../src/world/ocean/waves.js';
import { causticStrength } from '../../src/world/ocean/seashader.js';

/** Run the GLSL as JavaScript: it is written in the common part of both languages, apart from the types. */
function compile(state) {
  const js = waveGlsl
    .replace(/float (\w+)\(([^)]*)\) \{/g, (_, name, args) => `function ${name}(${args.replace(/float /g, '')}) {`)
    .replace(/\b(float|int) (\w+) =/g, 'let $2 =');
  assert.doesNotMatch(js, /\b(float|int|vec\d)\b/);
  const vec = (a, i) => ({ x: a[4 * i], y: a[4 * i + 1], z: a[4 * i + 2], w: a[4 * i + 3] });
  const waves = Array.from({ length: MAX_WAVES }, (_, i) => vec(state.waves, i));
  return new Function('uWaves', 'uSurf', `const { sin, cos, sqrt, min, max } = Math;\n${js}\nreturn { seaHeight, seaFade };`)(waves, vec(state.surf, 0));
}

const DEPTHS = [-2, -1, -0.4, -0.05, 0, 0.05, 0.2, 0.6, 1.2, 2.4, 4, 5.9, 6, 8, 15];

test('the CPU height is the formula of the shader', () => {
  const state = new WaveState();
  let most = 0;
  for (const [t, wx, wz] of [[0, 3, 3], [12.34, -2, 14], [7215.7, 9, -1], [3, 0, 0]]) {
    state.update(t, wx, wz);
    const { seaHeight } = compile(state);
    let k = 0;
    for (const d of DEPTHS) {
      for (const [e, s, o] of [[1, 1, 1], [0.2, 0, 0.4], [0, 0.5, 0], [0.7, 0.3, 1]]) {
        const x = 1234.5 * Math.sin(++k) * 4;
        const z = 987.6 * Math.cos(k * 1.7) * 4;
        const cpu = state.height(x, z, d, e, s, o);
        const gpu = seaHeight(x, z, d, e, s, o, 0);
        assert.ok(Math.abs(cpu - gpu) < 1e-9, `t ${t} d ${d}: ${cpu} and ${gpu}`);
        most = Math.max(most, Math.abs(cpu));
        // With the loss of short waves over distance, for the height that is drawn.
        for (const r of [0.8, 2.6, 9, 30]) {
          const far = [state.height(x, z, d, e, s, o, r), seaHeight(x, z, d, e, s, o, r)];
          assert.ok(Math.abs(far[0] - far[1]) < 1e-9, `r ${r} t ${t} d ${d}: ${far}`);
        }
        assert.equal(state.height(x, z, d, e, s, o, 1e4), 0);
      }
    }
  }
  assert.ok(most > 0.4, 'the samples include real waves');
});

test('zero mean and bounded', () => {
  const state = new WaveState();
  const n = 24000;
  for (const d of [0.02, 0.8, 2.5, 15]) {
    let sum = 0;
    let square = 0;
    let top = 0;
    for (let i = 0; i < n; i++) {
      state.update(i * 0.77, 3, 12);
      const h = state.height(310.2 - 0.37 * i, 45.1 + 0.21 * i, d, 1, 1, 1);
      sum += h;
      square += h * h;
      top = Math.max(top, Math.abs(h));
    }
    const rms = Math.sqrt(square / n);
    assert.ok(Math.abs(sum / n) < 0.03 * rms + 1e-4, `mean ${sum / n} at rms ${rms}, depth ${d}`);
    assert.ok(top <= state.bound, `${top} above the bound ${state.bound}`);
    assert.ok(rms > 0.03 && rms < 1);
  }
});

test('flat on land, small in shelter, larger with exposure and wind', () => {
  const state = new WaveState();
  const rms = (e, o, d, wind) => {
    let s = 0;
    for (let i = 0; i < 2000; i++) {
      state.update(i * 0.61, wind, 0);
      s += state.height(100 + i, 50, d, e, 0, o) ** 2;
    }
    return Math.sqrt(s / 2000);
  };
  assert.equal(state.height(10, 10, -5, 1, 1, 1), 0);
  assert.ok(rms(0, 0.05, 3, 4) < 0.03, 'a marina is nearly still');
  assert.ok(rms(1, 1, 15, 4) > 0.3);
  assert.ok(rms(1, 1, 15, 15) > 1.1 * rms(1, 1, 15, 4));
});

test('a turning wind never makes the sea jump', () => {
  const state = new WaveState();
  let last = null;
  for (let i = 0; i <= 3600; i++) {
    const a = i * Math.PI / 1800;
    state.update(50, 12 * Math.sin(a), 12 * Math.cos(a));
    let active = 0;
    for (let w = 0; w < MAX_WAVES; w++) if (state.waves[4 * w + 2] > 0) active++;
    assert.ok(active >= SWELL_WAVES + 4 && active <= MAX_WAVES);
    const h = state.height(5200, -4100, 15, 1, 0, 1);
    if (last !== null) assert.ok(Math.abs(h - last) < 0.03, `step of ${h - last} at ${i / 10}°`);
    last = h;
  }
});

test('long waves outlive short ones with distance', () => {
  const state = new WaveState();
  state.update(0, 3, 3);
  const { seaFade } = compile(state);
  assert.equal(seaFade(1, 0), 1);
  assert.equal(seaFade(1, 1), 0);
  assert.ok(seaFade(0.05, 5) > seaFade(0.15, 5));
});

test('the net of light on the bed needs sun', () => {
  // Numbers of docs/systems/environment.md.
  const env = (intensity, color, y, sky, ambientIntensity) => {
    const [r, g, b] = color;
    return { key: { intensity, color: { r, g, b }, dir: { y } }, skyColor: { r: sky[0], g: sky[1], b: sky[2] }, ambientIntensity };
  };
  const noon = env(3.69, [1, 0.93, 0.82], 0.954, [0.40, 0.45, 0.54], 1.95);
  const fog = env(0.81, [1, 0.93, 0.82], 0.954, [0.41, 0.42, 0.45], 1.95);
  const overcast = env(0.26, [1, 0.93, 0.82], 0.954, [0.40, 0.41, 0.42], 1.95);
  assert.ok(causticStrength(noon, false) > 0.95);
  assert.ok(causticStrength({ ...noon, ambientIntensity: 1.95 * 1.61 }, true) > 0.95, 'the same on Low');
  assert.ok(causticStrength(fog, false) < 0.25);
  assert.equal(causticStrength(overcast, false), 0);
  assert.equal(causticStrength(env(0, [1, 1, 1], 0.05, [0, 0, 0], 0), false), 0);
});

test('roughness and whitecaps grow with the wind', () => {
  assert.ok(slopeVariance(5) < slopeVariance(12));
  assert.ok(whitecapCover(4) < 0.0009 && whitecapCover(14) > 0.02 && whitecapCover(60) <= 0.12);
});
