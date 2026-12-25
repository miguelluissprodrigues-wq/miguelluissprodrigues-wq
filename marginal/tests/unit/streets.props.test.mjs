/** Models, lamps, signals, the pools of instances and the system without a browser. */
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { Group, Object3D, PerspectiveCamera, MeshBasicMaterial, Vector4 } from 'three';
import create from '../../src/world/streets/index.js';
import { SlotAllocator } from '../../src/world/flora/slots.js';
import { Glow, farLamps } from '../../src/world/streets/glow.js';
import { LAMPS, LampGrid, buildPool, headsOf, lampModel, lampOn } from '../../src/world/streets/lamps.js';
import { ATLAS } from '../../src/world/streets/modelwriter.js';
import { MODELS, MODEL_NAMES, modelHeight, modelMesh } from '../../src/world/streets/models.js';
import { lampLight, propLights, refresh } from '../../src/world/streets/lights.js';
import { BlockBuilder, PropMeshes, capacities, castProp, footOf, modelOf } from '../../src/world/streets/props.js';
import { AMBER, CYCLE, GREEN, RED, SignalStates, commonClocks, cycleState, lensBits } from '../../src/world/streets/signals.js';
import { STILL, stand } from '../../src/world/streets/stands.js';
import { Writer } from '../../src/world/streets/writer.js';
import { loadFromDisk } from '../lib/node-world.mjs';

let world;
before(async () => { world = await loadFromDisk(); });

test('every prop type of the data has a model, except the boat that landmarks draws', () => {
  for (const { name } of world.classes.propType) {
    const m = modelOf(world, name, 12, 34, -1);
    if (name === 'venueBoat') assert.equal(m, null);
    else assert.ok(m in MODELS, name);
  }
});

test('models: sound geometry, slender feet, boats inside their berth', () => {
  for (const name of MODEL_NAMES) {
    for (const part of ['near', 'far', 'glass']) {
      const w = modelMesh(name, part);
      if (!w) continue;
      assert.ok([...w.p, ...w.n, ...w.uv].every(Number.isFinite), `${name}.${part}`);
      assert.ok(w.uv.every((v) => v >= 0 && v <= 1));
      assert.ok(w.triangles <= (part === 'far' ? 170 : 1200), `${name}.${part}: ${w.triangles} triangles`);
      let [x, z, r] = [0, 0, 0];
      for (let k = 0; k < w.p.length; k += 3) {
        x = Math.max(x, Math.abs(w.p[k]));
        z = Math.max(z, Math.abs(w.p[k + 2]));
        const far = Math.hypot(w.p[k] - 0, w.p[k + 1] - MODELS[name].middle, w.p[k + 2]);
        r = Math.max(r, far);
        if (/^(lamp|sign|bus.*Pole|bollard|hydrant)/.test(name) && w.p[k + 1] < 0.4) assert.ok(Math.hypot(w.p[k], w.p[k + 2]) <= 0.2, `${name} is wide at the foot`);
      }
      if (name.startsWith('boat')) assert.ok(2 * x <= 3 && 2 * z <= 8.5, `${name}: ${2 * x} × ${2 * z}`);
      assert.ok(r <= MODELS[name].radius * 1.35 + 0.5, `${name}: radius ${r} of ${MODELS[name].radius}`);
    }
  }
  assert.ok(Math.abs(modelHeight('lamp') - 8) < 0.3);
});

test('sign plates look along the heading of the prop', () => {
  for (const name of ['signStop', 'signGiveWay', 'signCrossing', 'busStopPole']) {
    const w = modelMesh(name, 'far');
    for (let v = 0; v < w.k.length / 4; v++) if (w.k[4 * v] === 2) assert.ok(w.n[3 * v + 2] < -0.99, name);
  }
});

test('slots: ranges never overlap and all come back', () => {
  const s = new SlotAllocator(100);
  const held = [];
  for (let k = 0; k < 400; k++) {
    if (held.length > 5 || (k % 3 === 0 && held.length)) s.release(held.splice(k % held.length, 1)[0]);
    held.push(s.alloc(1 + (k * 7) % 19));
    const used = new Set();
    for (const { start, count } of held) for (let i = start; i < start + count; i++) assert.ok(!used.has(i) && used.add(i));
    assert.equal(used.size, s.used);
  }
  held.forEach((r) => s.release(r));
  assert.equal(s.used, 0);
  assert.equal(s.top, 0);
});

test('instances: chosen by distance and frustum, meshes grow, removal empties them', () => {
  const root = new Object3D();
  const props = new PropMeshes(root, { prop: new MeshBasicMaterial(), glass: new MeshBasicMaterial() }, { near: 1, far: 1 });
  const camera = new PerspectiveCamera(60, 16 / 9, 0.3, 6e4);
  camera.position.set(0, 2, 0);
  camera.updateMatrixWorld();
  const b = new BlockBuilder();
  for (let k = 0; k < 40; k++) b.add('bollard', k * 0.2 - 4, 0, -10, 0.5);       // near, in view
  b.add('bollard', 0, 0, -60, 0);                   // seen in the batch of standing things
  b.add('signal', 0, 0, -70, 0);                    // a far mesh of its own: its lenses change
  b.add('bollard', 0, 0, -400, 0);                  // out of reach
  b.add('bollard', 0, 0, 20, 0);                    // behind
  b.add('busShelter', 0, 0, -30, 0);
  const block = props.add(b.finish({ x0: -250, z0: -450, x1: 250, z1: 50 }));
  const live = { bits: () => 0, water: null };
  props.update(camera, live);
  assert.equal(props.pools.bollard.near.n, 40);
  assert.equal(props.pools.bollard.near.mesh.count, 40);
  assert.equal(props.pools.bollard.far, null);
  assert.deepEqual(props.count().models, { bollard: 41, busShelter: 1, signal: 1 });
  assert.equal(props.pools.signal.far.n, 1);
  assert.equal(props.pools.busShelter.glass.n, 1);
  assert.ok(props.grown >= 1);
  const m = props.pools.signal.far.mesh.instanceMatrix.array;
  assert.deepEqual([m[12], m[13], m[14], m[15]], [0, 0, -70, 1]);
  // Nothing has moved: only the lenses are looked at, and sent only when they change.
  const sent = () => [props.pools.signal.far.mesh.geometry.attributes.aProp.data.version, props.pools.bollard.near.mesh.instanceMatrix.version, props.pools.signal.far.mesh.instanceMatrix.version];
  const before = sent();
  props.update(camera, live);
  assert.deepEqual(sent(), before);
  props.update(camera, { bits: () => 4, water: null });
  assert.deepEqual(sent(), [before[0] + 1, before[1], before[2]]);
  assert.equal(props.pools.signal.far.mesh.geometry.attributes.aProp.data.array[1], 4);
  props.remove(block);
  props.update(camera, live);
  assert.equal(props.count().drawn, 0);
  props.dispose();
  assert.equal(root.children.length, 0);
});

test('a standing thing seen from afar is its far model at its place, and knows where its middle is', () => {
  const w = new Writer('stand');
  const heading = 0.7;
  stand(w, 'lamp', 100, 20, -50, heading, { seed: 0.4, light: 0.5, tint: 1 });
  const m = modelMesh('lamp', 'far');
  assert.equal(w.n, m.p.length / 3);
  assert.equal(w.indices.length, m.i.length);
  const [position, , , prop, , foot] = w.data;
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  for (let v = 0; v < w.n; v++) {
    const [x, y, z] = [m.p[3 * v], m.p[3 * v + 1], m.p[3 * v + 2]];
    const at = [100 + c * x - s * z, 20 + y, -50 + s * x + c * z];
    at.forEach((want, k) => assert.ok(Math.abs(position[3 * v + k] - want) < 1e-4));
    [100, 20 + MODELS.lamp.middle, -50].forEach((want, k) => assert.ok(Math.abs(position[3 * v + k] + foot[4 * v + k] / 1000 - want) < 2e-3));
    assert.deepEqual([foot[4 * v + 3] >> 8, 4 * (foot[4 * v + 3] & 255)], [MODELS.lamp.nearTo, MODELS.lamp.farTo]);
    assert.deepEqual([...prop.subarray(4 * v, 4 * v + 4)], [102, 0, 128, 255]);
  }
  assert.ok(STILL.every((name) => Math.abs(MODELS[name].farTo - 4 * Math.round(MODELS[name].farTo / 4)) < 3 && MODELS[name].farTo <= 1020));
  assert.ok(!STILL.includes('signal') && !STILL.includes('boatSail') && !STILL.includes('powerPole'));
});

test('a floating boat tilts with the water and keeps an upright frame', () => {
  const root = new Object3D();
  const props = new PropMeshes(root, { prop: new MeshBasicMaterial(), glass: new MeshBasicMaterial() }, { near: 1, far: 1 });
  const a = new Float32Array(16);
  const heading = Math.PI / 2;                      // bow to the east
  const [s, c] = [Math.sin(heading), Math.cos(heading)];
  a.set([c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1]);
  props._float(a, 0, MODELS.boatSail, s, c, 0, 0, { drawnHeightAt: (x) => 0.1 * x });
  const back = [a[8], a[9], a[10]];
  assert.ok(back[1] < -0.05, 'the stern is lower than the bow');
  const dot = (i, j) => a[i] * a[j] + a[i + 1] * a[j + 1] + a[i + 2] * a[j + 2];
  for (const [i, j] of [[0, 4], [0, 8], [4, 8]]) assert.ok(Math.abs(dot(i, j)) < 0.02);
  props.dispose();
});

test('props stand on the raised pavement, on decks and on the water as the data says', () => {
  const y = world.heightAt(-70, 155.9);
  assert.ok(Math.abs(footOf(world, 300, -254.2, 19.5) - 19.5) < 1e-6);
  assert.equal(footOf(world, -36, 300, 0), 0);
  assert.ok(footOf(world, -70, 155.9, y) >= y);
});

test('lamps: heads over the road, light falls off and faces, staggered at dusk', () => {
  const [head] = headsOf('lamp', 0, 10, 0, Math.PI / 2, false, 0, 0.5);
  assert.ok(head.x > 1.4 && Math.abs(head.z) < 1e-9 && head.y > 17);
  assert.equal(headsOf('lampDouble', 0, 0, 0, 0, false, 0, 0).length, 2);
  const g = new LampGrid();
  g.add(head);
  const below = g.at(head.x, 10, 0, 0, 1, 0);
  assert.ok(below > 180);
  assert.ok(g.at(head.x + 8, 10, 0, 0, 1, 0) < below / 2);
  assert.ok(g.at(head.x + 5, 11, 0, -1, 0, 0) > 3 * g.at(head.x + 5, 11, 0, 1, 0, 0), 'a wall is lit on the side of the lamp');
  assert.equal(g.at(200, 10, 0, 0, 1, 0), 0);
  assert.equal(lampOn(0.3, 0), 0);
  assert.equal(lampOn(0.99, 1), 1);
  assert.ok(lampOn(0, 0.2) === 1 && lampOn(1, 0.2) === 0);
  assert.ok(['lamp', 'lampOld'].includes(lampModel(world, 'lamp', -130, 155.9)));
});

test('a pool of light covers its circle and lies on the ground', () => {
  const w = new Writer('pool');
  const [x, z] = [-70, 157];
  buildPool(w, world, { x, z, y: world.heightAt(x, z) + 7.8, foot: world.heightAt(x, z), model: 'lamp', seed: 0.4, tint: 0.2 }, 6);
  const m = w.take();
  const p = m.attributes.position.array;
  for (let k = 0; k < p.length; k += 3) assert.ok(Math.abs(p[k + 1] - world.heightAt(p[k], p[k + 2]) - 0.16) < 1e-3);
  assert.equal(m.index.length / 3, 2 * 36 - 4);
  assert.equal(m.attributes.aOff.array[0], -LAMPS.lamp.radius * 100);
});

test('built-in signal cycle: never two greens, amber after green, a walk phase', () => {
  for (const [kind, groups] of [['junction', [0, 1]], ['crossing', [0, 2]]]) {
    const seen = groups.map(() => new Set());
    let before = null;
    for (let t = 0; t < CYCLE[kind] * 2; t += 0.25) {
      const s = groups.map((g) => cycleState(kind, g, t));
      assert.ok(s.filter((v) => v !== 'red').length <= 1, `${kind} at ${t}: ${s}`);
      s.forEach((v, k) => seen[k].add(v));
      if (before && before[0] === 'green' && s[0] !== 'green') assert.equal(s[0], 'amber');
      before = s;
    }
    assert.deepEqual([...seen[0]].sort(), ['amber', 'green', 'red']);
    assert.ok(seen[1].has('green'));
  }
  assert.equal(lensBits('red', 0), RED);
  assert.equal(lensBits('amber', 0.7), AMBER);
  assert.equal(lensBits('greenBlink', 0.2), GREEN);
  assert.equal(lensBits('greenBlink', 0.7), 0);
  assert.equal(lensBits('nonsense', 0), 0);
  assert.equal(lensBits(undefined, 0), 0);
});

test('traffic has the last word on signals; nearby junction signals share a clock', () => {
  const ctx = { world, time: { now: 3 }, systems: {} };
  const s = new SignalStates(ctx);
  assert.ok(['red', 'amber', 'green'].includes(s.state(0, 0)));
  assert.equal(s.state(99, 0), 'off');
  ctx.systems.traffic = { signalState: (signal, group) => (signal === 0 && group === 1 ? 'amber' : undefined) };
  assert.equal(s.state(0, 1), 'amber');
  assert.equal(s.bits(1), AMBER);
  assert.notEqual(s.state(0, 0), undefined);
  const roads = {
    signals: { count: 3, kind: [0, 0, 0], ref: [5, 6, 7] },
    edges: { count: 2, a: [5, 6], b: [6, 7], length: [20, 80] },
  };
  assert.deepEqual(commonClocks(roads), [0, 0, 2]);
});

test('shadow blades stand where the prop stands', () => {
  const w = new Writer('shadow');
  castProp(w, 'lamp', 10, 5, 20, Math.PI / 2);
  const { box } = w.take();
  assert.ok(box[0] > 9.8 && box[3] > 11.5, 'the arm reaches east: ' + box);
  assert.ok(box[1] >= 4.99 && box[4] > 12.5);
});

test('far lamps follow the lit roads and know their tile', () => {
  const gen = farLamps(world, 6);
  let r = gen.next();
  while (!r.done) r = gen.next();
  const { position, look } = r.value;
  assert.ok(position.length / 3 > 20);
  for (let k = 0; k < position.length / 3; k++) {
    const t = world.tileAt(position[3 * k], position[3 * k + 2]);
    assert.deepEqual([look[4 * k + 2], look[4 * k + 3]], [t.ix, t.iz]);
  }
});

test('dispose after an init that never ran: no error', () => {
  const removed = [];
  const streets = create({ gfx: { untrack() {} }, scene: { remove: (o) => removed.push(o.name) } });
  streets.preRender();
  streets.dispose();
  assert.deepEqual(removed, ['streets']);
});

test('glow: only lamps in view are drawn, flat pools begin where the draped ones end, removed lamps go', () => {
  const root = new Group();
  const reach = { value: new Vector4(100, 140, 350, 500) };
  const glow = new Glow(root, { glow: new MeshBasicMaterial(), farPool: new MeshBasicMaterial() }, 64, reach);
  const at = (x, z) => ({ x, y: 8, z, foot: 0, deck: false, seed: 0.5, tint: 0 });
  const ground = { heightAt: () => 0 };
  const a = glow.add(ground, [at(0, -40), at(0, -200), at(0, -600), at(0, 40)]);       // near, far, beyond, behind
  const b = glow.add(ground, [at(5, -210)]);
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 2000);
  camera.position.set(0, 2, 0);
  const look = (yaw) => {
    camera.rotation.y = yaw;
    camera.updateMatrixWorld(true);
    glow.update(1, camera);
    return [glow.glow, glow.pools].map((m) => (m.visible ? m.geometry.instanceCount : 0));
  };
  assert.deepEqual(look(0), [3, 2]);
  assert.deepEqual(look(Math.PI), [1, 0]);
  glow.remove(b);
  assert.deepEqual(look(0), [2, 1]);
  glow.remove(a);
  assert.deepEqual(look(0), [0, 0]);
  glow.add(ground, [at(0, -40)]);
  glow.update(0, camera);
  assert.equal(glow.glow.visible, false, 'nothing by day');
  assert.deepEqual(look(0), [1, 0]);
});

test('the clearance phase of traffic blinks green', () => {
  assert.equal(lensBits('flash', 10.2), GREEN);
  assert.equal(lensBits('flash', 10.7), 0);
});

test('recycling: every symbol is on its own bank', () => {
  const w = modelMesh('recycling', 'near');
  const bank = { glass: 1.21, paper: 0, pack: -1.21 };        // green, blue, yellow
  const seen = {};
  for (let v = 0; v < w.k.length / 4; v++) {
    if (w.k[4 * v] !== 2) continue;
    const [u, t] = [w.uv[2 * v], 1 - w.uv[2 * v + 1]];
    const name = Object.keys(bank).find((n) => {
      const [x, y, a, b] = ATLAS[n];
      return u >= x - 1e-6 && u <= x + a + 1e-6 && t >= y - 1e-6 && t <= y + b + 1e-6 && (seen[n] || []).length < 4;
    });
    (seen[name] ||= []).push(w.p[3 * v]);
  }
  for (const [name, x] of Object.entries(bank)) {
    assert.equal(seen[name].length, 4, name);
    assert.ok(Math.abs(seen[name].reduce((a, b) => a + b, 0) / 4 - x) < 1e-6, `${name} at ${seen[name]}`);
  }
});

test('lights: position, colour, power and cone of lamps, lenses and panels; what is lit follows the hour and the signal', () => {
  const [head] = headsOf('lamp', 0, 10, 0, 0, false, 0, 0.5);
  const lamp = lampLight(head);
  assert.deepEqual([lamp.kind, lamp.x, lamp.y, lamp.z, lamp.dir.join()], ['lamp', head.x, head.y, head.z, '0,-1,0']);
  assert.ok(lamp.candela > 100 && lamp.candela < 130 && lamp.reach > 20 && lamp.cone > 1 && lamp.cone < Math.PI / 2);
  assert.ok(lamp.color[0] === 1 && lamp.color[1] > lamp.color[2] && lamp.color[2] < 0.4, 'linear warm white: ' + lamp.color);
  assert.equal(refresh(lamp, 0, null).on, 0);
  assert.equal(refresh(lamp, 1, null).on, 1);
  assert.equal(lampLight(headsOf('lampOld', 0, 0, 0, 0, false, 0, 0)[0]).cone, Math.PI);

  // Heading east: a lens looks east and lies 0.256 m east of its pole, as the model has it.
  for (const [model, n] of [['signal', 3], ['signalPed', 2]]) {
    const list = [];
    propLights(list, model, 100, 5, 50, Math.PI / 2, 4 * 7 + 2);
    assert.equal(list.length, n);
    const w = modelMesh(model, 'far');
    for (const l of list) {
      assert.ok(Math.abs(l.dir[0] - 1) < 1e-9 && Math.abs(l.dir[2]) < 1e-9);
      assert.equal(l.kind, 'signal');
      const at = [];
      for (let v = 0; v < w.k.length / 4; v++) if (w.k[4 * v] === 4 && (w.k[4 * v + 1] & 127) === l.bit) at.push([w.p[3 * v + 1], w.p[3 * v + 2]]);
      const mean = at.reduce((a, b) => [a[0] + b[0] / at.length, a[1] + b[1] / at.length], [0, 0]);
      assert.ok(Math.abs(l.y - 5 - mean[0]) < 1e-6 && Math.abs(l.x - 100 + mean[1]) < 1e-6 && Math.abs(l.z - 50) < 1e-6, model);
    }
    const lit = (bits) => list.map((l) => refresh(l, 0, (ref) => { assert.equal(ref, 30); return bits; }).on);
    assert.deepEqual(lit(RED), n === 3 ? [1, 0, 0] : [1, 0]);
    assert.deepEqual(lit(GREEN), n === 3 ? [0, 0, 1] : [0, 1]);
    assert.deepEqual(lit(0), Array(n).fill(0));
  }
  const signs = [];
  propLights(signs, 'busShelter', 0, 0, 0, 0, -1);
  assert.deepEqual(signs.map((l) => l.dir.join()), ['-1,0,0', '1,0,0', '0,-1,0']);
  assert.ok(signs.every((l) => l.kind === 'sign' && l.candela > 0 && refresh(l, 0, null).on === 0 && refresh(l, 1, null).on === 1));
  const none = [];
  propLights(none, 'bench', 0, 0, 0, 0, -1);
  assert.equal(none.length, 0);
});

test('room for instances follows from the counts in the manifest and the reach of the tier', () => {
  const at = (near, far, lod0Radius, lod1Radius) => capacities(world, { near, far }, { lod0Radius, lod1Radius });
  const [low, high] = [at(0.45, 0.42, 150, 500), at(1, 1, 350, 1100)];
  const most = world.manifest.max.quadProps[world.ids.propType.lamp];
  for (const name of MODEL_NAMES) {
    assert.ok(low[name].far <= high[name].far && low[name].near <= high[name].near, name);
    assert.ok(Number.isInteger(high[name].far) && high[name].far >= 8);
  }
  assert.ok(high.lamp.far >= Math.min(most, 8));
  const root = new Object3D();
  const props = new PropMeshes(root, { prop: new MeshBasicMaterial(), glass: new MeshBasicMaterial() }, { near: 1, far: 1 }, high);
  assert.equal(props.pools.signal.far.capacity, high.signal.far);
  props.dispose();
});
