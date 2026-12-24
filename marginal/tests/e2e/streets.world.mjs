/**
 * streets on the fixture: the hand-over after every slice, everything of the data in the scene, the light at night, signals,
 * no leaks after teleports, tier changes and disposal. Pictures: tests/out/streets/fixture-*.png.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const RAD = Math.PI / 180;
const ALL = 'physics,environment,post,terrain,ocean,buildings,flora,streets';

// --- the tile protocol, without the other renderers
await run({ task: 'streets.world', sys: 'physics,streets', at: '-160,160,0', quality: 'high' }, async ({ game }) => {
  const slices = await game.eval(async () => {
    const { __game: g } = window;
    const { ctx } = g;
    const { scheduler, stream } = ctx;
    const knobs = { ...ctx.config.knobs };
    Object.assign(ctx.config.knobs, { lod0Radius: 60, lod1Radius: 90 });
    scheduler.manual = false;
    const bad = [];
    const places = [[480, -500], [-300, -300], [80, -120], [80, 200], [-380, 380], [130, -330]];
    let n = 0;
    let cut = 0;
    for (let move = 0; move < places.length * 4; move++) {
      const [x, z] = places[move % places.length];
      g.view({ x, z, y: 60 });
      for (let k = 0; k < (move % 3 === 2 ? 100000 : 1 + 7 * (move % 4)); k++) {
        g.step(1);
        scheduler.run(0);
        n++;
        const check = g.cmd['streets.check']();
        if (check.length) bad.push(`move ${move} slice ${k}: ${check[0]}`);
        if (stream.ready) break;
        if (scheduler.pending === 0) await new Promise((r) => { setTimeout(r, 0); });
      }
      if (!stream.ready) cut++;
    }
    Object.assign(ctx.config.knobs, knobs);
    scheduler.manual = true;
    return { bad: bad.slice(0, 5), n, cut };
  });
  assert.deepEqual(slices.bad, []);
  assert.ok(slices.n > 100 && slices.cut > 3, JSON.stringify(slices));
  console.log(`hand-over held through ${slices.n} slices, ${slices.cut} moves in mid-build`);

  // --- there and back, at night so that the real lights take part
  await game.setTime(23);
  await game.eval(() => { window.__game.ctx.env.night = 1; });       // no `environment` here to say so
  const visit = async (...place) => {
    await game.teleport(...place);
    await game.step(2);
    await game.settle();
    await game.render();
    assert.deepEqual(await game.cmd('streets.check'), []);
    const { geometries, textures } = await game.stats();
    const { props, ...c } = await game.cmd('streets.count');
    assert.equal(c.glow.dropped, 0);
    return { geometries, textures, ...c, stored: props.stored, grown: props.grown };
  };
  const HOME = [-160, 100, 0];
  const AWAY = [470, 200, 1];
  await visit(...HOME);
  await visit(...AWAY);
  const [home, away] = [await visit(...HOME), await visit(...AWAY)];
  for (let k = 0; k < 2; k++) {
    assert.deepEqual(await visit(...HOME), home);
    assert.deepEqual(await visit(...AWAY), away);
  }
  assert.ok(home.lamps >= 9 && home.stored > 40, JSON.stringify(home));

  // --- the store holds what the data has: large things of every tile, the rest of the LOD0 quadrants
  const expected = await game.eval(async () => {
    const { ctx } = window.__game;
    const { MODELS } = await import('/src/world/streets/models.js');
    const { modelOf } = await import('/src/world/streets/props.js');
    const { mastsOf } = await import('/src/world/streets/rail.js');
    const { world } = ctx;
    let n = mastsOf(world).length;
    for (const { data, qlod } of ctx.stream.active.values()) {
      const { props: p } = data;
      for (let q = 0; q < 4; q++) {
        for (let i = p.qStart[q]; i < p.qStart[q + 1]; i++) {
          const model = modelOf(world, world.classes.propType[p.type[i]].name, p.xz[2 * i], p.xz[2 * i + 1], p.ref[i]);
          if (model && (MODELS[model].tile || qlod[q] === 0)) n++;
        }
      }
    }
    return n;
  });
  const { props } = await game.cmd('streets.count');
  assert.equal(props.stored, expected);

  // --- signals: the built-in cycle runs, traffic has the last word
  const states = new Set();
  for (let k = 0; k < 24; k++) {                       // one cycle of 54 s
    states.add(await game.cmd('streets.signal', 0, 0));
    await game.step(25, 0.1);
  }
  assert.deepEqual([...states].sort(), ['amber', 'green', 'red']);
  await game.eval(() => { window.__game.ctx.systems.traffic = { signalState: () => 'amber' }; });
  assert.equal(await game.cmd('streets.signal', 0, 1), 'amber');
  await game.eval(() => { delete window.__game.ctx.systems.traffic; });

  // --- the lights other systems ask for: every lamp, lens and panel near, as it is now
  await visit(...HOME);
  const lights = await game.eval(() => {
    const { streets } = window.__game.ctx.systems;
    const all = streets.lightsNear(-100, 0, 420).map((l) => ({ ...l }));
    return { all, lamps: streets.lampsNear(-100, 0, 420).length, version: streets.lightsVersion };
  });
  const of = (kind) => lights.all.filter((l) => l.kind === kind);
  assert.equal(of('lamp').length, lights.lamps);
  assert.ok(lights.lamps > 0 && of('lamp').every((l) => l.on === 1), `${lights.lamps} lamps at night`);
  assert.ok(of('signal').length >= 3 && of('sign').length >= 3 && of('sign').every((l) => l.on === 1));
  const byHead = new Map();
  for (const l of of('signal').filter((v) => v.model === 'signal')) byHead.set(`${l.x},${l.z}`, (byHead.get(`${l.x},${l.z}`) || 0) + l.on);
  assert.ok([...byHead.values()].every((n) => n === 1), 'one lens of every signal head is lit');
  for (const l of lights.all) {
    assert.ok([l.x, l.y, l.z, l.candela, l.reach, l.cone, ...l.color, ...l.dir].every(Number.isFinite));
    assert.ok(Math.abs(Math.hypot(...l.dir) - 1) < 1e-6 && l.candela > 0 && l.on >= 0 && l.on <= 1);
  }
  assert.ok(lights.version > 0);

  // --- a layer that was switched off stays off, at night too
  const pool = () => game.eval(() => { window.__game.render(); return window.__game.ctx.scene.getObjectByName('streets.pool').visible; });
  await game.eval(() => { window.__game.view({ x: -100, z: 0, y: 150, pitch: -1.5 }); });          // a batch out of view is not drawn: look down on the lamps
  await game.settle();
  assert.equal(await pool(), true);
  await game.cmd('streets.show', 'pool', false);
  await game.step(2);
  assert.equal(await pool(), false);
  await game.cmd('streets.show', 'pool', true);
  await game.step(1);
  assert.equal(await pool(), true);
  await game.eval(() => { window.__game.view(null); });

  // --- tiers; crossing Low makes the system anew
  await visit(...HOME);
  for (const tier of ['ultra', 'medium', 'low', 'high']) {
    await game.setQuality(tier);
    await game.step(1);
    await game.settle();
    await game.step(1);
    await game.render();
    assert.deepEqual(await game.cmd('streets.check'), [], tier);
    const c = await game.cmd('streets.count');
    assert.equal(c.shadow !== undefined, tier !== 'low', tier);
    assert.ok(c.solid.triangles > 0 && c.mark.triangles > 0 && c.paved.triangles > 0, tier);
  }

  // --- disposal takes everything away
  const left = await game.eval(() => {
    const { ctx } = window.__game;
    ctx.systems.streets.dispose();
    return ctx.scene.getObjectByName('streets') ? 1 : 0;
  });
  assert.equal(left, 0);
});

// --- pictures
const VIEWS = {
  junction: [-128, -252.2, 1.9, -90, -3, 11],
  roundabout: [-112, 196, 14, -52, -20, 16],
  footbridge: [-32, 188, 2.5, -48, 6, 16],
  pier: [-28, 238, 5, 195, -14, 17],
  rail: [462, -290, 5, 32, -8, 11],
  bridge: [325, -205, 4, -36, -2, 16],
  night: [-128, -252.2, 1.9, -90, -3, 23],
  avenue: [10, 161.5, 1.7, -88, -3, 23],
};
await run({ task: 'streets.world', sys: ALL, at: '-160,-250,0', quality: 'high', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  for (const [name, [x, z, h, yaw, pitch, time]] of Object.entries(VIEWS)) {
    await game.setTime(time);
    const y = h + await game.eval(([a, b]) => Math.max(0, window.__game.ctx.world.heightAt(a, b)), [x, z]);
    await game.teleport(x, z, 0);
    await game.view({ x, z, y, yaw: yaw * RAD, pitch: pitch * RAD });
    await game.settle();
    await game.step(3);
    await game.render();
    await shot('fixture-' + name);
    assert.deepEqual(await game.cmd('streets.check'), [], name);
  }
  // The lamps light the road: the same picture is darker without them.
  const light = () => game.eval(() => {
    const { ctx } = window.__game;
    window.__game.render();
    const c = Object.assign(document.createElement('canvas'), { width: 64, height: 36 });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(ctx.canvas, 0, 0, 64, 36);
    const { data } = g.getImageData(0, 20, 64, 16);
    let s = 0;
    for (let i = 0; i < data.length; i += 4) s += data[i] + data[i + 1] + data[i + 2];
    return s / (data.length / 4) / 3;
  });
  const on = await light();
  await game.cmd('streets.gain', 0, 0, 0, 0, 0);
  await game.step(1);
  const off = await light();
  console.log(`road at night: ${on.toFixed(1)} with lamps, ${off.toFixed(1)} without`);
  assert.ok(on > off * 1.4 && on - off > 5, `${on} ${off}`);
});
