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
  BufferAttribute, BufferGeometry, Color, DataArrayTexture, DataTexture, DetachedBindMode, DynamicDrawUsage, FloatType, Frustum, Group, InstancedBufferAttribute,
  InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, NearestFilter, Object3D, RGBAFormat, RepeatWrapping, SkinnedMesh, Sphere, UnsignedByteType, Vector3,
} from 'three';
import { Animator, clipInfo } from './animator.js';
import { CLIP_NAMES } from './clips.js';
import { registerDebug } from './debug.js';
import { Injury, LIMBS, WOUNDS } from './injury.js';
import { BONE_TEXELS, crowdMaterial, nearMaterial } from './materials.js';
import { CROWD_BONES, CROWD_WOUNDS, PARAM, POSE_WIDTH, buildCrowdGeometry, crowdLook } from './mesh/crowd.js';
import { DETAIL_LAYERS, DETAIL_SIZE, drawDetail } from './mesh/detail.js';
import { personSteps } from './mesh/dress.js';
import { PRESET_NAMES, makePerson, pickPreset } from './person.js';
import { B, BONE_COUNT, REFERENCE, buildSkeleton } from './skeleton.js';

/**
 * near, mid, far: distances in metres up to which a level is used; nearMax, midMax, farMax: how many at most
 * (the nearest win, the rest take the next level or are not drawn); shadow: distance of casters; rates: poses per second of
 * near people beyond 14 m, mid and far; detail, hero: fineness of the near mesh and of the player's; own: how many at most cast their own mesh;
 * pieces: limbs that lie about at most.
 */
export const TIERS = {
  low: { near: 11, nearMax: 2, mid: 26, midMax: 5, far: 90, farMax: 38, shadow: 0, rates: [30, 15, 7], detail: 0, hero: 0, own: 0, pieces: 2 },
  medium: { near: 18, nearMax: 14, mid: 55, midMax: 40, far: 160, farMax: 200, shadow: 40, rates: [30, 20, 8], detail: 1, hero: 2, own: 2, pieces: 4 },
  high: { near: 26, nearMax: 24, mid: 75, midMax: 60, far: 220, farMax: 300, shadow: 60, rates: [30, 24, 10], detail: 1, hero: 2, own: 3, pieces: 6 },
  ultra: { near: 40, nearMax: 40, mid: 110, midMax: 100, far: 300, farMax: 400, shadow: 60, rates: [60, 30, 12], detail: 1, hero: 2, own: 4, pieces: 8 },
};
const HIDDEN = 0; const NEAR = 1; const MID = 2; const FAR = 3;
const OWN_SHADOW = 5; const MID_SHADOW = 14;   // m: the nearest cast their own mesh, then the middle figure does it, then the far one
const KEPT_MESHES = 40;                    // near meshes kept after their people are gone
const MAX_RANGES = 160;                    // changed rows sent one by one; more: the whole texture
const HEAD = new Vector3(); const FEET = [B.footL, B.footR];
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
  let material; let fadingMaterial; let crowd = null; let rows = null; let capacity = 0; const free = [];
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
    for (const [n, size] of [['position', 3], ['normal', 3], ['aSel', 4], ['aBit', 3], ['aBone', 2], ['aWeight', 2]]) g.setAttribute(n, new BufferAttribute(a[n], size));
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
  const detail = { value: null }; const fine = { value: 1 }; const pieces = [];
  /** The relief of cloth and skin; flat grey until it has been drawn. */
  function detailTexture() {
    const grey = new Uint8Array(4 * DETAIL_LAYERS).fill(128); for (let i = 0; i < 4; i++) grey[4 + i] = i === 2 ? 128 : 0;
    const make = (data, size) => { const t = new DataArrayTexture(data, size, size, DETAIL_LAYERS); t.format = RGBAFormat; t.type = UnsignedByteType; t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = size > 1 ? LinearMipmapLinearFilter : LinearFilter; t.generateMipmaps = size > 1; t.anisotropy = size > 1 ? 2 : 1; t.needsUpdate = true; t.name = 'characters.detail'; return t; };
    detail.value = make(grey, 1);
    return ctx.scheduler.add(function* () { const data = yield* drawDetail(); if (ended) return; const old = detail.value; detail.value = make(data, DETAIL_SIZE); old.dispose(); }, { priority: 1, label: 'characters.detail' });
  }
  const making = new Set();                                    // keys whose mesh a job makes
  /** With a frame loop near meshes are made in slices; until then the middle figure stands there. */
  function orderMesh(c) {
    const { key, person, skel } = c; const fineness = c.detail;
    if (making.has(key)) return;
    making.add(key);
    ctx.scheduler.add(function* () {
      try {
        if (!list.some((o) => o.key === key)) return;          // gone meanwhile
        const a = yield* personSteps(person, skel, fineness);
        yield;
        if (ended) return;
        nearGeometry(key, person, skel, fineness, a);
      } finally { making.delete(key); }
    }, { priority: 1, label: 'characters.near' }).catch(() => { for (const o of list) if (o.key === key) o.broken = true; });
  }
  let ended = false;
  function nearGeometry(key, person, skel, detail, made = null) {
    let entry = meshes.get(key);
    if (!entry) {
      let a = made; if (!a) { const steps = personSteps(person, skel, detail); let r; do r = steps.next(); while (!r.done); a = r.value; }
      const g = new BufferGeometry(); const add = (name, list, size, normalized) => g.setAttribute(name, new BufferAttribute(list, size, normalized));
      add('position', a.position, 3, false); add('normal', a.normal, 4, true); add('aUv', a.uv, 2, false); add('aColor', a.color, 4, true); add('aTint', a.tint, 4, true); add('aMat', a.mat, 4, true);
      add('skinIndex', a.skinIndex, 4, false); add('skinWeight', a.skinWeight, 4, true);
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
    constructor({ seed = 0, preset = 'casual', outfit = null, hero = preset === 'tico' } = {}) {
      this.person = makePerson({ seed, preset, outfit });
      this.skel = buildSkeleton(this.person.shape);
      /** Height in metres, 1.50–1.95. */
      this.height = this.skel.height;
      this.preset = preset; this.seed = seed; this.hero = hero;
      this.anim = new Animator(this.skel, this.person);
      this.object3D = new Group();
      this.object3D.name = 'character.' + preset;
      this.detail = hero ? knobs.hero : knobs.detail;
      this.key = `${preset}|${this.person.seed}|${this.detail}|${outfit ? JSON.stringify(outfit) : ''}`; this.injury = null; this.hurtSeen = 0;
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

    // --- harm (GAME_DESIGN C10); see injury.js
    /**
     * A wound where something hit him. Shown while the setting `combat.gore` is 'full'.
     * @param {{ x: number, y: number, z: number, radius?: number, zone?: 'head'|'torso'|'arm'|'leg'|null }} o a place in the world; radius in m
     * @returns {{ bone: string, side: 'L'|'R'|null }|null} what was hit
     */
    wound({ x, y, z, radius = 0.045, zone = null }) {
      if (!this.alive) return null;
      this.object3D.updateWorldMatrix(true, false); p3.set(x, y, z).applyMatrix4(inv.copy(this.object3D.matrixWorld).invert());
      const at = this.harm().locate(p3.x, p3.y, p3.z, zone); this.injury.add(at, radius); this.nearStale = this.rowStale = true;
      return { bone: at.bone, side: at.side };
    }
    /** The event `combat:hit` as it is: a wound of the size of the harm; an arm or a leg that takes much of it fails. @returns what `wound` returns */
    hurt({ x, y, z, amount = 10, zone = null }) {
      const at = this.wound({ x, y, z, zone, radius: (0.028 + 0.0006 * Math.min(60, amount)) * (zone === 'head' ? 0.6 : 1) });
      if (at?.side && amount >= 14) this.setInjury(/^(thigh|shin)/.test(at.bone) ? { ['leg' + at.side]: 1 } : { ['arm' + at.side]: 1 });
      return at;
    }
    /** How far an arm hangs and a leg fails, 0…1: `{ armL, armR, legL, legR }`; what is not named stays. */
    setInjury(o) { const a = this.anim; for (const [i, s] of [[0, 'L'], [1, 'R']]) { if (o['arm' + s] !== undefined) a.wantSlack[i] = o['arm' + s]; if (o['leg' + s] !== undefined) a.wantLame[i] = o['leg' + s]; } a.dirty = true; }
    /**
     * Take a limb off: 'armL' at the shoulder, 'foreL' at the elbow, 'thighL' at the hip, 'shinL' at the knee; the same with R. Only while `combat.gore` is 'full'.
     * @returns {{ object3D, length, radius, dispose() }|null} the piece, in the scene where the limb was: origin in the joint, −Y along the limb in the bind
     *   pose. Move it with a body of your own. It goes when it is disposed, when there are too many, or with the system.
     */
    sever(limb) {
      if (!Object.hasOwn(LIMBS, limb)) throw new Error('unknown limb: ' + limb);
      if (!this.alive || !gore()) return null;
      if (this.stale) this.pose();
      const near = this.mesh ? pieceOf(this, limb) : null;
      if (!this.harm().cut(limb)) { near?.dispose(); return null; }
      this.anim.cuts = [...this.injury.off]; this.redraw();
      return near;
    }
    /** Whole again: no wounds, nothing hangs, every limb is there. */
    heal() { this.setInjury({ armL: 0, armR: 0, legL: 0, legR: 0 }); this.anim.cuts = null; if (this.injury) { this.injury = null; this.redraw(); } }
    harm() { return this.injury ||= new Injury(this.person, this.skel, this.anim); }
    redraw() { this.wait = 0; this.stale = this.rowStale = this.nearStale = true; this.anim.evaluate(); this.posed(); }

    // --- internal
    advance(dt) {
      if (this.injury && this.injury.age(dt)) this.nearStale = true;
      if (this.fading) {
        const f = this.fading; const d = f.rate * dt;
        this.alpha = f.to > this.alpha ? Math.min(f.to, this.alpha + d) : Math.max(f.to, this.alpha - d);
        if (this.alpha === f.to) { this.fading = null; f.resolve(); }
      }
      if (this.target && !this.anim.frozen) this.aim(); else if (this.hero && !this.anim.frozen) this.look();
      if (this.lod === NEAR && dt > 0 && !this.anim.frozen && (this.hero || (this.distance < 9 && (tick + this.slot) % 8 === 0))) this.footing();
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

    /** The player looks where the camera looks, as far as a neck goes: half of the way, and not when he runs or has something else to do. */
    look() {
      const { anim } = this; const c = anim.clip; const free = !c || c.name === 'idle' || c.name === 'drive' || c.name === 'sit';
      if (!free || !(this.distance < 14)) { if (this.looking) { this.looking = false; anim.aimHead(null); } return; }
      const e = ctx.camera.matrixWorld.elements; const b = this.object3D.matrixWorld.elements;
      const yaw = Math.atan2(-e[8] * b[0] - e[10] * b[2], -e[8] * -b[8] - e[10] * -b[10]); const calm = 1 - 0.6 * Math.min(1, anim.speed / 4); const behind = 1 - Math.min(1, Math.max(0, (Math.abs(yaw) - 1.7) / 0.7));
      this.looking = true; anim.glance(Math.max(-1, Math.min(1, -yaw * 0.62)) * calm * behind, Math.max(-0.35, Math.min(0.35, -e[9] * 0.45)) * calm);
    }

    /** What stands under the feet: every tick for the player, now and then for others close by. Beyond a step it is an edge: the foot stays level. */
    footing() {
      const { anim } = this; const { physics } = ctx.systems; const f = anim.floors;
      if (!physics?.groundAt || anim.clip?.spec.lies || anim.origin !== 'ground' || (anim.clip && !anim.clip.spec.carry)) { f[0] = f[1] = 0; return; }
      const e = this.object3D.matrixWorld.elements; const { P } = anim;
      for (let i = 0; i < 2; i++) {
        const o = FEET[i] * 3; const x = e[0] * P[o] + e[8] * P[o + 2] + e[12]; const z = e[2] * P[o] + e[10] * P[o + 2] + e[14];
        const y = physics.groundAt(x, z, e[13] + 0.5) - e[13]; f[i] = Math.abs(y) < 0.008 || Math.abs(y) > 0.24 ? 0 : y;
      }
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
      const o1 = o0 + (POSE_WIDTH - CROWD_WOUNDS) * 4; const list2 = this.injury && gore() ? this.injury.wounds : null;
      for (let k = 0; k < CROWD_WOUNDS; k++) { const w = list2?.[list2.length - 1 - k]; const o = o1 + k * 4; rows[o] = w ? w.rx : 0; rows[o + 1] = w ? w.ry : 0; rows[o + 2] = w ? w.rz : 0; rows[o + 3] = w ? w.r : 0; }
      this.rowStale = false;
      touch(this.slot);
    }

    writeBones() {
      this.anim.helpers();
      const { skin } = this.anim; const d = this.bones; const { injury } = this; let hurt = 0;
      for (let i = 0; i < BONE_COUNT; i++) {
        const f = i * 12; const o = i * 16;
        d[o] = skin[f]; d[o + 1] = skin[f + 4]; d[o + 2] = skin[f + 8];
        d[o + 4] = skin[f + 1]; d[o + 5] = skin[f + 5]; d[o + 6] = skin[f + 9];
        d[o + 8] = skin[f + 2]; d[o + 9] = skin[f + 6]; d[o + 10] = skin[f + 10];
        d[o + 12] = skin[f + 3]; d[o + 13] = skin[f + 7]; d[o + 14] = skin[f + 11]; d[o + 15] = 1;
      }
      if (injury && gore()) for (const w of injury.wounds) { const o = (BONE_COUNT * 4 + hurt++) * 4; d[o] = w.x; d[o + 1] = w.y; d[o + 2] = w.z; d[o + 3] = Math.round(w.r * 1000) + Injury.dry(w); }
      d[3] = this.shownAlpha; d[7] = hurt;                      // unused by the skinning; the shader reads the fade and the number of wounds here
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
      this.entry = nearGeometry(this.key, this.person, this.skel, this.detail);
      this.entry.users++;
      this.bones = new Float32Array(BONE_TEXELS * 4);
      const t = boneRow(this.bones);
      this.boneTexture = t;
      const mesh = skinned(this.entry.geometry, t); mesh.name = 'characters.near';
      this.mesh = mesh;
      this.object3D.add(mesh);
      this.nearStale = true;
    }
  }

  const boneRow = (data) => { const t = new DataTexture(data, BONE_TEXELS, 1, RGBAFormat, FloatType); t.needsUpdate = true; return t; };
  /** A mesh whose matrices, in the frame of its object, stand in a texture. */
  function skinned(geometry, boneTexture) {
    const mesh = new SkinnedMesh(geometry, material); mesh.bindMode = DetachedBindMode; mesh.skeleton = { boneTexture, bones: [], update() {}, dispose() {} };
    mesh.boundingSphere = geometry.boundingSphere; mesh.frustumCulled = false; mesh.visible = false; mesh.receiveShadow = true;
    return mesh;
  }
  /** 'full', 'reduced' or 'off': only 'full' shows wounds and lost limbs. */
  const gore = () => ctx.config.get('combat.gore', 'full') === 'full';

  /** A limb as a thing of its own: the mesh of the person, of which all but the limb is drawn in the joint. */
  function pieceOf(c, limb) {
    const def = LIMBS[limb]; const { P, skin } = c.anim; const joint = B[def.joint]; const j = joint * 3; c.anim.helpers();
    const data = new Float32Array(BONE_TEXELS * 4); const k = c.skel.bindP; const keep = new Set(def.index);
    for (let b = 0; b < BONE_COUNT; b++) {
      const f = b * 12; const o = b * 16; const on = keep.has(b);
      for (let r = 0; r < 3; r++) { for (let q = 0; q < 3; q++) data[o + q * 4 + r] = on ? skin[f + r * 4 + q] : 0; data[o + 12 + r] = on ? skin[f + r * 4 + 3] - P[j + r] : 0; }
      data[o + 15] = 1;
    }
    const w = BONE_COUNT * 16; data[w] = k[j]; data[w + 1] = k[j + 1]; data[w + 2] = k[j + 2]; data[w + 3] = Math.round(def.radius * 1300); data[3] = 1; data[7] = 1;
    const t = boneRow(data); const mesh = skinned(c.entry.geometry, t); mesh.name = 'characters.piece'; mesh.visible = true; mesh.castShadow = knobs.shadow > 0;
    const e = B[def.end] * 3; const object = new Group(); object.name = 'characters.piece'; object.add(mesh);
    c.object3D.updateWorldMatrix(true, false); c.object3D.matrixWorld.decompose(object.position, object.quaternion, object.scale); object.position.set(P[j], P[j + 1], P[j + 2]).applyMatrix4(c.object3D.matrixWorld);
    root.add(object); const entry = c.entry; entry.users++;
    const piece = { object3D: object, radius: def.radius, length: Math.hypot(P[e] - P[j], P[e + 1] - P[j + 1], P[e + 2] - P[j + 2]), axis: new Vector3(P[e] - P[j], P[e + 1] - P[j + 1], P[e + 2] - P[j + 2]).normalize(),
      dispose() { const i = pieces.indexOf(piece); if (i < 0) return; pieces.splice(i, 1); entry.users--; object.removeFromParent(); t.dispose(); } };
    pieces.push(piece); if (pieces.length > knobs.pieces) pieces[0].dispose();
    return piece;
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
    let near = 0; let mid = 0; let far = 0; let built = 0; let midShade = 0; let farShade = 0; let ownShade = 0;
    for (const c of order) {
      const slack = c.lod === NEAR ? 1.12 : 1; const slack2 = c.lod === MID || c.lod === NEAR ? 1.08 : 1;
      let l = FAR;
      if (c.distance < (c.hero ? Math.max(knobs.near, 40) : knobs.near * reach) * slack && (near < knobs.nearMax * reach || c.hero)) {
        // A near mesh takes many milliseconds to make: a job, or without a frame loop one a frame, except for whoever stands before the camera.
        if (!c.mesh && !c.broken) {
          if (!meshes.has(c.key) && ctx.scheduler && !ctx.scheduler.manual) orderMesh(c);
          else if (built < 1 || c.distance < 7) { c.tryMesh(); built++; }
        }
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
        c.mesh.castShadow = c.distance < Math.min(c.hero ? 12 : OWN_SHADOW, knobs.shadow) && c.alpha > 0.5 && ownShade < knobs.own; if (c.mesh.castShadow) ownShade++;
        const want = c.shownAlpha < 0.99 ? fadingMaterial : material; if (c.mesh.material !== want) c.mesh.material = want;
      } else putInstance(l === MID ? crowd.mid : crowd.far, (l === MID ? mid : far) - 1, c);
      const shade = c.distance < knobs.shadow && c.alpha > 0.5 && !(l === NEAR && c.mesh.castShadow);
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
    /** Names for `character.sever`. */
    limbs: Object.keys(LIMBS),
    /** Live characters, in no particular order. */
    list,
    presets: PRESET_NAMES,
    clips: CLIP_NAMES,
    clipInfo,
    pickPreset,
    /** @returns {{ total, near, mid, far, meshes }} what was drawn last */
    count: () => ({ total: list.length, ...counts, meshes: meshes.size }),

    async init() {
      const drawn = ctx.config.quality === 'low' ? null : detailTexture();
      material = nearMaterial(ctx, tints.near, { detail, fine }); fadingMaterial = nearMaterial(ctx, tints.near, { detail, fine }, true);
      grow(128);
      crowd = { mid: crowdMesh(false, crowdMaterial(ctx, uPose, tints.mid)), far: crowdMesh(true, crowdMaterial(ctx, uPose, tints.far)) };
      crowd.midShadow = shadowMesh(crowd.mid); crowd.farShadow = shadowMesh(crowd.far);
      ctx.scene.add(root);
      ctx.events.on('quality:change', ({ quality }) => { knobs = TIERS[quality]; });
      debug = registerDebug(ctx, system, { tints });
      warm = [material, fadingMaterial].map((m) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(9), 3)); const mesh = skinned(g, boneRow(new Float32Array(BONE_TEXELS * 4))); mesh.material = m; mesh.name = 'characters.warm'; root.add(mesh); return mesh; });   // so that the loading screen compiles both programs
      ctx.i18n.register('characters', { en: { knobs: { near: 'People in full detail', fine: 'Relief of cloth and skin' } }, pt: { knobs: { near: 'Pessoas com todo o detalhe', fine: 'Relevo de tecidos e pele' } } });
      const word = 'knobs.level.'; const { knobs: keeper } = ctx.gfx;
      if (keeper) {
        offs.push(keeper.register({ id: 'characters.near', system: 'characters', label: 'characters.knobs.near', levels: [word + 'full', word + 'less', word + 'least'], start: { medium: 0, high: 0, ultra: 0 },
          saves: [null, { reads: 0, triangles: 45000, calls: 10, share: 0.02 }, { reads: 0, triangles: 20000, calls: 5, share: 0.01 }], apply(level) { reach = [1, 0.6, 0.36][level]; } }));
        offs.push(keeper.register({ id: 'characters.fine', system: 'characters', label: 'characters.knobs.fine', levels: [word + 'on', word + 'off'], start: { medium: 0, high: 0, ultra: 0 }, saves: [null, { reads: 1, triangles: 0, calls: 0, share: 0.005 }], apply(level) { fine.value = level ? 0 : 1; } }));
      }
      if (drawn) await drawn;
    },

    /**
     * Make a person. The object3D is in the scene at the origin, standing idle, until you move it.
     * @param {{ seed?: number, preset?: string, outfit?: string | object }} opts
     */
    create(opts) {
      const c = new Character(opts);
      list.push(c);
      if (meshes.size > KEPT_MESHES) trimMeshes();
      if (c.hero && ctx.scheduler && !ctx.scheduler.manual) orderMesh(c);   // ready when the loading screen goes
      return c;
    },

    update(dt) {
      tick++;
      debug.update(dt);
      for (const c of list) c.advance(dt);
    },
    preRender() { select(); debug.preRender(); },

    dispose() {
      ended = true;
      debug.dispose(); for (const off of offs.splice(0)) off(); for (const p of [...pieces]) p.dispose(); for (const m of warm) { m.geometry.dispose(); m.skeleton.boneTexture.dispose(); }
      for (const c of [...list]) c.dispose();
      for (const e of meshes.values()) e.geometry.dispose();
      meshes.clear();
      if (crowd) for (const m of Object.values(crowd)) { m.geometry.dispose(); m.material.dispose(); m.dispose(); }
      material?.dispose(); fadingMaterial?.dispose(); detail.value?.dispose(); uPose.value?.dispose();
      ctx.scene.remove(root);
    },
  };
  let reach = 1; let warm = []; const offs = [];               // `reach`: how much of the near distance and number the pace keeper leaves
  let debug = { update() {}, preRender() {}, dispose() {} };
  return system;
}
