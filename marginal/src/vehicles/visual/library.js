/**
 * What all vehicles share: the material, the lettering texture and the geometry of every type
 * and level, made on first use and kept until `dispose`. One library per graphics state.
 */
import {
  Box3, BufferAttribute, BufferGeometry, Camera, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Mesh, MeshBasicMaterial,
  DoubleSide, Object3D, Scene, Sphere, Vector3,
} from 'three';
import { createAtlas } from './atlas.js';
import { boundsOf } from './bounds.js';
import { Followed, followRange, followScore } from './followed.js';
import { SLOT, STRIDE, createMaterial, packPair } from './material.js';
import { LEVELS, buildModel, buildModelSteps } from './models.js';
import { RoadLight } from './roadlight.js';
import { Settled } from './settled.js';
import { StreetCube } from './street.js';

/**
 * Tier knobs. Distances in metres from the camera up to which a level is drawn; beyond `box`
 * nothing is. `hero`: the single vehicle that the camera follows, one at a time, gets a finer `near` within so many times the
 * distance of the game's chase camera for its length (`followed.js`); 0: none does. `spot`: a vehicle
 * asks for a real headlamp within this distance; `beam`: the light of lamps on the road is drawn as far as this; `blob`: strength
 * of the contact shadow in sunshine; `shadow`: vehicles cast within this distance; `cube`: pixels per face of the reflection
 * cube round the vehicle drawn at `hero`; `rich`: the metal under the lacquer mirrors a blurred sky of its own (one read).
 */
export const VEHICLE_KNOBS = {
  low: { hero: 0, near: 0, mid: 15, far: 70, box: 320, spot: 0, beam: 70, blob: 0.75, shadow: 0, cube: 0, rich: 0 },
  medium: { hero: 0, near: 14, mid: 50, far: 220, box: 550, spot: 35, beam: 90, blob: 0.45, shadow: 60, cube: 0, rich: 0 },
  high: { hero: 2.2, near: 27, mid: 75, far: 320, box: 800, spot: 45, beam: 120, blob: 0.45, shadow: 50, cube: 320, rich: 1 },
  ultra: { hero: 2.6, near: 35, mid: 110, far: 450, box: 1100, spot: 45, beam: 150, blob: 0.45, shadow: 50, cube: 320, rich: 1 },
};

/** Index of the finer `near` in `LEVELS`. */
export const HERO = 4;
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

/** Candela that the real head lamps near the camera have together, besides those of the vehicle that is driven. */
const TOGETHER = 100;
/** … and when nobody drives: on foot. */
const ON_FOOT = 280;

/**
 * Four cars close behind the player, each with a spot of 240 cd, burnt the road out to white. So all but the driven one share what the eye takes:
 * each says every frame how much it would give, and gets a share by what all said in the frame before.
 */
export class Glare {
  constructor() { this._frame = -1; this._sum = 0; this._driven = false; this._share = 1; this._last = 0; }

  /** @param {number} candela asked for @param {boolean} driven @param {{ frame: number, now: number }} time @returns {number} candela to give */
  ask(candela, driven, time) {
    if (time.frame !== this._frame) {
      const want = this._sum > 0 ? Math.min(1, (this._driven ? TOGETHER : ON_FOOT) / this._sum) : 1; const dt = Math.min(Math.max(time.now - this._last, 0), 0.2);
      this._share = this._last && dt < 0.2 ? this._share + (want - this._share) * (1 - Math.exp(-dt * 5)) : want;      // no lamp jumps when another comes
      this._frame = time.frame; this._last = time.now; this._sum = 0; this._driven = false;
    }
    if (driven) { this._driven = true; return candela; }
    this._sum += candela;
    return candela * this._share;
  }
}

class Library {
  constructor(ctx, low) {
    this.ctx = ctx;
    this.gfx = ctx.gfx;
    this.low = low;
    this.models = new Map();
    /** What dents need to know of a model, as `model.settling`. */
    this.settled = new Settled(ctx.scheduler);
    const sharp = low ? 1 : 2;
    this.atlas = createAtlas(sharp);
    ctx.gfx.track('vehicles.lettering', Math.round(1024 * 512 * sharp * sharp * 4 / 3));
    /** What the followed car mirrors; null on Low. */
    this.street = low ? null : new StreetCube(ctx, VEHICLE_KNOBS.high.cube);
    this.material = createMaterial(ctx, this.atlas);
    this.glass = createMaterial(ctx, this.atlas, 'glass');
    // By kind of model: coarse, near, followed. Low has no near models.
    this.dress = low ? [[this.material, this.glass]] : [
      [this.material, this.glass], [createMaterial(ctx, this.atlas, 'solid'), this.glass],
      [createMaterial(ctx, this.atlas, 'solid', this.street.uniforms), createMaterial(ctx, this.atlas, 'glass', this.street.uniforms)],
    ];
    /** Light of all lamps on the road. */
    this.road = new RoadLight(ctx, low);
    this.scheduler = ctx.scheduler;
    /** How bright the real head lamps may be together. */
    this.glare = new Glare();
    /** The one vehicle that is drawn at `hero`. */
    this.followed = new Followed();
  }

  /**
   * Ask for the `hero` level, once a frame. The vehicle the camera follows has it (`followed.js`).
   * @param {object} visual @param {number} distance metres @param {number} reach the knob `hero`
   * @returns {boolean} whether the vehicle may be drawn with it now; the model is built in slices the first time
   */
  claimHero(visual, distance, reach) {
    const range = followRange(reach, visual._dims.length);
    if (distance >= range * 1.2) { this.releaseHero(visual); return false; }
    const { time, camera } = this.ctx;
    const score = visual.followed ? -1 : followScore(camera, visual._matrix, boundsOf(visual.model), distance);
    const had = this.followed.owner;
    const has = this.followed.ask(visual, score, distance, range, time.frame, time.now);
    if (had && had !== this.followed.owner) this.street?.leave(had);
    if (!has) return false;
    const key = visual.model + HERO;
    if (this.models.has(key)) return true;
    this.building ??= new Set();
    if (!this.building.has(key)) {
      this.building.add(key);
      const lib = this; const type = visual.model;
      this.scheduler.add(function* () { yield* lib.modelSteps(type, HERO); }, { priority: 3, label: 'vehicles.hero' });
    }
    return false;
  }

  /**
   * What of the knobs the shaders want to know: `near`, the metres at which near models give way to coarser ones (their windows
   * darken towards it), `rich`, and how many rows of pixels the picture has.
   */
  handover({ near, rich }) {
    const rows = Math.round(this.gfx.height * this.gfx.pixelRatio);
    if (near === this._near && rich === this._rich && rows === this._rows) return;
    this._near = near; this._rich = rich; this._rows = rows;
    this.glass.userData.vehNear.value = near || 1e6;
    for (const pair of this.dress) for (const { userData } of pair) { userData.vehRich.value = rich; userData.vehRows.value = rows; }
  }

  /**
   * Compile the programs, that of the shadows too, before a vehicle is in the picture. three picks a program by what it finds on
   * the mesh, so these are meshes as the game draws them; they are never drawn.
   */
  async compile() {
    const { gfx, ctx } = this;
    const { renderer } = gfx;
    if (!renderer.compileAsync) return;
    const holder = new Object3D();
    const model = this.model('scooter_a', 3);                 // the smallest there is
    const data = instanceBuffer(1);
    const shade = new Object3D();
    const add = (material, shadow, holder) => {
      const mesh = new InstancedMesh(wrapGeometry(model, data), material, 1);
      mesh.receiveShadow = shadow;
      holder.add(mesh);
    };
    for (const material of new Set(this.dress.flat())) add(material, !this.low, holder);
    const lamp = new Mesh(this.road.mesh.geometry, this.road.material); holder.add(lamp);
    if (!this.low) { const depth = this.material.userData.depthMaterial; depth.side = DoubleSide; add(depth, false, shade); }   // as the shadow pass sets it
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(gfx.sceneRT ?? null);
    try {
      const done = [renderer.compileAsync(holder, ctx.camera, ctx.scene)];
      if (!this.low) {                                        // the shadow pass knows neither fog nor sky
        const { scene } = ctx; const { fog, environment } = scene;
        scene.fog = scene.environment = null;
        try { done.push(renderer.compileAsync(shade, ctx.camera, scene)); } finally { scene.fog = fog; scene.environment = environment; }
      }
      renderer.setRenderTarget(before);
      await Promise.all(done);
    } finally {
      renderer.setRenderTarget(before);
      lamp.removeFromParent();
      for (const mesh of [...holder.children, ...shade.children]) { releaseGeometry(mesh.geometry, model); mesh.dispose(); }
    }
  }

  /** A vehicle is gone or far away. */
  releaseHero(visual) {
    this.followed.leave(visual);
    this.street?.leave(visual);
  }

  /** @param {string} id @param {number} level index into `LEVELS`: 0 near … 3 box, 4 hero */
  model(id, level) {
    const key = id + level;
    return this.models.get(key) ?? this._keep(key, buildModel(id, LEVELS[level]));
  }

  /** The same, in steps for a scheduler job. */
  * modelSteps(id, level) {
    const key = id + level;
    if (this.models.has(key)) return;
    const m = yield* buildModelSteps(id, LEVELS[level]);
    if (!this.models.has(key) && !this.disposed) this._keep(key, m);
  }

  _keep(key, m) {
    m.attributes = {
      position: new BufferAttribute(m.position, 3), normal: new BufferAttribute(m.normal, 4, true), aMat: new BufferAttribute(m.mat, 4),
      aCol: new BufferAttribute(m.col, 4, true), aExtra: new BufferAttribute(m.extra, 3),
    };
    m.indexAttribute = new BufferAttribute(m.index, 1);
    m.attributes.position.onUpload(() => { m.uploaded = true; });
    m.box = new Box3(new Vector3(...m.bounds[0]), new Vector3(...m.bounds[1]));
    m.sphere = m.box.getBoundingSphere(new Sphere());
    this.models.set(key, m);
    return m;
  }

  /**
   * Free the buffers that the vehicles shared. three frees those of a geometry it has met in a scene, and every such geometry
   * went without them (`releaseGeometry`): so one per model is shown to it, by a material that draws nothing.
   */
  _freeModels() {
    const drawn = [...this.models.values()].filter((m) => m.uploaded);
    if (!drawn.length) return;
    const scene = new Scene();
    const unseen = new MeshBasicMaterial({ visible: false });
    for (const m of drawn) {
      const g = new BufferGeometry();
      for (const [name, a] of Object.entries(m.attributes)) g.setAttribute(name, a);
      g.setIndex(m.indexAttribute);
      const mesh = new Mesh(g, unseen);
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    const { renderer } = this.gfx;
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.render(scene, new Camera());
    renderer.autoClear = autoClear;
    for (const mesh of scene.children) mesh.geometry.dispose();
    unseen.dispose();
  }

  dispose() {
    this.disposed = true;
    this.settled.dispose();
    this._freeModels();
    this.models.clear();
    for (const pair of this.dress) for (const material of pair) material.dispose();
    this.street?.dispose();
    this.road.dispose();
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
  g.setDrawRange(0, model.split);
  g.boundingBox = model.box;
  g.boundingSphere = model.sphere;
  g.userData = { main: model.main, glass: model.glass, split: model.split, layered: model.layered, proxy: model.proxy };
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
 * What only the lapse of time shows of a vehicle that is posed frame by frame: how fast its wheels turn, and that it is in use
 * (its daytime lamps are lit until 20 s after the last move).
 */
export class Motion {
  constructor() {
    this.spin = 0;                                            // latest rolling angle given, radians
    this._last = 0;
    this._at = -1;
    this._until = -1;
    /** 0 the spokes are seen … 1 a disc. */
    this.blur = 0;
    this.day = 0;
  }

  /** @param {number} now seconds, once a frame */
  update(now) {
    const dt = now - this._at;
    if (dt <= 0) return;
    let d = this.spin - this._last;
    if (this._at < 0) d = 0;
    if (Math.abs(d) > 1e-4) this._until = now + 20;
    d = Math.abs(d) / dt;
    if (d < 400) this.blur = smooth((d - 9) / 14);            // a jump: the angle was wound back
    this.day = now < this._until ? 1 : 0;
    this._last = this.spin;
    this._at = now;
  }
}
const smooth = (t) => { const x = Math.min(Math.max(t, 0), 1); return x * x * (3 - 2 * x); };

/** How much of the light of a lamp shows on the road: all of it at night, a hint of it at dusk. */
export const gloomOf = (ctx) => Math.max(ctx.gfx.uniforms.uNight.value, 0.35 * ctx.env.dusk);

/**
 * Contact shadow and blur of the wheels, for `iMisc.z`.
 * @param {object} ctx @param {object} k tier knobs @param {number} level @param {number} distance
 * @param {number} air 1 on the ground … 0 well above it @param {number} blur
 */
export function groundOf(ctx, k, level, distance, air, blur) {
  const sun = Math.min(ctx.env.key.intensity / 1.5, 1);
  const casts = distance < k.shadow && level !== 2 && level !== 3;
  const blob = casts ? k.blob + (0.85 - k.blob) * (1 - sun) : Math.max(k.blob, 0.8);   // its real shadow does the rest
  return packPair(blob * air, blur);
}

/** Share of the light of a lamp that is drawn on the road at a distance: it fades towards the end of the knob `beam`. */
export const beamOf = (ctx, k, distance) => (distance < k.beam ? gloomOf(ctx) * Math.min((1 - distance / k.beam) * 3, 1) : 0);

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
 * The two meshes of `count` vehicles, sharing geometry and instances. The body is drawn before the sea, so that a car standing
 * in shallow water shows below the surface; the see-through glass after the sea and without writing depth, so that the sea
 * shows in the windows. On near models all else that is blended goes with the glass.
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
  mesh.onBeforeRender = drawBody;
  const glass = new InstancedMesh(geometry, lib.glass, 0);
  glass.name = name + '.glass';
  glass.instanceMatrix = mesh.instanceMatrix;
  glass.count = count;
  glass.renderOrder = layers.TRANSPARENT;
  glass.receiveShadow = !lib.low;
  glass.raycast = nothing;
  dress(lib, mesh, glass);
  glass.onBeforeRender = drawGlass;
  return { mesh, glass };
}

const nothing = () => {};
const drawGlass = (_r, _s, _c, geometry) => {
  const { main, glass, split, layered } = geometry.userData;
  const start = layered ? split : main - glass;
  geometry.setDrawRange(start, main - start);
};
const drawBody = (_r, _s, _c, geometry) => geometry.setDrawRange(0, geometry.userData.split);

/** Whether the second mesh has anything to draw. */
export const hasOverlay = ({ layered, glass }) => layered || glass > 0;

/** Give the two meshes the materials for their geometry. @param {boolean} [followed] the one vehicle that mirrors its street */
export function dress(lib, mesh, glass, followed = false) {
  const { layered } = mesh.geometry.userData;
  [mesh.material, glass.material] = lib.dress[layered ? (followed ? 2 : 1) : 0];
}

/** Shadow pass: draw the simplified caster behind the visible triangles instead of them. */
function useShadowProxy(mesh) {
  mesh.onBeforeShadow = (_r, _o, _c, _sc, geometry) => {
    const { main, proxy } = geometry.userData;
    if (proxy) geometry.setDrawRange(main, proxy);
    else drawBody(_r, _o, _c, geometry);
  };
  mesh.onAfterShadow = (_r, _o, _c, _sc, geometry) => drawBody(_r, _o, _c, geometry);
}
