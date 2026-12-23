/** Sky tables and the light of every hour. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnv } from '../../src/core/gfx/env.js';
import { moonDirection, moonPhase, sunDirection } from '../../src/env/astro.js';
import { buildAtmosphere, luminance, NX, NY, NZ, sunCoord } from '../../src/env/atmosphere.js';
import { colourElevation, createSkyState, lightHour, smoothstep } from '../../src/env/light.js';
import { buildCloudNoise, SIZE } from '../../src/env/noise.js';
import { SHADOWS, shadowFor, shadowStep } from '../../src/env/shadows.js';
import { KINDS, LOOKS } from '../../src/env/weather.js';

function finish(generator) {
  let r = generator.next();
  let slices = 1;
  for (; !r.done; slices++) r = generator.next();
  return { value: r.value, slices };
}
const { value: atmosphere, slices } = finish(buildAtmosphere());
const RAD = Math.PI / 180;

function at(clock, { look = LOOKS.clear, day = 1, low = false, viewAzimuth = 3 } = {}) {
  const env = createEnv();
  const state = createSkyState();
  sunDirection(clock, env.sunDir);
  moonDirection(day, clock, env.moonDir);
  lightHour(env, state, { atmosphere, look, evening: smoothstep(11, 16.5, clock), phase: moonPhase(day, clock), low, viewAzimuth });
  return { env, state };
}

test('the sky tables: finite, blue at noon, red at the horizon after sunset, built in slices', () => {
  assert.ok(slices > 80);
  for (const t of [atmosphere.air, atmosphere.haze]) {
    assert.equal(t.length, NX * NY * NZ * 4);
    assert.ok(t.every((v) => Number.isFinite(v) && v >= 0));
  }
  const sky = (az, elev, sun) => atmosphere.add(atmosphere.air, az * RAD, elev * RAD, sunCoord(sun), 1, [0, 0, 0]);
  const zenith = sky(90, 80, 74);
  const low = sky(90, 2, 74);
  assert.ok(zenith[2] > 3 * zenith[0], 'deep blue zenith ' + zenith);
  assert.ok(low[2] / low[0] < 0.6 * zenith[2] / zenith[0], 'pale horizon ' + low);
  const glow = sky(0, 2, -3);
  assert.ok(glow[0] > 2 * glow[2], 'red glow ' + glow);
  const high = atmosphere.sunlight(74, 0, [0, 0, 0]);
  const set = atmosphere.sunlight(2, 0, [0, 0, 0]);
  assert.ok(high[2] / high[0] > 0.7 && set[2] / set[0] < 0.2);
});

test('colour elevation is monotonic and warmer in the evening', () => {
  for (const evening of [0, 0.5, 1]) {
    for (let e = -20; e < 76; e += 0.5) assert.ok(colourElevation(e + 0.5, evening) > colourElevation(e, evening));
  }
  assert.ok(colourElevation(28, 1) < colourElevation(28, 0));
});

test('every value is finite, positive and continuous over 24 hours and all weathers', () => {
  const values = ({ env }) => [
    ...[env.sunColor, env.skyColor, env.fogColor, env.ambientColor].flatMap((c) => [c.r, c.g, c.b]).map((v) => v * env.exposure),
    env.key.intensity / 4, env.ambientIntensity * luminance(env.skyColor.r, env.skyColor.g, env.skyColor.b), env.night, env.dusk, env.exposure,
  ];
  for (const kind of KINDS) {
    let last = null;
    for (let h = 0; h < 24; h += 1 / 120) {
      const v = values(at(h, { look: LOOKS[kind] }));
      assert.ok(v.every((x) => Number.isFinite(x) && x >= 0), `${kind} ${h}: ${v}`);
      if (last) v.forEach((x, i) => assert.ok(Math.abs(x - last[i]) < 0.04, `${kind}: value ${i} jumps from ${last[i]} to ${x} at ${h}`));
      last = v;
    }
  }
});

test('the key light swaps between sun and moon through zero', () => {
  let was = at(12).env.key;
  let swaps = 0;
  let smallest = 9;
  for (let h = 12; h < 36; h += 1 / 7200 * 20) {
    const { env } = at(h % 24, { day: h < 24 ? 1 : 2 });
    const { key } = env;
    if (key.color.r !== was.color.r && (key.color.b > key.color.r) !== (was.color.b > was.color.r)) {
      swaps++;
      smallest = Math.min(smallest, Math.max(0, Math.min(key.intensity, was.intensity)));
      assert.ok(key.intensity < 0.02 && was.intensity < 0.02, `swap at ${h} with ${was.intensity} → ${key.intensity}`);
    }
    was = { color: key.color.clone(), intensity: key.intensity };
  }
  assert.equal(swaps, 2);
});

test('levels: bright noon, long warm evening, playable night', () => {
  const noon = at(13.6).env;
  const start = at(18.5).env;
  const night = at(0.5).env;
  assert.ok(noon.key.intensity > 3.3 && noon.night === 0 && noon.exposure < 0.85);
  assert.ok(start.sunColor.b < 0.6 * start.sunColor.r, 'warm at 18:30');
  assert.ok(start.key.intensity > 2.5);
  assert.equal(night.night, 1);
  assert.ok(night.key.intensity > 0.2 && night.exposure > 1.7);
  assert.ok(night.skyColor.b > 1.3 * night.skyColor.r, 'blue night');
  // The dark of the new moon is still lit.
  const dark = at(2, { day: 18 }).env;
  assert.ok(dark.key.intensity < 0.02);
  const light = (e) => e.ambientIntensity * luminance(e.skyColor.r, e.skyColor.g, e.skyColor.b) * e.exposure;
  assert.ok(light(dark) > 0.05, 'ambient at new moon ' + light(dark));
  // Ground light at every full-night hour of a whole lunation against a high full moon, all of it on Low.
  const ground = (e) => light(e) + e.key.intensity * Math.max(e.moonDir.y, 0) * luminance(e.key.color.r, e.key.color.g, e.key.color.b) * e.exposure;
  const moonlit = ground(at(1, { low: true }).env);
  for (let day = 1; day <= 30; day++) {
    for (const h of [22.5, 23.5, 0.5, 1.5, 2.5, 3.5, 4.5]) {
      const { env } = at(h, { day, low: true });
      const k = ground(env) / moonlit;
      assert.ok(k > 0.55 && k < 1.35, `day ${day}, ${h} h: ${k} of a moonlit night`);
    }
  }
  // Low has no environment map: its hemisphere light carries all of it.
  assert.ok(at(13.6, { low: true }).env.ambientIntensity > 1.4 * noon.ambientIntensity);
  // Weather takes the sun away.
  assert.ok(at(13.6, { look: LOOKS.overcast }).env.key.intensity < 0.1 * noon.key.intensity);
  assert.ok(at(13.6, { look: LOOKS.fog }).env.fogDensity > 20 * noon.fogDensity);
});

test('the haze of the capture does not depend on where the camera looks', () => {
  for (const clock of [6, 13, 21, 21.5, 1]) {
    const towards = at(clock, { viewAzimuth: 5.3 });
    const away = at(clock, { viewAzimuth: 2.2 });
    assert.deepEqual(towards.state.haze, away.state.haze);
  }
  const dusk = [5.3, 2.2].map((viewAzimuth) => at(21.5, { viewAzimuth }).env.fogColor.r);
  assert.ok(dusk[0] > 1.5 * dusk[1], 'the fog colour does');
});

test('cloud noise is reproducible, tiles and is spread evenly', () => {
  const a = finish(buildCloudNoise()).value;
  assert.deepEqual(a, finish(buildCloudNoise()).value);
  for (let c = 0; c < 4; c++) {
    let mean = 0;
    let inside = 0;
    let border = 0;
    for (let y = 0; y < SIZE; y++) {
      const px = (x) => a[(y * SIZE + x) * 4 + c];
      for (let x = 0; x < SIZE; x++) mean += px(x) / SIZE / SIZE;
      border += Math.abs(px(SIZE - 1) - px(0)) / SIZE;
      inside += Math.abs(px(100) - px(101)) / SIZE;
    }
    assert.ok(Math.abs(mean - 127) < 4, `channel ${c}: mean ${mean}`);
    assert.ok(border < 2.5 * inside + 2, `channel ${c}: seam ${border} against ${inside}`);
  }
});

test('shadow settings: tiers of A.4, softer and wider biased when the sun is low', () => {
  assert.equal(SHADOWS.low, null);
  assert.deepEqual(['medium', 'high', 'ultra'].map((t) => [SHADOWS[t].mapSize, SHADOWS[t].distance]), [[1024, 200], [2048, 300], [2048, 400]]);
  for (const t of ['medium', 'high', 'ultra']) {
    const high = shadowFor(SHADOWS[t], 0.96, {});
    const low = shadowFor(SHADOWS[t], 0.1, {});
    assert.ok(low.radius > high.radius && low.normalBias > high.normalBias && low.normalBias <= 0.3);
    assert.ok(high.bias < 0);
  }
  assert.ok(shadowStep(0.05) < shadowStep(0.9));
});
