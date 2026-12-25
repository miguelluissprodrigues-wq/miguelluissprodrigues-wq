/**
 * Visits every landmark that has buildings and every venue of the real world: one picture from where a pedestrian would stand,
 * one from about 300 m, the lighthouses by day and by night. Checks the hand-over between levels of detail at each stop.
 *
 *   LANDMARKS_ONLY=casino,venue.nortada   some of them      LANDMARKS_SETS=near,far,night   which pictures (default all)
 *   LANDMARKS_TIER=high                   tier              LANDMARKS_SIZE=640x360          size of the pictures
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { run } from './lib/browser.mjs';
import { loadFromDisk } from '../lib/node-world.mjs';
import { itemsOf, recordBox, siteOf } from '../../src/world/landmarks/site.js';
import { LIGHTS } from '../../src/world/landmarks/forts.js';
import { Kit } from '../../src/world/landmarks/kit.js';
import { inside, ringsOf, toWorld } from '../../src/world/landmarks/shape.js';

const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
if (!existsSync(DATA + 'manifest.json')) {
  console.log('landmarks.tour SKIPPED: no data/');
  process.exit(0);
}
const only = (process.env.LANDMARKS_ONLY || '').split(',').filter(Boolean);
const sets = (process.env.LANDMARKS_SETS || 'near,far,night').split(',');
const quality = process.env.LANDMARKS_TIER || 'high';
const [width, height] = (process.env.LANDMARKS_SIZE || '640x360').split('x').map(Number);
const LIGHTHOUSES = ['farol_de_santa_marta', 'farol_da_guia', 'farol_do_cabo_raso'];

const world = await loadFromDisk(DATA);

/** Largest part of every landmark and venue: `{ id, frame, w, d, top }`. */
const stops = new Map();
for (const key of world.tileSet) {
  const data = await world.loadTile(...key.split('_').map(Number));
  for (const item of itemsOf(world, data)) {
    const { build, site, pose } = siteOf(world, data, item);
    const s = item.kind === 'boat' ? { id: item.id, frame: { ...pose, heading: pose.heading - 2.2 }, w: 12, d: 4, H: 4, ground: 0 }
      : { id: item.id, frame: site.frame, w: site.w, d: site.d, H: site.H, ground: site.ground.max };
    if (item.kind === 'landmark') {                  // the front with the way in, for the picture from near by
      for (const _ of build(new Kit(site.frame, { detail: 0 }), site)) { /* for the door alone */ }
      const { entrance: e, gate } = recordBox(site);
      if (item.id !== 'farol_de_santa_marta') s.front = { ...s, w: 0, d: 0, frame: { ...site.frame, x: e.x, z: e.z, heading: e.heading + Math.PI - 0.35 } };
      if (gate) s.weight = 100;                      // of several houses the one people come to
    }
    const old = stops.get(item.id);
    s.weight = (s.weight || 1) * s.w * s.d;
    if (!old || s.weight > old.weight) stops.set(item.id, s);
  }
}
const raso = world.places.landmarks.index.get('farol_do_cabo_raso');
const cape = stops.get('forte_de_sao_bras');
stops.set('farol_do_cabo_raso', { ...cape, front: null, id: 'farol_do_cabo_raso', H: 19, frame: { ...cape.frame, x: world.places.landmarks.xz[2 * raso], z: world.places.landmarks.xz[2 * raso + 1] } });

/** Footprints near a place, to stand between them and to see past them. */
async function footprints(x, z, r) {
  const out = [];
  for (const key of world.tileSet) {
    const [ix, iz] = key.split('_').map(Number);
    const x0 = world.bounds.xMin + ix * world.tileSize;
    const z0 = world.bounds.zMin + iz * world.tileSize;
    if (x < x0 - r || x > x0 + world.tileSize + r || z < z0 - r || z > z0 + world.tileSize + r) continue;
    const { bld, trees } = await world.loadTile(ix, iz);
    for (let i = 0; i < trees.count; i++) {          // a trunk or a bush in front of the lens
      const [tx, tz] = [trees.xz[2 * i], trees.xz[2 * i + 1]];
      out.push({ ring: [[tx - 1.6, tz - 1.6], [tx - 1.6, tz + 1.6], [tx + 1.6, tz + 1.6], [tx + 1.6, tz - 1.6]], top: 1e3, tree: true });
    }
    for (let i = 0; i < bld.count; i++) out.push({ ring: ringsOf(bld, i).rings[0], top: bld.eave[i] + 2 });
  }
  return out;
}

/** Where to stand: the bearing nearest to the front and the distance nearest to the wish from which the thing can be seen. */
async function stand(s, wish, eye, sea = false) {
  const { frame, w, d, H } = s;
  const near = await footprints(frame.x, frame.z, wish + 60);
  const goal = frame.y + Math.max(H * 0.75, 2);
  let best = null;
  for (let a = -180; a < 180; a += 12) {
    for (const f of [0.75, 1, 1.3]) {
      const turn = frame.heading + ((a + 20) * Math.PI) / 180;
      const reach = wish * f + (Math.abs(Math.sin(turn - frame.heading)) * w + Math.abs(Math.cos(turn - frame.heading)) * d) / 2;
      const x = frame.x + Math.sin(turn) * reach;
      const z = frame.z - Math.cos(turn) * reach;
      const g = Math.max(world.heightAt(x, z), 0);
      if (world.heightAt(x, z) < -0.3 && s.id !== 'venue.nigel_boat' && wish < 100) continue;
      if (near.some((b) => inside(b.ring, x, z))) continue;
      if (sea && world.heightAt(x, z) > -0.3) continue;                                // seen from a boat: nothing stands between
      const y = g + eye;
      let hidden = 0;
      const seen = reach - Math.min(w, d) / 2 - 1;
      for (let t = 1; t < seen; t += Math.max(1, seen / 80)) {
        const [px, pz] = [x + (frame.x - x) * (t / reach), z + (frame.z - z) * (t / reach)];
        const py = y + (goal - y) * (t / reach);
        const wood = /forest|wood|pine/i.test(world.classes.surface[world.coverAt(px, pz)].name) ? 12 : 0;
        if (world.heightAt(px, pz) + wood > py || near.some((b) => b.top > py && inside(b.ring, px, pz))) hidden++;
      }
      const cost = hidden * 25 + Math.abs(a) * (wish > 100 ? 0.05 : 0.6) + Math.abs(f - 1) * 20;
      if (!best || cost < best.cost) best = { cost, x, y, z };
    }
  }
  return best;
}

const wanted = [...stops.values()].filter((s) => !only.length || only.includes(s.id)).sort((a, b) => (a.frame.x - b.frame.x) || (a.frame.z - b.frame.z));
const list = [];
for (const s of wanted) {
  const size = Math.max(s.w, s.d);
  const lamp = LIGHTHOUSES.includes(s.id);
  const pontoon = s.id === 'venue.nigel_boat' && world.anchor(s.id);               // where one walks past the berth, nothing between
  const [px, pz] = pontoon ? toWorld(pontoon, -9, 0.5) : [];
  const from = pontoon ? { x: px, y: pontoon.y + 1.7, z: pz } : s.front ? await stand(s.front, Math.min(Math.max(size * 0.35, s.H * 1.4, 12), 45), 1.7) : await stand(s, Math.min(Math.max(size * 0.45, s.H * 1.15, 9), 60), 1.7);
  const near = { s: s.front || s, name: s.id.replace('venue.', 'v-') + '-near', ...from, look: Math.max(s.H * 0.5, 1.6) };
  let t = s;
  if (lamp) {                                        // the tower itself, not the house or the fort beside it
    const i = world.places.landmarks.index.get(s.id);
    const { foot, top } = LIGHTS[s.id];
    t = { ...s, front: null, w: 6, d: 6, H: top - foot, frame: { ...s.frame, x: world.places.landmarks.xz[2 * i], y: foot, z: world.places.landmarks.xz[2 * i + 1] } };
  }
  const far = { s: t, name: s.id.replace('venue.', 'v-') + '-far', ...((lamp && await stand(t, 300, 8, true)) || await stand(t, 300, 8)), look: t.H * 0.4, fov: 30 };
  if (sets.includes('near')) list.push({ ...near, time: 16.5 });
  if (sets.includes('far')) list.push({ ...far, time: 16.5 });
  if (sets.includes('night') && (lamp || only.length)) {
    list.push({ ...near, name: near.name + '-night', time: 23 });
    if (lamp) list.push({ ...far, name: far.name + '-night', time: 23 });
  }
}

const first = list[0].s.frame;
await run({
  task: 'landmarks.tour', sys: 'physics,environment,post,terrain,ocean,buildings,flora,streets,landmarks', at: `${first.x},${first.z}`, world: 'data', quality,
  viewport: { width, height }, time: 16.5,
}, async ({ game, shot }) => {
  let time = 16.5;
  await game.cmd('landmarks.count', true);           // what was built behind the loading screen is not play
  for (const v of list) {
    if (v.time !== time) await game.setTime(time = v.time);
    const [tx, tz] = toWorld(v.s.frame, 0, 0);
    const ty = v.s.frame.y + Math.max(v.look, 0);
    await game.view({ x: v.x, y: v.y, z: v.z, yaw: Math.atan2(tx - v.x, -(tz - v.z)), pitch: Math.atan2(ty - v.y, Math.hypot(tx - v.x, tz - v.z)) });
    await game.settle();
    await game.step(1);
    const lens = (f) => game.eval((fov) => { const { camera } = window.__game.ctx; camera.fov = fov; camera.updateProjectionMatrix(); }, f);
    if (v.fov) await lens(v.fov);
    await game.render();
    await shot(v.name);
    if (v.fov) await lens(60);
    assert.deepEqual(await game.cmd('landmarks.check'), [], v.name);
    if (!v.s.id.startsWith('venue.') && !v.s.id.endsWith('.light')) {
      const at = await game.cmd('landmarks.get', v.s.id);
      assert.ok(at && (at.exact || v.s.id === 'farol_do_cabo_raso'), v.name + ' is known');
    }
    console.log(v.name);
  }
  const c = await game.cmd('landmarks.count');
  assert.equal(c.main.growths, 0, 'the buffers never grew');
  console.log(`${list.length} pictures; slowest slice ${c.worst.slice} ms (${c.worst.key})`);
});
console.log('landmarks.tour ok');
