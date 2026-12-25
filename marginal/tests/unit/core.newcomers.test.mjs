/** What comes into the scene later waits for its program out of sight, once, and is then as it was. Casters share their depth materials. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BackSide, BufferGeometry, DoubleSide, Float32BufferAttribute, FrontSide, Group, InstancedMesh, Mesh, MeshStandardMaterial, Scene, Texture } from 'three';
import { castersOf, choose } from '../../src/core/gfx/casters.js';
import { Newcomers } from '../../src/core/gfx/newcomers.js';

const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));

/** A renderer that makes one program for every kind named in `material.userData.kind`. */
function stage() {
  const made = new Map(); const programs = []; const open = [];
  const properties = { get: (m) => made.get(m) || made.set(m, {}).get(m) };
  const renderer = {
    properties, info: { programs }, target: 'x', getRenderTarget: () => renderer.target, setRenderTarget: (t) => { renderer.target = t; },
    compileAsync(own) {
      own.traverse((o) => { const { kind } = o.material.userData; if (!programs.includes(kind)) programs.push(kind); Object.assign(properties.get(o.material), { currentProgram: kind, batching: false, instancing: o.isInstancedMesh === true, instancingColor: false, skinning: false }); });
      return new Promise((resolve) => { open.push(resolve); });
    },
  };
  const scene = new Scene();
  const gfx = { renderer, scene, camera: {}, sceneRT: 'scene', lights: { sun: { castShadow: false, shadow: {} } }, ctx: { debug: { error: assert.fail } } };
  const n = new Newcomers(gfx);
  return { scene, n, renderer, finish: async () => { for (const f of open.splice(0)) f(); await new Promise((r) => { setImmediate(r); }); } };
}
const thing = (kind) => { const m = new MeshStandardMaterial(); m.userData.kind = kind; return new Mesh(geometry, m); };

test('a new program is made before its mesh is seen; a known one costs no wait', async () => {
  const { scene, n, renderer, finish } = stage();
  const tile = new Group();
  scene.add(tile);
  n.watch();
  const a = thing('wall');
  a.layers.enable(2);
  const mask = a.layers.mask;
  const house = new Group();
  house.add(a);
  tile.add(house);                                     // a whole branch at once, two levels down
  assert.equal(a.layers.mask, 0);
  assert.equal(renderer.target, 'x', 'the target of whoever was drawing is back');
  await finish();
  assert.equal(a.layers.mask, mask);
  const b = thing('wall');
  house.add(b);                                        // into something that came later itself
  assert.notEqual(b.layers.mask, 0);
  const c = thing('roof');
  house.add(c);
  assert.equal(c.layers.mask, 0);
  await finish();
  assert.equal(c.layers.mask, 1);
  assert.equal(n.count, 2);
  b.material.userData.kind = 'many walls';             // the same material on another kind of object is another program
  const many = new InstancedMesh(geometry, b.material, 3);
  house.add(many);
  assert.equal(many.layers.mask, 0);
});

test('what is put together outside the scene is looked at when it goes in', () => {
  const { n, scene, renderer } = stage();
  n.watch();
  const g = new Group();
  g.add(thing('wall'));
  assert.equal(renderer.info.programs.length, 0);
  scene.add(g);
  assert.equal(renderer.info.programs.length, 1);
});

test('every kind of caster has one depth material, those with cut-out pictures keep to three', () => {
  const plain = [thing('a'), thing('b')];
  const many = new InstancedMesh(geometry, new MeshStandardMaterial(), 2);
  const cut = new Mesh(geometry, new MeshStandardMaterial({ map: new Texture(), alphaTest: 0.5 }));
  const own = thing('c');
  const mine = own.customDepthMaterial = new MeshStandardMaterial();
  for (const o of [...plain, many, cut, own]) choose(null, o, null, null, geometry);
  assert.equal(plain[0].customDepthMaterial, plain[1].customDepthMaterial);
  assert.notEqual(plain[0].customDepthMaterial, many.customDepthMaterial);
  assert.equal(cut.customDepthMaterial, undefined);
  assert.equal(own.customDepthMaterial, mine);
  plain[0].material = cut.material;                    // now it has holes
  choose(null, plain[0], null, null, geometry);
  assert.equal(plain[0].customDepthMaterial, undefined);
  const scene = new Scene();
  scene.add(...plain, many, cut, own);
  scene.traverse((o) => { o.castShadow = true; });
  const seen = [];
  castersOf(scene).traverse((o) => seen.push(o.material));
  assert.equal(seen.length, 5);
  assert.deepEqual([seen[1], seen[2], seen[4]], [plain[1].customDepthMaterial, many.customDepthMaterial, mine]);
  assert.equal(seen[3].alphaTest, 0.5);
});

test('a depth material is compiled as it will be drawn: with the side and the pictures three gives it', () => {
  const front = thing('a'); const both = thing('b'); const own = thing('c');
  both.material.side = DoubleSide;
  own.material.map = new Texture();
  own.customDepthMaterial = new MeshStandardMaterial();
  const scene = new Scene();
  scene.add(front, both, own);
  scene.traverse((o) => { o.castShadow = true; });
  const seen = [];
  castersOf(scene).traverse(({ material: m }) => seen.push([m.side, m.map]));
  assert.deepEqual(seen, [[BackSide, null], [DoubleSide, null], [BackSide, own.material.map]]);
  const known = new Map();
  const properties = { get: (m) => known.get(m) || known.set(m, {}).get(m) };
  const compiled = () => { const n = []; castersOf(scene, properties).traverse((o) => { n.push(o.material); properties.get(o.material).currentProgram = {}; }); return n.length; };
  front.material.side = DoubleSide;
  assert.equal(compiled(), 3);
  assert.equal(compiled(), 1, 'a shared one that has its program is not compiled again, one of a system may have changed');
  front.material.side = FrontSide;
  assert.equal(compiled(), 2, 'but for a side it has not been seen from');
  both.material.side = BackSide;
  for (const p of known.values()) p.__version = 0;
  assert.equal(compiled(), 1, 'once drawn it keeps the program it has');
});

test('after a change of tier what got another material waits as well, but not what shares one between two kinds', async () => {
  const { scene, n, finish } = stage();
  const a = thing('wall'); const b = thing('kerb');
  const both = new InstancedMesh(geometry, b.material, 2);
  scene.add(a, b, both);
  n.watch();
  n.sweep(3);
  n.frame();
  await finish();
  assert.deepEqual([a, b, both].map((o) => o.layers.mask), [1, 1, 1]);
  a.material = thing('fine wall').material;
  n.frame();
  assert.deepEqual([a, b, both].map((o) => o.layers.mask), [0, 1, 1]);
  await finish();
  assert.equal(a.layers.mask, 1);
  n.frame();
  a.material = thing('third wall').material;
  n.frame();
  assert.equal(a.layers.mask, 1, 'the time is over');
});
