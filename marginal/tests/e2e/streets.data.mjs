/**
 * streets on the real map: what it adds to the frame at the busiest places on every kind of screen, against its share of the
 * budgets (DESIGN A.7, 30 MB), and pictures of real places by day and at night: tests/out/streets/data-*.png, phone-*.png.
 *   node tests/e2e/streets.data.mjs [desktop] [phone] [tour]
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';

const parts = process.argv.slice(2);
const wanted = (p) => !parts.length || parts.includes(p);
const RAD = Math.PI / 180;
const ALL = 'physics,environment,post,terrain,ocean,buildings,flora,streets';
// x, z, metres above the ground, compass bearing, pitch: along the street, as a driver sees it.
const SPOTS = {
  station: [118, -62, 2.6, 255, -4],
  oldtown: [-30, 350, 2.2, -20, -4],
  signals: [37, -214, 2, 234, 0],
  marginal: [1843, -384, 2.4, 80, -4],
  marks: [375, -3250, 2.6, 60, -4],                  // the densest markings of the map
  lamps: [-375, 125, 2.4, 20, -4],                   // the most lamps around one point
};
const TOUR = {
  signals: [4585, -1387.7, 1.8, 209, 2, 18], signalsNight: [37.4, -214.4, 1.8, 234, 2, 23], roundabout: [-1262, -490, 9, 0, -22, 17],
  oldtown: [-30, 350, 2.2, -20, -4, 22], station: [235, -107, 2.2, -60, -14, 15], a5: [2195, -4660, 2, 150, 0, 15], marina: [255, 790, 5, -60, -12, 17],
  kerb: [-33, -22, 1.3, 40, -18, 11], gate: [705.1, -1098.9, 1.9, -66, -6, 11], recycling: [9, -31, 1.7, 180, -8, 11],
};

async function look(game, [x, z, h, yaw, pitch], time) {
  await game.setTime(time);
  const y = h + await game.eval(([a, b]) => Math.max(0, window.__game.ctx.world.heightAt(a, b)), [x, z]);
  await game.teleport(x, z, 0);
  await game.view({ x, z, y, yaw: yaw * RAD, pitch: pitch * RAD });
  await game.settle();
  await game.step(3);
  await game.render();
  assert.deepEqual(await game.cmd('streets.check'), []);
}

/** What the system adds to the frame, as the difference with it hidden; its own memory in MB. */
async function cost(game) {
  const full = await game.stats();
  await game.cmd('streets.show', false);
  await game.render();
  const bare = await game.stats();
  await game.cmd('streets.show', true);
  await game.render();
  const mb = await game.eval(() => {
    const { ctx } = window.__game;
    let bytes = 0;
    const seen = new Set();
    const add = (a) => {
      const array = a && (a.array || (a.data && a.data.array));
      if (array && !seen.has(array)) { seen.add(array); bytes += array.byteLength; }
    };
    ctx.scene.getObjectByName('streets').traverse((o) => {
      if (!o.geometry) return;
      Object.values(o.geometry.attributes).forEach(add);
      add(o.geometry.index);
      add(o.instanceMatrix);
      for (const t of [o._matricesTexture, o._indirectTexture, o._colorsTexture]) if (t) bytes += t.image.data.byteLength;
    });
    const atlas = ctx.config.quality === 'low' ? 256 : 512;
    return (bytes + ((256 * 256 + atlas * atlas) * 4 * 4) / 3) / 1e6;
  });
  const { props } = await game.cmd('streets.count');
  return {
    calls: full.calls.main - bare.calls.main, shadowCalls: full.calls.shadow - bare.calls.shadow,
    triangles: full.triangles.main - bare.triangles.main, shadowTriangles: full.triangles.shadow - bare.triangles.shadow,
    mb, frame: full.calls.main, frameTriangles: full.triangles.main, gpuMB: full.gpuMB, ms: full.ms.streets, props: props.drawn,
  };
}

const say = (where, c) => console.log(`${where}: +${c.calls} calls, +${c.triangles} triangles, shadow +${c.shadowCalls} / +${c.shadowTriangles}, `
  + `${c.mb.toFixed(1)} MB, ${c.ms.toFixed(2)} ms, ${c.props} props; frame ${c.frame} calls, ${c.frameTriangles} triangles, ${c.gpuMB} MB`);

async function measure(game, label, limit) {
  const over = [];
  for (const [name, spot] of Object.entries(SPOTS)) {
    for (const time of [12, 23]) {
      await look(game, spot, time);
      const c = await cost(game);
      say(`${label} ${name} ${time} h`, c);
      if (c.calls > limit.calls || c.triangles > limit.triangles || c.mb > limit.mb) over.push(`${name} ${time} h`);
    }
  }
  assert.deepEqual(over, [], label + ': over its share');
}
const HIGH = { calls: 45, triangles: 400e3, mb: 30 };
const LOW = { calls: 45, triangles: 25e3, mb: 12 };

if (wanted('desktop')) {
  await run({ task: 'streets.data', sys: ALL, world: 'data', at: '118,-62', quality: 'high', viewport: { width: 1280, height: 720 } }, ({ game }) => measure(game, 'high', HIGH));
}
if (wanted('phone')) {
  await runPhone(PHONES.iphone.wide, { task: 'streets.data', sys: ALL, world: 'data', at: '118,-62', quality: 'low' }, async ({ game, shot, rotate }) => {
    await measure(game, 'low phone wide', LOW);
    await look(game, SPOTS.signals, 23);
    await shot('phone-low-wide');
    await rotate(PHONES.iphone.tall);
    await look(game, SPOTS.oldtown, 12);
    say('low phone tall oldtown 12 h', await cost(game));
    await shot('phone-low-tall');
  });
  await runPhone(PHONES.pro.wide, { task: 'streets.data', sys: ALL, world: 'data', at: '118,-62', quality: 'high' }, async ({ game, shot }) => {
    await look(game, SPOTS.signals, 23);
    say('high phone wide signals 23 h', await cost(game));
    await shot('phone-high-wide');
  });
}
if (wanted('tour')) {
  await run({ task: 'streets.data', sys: ALL, world: 'data', at: '118,-62', quality: 'high', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
    for (const [name, view] of Object.entries(TOUR)) {
      await look(game, view, view[5]);
      await shot('data-' + name);
    }
  });
}
