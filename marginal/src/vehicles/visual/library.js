/**
 * What all vehicles share: the material, the lettering texture and the geometry of every type
 * and level, made on first use and kept until `dispose`. One library per graphics state.
 */
import { BufferAttribute, BufferGeometry, Box3, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Sphere, Vector3 } from 'three';
import { createAtlas } from './atlas.js';
import { SLOT, STRIDE, createMaterial } from './material.js';
import { buildModel, buildModelSteps } from './models.js';

/**
 * Tier knobs. Distances in metres from the camera up to which a level is drawn; beyond `box`
 * nothing is. `spot`: a vehicle asks for a real headlamp within this distance; `blob`: strength
 * of the contact shadow; `shadow`: vehicles cast within this distance.
 */
export const VEHICLE_KNOBS = {
  low: { near: 0, mid: 15, far: 70, box: 320, spot: 0, blob: 0.75, shadow: 0 },
  medium: { near: 14, mid: 50, far: 220, box: 550, spot: 35, blob: 0.45, shadow: 60 },
  high: { near: 22, mid: 75, far: 320, box: 800, spot: 45, blob: 0.45, shadow: 60 },
  ultra: { near: 35, mid: 110, far: 450, box: 1100, spot: 45, blob: 0.45, shadow: 60 },
};

const LEVEL_NAMES = ['near', 'mid', 'far', 'box'];
const libraries = new WeakMap();

/** The library of `ctx`, made anew when the tier has crossed the Low boundary. */
export function libraryOf(ctx) {
  const low = ctx.config.quality === 'low';
  let lib = libraries.get(ctx.gfx);
  if (lib && lib.low !== low) { lib.dispose(); lib = null; }
  if (!lib) libraries.set(ctx.gfx, (lib = new Library(ctx, low)));
  return lib;
}

/** Release everything shared, if it exists. Call after the last visual is gone. */
export function disposeLibrary(ctx) {
  libraries.get(ctx.gfx)?.dispose();
  libraries.delete(ctx.gfx);
}

class Library {
  constructor(ctx, low) {
    this.gfx = ctx.gfx;
    this.low = low;
    this.models = new Map();
    this.atlas = createAtlas();
    ctx.gfx.track('vehicles.lettering', Math.round(1024 * 512 * 4 / 3));
    this.material = createMaterial(ctx, this.atlas);
    this.glass = createMaterial(ctx, this.atlas, true);
  }

  /** @param {string} id @param {number} level 0 near … 3 box */
  model(id, level) {
    const key = id + level;
    return this.models.get(key) ?? this._keep(key, buildModel(id, LEVEL_NAMES[level]));
  }

  /** The same, in steps for a scheduler job. */
  * modelSteps(id, level) {
    const key = id + level;
    if (this.models.has(key)) return;
    const m = yield* buildModelSteps(id, LEVEL_NAMES[level]);
    if (!this.models.has(key) && !this.disposed) this._keep(key, m);
  }

  _keep(key, m) {
    m.attributes = {
      position: new BufferAttribute(m.position, 3), normal: new BufferAttribute(m.normal, 4, true), aMat: new BufferAttribute(m.mat, 4),
      aCol: new BufferAttribute(m.col, 4, true), aExtra: new BufferAttribute(m.extra, 3),
    };
    m.indexAttribute = new BufferAttribute(m.index, 1);
    m.box = new Box3(new Vector3(...m.bounds[0]), new Vector3(...m.bounds[1]));
    m.sphere = m.box.getBoundingSphere(new Sphere());
    this.models.set(key, m);
    return m;
  }

  dispose() {
    this.disposed = true;
    for (const m of this.models.values()) {                   // frees the shared buffers on the GPU
      const g = new BufferGeometry();
      for (const [name, a] of Object.entries(m.attributes)) g.setAttribute(name, a);
      g.setIndex(m.indexAttribute);
      g.dispose();
    }
    this.models.clear();
    this.material.dispose();
    this.glass.dispose();
    this.atlas.dispose();
    this.gfx.untrack('vehicles.lettering');
  }
}

/** Instance data of `count` vehicles in one interleaved buffer. */
export function instanceBuffer(count) {
  const buffer = new InstancedInterleavedBuffer(new Float32Array(count * STRIDE), STRIDE, 1);
  const attributes = {};
  for (const [name, offset] of Object.entries(SLOT)) attributes[name] = new InterleavedBufferAttribute(buffer, 4, offset);
  return { buffer, attributes };
}

/** A geometry that shares a model's buffers and has its own instance data. */
export function wrapGeometry(model, instances) {
  const g = new BufferGeometry();
  for (const name in model.attributes) g.setAttribute(name, model.attributes[name]);
  for (const name in instances.attributes) g.setAttribute(name, instances.attributes[name]);
  g.setIndex(model.indexAttribute);
  g.setDrawRange(0, model.main - model.glass);
  g.boundingBox = model.box;
  g.boundingSphere = model.sphere;
  g.userData = { main: model.main, glass: model.glass, proxy: model.proxy };
  return g;
}

/** Dispose such a geometry without freeing what it shares: the model, and the instance data when `keep` is given. */
export function releaseGeometry(g, model, keep = null) {
  if (keep) for (const name in keep.attributes) g.deleteAttribute(name);
  for (const name in model.attributes) if (g.attributes[name] === model.attributes[name]) g.deleteAttribute(name);
  g.setIndex(null);
  g.dispose();
}

/**
 * Level of detail for a distance. A coarser level than `now` is taken 10 % later than a finer one.
 * @param {object} k entry of `VEHICLE_KNOBS` @param {number} distance metres @param {number} now current level
 * @param {boolean} low the Low tier has no `near`
 */
export function chooseLevel(k, distance, now, low) {
  let level = distance < k.near ? 0 : distance < k.mid ? 1 : distance < k.far ? 2 : 3;
  if (level > now && distance < (now === 0 ? k.near : now === 1 ? k.mid : k.far) * 1.1) level = now;
  return low && level === 0 ? 1 : level;
}

/**
 * The two meshes of `count` vehicles, sharing geometry and instances. The body is drawn after the
 * road markings and before the sea, so that a car standing in shallow water shows below the surface;
 * the see-through glass after the sea and without writing depth, so that the sea shows in the windows.
 * @returns {{ mesh: InstancedMesh, glass: InstancedMesh }}
 */
export function makeMeshes(lib, geometry, count, name) {
  const { layers } = lib.gfx;
  const mesh = new InstancedMesh(geometry, lib.material, count);
  mesh.name = name;
  mesh.renderOrder = (layers.DECAL + layers.WATER) / 2;
  mesh.receiveShadow = !lib.low;
  mesh.castShadow = !lib.low;
  mesh.customDepthMaterial = lib.material.userData.depthMaterial;
  mesh.raycast = nothing;
  useShadowProxy(mesh);
  const glass = new InstancedMesh(geometry, lib.glass, 0);
  glass.name = name + '.glass';
  glass.instanceMatrix = mesh.instanceMatrix;
  glass.count = count;
  glass.renderOrder = layers.TRANSPARENT;
  glass.receiveShadow = !lib.low;
  glass.raycast = nothing;
  glass.onBeforeRender = drawGlass;
  glass.onAfterRender = drawBody;
  return { mesh, glass };
}

const nothing = () => {};
const drawGlass = (_r, _s, _c, geometry) => geometry.setDrawRange(geometry.userData.main - geometry.userData.glass, geometry.userData.glass);
const drawBody = (_r, _s, _c, geometry) => geometry.setDrawRange(0, geometry.userData.main - geometry.userData.glass);

/** Shadow pass: draw the simplified caster behind the visible triangles instead of them. */
function useShadowProxy(mesh) {
  mesh.onBeforeShadow = (_r, _o, _c, _sc, geometry) => {
    const { main, proxy } = geometry.userData;
    if (proxy) geometry.setDrawRange(main, proxy);
    else geometry.setDrawRange(0, main);
  };
  mesh.onAfterShadow = (_r, _o, _c, _sc, geometry) => drawBody(_r, _o, _c, geometry);
}
