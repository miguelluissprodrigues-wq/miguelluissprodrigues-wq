/**
 * The build through `index.html` with the full manifest: title, Play on foot, then at the wheel: drive, steer,
 * pause, language, teleports, rescue, touch, gamepad, tiers. Runs on the fixture and on the real world.
 * How a player gets there, on foot and among the traffic: game.play.mjs.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const hasData = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false);
if (!hasData) console.log('SKIPPED on data/: data/manifest.json does not exist');
const VIEW = { width: 1280, height: 720 };
const ANCHORS = {
  fixture: ['meet.carpark', 'meet.viewpoint', 'meet.pier', 'activity.bridge'],
  data: ['meet.sprint_start', 'meet.guincho_dunes', 'activity.circuit_grid'],
};

/** The car, or he himself on foot, the solid height under it, the readout and the game state. */
const read = (game) => game.eval(() => {
  const { ctx, cmd } = window.__game;
  const s = cmd['freedrive.state']() ?? cmd['player.state']();
  return {
    ...s, ground: ctx.systems.physics.groundAt(s.x, s.z, s.y + 1), paused: ctx.time.paused, context: ctx.input.context,
    shown: document.querySelector('[data-hud=chart]').checkVisibility({ opacityProperty: true, visibilityProperty: true }),
    dial: ['.speed', '.gear'].map((q) => document.querySelector('[data-hud=cluster] ' + q).textContent), zone: document.querySelector('[data-hud=zone]').textContent,
    camera: Math.hypot(ctx.camera.position.x - s.x, ctx.camera.position.y - s.y, ctx.camera.position.z - s.z),
  };
});
const ahead = (a, b) => (b.x - a.x) * Math.sin(a.heading) - (b.z - a.z) * Math.cos(a.heading);
const turn = (a, b) => Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
const onGround = (s) => {
  assert.ok(Math.abs(s.y - s.ground) < 0.2 && s.onGround >= 3 && s.upright > 0.9, 'not on the ground: ' + JSON.stringify(s));
};
/** These parts are about the controls: an empty street, so that nobody is in the way (traffic has traffic.game.mjs). */
const alone = (game) => game.eval(() => {
  const { ctx, cmd } = window.__game;
  if (!ctx.systems.traffic) return;
  cmd['traffic.force'](0);
  ctx.systems.traffic.reserve({ x: 0, z: 0, r: 20000 });     // nobody parks either
  cmd['traffic.clear'](ctx.stream.focus.x, ctx.stream.focus.z, 5000);
});
// Eight pictures per run (DESIGN 9): of the real world when there is one.
const PICTURES = hasData ? 'data' : 'fixture';
/** At the wheel, in the nearest lane. */
const wheel = async (game) => {
  await game.cmd('freedrive.reset');
  await game.step(30);
  await game.settle();
};
/** On the real world where there is room: a straight of the Marginal, not the lamps and the roundabout of the station. */
const straight = async (game) => {
  await game.teleport(1059, -365, -2.67);
  await game.cmd('freedrive.reset');
  await game.step(30);
};
const pictures = (world) => async ({ game, shot }, name) => {
  await game.settle();
  await game.render();
  if (world === PICTURES) await shot(`${world}-${name}`);
};

for (const world of hasData ? ['fixture', 'data'] : ['fixture']) {
  const look = pictures(world);
  const fixture = world === 'fixture';

  await run({ task: 'game.skeleton', page: 'index', world, viewport: VIEW }, async (session) => {
    const { page, game, shot } = session;
    await alone(game);
    // Title card, in both languages, by keyboard.
    assert.equal(await page.textContent('#card-menu li:first-child button'), 'Play');
    assert.match(await page.textContent('#card'), /OpenStreetMap contributors \(ODbL\)/);
    if (world === PICTURES) await shot(world + '-1-title');
    await page.keyboard.press('ArrowUp');          // round to the last entry, the language
    await page.keyboard.press('Enter');
    await game.step(1);
    assert.equal(await page.textContent('#card-menu li:first-child button'), 'Jogar');
    await page.keyboard.press('Enter');
    await game.step(1);
    const parked = await read(game);
    await game.step(5);
    assert.deepEqual([(await read(game)).x, (await read(game)).paused], [parked.x, true], 'nothing moves behind the title');
    assert.equal(parked.shown, false, 'no display over the title');

    await page.click('#card-menu li:first-child button');
    await page.waitForSelector('#card', { state: 'hidden' });
    await game.step(30);
    // On foot, where the title showed him, and a car waits.
    const foot = await read(game);
    assert.deepEqual([foot.paused, foot.context, foot.state], [false, 'foot', 'foot']);
    assert.ok(Math.abs(foot.y - foot.ground) < 0.1 && Math.hypot(foot.x - parked.x, foot.z - parked.z) < 0.05, 'stands still without input');
    assert.ok(foot.camera > 1.5 && foot.camera < 5, `camera at ${foot.camera} m`);
    assert.ok(await game.eval(() => { const { waiting } = window.__game.ctx.systems.freedrive; const p = window.__game.ctx.systems.player.position; const c = waiting.body.translation(); return Math.hypot(c.x - p.x, c.z - p.z) <= 15; }));
    await wheel(game);
    if (!fixture) await straight(game);
    let start = await read(game);
    onGround(start);
    assert.deepEqual([start.paused, start.context], [false, 'vehicle']);
    assert.ok(Math.abs(start.speed) < 0.05);

    // Forward.
    await page.keyboard.down('KeyW');
    await game.step(150);
    const driven = await read(game);
    onGround(driven);
    assert.ok(ahead(start, driven) > 10, `moved ${ahead(start, driven)} m ahead`);
    assert.ok(Math.abs(turn(start, driven)) < 0.1, 'straight on');
    assert.ok(driven.camera > 5 && driven.camera < 10, `camera at ${driven.camera} m`);
    assert.equal(driven.shown, true);
    assert.match(driven.dial[1], /^[1-9]$/);
    assert.ok(Math.abs(parseInt(driven.dial[0], 10) - driven.speed * 3.6) <= 1);
    if (fixture) assert.match(driven.zone, /Alto/i);
    await look(session, '2-drive');

    // Steer right, then left.
    await page.keyboard.down('KeyD');
    await game.step(40);
    await page.keyboard.up('KeyD');
    const right = await read(game);
    assert.ok(turn(driven, right) > 0.1, `turned ${turn(driven, right)}`);
    await look(session, '3-steer');
    await page.keyboard.up('KeyW');
    await page.keyboard.down('KeyA');
    await game.step(20);                               // the front wheels need a moment to come over
    const over = await read(game);
    await game.step(40);
    await page.keyboard.up('KeyA');
    const left = await read(game);
    assert.ok(turn(over, left) < -0.05, `turned ${turn(right, over)}, then ${turn(over, left)} at ${left.speed} m/s`);

    // Pause: the car freezes at speed, the language changes everywhere, resume goes on.
    await page.keyboard.press('KeyP');
    await game.step(2);
    const paused = await read(game);
    await game.step(30);
    const still = await read(game);
    assert.deepEqual([still.paused, still.context, still.x, still.z, still.shown], [true, 'menu', paused.x, paused.z, false]);
    const language = async (lang) => { await page.click('#menu [data-id=settings]'); await page.click(`#menu [data-id=language] button[data-value=${lang}]`); await page.click('#menu .bar'); await game.step(1); };
    await language('pt');
    assert.equal(await page.textContent('#menu [data-id=resume]'), 'Retomar');
    assert.match(await page.textContent('#menu [data-id=freedrive]'), /Passeio livre/);
    await look(session, '4-pause-pt');
    await language('en');
    await page.click('#menu [data-id=resume]');
    await game.step(10);
    const resumed = await read(game);
    assert.deepEqual([resumed.paused, resumed.context], [false, 'vehicle']);
    assert.ok(Math.hypot(resumed.x - paused.x, resumed.z - paused.z) > 0.2, 'rolls on after the pause');

    // Brake to a stop, then the same key reverses.
    await page.keyboard.down('KeyS');
    await game.step(240);
    assert.ok((await read(game)).speed < -2, 'reverses');
    await page.keyboard.up('KeyS');

    // Back to the road on request.
    await game.cmd('freedrive.reset');
    await game.step(30);
    const back = await read(game);
    onGround(back);
    const lane = await game.eval(([x, z]) => {
      const { roads } = window.__game.ctx.world;
      const hit = roads.nearestEdge(x, z, { excludeFlags: roads.flagMask('private', 'garage') });
      return [hit.dist, roads.edges.width[hit.edge]];
    }, [back.x, back.z]);
    assert.ok(lane[0] <= lane[1] / 2, 'stands on a road');

    // Teleports, also on to a deck over the sea.
    for (const id of ANCHORS[world]) {
      const a = await game.eval((i) => window.__game.ctx.world.anchor(i), id);
      assert.ok(a, 'anchor ' + id);
      await game.teleport(a.x, a.z, a.heading, a.y);
      await game.step(20);
      const s = await read(game);
      assert.ok(Math.hypot(s.x - a.x, s.z - a.z) < 1 && Math.abs(turn(s, a)) < 0.1, `${id}: ${JSON.stringify(s)}`);
      onGround(s);
      assert.ok(Math.abs(s.y - a.y) < 0.3, `${id}: at ${s.y}, the anchor at ${a.y}`);
      assert.ok(s.camera < 10);
    }
    await look(session, '5-teleport');

    // On its roof: the button puts it back on its wheels.
    await game.teleport(start.x, start.z, start.heading);
    await game.eval(() => {
      const { player: { vehicle: car }, physics } = window.__game.ctx.systems;
      const p = car.body.translation();
      physics.setPose(car.body, { x: p.x, y: p.y + 2, z: p.z, rotation: { x: 0, y: 0, z: 1, w: 0 } });
    });
    await game.step(60);
    assert.ok((await read(game)).upright < 0);
    await game.step(120);
    assert.equal(await game.eval(() => window.__game.ctx.systems.player.prompt?.key), 'player.reset');
    await page.keyboard.press('KeyE');
    await game.step(40);
    onGround(await read(game));

    // In the sea: the car sinks, he comes up and swims.
    const sea = fixture ? [400, 250] : await game.eval(() => {
      const { world: w } = window.__game.ctx;
      return [w.bounds.xMin + 2000, w.bounds.zMax - 400];
    });
    assert.ok(await game.eval(([x, z]) => window.__game.ctx.world.heightAt(x, z), sea) < 0);
    await game.teleport(...sea, 0);
    await game.step(300);
    const wet = await game.cmd('player.state');
    assert.deepEqual([wet.state, wet.vehicle], ['swim', null], JSON.stringify(wet));
    assert.ok(Math.abs(wet.y) < 2.5, 'at the surface');

    // Over the border of the world: turned round.
    if (fixture) {
      await game.teleport(560, -248, Math.PI / 2);
      await wheel(game);
      await page.keyboard.down('KeyW');
      let far = 0;
      for (let i = 0; i < 20 && (await read(game)).heading > 0; i++) {
        await game.step(15);
        far = Math.max(far, (await read(game)).x);
      }
      await page.keyboard.up('KeyW');
      const turned = await read(game);
      assert.ok(far > 585 && far < 600 && turned.heading < 0, JSON.stringify([far, turned]));
      onGround(turned);
    }

    assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
    for (const id of ['terrain', 'buildings', 'flora']) assert.deepEqual(await game.eval((i) => window.__game.ctx.systems[i].check(), id), [], id);
  });

  // Touch: a phone held sideways, on-screen controls only.
  await run({ task: 'game.skeleton', page: 'index', world, touch: true, viewport: { width: 844, height: 390 } }, async (session) => {
    const { page, game } = session;
    await alone(game);
    const pointer = (type, id, x, y) => game.eval(([t, i, px, py]) => {
      const el = t === 'pointerdown' ? document.elementFromPoint(px, py) : document.getElementById('touch');
      el.dispatchEvent(new PointerEvent(t, { pointerId: i, pointerType: 'touch', clientX: px, clientY: py, bubbles: true, cancelable: true }));
    }, [type, id, x, y]);
    const centre = async (id) => {
      const b = await page.locator(`[data-touch=${id}]`).boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    await page.tap('#card-menu li:first-child button');
    await page.waitForSelector('#card', { state: 'hidden' });
    await game.step(20);
    await wheel(game);
    if (!fixture) await straight(game);
    const start = await read(game);
    await pointer('pointerdown', 1, ...await centre('throttle'));
    await game.step(120);
    const driven = await read(game);
    assert.ok(ahead(start, driven) > 6, 'the pedal button drives');
    await pointer('pointerdown', 2, ...await centre('steerR'));
    await game.step(40);
    const right = await read(game);
    assert.ok(turn(driven, right) > 0.1, 'the right button steers to the right');
    await look(session, '6-touch');
    await pointer('pointerup', 2, 0, 0);
    await pointer('pointerdown', 2, ...await centre('steerL'));
    await game.step(60);
    assert.ok(turn(right, await read(game)) < -0.1, 'the left one to the left');
    await pointer('pointerup', 2, 0, 0);
    await pointer('pointerup', 1, 0, 0);
    await pointer('pointerdown', 3, ...await centre('brake'));
    await game.step(240);
    assert.ok((await read(game)).speed < -2, 'the brake button reverses');
    await pointer('pointerup', 3, 0, 0);
    await page.tap('[data-touch=pause]');
    await game.step(2);
    assert.equal((await read(game)).paused, true);
    await page.tap('#menu [data-id=resume]');
    await game.step(1);
    assert.equal((await read(game)).paused, false);
  });

  // Gamepad from title to pause.
  await run({
    task: 'game.skeleton', page: 'index', world,
    init: () => {
      const button = () => ({ value: 0, pressed: false, touched: false });
      window.__pad = { id: 'test', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, button) };
      navigator.getGamepads = () => [window.__pad];
    },
  }, async ({ game }) => {
    const pad = (buttons, axes = [0, 0, 0, 0]) => game.eval(([b, a]) => {
      window.__pad.buttons.forEach((x, i) => { x.value = b[i] || 0; x.pressed = x.value > 0.5; });
      window.__pad.axes = a;
    }, [buttons, axes]);
    const tap = async (i) => { await pad({ [i]: 1 }); await game.step(1); await pad({}); await game.step(1); };
    await game.eval(() => { window.dispatchEvent(new Event('gamepadconnected')); });
    await alone(game);
    await tap(0);
    assert.equal(await game.eval(() => window.__game.ctx.game.phase), 'play');
    await game.step(20);
    const stood = await read(game);
    await pad({}, [0, -1, 0, 0]);
    await game.step(60);
    await pad({});
    const walked = await read(game);
    assert.ok(Math.hypot(walked.x - stood.x, walked.z - stood.z) > 1.5, 'the stick walks');
    await wheel(game);
    const start = await read(game);
    await pad({ 7: 1 });
    await game.step(120);
    const driven = await read(game);
    assert.ok(ahead(start, driven) > 6, 'the trigger drives');
    await pad({ 7: 0.5 }, [1, 0, 0, 0]);
    await game.step(40);
    assert.ok(turn(driven, await read(game)) > 0.1, 'the stick steers');
    // The right stick orbits the camera.
    const yaw = () => game.eval(() => { const s = window.__game.cmd['player.state'](); return Math.abs(Math.atan2(Math.sin(s.yaw - s.heading), Math.cos(s.yaw - s.heading))); });
    await pad({}, [0, 0, 1, 0]);
    await game.step(10);
    assert.ok(await yaw() > 0.3);
    await tap(9);
    assert.deepEqual([(await read(game)).paused, (await read(game)).context], [true, 'menu']);
    await tap(0);
    assert.equal((await read(game)).paused, false);
  });

  // Budgets on Low and High at the start, and a tier change on the way.
  for (const quality of ['low', 'high']) {
    await run({ task: 'game.skeleton', page: 'index', world, quality, viewport: VIEW }, async (session) => {
      const { page, game } = session;
      await page.click('#card-menu li:first-child button');
      await page.waitForSelector('#card', { state: 'hidden' });
      await game.settle();
      await game.step(5);
      await look(session, `${quality === 'low' ? 7 : 8}-${quality}`);
      const s = await game.stats();
      console.log(`${world} ${quality} ${JSON.stringify(s)}`);
      const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
      if (quality === 'low') {
        await wheel(game);
        assert.ok(sum(s.calls) <= 150 && sum(s.triangles) <= 400000 && s.gpuMB <= 160);
        const before = await read(game);
        await game.setQuality('medium');
        await game.step(5);
        const after = await read(game);
        assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 0.5 && Math.abs(turn(before, after)) < 0.05, 'the car keeps its place');
        onGround(after);
        assert.equal(after.shown, true);
        const { vehicles, parked } = await game.eval(() => {
          const { vehicles: v, traffic } = window.__game.ctx.systems;
          return { vehicles: v.list.length, parked: traffic.stats().parkedBodies };
        });
        const { bodies } = await game.stats();
        assert.ok(vehicles >= 1 && bodies - vehicles - parked >= 0 && bodies - vehicles - parked <= 16, `no body is left from before: ${bodies} for ${vehicles} vehicles and ${parked} parked`);        // the rest: carriages of the trains
      } else {
        assert.ok(s.triangles.main <= 2.2e6 && s.triangles.shadow <= 350000 && s.calls.main <= 450 && s.calls.shadow <= 200 && s.gpuMB <= 520);
      }
    });
  }
}

// An anchor on a deck, in the harness: he starts on the bridge, and is still there, at the wheel, after a
// change of tier that builds every system again.
await run({ task: 'game.skeleton', sys: 'physics,debugworld,freedrive,vehicles,player', at: 'activity.bridge' }, async ({ game }) => {
  const { y } = await game.eval(() => window.__game.ctx.world.anchor('activity.bridge'));
  const him = await game.cmd('player.state');
  assert.ok(Math.abs(him.y - y) < 0.3 && him.state === 'foot', JSON.stringify(him));
  await game.cmd('freedrive.reset');
  await game.step(5);
  for (const quality of ['low', 'medium']) {
    await game.setQuality(quality);
    await game.step(20);
    const s = await read(game);
    onGround(s);
    assert.ok(Math.abs(s.y - y) < 0.3, `${quality}: at ${s.y}, the anchor at ${y}`);
  }
});

// The real frame loop, as a player gets it: no test mode.
await run({ task: 'game.skeleton', page: 'index', world: hasData ? 'data' : 'fixture', test: false }, async ({ page, game }) => {
  await page.click('#card-menu li:first-child button');
  await page.waitForFunction(() => window.__game.cmd['player.state']().target);
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => window.__game.cmd['player.state']().state === 'vehicle');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__game.cmd['freedrive.state']()?.speed > 4);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyP');
  await page.waitForFunction(() => window.__game.ctx.time.paused);
  const s = await read(game);
  onGround(s);
  // The next session starts where the car is.
  const { core: { x, z, heading }, player } = await game.eval(() => window.__game.ctx.game.buildSave().systems);
  assert.deepEqual([x, z, heading], [s.x, s.z, s.heading]);
  assert.equal(player.vehicle.type, 'hatch_a');
});
