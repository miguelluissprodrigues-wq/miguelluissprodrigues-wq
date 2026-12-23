/**
 * Characters (DESIGN 6.1): procedural people with clothes, faces and animation.
 *
 * Public API: `create({ seed, preset, outfit })` → Character, `pickPreset(context, u)`, `presets`, `clips`,
 * `clipInfo(name)`, `root`, `list`, `count()`. Full description: `docs/systems/characters.md`.
 * Events emitted: none. Consumed: `quality:change`.
 * Hooks: `update` advances every live character, `preRender` chooses the LOD.
 * Knobs per tier: `TIERS` below.
 */
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DetachedBindMode, DynamicDrawUsage, FloatType, Frustum, Group, InstancedBufferAttribute,
  InstancedMesh, Matrix4, NearestFilter, Object3D, RGBAFormat, SkinnedMesh, Sphere, Vector3,
} from 'three';
import { Animator, clipInfo } from './animator.js';
import { CLIP_NAMES } from './clips.js';
import { registerDebug } from './debug.js';
import { crowdMaterial, nearMaterial } from './materials.js';
import { CROWD_BONES, PARAM, POSE_WIDTH, buildCrowdGeometry, crowdLook } from './mesh/crowd.js';
import { buildPerson } from './mesh/dress.js';
import { PRESET_NAMES, makePerson, pickPreset } from './person.js';
import { B, BONE_COUNT, REFERENCE, buildSkeleton } from './skeleton.js';

/**
 * near, mid, far: distances in metres up to which a level is used; nearMax, midMax, farMax: how many at most
 * (the nearest win, the rest take the next level or are not drawn); shadow: distance of casters; rates: poses per second of
 * near people beyond 14 m, mid and far; detail: fineness of the near mesh.
 */
export const TIERS = {
  low: { near: 11, nearMax: 2, mid: 26, midMax: 5, far: 90, farMax: 38, shadow: 0, rates: [30, 15, 7], detail: 0 },
  medium: { near: 18, nearMax: 14, mid: 55, midMax: 40, far: 160, farMax: 200, shadow: 40, rates: [30, 20, 8], detail: 1 },
  high: { near: 26, nearMax: 24, mid: 75, midMax: 60, far: 220, farMax: 300, shadow: 60, rates: [30, 24, 10], detail: 1 },
  ultra: { near: 40, nearMax: 40, mid: 110, midMax: 100, far: 300, farMax: 400, shadow: 60, rates: [60, 30, 12], detail: 1 },
};
const HIDDEN = 0; const NEAR = 1; const MID = 2; const FAR = 3;
const OWN_SHADOW = 8; const MID_SHADOW = 22;   // m: nearer people cast their own mesh, then the middle figure, then the far one
const KEPT_MESHES = 40;                    // near meshes kept after their people are gone
const MAX_RANGES = 160;                    // changed rows sent one by one; more: the whole texture
const HEAD = new Vector3();
const nearer = (a, b) => a.distance - b.distance;
const REF = buildSkeleton(REFERENCE);
/** Bone attached to by name → bone. */
const ANCHORS = { head: 'head', chest: 'chest', hips: 'hips', handL: 'handL', handR: 'handR', footL: 'footL', footR: 'footR' };

export default function create(ctx) {
  const root = new Group();
  root.name = 'characters';
  const list = [];
  const uPose = { value: null };
  const tints = { near: { value: new Color(0, 0, 0) }, mid: { value: new Color(0, 0, 0) }, far: { value: new Color(0, 0, 0) } };
  let knobs = TIERS[ctx.config.quality] || TIERS.medium;
  let material; let crowd = null; let rows = null; let capacity = 0; const free = [];
  const meshes = new Map();                                    // key → { geometry, users, used }
  let tick = 0;
  const frustum = new Frustum(); const sphere = new Sphere(); const m4 = new Matrix4(); const inv = new Matrix4(); const eye = new Vector3(); const p3 = new Vector3();
  const order = [];

  // --- pose texture: one row a person ----------------------------------------------------
  function grow(n) {
    const data = new Float32Array(POSE_WIDTH * 4 * n);
    if (rows) data.set(rows);
    for (let i = n - 1; i >= capacity; i--) free.push(i);
    rows = data; capacity = n;
    if (uPose.value) uPose.value.dispose();
    const t = new DataTexture(data, POSE_WIDTH, n, RGBAFormat, FloatType);
    t.minFilter = t.magFilter = NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
    t.onUpdate = () => { whole = false; written = 0; };        // called after an upload
    whole = true; written = 0;
    uPose.value = t;
    if (crowd) { resize(crowd.mid, n); resize(crowd.far, n); resize(crowd.midShadow, n); resize(crowd.farShadow, n); }
  }
  // three sends only the listed ranges when there are any. While the whole texture has yet to be sent (a new one, or
  // too many rows since the last drawing, which may be many ticks ago) none may be listed.
  let whole = true; let written = 0; const ranges = [];
  /** A row was written. */
  function touch(slot) {
    const t = uPose.value;
    if (!whole && written >= MAX_RANGES) { t.clearUpdateRanges(); whole = true; }
    if (!whole) {
      const r = ranges[written] ||= { start: 0, count: 0 }; written++;
      r.start = slot * POSE_WIDTH * 4; r.count = POSE_WIDTH * 4;
      t.updateRanges.push(r);
    }
    t.needsUpdate = true;
  }
  /** Room for `n` figures. The old buffers must be freed while the mesh still refers to them. */
  function resize(mesh, n) {
    mesh.dispose(); mesh.geometry.dispose();
    mesh.instanceMatrix = new InstancedBufferAttribute(new Float32Array(n * 16), 16); mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    const slot = new InstancedBufferAttribute(new Float32Array(n), 1); slot.setUsage(DynamicDrawUsage);
    mesh.geometry.setAttribute('aSlot', slot);
    mesh.userData.sent = [{ start: 0, count: 0 }, { start: 0, count: 0 }];
  }
  function crowdMesh(far, mat) {
    const a = buildCrowdGeometry(far); const g = new BufferGeometry();
    for (const [n, size] of [['position', 3], ['normal', 3], ['aSel', 4], ['aBit', 2], ['aBone', 2], ['aWeight', 2]]) g.setAttribute(n, new BufferAttribute(a[n], size));
    g.setIndex(new BufferAttribute(a.index, 1));
    g.boundingSphere = new Sphere(new Vector3(), 1e5);
    const mesh = new InstancedMesh(g, mat, 1);
    mesh.name = far ? 'characters.far' : 'characters.mid';
    mesh.boundingSphere = g.boundingSphere;
    mesh.customDepthMaterial = mat.userData.depthMaterial;
    mesh.frustumCulled = false; mesh.receiveShadow = !far; mesh.count = 0; mesh.visible = false;
    resize(mesh, capacity);
    root.add(mesh);
    return mesh;
  }
  /** Figures that are drawn in the shadow pass only: `count` is 0 except between the two hooks. */
  function shadowMesh(from) {
    const g = new BufferGeometry();
    for (const [n, a] of Object.entries(from.geometry.attributes)) if (n !== 'aSlot') g.setAttribute(n, a);
    g.setIndex(from.geometry.index); g.boundingSphere = from.geometry.boundingSphere;
    const mesh = new InstancedMesh(g, from.material, 1);
    mesh.name = from.name + '.shadow'; mesh.boundingSphere = g.boundingSphere; mesh.customDepthMaterial = from.customDepthMaterial;
    mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false; mesh.castShadow = true;
    mesh.userData.casters = 0;
    mesh.onBeforeShadow = () => { mesh.count = mesh.userData.casters; };
    mesh.onAfterShadow = () => { mesh.count = 0; };
    resize(mesh, capacity);
    root.add(mesh);
    return mesh;
  }
  function putInstance(mesh, i, c) {
    c.object3D.matrixWorld.toArray(mesh.instanceMatrix.array, i * 16);
    mesh.geometry.attributes.aSlot.array[i] = c.slot;
  }
  function upload(mesh, n) {
    send(mesh.instanceMatrix, mesh.userData.sent[0], n * 16); send(mesh.geometry.attributes.aSlot, mesh.userData.sent[1], n);
  }
  function send(attribute, range, count) {
    range.start = 0; range.count = count;
    attribute.clearUpdateRanges(); attribute.updateRanges.push(range); attribute.needsUpdate = true;
  }
  /** Show the first `n` instances; of a shadow figure in the shadow pass only. */
  function fill(mesh, n, shadow) {
    if (shadow) mesh.userData.casters = n; else mesh.count = n;
    mesh.visible = n > 0; if (n) upload(mesh, n);
  }

  // --- near meshes ------------------------------------------------------------------------
  function nearGeometry(key, person, skel) {
    let entry = meshes.get(key);
    if (!entry) {
      const a = buildPerson(person, skel, knobs.detail); const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(a.position, 3));
      g.setAttribute('normal', new BufferAttribute(a.normal, 3));
      g.setAttribute('color', new BufferAttribute(a.color, 3));
      g.setAttribute('aPatUv', new BufferAttribute(a.patUv, 2));
      g.setAttribute('aMat', new BufferAttribute(a.mat, 2));
      g.setAttribute('aTint', new BufferAttribute(a.tint, 3));
      g.setAttribute('skinIndex', new BufferAttribute(a.skinIndex, 4));
      g.setAttribute('skinWeight', new BufferAttribute(a.skinWeight, 4, true));
      g.setIndex(new BufferAttribute(a.index, 1));
      g.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 2.2);
      entry = { geometry: g, users: 0, used: 0 };
      meshes.set(key, entry);
    }
    entry.used = tick;
    return entry;
  }
  function trimMeshes() {
    const idle = [...meshes].filter(([, e]) => e.users === 0).sort((a, b) => a[1].used - b[1].used);
    for (let i = 0; i < idle.length - KEPT_MESHES; i++) { idle[i][1].geometry.dispose(); meshes.delete(idle[i][0]); }
  }

  // --- a person ---------------------------------------------------------------------------
  class Character {
    constructor({ seed = 0, preset = 'casual', outfit = null } = {}) {
      this.person = makePerson({ seed, preset, outfit });
      this.skel = buildSkeleton(this.person.shape);
      /** Height in metres, 1.50–1.95. */
      this.height = this.skel.height;
      this.preset = preset; this.seed = seed;
      this.anim = new Animator(this.skel, this.person);
      this.object3D = new Group();
      this.object3D.name = 'character.' + preset;
      this.key = `${preset}|${this.person.seed}|${outfit ? JSON.stringify(outfit) : ''}`;
      this.mesh = null; this.entry = null; this.bones = null; this.boneTexture = null;
      this.lod = HIDDEN; this.distance = Infinity; this.wait = (this.person.manner.phase * 0.1); this.stale = true; this.nearStale = true;
      this.alpha = 1; this.shownAlpha = 1; this.fading = null;
      this.target = null; this.anchors = null; this.anchorList = null; this.alive = true; this.broken = false;
      if (!free.length) grow(capacity * 2);
      this.slot = free.pop();
      crowdLook(this.person, rows, (this.slot * POSE_WIDTH + CROWD_BONES * 3) * 4);
      this.writeRow();
      root.add(this.object3D);
    }

    /** Play a clip. @returns {Promise<boolean>} true when it ended by itself, false when interrupted */
    play(name, opts = {}) {
      if (!this.alive) return Promise.resolve(false);
      let heading = 0;
      if (opts.dir || opts.ground) { this.object3D.updateWorldMatrix(true, false); const e = this.object3D.matrixWorld.elements; heading = Math.atan2(-e[8], e[10]); }
      this.wait = 0;
      return this.anim.play(name, { ...opts, heading });
    }

    /** Leave a clip and return to locomotion; `{ layer: 'upper' }` ends an upper-body clip. */
    stop({ fade = 0.25, layer = 'full' } = {}) { this.anim.stop(fade, layer); }
    /** @returns {{ duration: number, loop: boolean, origin: string }} */
    clipInfo(name) { return clipInfo(name); }
    /** Speed in m/s and turning rate in rad/s, + to the right. Call it as often as it changes. */
    setLocomotion(speed, turn = 0) { this.anim.setLocomotion(speed, turn); }
    /** Show the first frame of a clip at once and stay there at no cost per frame. */
    setPose(name) { this.anim.setPose(name); this.stale = true; this.nearStale = true; this.posed(); }
    /** World-space point (kept by reference, so it may move) or null. */
    lookAt(point) { this.target = point || null; if (!point) this.anim.aimHead(null); }
    /** Steering-wheel angle in radians, + to the right, for the `drive` clip. */
    setSteer(angle) { this.anim.steer = angle || 0; }

    /**
     * Fix an object to a bone: 'head' 'chest' 'hips' 'handL' 'handR' 'footL' 'footR'. Axes of the character while
     * it stands with hanging arms; origin at the joint, for hands in the palm. @returns {Object3D} the anchor
     */
    attach(object3D, bone) {
      if (!Object.hasOwn(ANCHORS, bone)) throw new Error('unknown bone: ' + bone);
      this.anchors ||= {}; this.anchorList ||= [];
      let a = this.anchors[bone];
      if (!a) { a = new Object3D(); a.name = 'anchor.' + bone; a.matrixAutoUpdate = false; a.userData.bone = B[ANCHORS[bone]]; this.anchors[bone] = a; this.anchorList.push(a); this.object3D.add(a); this.place(a); }
      a.add(object3D);
      return a;
    }

    /** Dissolve within `seconds`. @returns {Promise<void>} */
    fadeOut(seconds = 1) { return this.fadeTo(0, seconds); }
    fadeIn(seconds = 0.5) { return this.fadeTo(1, seconds); }
    fadeTo(to, seconds) {
      this.fading?.resolve();
      return new Promise((resolve) => { this.fading = { to, rate: 1 / Math.max(1e-3, seconds), resolve }; });
    }

    dispose() {
      if (!this.alive) return;
      this.alive = false;
      this.anim.dispose(); this.fading?.resolve(); this.fading = null;
      this.object3D.removeFromParent();
      if (this.entry) { this.entry.users--; this.entry = null; }
      if (this.boneTexture) this.boneTexture.dispose();
      this.mesh = null;
      free.push(this.slot);
      const i = list.indexOf(this);
      if (i >= 0) { list[i] = list[list.length - 1]; list.pop(); }
    }

    // --- internal
    advance(dt) {
      if (this.fading) {
        const f = this.fading; const d = f.rate * dt;
        this.alpha = f.to > this.alpha ? Math.min(f.to, this.alpha + d) : Math.max(f.to, this.alpha - d);
        if (this.alpha === f.to) { this.fading = null; f.resolve(); }
      }
      if (this.target && !this.anim.frozen) this.aim();
      const dirty = this.anim.advance(dt);
      this.wait -= dt;
      if (!dirty) return;
      this.stale = true;
      if (this.wait > 0 || (this.lod === HIDDEN && !this.anchors)) return;
      const r = knobs.rates;
      this.wait = this.lod === NEAR ? (this.distance < 14 ? 0 : 1 / r[0]) : this.lod === MID ? 1 / r[1] : 1 / r[2];
      this.pose();
    }

    aim() {
      const o = this.object3D; o.updateWorldMatrix(true, false);
      p3.copy(this.target).applyMatrix4(inv.copy(o.matrixWorld).invert());
      this.anim.aimHead(p3.x, p3.y, p3.z);
    }

    pose() { this.anim.evaluate(); this.posed(); }
    posed() { this.stale = false; this.nearStale = true; this.rowStale = true; if (this.anchorList) for (const a of this.anchorList) this.place(a); }

    place(a) {
      const { P, Q } = this.anim; const i = a.userData.bone;
      a.position.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); a.quaternion.set(Q[i * 4], Q[i * 4 + 1], Q[i * 4 + 2], Q[i * 4 + 3]);
      if (i === B.handL || i === B.handR) { HEAD.set(0, -0.08 * this.skel.armScale, 0).applyQuaternion(a.quaternion); a.position.add(HEAD); }
      a.updateMatrix(); a.matrixWorldNeedsUpdate = true;
    }

    /** Row of the pose texture: reference body → present pose. */
    writeRow() {
      const { P, skin } = this.anim; const s = this.skel; const o0 = this.slot * POSE_WIDTH * 4;
      for (let k = 0; k < CROWD_BONES; k++) {
        const i = k === CROWD_BONES - 1 ? B.prop : k; const f = i * 12; const o = o0 + k * 12; const c = s.scale[i];
        const bx = REF.bindP[i * 3]; const by = REF.bindP[i * 3 + 1]; const bz = REF.bindP[i * 3 + 2];
        for (let r = 0; r < 3; r++) {
          const a = skin[f + r * 4] * c; const b = skin[f + r * 4 + 1] * c; const d = skin[f + r * 4 + 2] * c;
          rows[o + r * 4] = a; rows[o + r * 4 + 1] = b; rows[o + r * 4 + 2] = d;
          rows[o + r * 4 + 3] = P[i * 3 + r] - (a * bx + b * by + d * bz);
        }
      }
      this.rowStale = false;
      touch(this.slot);
    }

    writeBones() {
      const { skin } = this.anim; const d = this.bones;
      for (let i = 0; i < BONE_COUNT; i++) {
        const f = i * 12; const o = i * 16;
        d[o] = skin[f]; d[o + 1] = skin[f + 4]; d[o + 2] = skin[f + 8];
        d[o + 4] = skin[f + 1]; d[o + 5] = skin[f + 5]; d[o + 6] = skin[f + 9];
        d[o + 8] = skin[f + 2]; d[o + 9] = skin[f + 6]; d[o + 10] = skin[f + 10];
        d[o + 12] = skin[f + 3]; d[o + 13] = skin[f + 7]; d[o + 14] = skin[f + 11]; d[o + 15] = 1;
      }
      d[3] = this.shownAlpha;                                  // unused by the skinning; the shader reads the fade here
      this.boneTexture.needsUpdate = true;
      this.nearStale = false;
    }

    /** One person whose clothes cannot be made stays a middle figure; everybody else is not affected. */
    tryMesh() {
      try { this.makeMesh(); } catch (error) {
        this.broken = true;
        ctx.debug.error('characters', error, `mesh of ${this.preset} ${this.seed}`);
      }
    }

    makeMesh() {
      this.entry = nearGeometry(this.key, this.person, this.skel);
      this.entry.users++;
      this.bones = new Float32Array(BONE_COUNT * 16);
      const t = new DataTexture(this.bones, BONE_COUNT * 4, 1, RGBAFormat, FloatType);
      this.boneTexture = t;
      const mesh = new SkinnedMesh(this.entry.geometry, material);
      mesh.name = 'characters.near';
      mesh.bindMode = DetachedBindMode;                        // matrices are in the character's own frame
      mesh.skeleton = { boneTexture: t, bones: [], update() {}, dispose() {} };
      mesh.boundingSphere = this.entry.geometry.boundingSphere;
      mesh.frustumCulled = false; mesh.visible = false; mesh.receiveShadow = true;
      this.mesh = mesh;
      this.object3D.add(mesh);
      this.nearStale = true;
    }
  }

  /** Inside the scene and not hidden by a parent? */
  function shown(o) { while (o) { if (!o.visible) return false; if (o === ctx.scene) return true; o = o.parent; } return false; }

  function select() {
    const cam = ctx.camera; cam.updateMatrixWorld();
    eye.setFromMatrixPosition(cam.matrixWorld);
    frustum.setFromProjectionMatrix(m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem, cam.reversedDepth);
    order.length = 0;
    for (const c of list) {
      const o = c.object3D;
      c.next = HIDDEN;
      if (c.alpha <= 0 || !shown(o)) { c.distance = Infinity; continue; }
      o.updateWorldMatrix(true, false);
      const e = o.matrixWorld.elements;
      sphere.center.set(e[12] + e[4] * 0.8, e[13] + e[5] * 0.8, e[14] + e[6] * 0.8);
      c.distance = sphere.center.distanceTo(eye);
      if (c.distance > knobs.far) continue;
      sphere.radius = c.distance < knobs.shadow ? 4.5 : 1.4;   // people just outside still throw shadows into the view
      c.inView = frustum.intersectsSphere(sphere);
      if (c.inView) order.push(c);
    }
    order.sort(nearer);
    let near = 0; let mid = 0; let far = 0; let built = 0; let midShade = 0; let farShade = 0;
    for (const c of order) {
      const slack = c.lod === NEAR ? 1.12 : 1; const slack2 = c.lod === MID || c.lod === NEAR ? 1.08 : 1;
      let l = FAR;
      if (c.distance < knobs.near * slack && near < knobs.nearMax) {
        // A near mesh takes some milliseconds to make: one a frame, except for whoever stands before the camera.
        if (!c.mesh && !c.broken && (built < 1 || c.distance < 7)) { c.tryMesh(); built++; }
        if (c.mesh) l = NEAR;
      }
      if (l === FAR && c.distance < knobs.mid * slack2 && mid < knobs.midMax) l = MID;
      if (l === FAR && far >= knobs.farMax) continue;
      c.next = l;
      if (l === NEAR) near++; else if (l === MID) mid++; else far++;
      const alpha = c.alpha * Math.min(1, Math.max(0, (knobs.far - c.distance) / (knobs.far * 0.12)));
      if (alpha !== c.shownAlpha) { c.shownAlpha = alpha; c.nearStale = true; c.alphaStale = true; }
      if (c.stale && c.lod === HIDDEN) { c.wait = 0; c.pose(); }
      if (l === NEAR) {
        if (c.nearStale) c.writeBones();
        c.mesh.castShadow = c.distance < Math.min(OWN_SHADOW, knobs.shadow) && c.alpha > 0.5;
      } else putInstance(l === MID ? crowd.mid : crowd.far, (l === MID ? mid : far) - 1, c);
      const shade = c.distance < knobs.shadow && c.alpha > 0.5 && !(l === NEAR && c.distance < OWN_SHADOW);
      if (shade) { if (c.distance < MID_SHADOW) putInstance(crowd.midShadow, midShade++, c); else putInstance(crowd.farShadow, farShade++, c); }
      if (l !== NEAR || shade) {
        if (c.rowStale) c.writeRow();
        if (c.alphaStale) { rows[(c.slot * POSE_WIDTH + CROWD_BONES * 3 + PARAM.fade) * 4 + 3] = c.shownAlpha; c.alphaStale = false; touch(c.slot); }
      }
    }
    for (const c of list) {
      c.lod = c.next;
      if (c.mesh) c.mesh.visible = c.lod === NEAR;
      if (c.anchorList) { const on = c.lod === NEAR || c.lod === MID; for (const a of c.anchorList) a.visible = on; }
    }
    fill(crowd.mid, mid, false); fill(crowd.far, far, false); fill(crowd.midShadow, midShade, true); fill(crowd.farShadow, farShade, true);
    counts.near = near; counts.mid = mid; counts.far = far;
  }
  const counts = { near: 0, mid: 0, far: 0 };

  const system = {
    id: 'characters',
    /** Group that holds everybody; put a character back here after it sat in a vehicle. */
    root,
    /** Live characters, in no particular order. */
    list,
    presets: PRESET_NAMES,
    clips: CLIP_NAMES,
    clipInfo,
    pickPreset,
    /** @returns {{ total, near, mid, far, meshes }} what was drawn last */
    count: () => ({ total: list.length, ...counts, meshes: meshes.size }),

    init() {
      material = nearMaterial(ctx, tints.near);
      grow(128);
      crowd = { mid: crowdMesh(false, crowdMaterial(ctx, uPose, tints.mid)), far: crowdMesh(true, crowdMaterial(ctx, uPose, tints.far)) };
      crowd.midShadow = shadowMesh(crowd.mid); crowd.farShadow = shadowMesh(crowd.far);
      ctx.scene.add(root);
      ctx.events.on('quality:change', ({ quality }) => { knobs = TIERS[quality]; });
      debug = registerDebug(ctx, system, { tints });
    },

    /**
     * Make a person. The object3D is in the scene at the origin, standing idle, until you move it.
     * @param {{ seed?: number, preset?: string, outfit?: string | object }} opts
     */
    create(opts) {
      const c = new Character(opts);
      list.push(c);
      if (meshes.size > KEPT_MESHES) trimMeshes();
      return c;
    },

    update(dt) {
      tick++;
      debug.update(dt);
      for (const c of list) c.advance(dt);
    },
    preRender() { select(); debug.preRender(); },

    dispose() {
      debug.dispose();
      for (const c of [...list]) c.dispose();
      for (const e of meshes.values()) e.geometry.dispose();
      meshes.clear();
      if (crowd) for (const m of Object.values(crowd)) { m.geometry.dispose(); m.material.dispose(); m.dispose(); }
      material?.dispose(); uPose.value?.dispose();
      ctx.scene.remove(root);
    },
  };
  let debug = { update() {}, preRender() {}, dispose() {} };
  return system;
}
