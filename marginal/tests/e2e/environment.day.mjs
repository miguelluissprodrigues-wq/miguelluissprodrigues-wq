/** A time-lapse through 24 hours, events, weather, save and restore, cost: on Low and High. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const SYS = 'physics,debugworld,environment';

for (const quality of ['low', 'high']) {
  await run({ task: 'environment.day', sys: SYS, quality }, async ({ game }) => {
    const start = await game.eval(() => {
      const { ctx } = window.__game;
      return { clock: ctx.time.clock, day: ctx.time.day, kind: ctx.env.weather.kind, background: ctx.scene.background };
    });
    assert.ok(Math.abs(start.clock - 18.5) < 0.01, 'a new game starts at 18:30');
    assert.deepEqual([start.day, start.kind, start.background], [1, 'clear', null]);
    await game.eval(() => window.__game.step(120));
    const flow = await game.eval(() => window.__game.ctx.time.clock);
    assert.ok(Math.abs(flow - start.clock - 2 / 120) < 1e-6, 'two seconds are a sixtieth of an hour');

    // 24 h from noon to noon in steps of two minutes of game time; a picture every two hours.
    await game.setTime(12);
    const log = await game.eval(() => {
      const g = window.__game;
      const { ctx } = g;
      const system = ctx.systems.environment;
      const hours = [];
      const off = ctx.events.on('time:hour', ({ hour }) => hours.push(hour));
      system.rate = 240;                                  // one frame of 1/60 s is 2 game minutes
      const out = [];
      const before = system.describe().captures;
      for (let i = 0; i < 720; i++) {
        g.step(1);
        if (i % 60 === 0) g.render();
        const { env } = ctx;
        out.push([env.clock, env.night, env.dusk, env.key.intensity, env.exposure, env.key.dir.y]);
      }
      system.rate = 1;
      off();
      return { hours, out, day: ctx.time.day, captures: system.describe().captures - before };
    });
    assert.deepEqual(log.hours, [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].slice(0, log.hours.length));
    assert.ok(log.hours.length >= 23);
    assert.equal(log.day, 2);
    // Noon to 1:42, when the sun is lowest, and on to noon again.
    const lowest = 411;
    const evening = log.out.slice(0, lowest);
    const morning = log.out.slice(lowest);
    evening.forEach((r, i) => assert.ok(i === 0 || r[1] >= evening[i - 1][1] - 1e-9, `night falls at ${r[0]}`));
    morning.forEach((r, i) => assert.ok(i === 0 || r[1] <= morning[i - 1][1] + 1e-9, `night rises at ${r[0]}`));
    assert.equal(Math.max(...log.out.map((r) => r[1])), 1);
    assert.equal(Math.min(...log.out.map((r) => r[1])), 0);
    assert.ok(log.out.every((r) => r.every(Number.isFinite) && r[5] > 0), 'the key light always comes from above');
    assert.ok(log.captures > 10 && log.captures <= 720 / 20 + 1, `captures: ${log.captures}`);

    // Uniforms, weather by the test API, events, save.
    const weather = await game.eval(() => {
      const g = window.__game;
      const { ctx } = g;
      const changes = [];
      ctx.events.on('weather:change', (e) => changes.push(e));
      g.setWeather('rain');
      const { rain, wetness } = ctx.env.weather;
      const save = JSON.parse(JSON.stringify(ctx.game.buildSave()));
      g.setTime(3);
      g.setWeather('clear');
      const before = changes.length;
      ctx.game.applySave(save);
      const restored = changes.slice(before);
      ctx.game.applySave(save);
      const again = changes.length - before - restored.length;
      const s = ctx.systems.environment;
      const back = { clock: ctx.time.clock, kind: ctx.env.weather.kind, rain: ctx.env.weather.rain, saved: save.systems.environment.clock };
      s.setWeather('clear', { instant: false });
      const same = ctx.env.weather.rain;
      s.skip(2);
      return { changes, restored, again, rain, wetness, back, same, after: ctx.env.weather.rain, size: JSON.stringify(save.systems.environment).length };
    });
    assert.deepEqual(weather.changes[0], { kind: 'rain', prev: 'clear' });
    assert.deepEqual([weather.restored, weather.again], [[{ kind: 'rain', prev: 'clear' }], 0], 'a restored weather is announced once');
    assert.ok(weather.rain === 0.8 && weather.wetness === 1);
    assert.deepEqual([weather.back.kind, weather.back.rain, weather.back.clock], ['rain', 0.8, weather.back.saved]);
    assert.equal(weather.same, 0.8);
    assert.equal(weather.after, 0);
    assert.ok(weather.size < 2000);

    // The captured sky is the same wherever the camera looks, also at dusk.
    await game.setWeather('clear');
    const faces = [];
    for (const yaw of [5.3, 2.2]) {
      await game.view({ x: 0, y: 30, z: 0, yaw, pitch: 0 });
      await game.step(1);
      faces.push(await game.eval(() => {
        const g = window.__game;
        const { gfx } = g.ctx;
        g.setTime(21.5);
        g.render();
        const at = gfx._cube.target.width / 2 - 32;
        const data = new (gfx._cube.low ? Uint8Array : Uint16Array)(64 * 64 * 4);     // 8 bits on Low (PHONE.md 6)
        gfx.renderer.readRenderTargetPixels(gfx._cube.target, at, at, 64, 64, data, 0);
        return Array.from(data);
      }));
      assert.ok(faces[0].some((v) => v > 0));
    }
    // Half floats as integers: 10 units are 1 %; on Low one step of 8 bits is about as much. The high clouds drift on by one frame between the two.
    const apart = faces[0].reduce((worst, v, i) => Math.max(worst, Math.abs(v - faces[1][i])), 0);
    assert.ok(apart <= (quality === 'low' ? 1 : 10), `the captured sky depends on the camera: ${apart}`);
    await game.view(null);

    // Cost, by day and at night with stars: against the same view without this system's meshes.
    await game.setWeather('cloudy');
    for (const hour of [13, 1]) {
      await game.setTime(hour);
      await game.step(60);
      const cost = await game.eval(() => {
        const g = window.__game;
        const root = g.ctx.scene.getObjectByName('environment');
        g.render();
        const all = g.stats();
        root.visible = false;
        g.render();
        const without = g.stats();
        root.visible = true;
        return { calls: all.calls.main - without.calls.main, triangles: all.triangles.main - without.triangles.main, ms: all.ms.environment };
      });
      console.log(`${quality} ${hour} h: ${JSON.stringify(cost)}`);
      assert.ok(cost.calls >= 1 && cost.calls <= 4);
      assert.ok(cost.ms <= 1, `${cost.ms} ms`);
    }

    // Paused: the clock stands still, setTime still works.
    const paused = await game.eval(() => {
      const g = window.__game;
      const release = g.ctx.game.pause('photo');
      const a = g.ctx.time.clock;
      g.step(30);
      const stood = g.ctx.time.clock === a;
      g.setTime(20.9);
      const { dusk } = g.ctx.env;
      release();
      return { stood, dusk };
    });
    assert.ok(paused.stood && paused.dusk > 0.9);

    // Tiers without and with a change of materials; everything is released and rebuilt.
    if (quality === 'high') {
      const textures = (await game.stats()).textures;
      for (const tier of ['medium', 'ultra', 'low', 'high']) {
        await game.setQuality(tier);
        await game.step(1);
        await game.render();
        const s = await game.eval(() => {
          const { ctx } = window.__game;
          const { sun } = ctx.gfx.lights;
          return { cast: sun.castShadow, size: sun.shadow.mapSize.x, far: sun.shadow.camera.far, clock: ctx.time.clock, env: !!ctx.scene.environment, background: ctx.scene.background };
        });
        const want = { medium: [true, 1536, 160], ultra: [true, 2048, 320], high: [true, 1536, 260], low: [false] }[tier];
        assert.deepEqual([s.cast, s.size, s.far].slice(0, want.length), want);
        assert.equal(s.env, tier !== 'low');
        assert.equal(s.background, null);
        assert.ok(Math.abs(s.clock - 20.9) < 0.05, 'the clock survives ' + tier);
      }
      await game.settle();
      const after = (await game.stats()).textures;
      assert.ok(after <= textures + 2, `textures leak: ${textures} → ${after}`);
    }
  });
}
