/**
 * Driving by touch alone on the real map (docs/PHONE.md §3): Play by tap, 300 m along a street, stop, reverse, look round, the
 * pause menu, another vehicle and other weather; then the manoeuvres that the controls were tuned with, by four vehicles.
 * PHONE_PART=street|slider|feel runs one part. Prints SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { PHONES, runPhone } from './lib/phone.mjs';
import { Thumbs } from './lib/thumbs.mjs';

const hasData = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false);
if (!hasData) {
  console.log('SKIPPED: data/manifest.json does not exist');
  process.exit(0);
}
const only = process.env.PHONE_PART;
const part = async (name, fn) => { if (!only || only === name) await fn(); };
const options = { task: 'phone.drive', page: 'index', world: 'data' };
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Starts on empty streets: these thumbs look at nobody (among traffic: traffic.game.mjs). */
const play = async ({ page, game, touch }) => {
  await touch.tap('#card-menu li:first-child button');
  await page.waitForSelector('#card', { state: 'hidden' });
  assert.equal(await game.eval(() => window.__game.ctx.game.phase), 'play');
  await game.eval(() => {
    const { cmd, ctx: { stream: { focus }, systems: { traffic } } } = window.__game;
    cmd['traffic.force'](0);
    traffic.reserve({ x: focus.x, z: focus.z, r: 20000 });      // and nobody parks
    cmd['traffic.clear'](focus.x, focus.z, 5000);
    cmd['freedrive.reset']();                                   // the game begins on foot, this test at the wheel
  });
  await game.step(20);
  await game.settle();
};
/** Open a page of the pause menu by tap. */
const openPage = async ({ game, touch }, id) => {
  await touch.tap('[data-touch=pause]');
  await game.step(2);
  await touch.tap(`#shell .core-menu [data-id="${id}"]`);
};
const place = async (game, thumbs, x, z, heading, y) => {
  await game.teleport(x, z, heading, y);
  await game.step(30);
  await game.settle();
  thumbs.presses = 0;
};

/** The whole loop of the brief on one phone. */
async function street(phone) {
  await runPhone(phone, options, async (session) => {
    const { game, touch } = session;
    const thumbs = new Thumbs(session);
    await play(session);
    const start = await thumbs.state();
    const run = await thumbs.follow(await thumbs.route([start.x, start.z], [450, -250]), { speed: 45, metres: 300, seconds: 90 });
    console.log(`${phone.name} street ${JSON.stringify(run)}`);
    assert.ok(run.metres >= 300 && run.worst < 2.5 && run.mean < 0.8 && run.presses > 20, JSON.stringify(run));

    const seconds = await thumbs.stop();
    let s = await thumbs.state();
    assert.ok(seconds < 4 && Math.abs(s.speed) < 0.5 && s.health > 0.95, `stops in ${seconds} s: ${JSON.stringify(s)}`);
    const { x, z, heading } = s;
    await thumbs.hold(['brake']);                              // held on: reverse
    await game.step(90);
    await thumbs.hold([]);
    s = await thumbs.state();
    const back = (s.x - x) * -Math.sin(heading) + (s.z - z) * Math.cos(heading);
    assert.ok(back > 1 && s.speed < -1, `reverses: ${back.toFixed(1)} m, ${s.speed.toFixed(1)} m/s`);
    await thumbs.hold(['throttle']);                           // which stops it, and goes on
    await game.step(120);
    await thumbs.hold([]);
    assert.ok((await thumbs.state()).speed > 2);
    await thumbs.stop();

    // Look round with a third finger while the car goes; the camera comes back by itself.
    const yaw = () => game.eval(() => window.__game.cmd['player.state']().yaw);
    await thumbs.hold(['throttle']);
    await game.step(20);
    const before = await yaw();
    const { width } = session.page.viewportSize();
    const eye = await touch.down([width * 0.5, 150]);
    await eye.by(110, 0, 4);
    await game.step(2);
    const turned = turn(before, await yaw());
    assert.ok(Math.abs(turned) > 0.4, `the camera turns ${turned.toFixed(2)} rad`);
    assert.ok(await game.eval(() => window.__game.ctx.input.axis('throttle')) > 0.5, 'the pedal stays down');
    await eye.up();
    await thumbs.hold(['brake']);
    await game.step(60 * 5);
    await thumbs.hold([]);
    const c = await thumbs.state();
    assert.ok(Math.abs(turn(c.heading, await yaw())) < 0.35, 'back behind the car');

    // The menu.
    await openPage(session, 'freedrive');
    await touch.tap('#shell .row[data-id=weather] .go');
    await touch.tap('#shell .row[data-id=rain] .go');
    assert.equal(await game.eval(() => window.__game.ctx.env.weather.kind), 'rain');
    await touch.tap('#shell .bar');
    await touch.tap('#shell .row[data-id=vehicle] .go');
    await touch.tap('#shell .row[data-id=van_a] .go');
    await game.step(6);
    assert.equal(await game.eval(() => window.__game.ctx.time.paused), false);
    // It is brought to the kerb; his own stays with him until he takes the other.
    assert.deepEqual(await game.eval(() => { const { freedrive } = window.__game.ctx.systems; return [freedrive.waiting?.type, freedrive.car.type]; }), ['van_a', 'hatch_a']);
    await game.eval(() => { const { player, freedrive } = window.__game.ctx.systems; player.enter(freedrive.waiting, { now: true }); });
    await game.step(6);
    s = await thumbs.state();
    assert.equal(s.type, 'van_a');
    const from = await thumbs.state();
    await thumbs.hold(['throttle']);
    await game.step(120);
    await thumbs.hold([]);
    const to = await thumbs.state();
    assert.ok(Math.hypot(to.x - from.x, to.z - from.z) > 3, 'the van drives');
  });
}

await part('street', async () => {
  for (const phone of [PHONES.iphone.tall, PHONES.iphone.wide, PHONES.android.tall, PHONES.android.wide]) await street(phone);
});

/** The other steering scheme, chosen by tap. */
await part('slider', () => runPhone(PHONES.iphone.wide, options, async (session) => {
  const { game, touch, page } = session;
  await play(session);
  await openPage(session, 'core.controls');
  await touch.tap('#shell .row[data-id=scheme] button[data-value=stick]');
  await touch.tap('#shell .bar');
  await touch.tap('#shell .core-menu [data-id=resume]');
  await game.step(2);
  const box = await page.locator('#touch .slider').boundingBox();
  const middle = [box.x + box.width / 2, box.y + box.height / 2];
  const thumb = await touch.down(middle);
  const steer = () => game.eval(() => window.__game.ctx.input.axis('steer'));
  await game.step(10);
  assert.ok(Math.abs(await steer()) < 0.03);
  await thumb.by(box.width / 4, 0);
  await game.step(20);
  const half = await steer();
  await thumb.by(box.width, 0);                                // far beyond the end, off the slider
  await game.step(20);
  const full = await steer();
  assert.ok(half > 0.3 && half < 0.8 && full > 0.98, `${half} ${full}`);
  await thumb.up();
  await game.step(20);
  assert.equal(await steer(), 0);
}));

// --- manoeuvres --------------------------------------------------------------------------

/** Round the roundabout at the station once. */
const ring = (game, x, z) => game.eval(([x0, z0]) => {
  const { roads } = window.__game.ctx.world;
  const mask = roads.flagMask('roundabout');
  const round = (e) => (roads.edges.flags[e] & mask) !== 0;
  let first = -1;
  let least = Infinity;
  for (let e = 0; e < roads.edges.length.length; e++) {
    if (!round(e)) continue;
    const [px, pz] = roads.pointAlong(e, roads.edges.length[e] / 2);
    const d = Math.hypot(px - x0, pz - z0);
    if (d < least) { least = d; first = e; }
  }
  const start = roads.isPermitted(2 * first) ? 2 * first : 2 * first + 1;
  const points = [];
  let de = start;
  let laps = 0;
  for (let i = 0; i < 40 && laps < 2; i++) {
    const l = roads.edges.length[de >> 1];
    const n = Math.max(1, Math.round(l / 4));
    for (let k = 0; k < n; k++) points.push(roads.lanePoint(de, 0, ((de & 1 ? n - k : k) * l) / n).slice(0, 2));
    const node = roads.endNode(de);
    let next = -1;
    for (let j = roads.nodes.adjStart[node]; j < roads.nodes.adjStart[node + 1]; j++) {
      const to = roads.nodes.adj[j];
      if (round(to >> 1) && to >> 1 !== de >> 1 && roads.isPermitted(to)) next = to;
    }
    if (next < 0) break;
    de = next;
    if (de === start) laps++;
  }
  // Points closer than 2 m to the one before make false corners.
  return points.filter((p, i) => i === 0 || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 2);
}, [x, z]);

/** Turn about in a street: left lock, back with right lock, left lock again. */
async function threePoint({ game }, thumbs) {
  const start = await thumbs.state();
  const side = (s) => (s.x - start.x) * Math.cos(start.heading) + (s.z - start.z) * Math.sin(start.heading);   // + right
  let frames = 0;
  let moves = 0;
  let s = start;
  const left = () => Math.PI - Math.abs(turn(start.heading, s.heading));
  const go = async (controls, until) => {
    moves++;
    let t = 0;
    await thumbs.hold(controls);
    do {
      await game.step(4);
      t += 4;
      s = await thumbs.state();
    } while (t < 300 && !until(s));
    frames += t;
  };
  while (left() > 0.25 && moves < 7) {
    await go(['throttle', 'steerL'], (q) => left() < 0.25 || side(q) < -4.2 || q.speed > 5);
    frames += 60 * await thumbs.stop();
    if (left() < 0.25) break;
    await go(['brake', 'steerR'], (q) => side(q) > -0.6 || left() < 0.25);
    await thumbs.hold(['throttle', 'steerL']);                 // the throttle brakes a car that rolls back
  }
  await thumbs.stop();
  return { moves, seconds: Math.round(frames / 60), left: +left().toFixed(2), health: s.health };
}

/** Out of a marked bay backwards, turning. */
async function outOfBay({ game }, thumbs) {
  const bay = await game.eval(() => {
    const { ctx } = window.__game;
    const { physics, vehicles } = ctx.systems;
    const car = ctx.systems.freedrive.car.body.translation();
    const free = [];
    for (const tile of ctx.stream.active.values()) {
      const p = tile.data.parking;
      for (let i = 0; i < p.count; i++) {
        const x = p.xz[2 * i]; const z = p.xz[2 * i + 1]; const h = p.heading[i];
        const kind = ctx.world.classes.parkingKind[p.kind[i]];
        if (kind.id !== 1 || kind.width < 2.3 || !vehicles.solidAt(x, z)) continue;     // at right angles
        // Room behind it: asphalt, and nothing solid.
        const bx = -Math.sin(h); const bz = Math.cos(h);
        const from = { x: x + bx * 2, y: physics.groundAt(x, z, p.y[i] + 2) + 0.8, z: z + bz * 2 };
        let ok = !vehicles.nearest(x + bx * 5, z + bz * 5, 5);
        for (const a of [-0.8, -0.4, 0, 0.4]) {
          const dir = { x: bx * Math.cos(a) - bz * Math.sin(a), y: 0, z: bz * Math.cos(a) + bx * Math.sin(a) };
          ok &&= !physics.raycast(from, dir, 9, physics.GROUPS.STATIC | physics.GROUPS.TERRAIN | physics.GROUPS.VEHICLE);
        }
        if (ok) free.push({ x, z, h, y: p.y[i], d: Math.hypot(x - car.x, z - car.z) });
      }
    }
    return free.sort((a, b) => a.d - b.d)[0] || null;
  });
  if (!bay) return null;
  await place(game, thumbs, bay.x, bay.z, bay.h, bay.y);
  const start = await thumbs.state();
  await thumbs.hold(['brake']);
  await game.step(75);
  let t = 75;
  let s = await thumbs.state();
  while (Math.abs(turn(start.heading, s.heading)) < 1 && t < 480) {
    await thumbs.hold(s.speed < -2.2 ? ['steerR'] : ['brake', 'steerR']);
    await game.step(4);
    t += 4;
    s = await thumbs.state();
  }
  await thumbs.hold(['throttle', 'steerL']);
  await game.step(40);
  await thumbs.stop();
  s = await thumbs.state();
  return { seconds: +(t / 60).toFixed(1), turned: +turn(start.heading, s.heading).toFixed(2), metres: +Math.hypot(s.x - start.x, s.z - start.z).toFixed(1), health: s.health };
}

await part('feel', async () => {
  for (const phone of [PHONES.pro.tall, PHONES.pro.wide]) {
    await runPhone(phone, options, async (session) => {
      const { game, shot } = session;
      await play(session);
      const thumbs = new Thumbs(session);
      const home = await thumbs.state();
      const lap = await ring(game, home.x, home.z);
      // The row of trees along the road west of it, in pairs.
      const row = await game.eval(([x, z]) => {
        const out = [];
        for (const tile of window.__game.ctx.stream.active.values()) {
          const { trees } = tile.data;
          for (let i = 0; i < trees.count; i++) {
            const tx = trees.xz[2 * i]; const tz = trees.xz[2 * i + 1];
            if (tx < x - 38 && tx > x - 86 && Math.abs(tz - z - 20) < 6) out.push([tx, tz]);
          }
        }
        return out.sort((a, b) => b[0] - a[0]);
      }, [home.x, home.z]);
      for (const type of ['city_a', 'van_a', 'super_a', 'moto_a']) {
        await game.cmd('freedrive.vehicle', type);
        await game.step(6);
        const report = {};

        await place(game, thumbs, lap[0][0], lap[0][1], Math.atan2(lap[1][0] - lap[0][0], -(lap[1][1] - lap[0][1])));
        report.roundabout = await thumbs.follow(lap, { speed: 40, seconds: 60 });

        if (row.length >= 4) {
          const [ax, az] = row[0]; const [bx, bz] = row[row.length - 1];
          const l = Math.hypot(bx - ax, bz - az); const ux = (bx - ax) / l; const uz = (bz - az) / l;
          const gap = l / (row.length - 1);
          const wave = (side, wide, shift) => {
            const line = [];
            for (let s = -gap; s <= l + gap; s += 1) {
              const a = shift + side * wide * Math.cos((Math.PI * (s + gap / 2)) / (2 * gap));
              line.push([ax + ux * s - uz * a, az + uz * s + ux * a]);
            }
            return line;
          };
          await place(game, thumbs, ax, az, 0);
          // The wave with most room to lamps, signs and trunks.
          const waves = [];
          for (const side of [1, -1]) for (const wide of [2.2, 2.6, 3, 3.4, 3.8]) for (const shift of [-0.9, -0.45, 0, 0.45, 0.9]) waves.push(wave(side, wide, shift));
          const [line, room] = await game.eval((lines) => {
            const { physics } = window.__game.ctx.systems;
            const { Ball } = physics.RAPIER;
            const clear = (line) => {
              for (let r = 2; r > 0.4; r -= 0.1) {
                const ball = new Ball(r);
                if (line.every(([x, z]) => !physics.shapeCast(ball, { x, y: physics.groundAt(x, z) + r + 0.45, z }, null, { x: 0, y: 1, z: 0 }, 0.05, physics.GROUPS.STATIC))) return r;
              }
              return 0;
            };
            return lines.map((line) => [line, clear(line)]).sort((a, b) => b[1] - a[1])[0];
          }, waves);
          await place(game, thumbs, line[0][0], line[0][1], Math.atan2(line[2][0] - line[0][0], -(line[2][1] - line[0][1])));
          report.slalom = await thumbs.follow(line, { speed: 22, seconds: 40 });
          Object.assign(report.slalom, { room: +room.toFixed(1), health: (await thumbs.state()).health });
        }

        // The straightest piece of the Marginal nearby: out to the other lane and back in, at 80 km/h.
        const road = await game.eval(() => {
          const { roads } = window.__game.ctx.world;
          let best = null;
          for (let e = 0; e < roads.edges.length.length; e++) {
            const l = roads.edges.length[e];
            if (l < 230 || roads.names[roads.edges.name[e]] !== 'Avenida Marginal') continue;
            const h = (s) => roads.pointAlong(e, s)[2];
            let bend = 0;
            for (let s = 10; s < l - 10; s += 10) bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(h(s) - h(l / 2)), Math.cos(h(s) - h(l / 2)))));
            if (!best || bend < best.bend) best = { e, bend, l };
          }
          return best;
        });
        const lanes = road && await game.eval(({ e }) => {
          const { roads } = window.__game.ctx.world;
          const de = roads.isPermitted(2 * e) ? 2 * e : 2 * e + 1;
          const l = roads.edges.length[e];
          const smooth = (t) => { const u = Math.min(Math.max(t, 0), 1); return u * u * (3 - 2 * u); };
          const points = [];
          for (let s = 60; s < Math.min(l - 20, 420); s += 4) {
            const [x, z, h] = roads.lanePoint(de, 0, de & 1 ? l - s : s);
            const a = 3 * (smooth((s - 200) / 50) - smooth((s - 300) / 50));
            points.push([x - Math.cos(h) * a, z - Math.sin(h) * a]);         // to the left, towards the middle
          }
          return points;
        }, road);
        assert.ok(road, 'a straight of the Marginal');
        await place(game, thumbs, lanes[0][0], lanes[0][1], Math.atan2(lanes[1][0] - lanes[0][0], -(lanes[1][1] - lanes[0][1])));
        report.lanes = await thumbs.follow(lanes, { speed: 80, seconds: 40 });

        await place(game, thumbs, 72, -27, -1.36);
        await game.cmd('freedrive.reset', {});
        await game.step(20);
        if (type !== 'moto_a') report.threePoint = await threePoint(session, thumbs);
        await place(game, thumbs, home.x, home.z, home.heading);
        if (type !== 'moto_a') report.bay = await outOfBay(session, thumbs);
        console.log(`${phone.name} ${type}`);
        for (const [what, r] of Object.entries(report)) console.log(`  ${what} ${JSON.stringify(r)}`);
        const { roundabout, slalom, lanes: change, threePoint: about, bay } = report;
        assert.ok(roundabout.done && roundabout.worst < 1.8 && roundabout.mean < 1, 'roundabout');
        assert.ok(change.done && change.worst < 1.2 && change.top > 70, 'lane change');
        assert.ok(!slalom || (slalom.done && slalom.health > 0.95), 'slalom');
        assert.ok(!about || (about.left <= 0.25 && about.moves <= 7 && about.health > 0.85), 'three-point turn');
        assert.ok(!bay || (Math.abs(bay.turned) > 0.8 && bay.metres < 20 && bay.health > 0.95), 'parking bay');
        await game.render();
        await shot(`feel-${phone.name}-${type}`);
      }
    });
  }
});
