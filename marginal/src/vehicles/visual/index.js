/**
 * Vehicle visuals (DESIGN 6.1): procedural models of all catalogue vehicles. Used by the
 * `vehicles` system; not a registry system of its own.
 *
 * Public API
 *   createVehicleVisual(ctx, typeId, { color, plate, seed, dirt, distance, livery, ground }) → VehicleVisual
 *   createVehicleBatch(ctx) → VehicleBatch            many vehicles, one draw call per (type, level)
 *   warmVehicleVisuals(ctx, typeIds?, levels?) → Promise   build geometry ahead, in scheduler slices
 *   disposeVehicleVisuals(ctx)                        free what all visuals share
 *   plateFor(seed), VEHICLE_KNOBS, cockpitOf(typeId): driver's hip, floor, steering wheel
 *
 * Events: none. Tier knobs: `VEHICLE_KNOBS` in `library.js`. Details: docs/systems/vehiclevisual.md.
 */
import { Box3, BufferAttribute, Color, Matrix4, Object3D, Sphere, Vector3 } from 'three';
import { VEHICLES } from '../../content/vehicles.js';
import { hash32 } from '../../core/hash.js';
import { encodePlate } from './atlas.js';
import { boundsOf } from './bounds.js';
import { applyDent, dentRadius, dropPart, hangBumper, lampFails } from './damage.js';
import { HERO, Motion, VEHICLE_KNOBS, beamOf, chooseLevel, disposeLibrary, dress, gloomOf, groundOf, hasOverlay, instanceBuffer, libraryOf, makeMeshes, releaseGeometry, wrapGeometry } from './library.js';
import { Doors, hingesOf } from './doors.js';
import { packPair, packSteer, packThree } from './material.js';
import { TAG } from './mesh.js';
import { LEVELS, entryOf, modelName } from './models.js';
import { groundBelow } from './roadlight.js';
import { settle } from './settle.js';
import { Shed } from './shed.js';
import { packPaint, paintOf } from './paint.js';
import { VehicleBatch } from './batch.js';

export { VEHICLE_KNOBS } from './library.js';
export { LEVELS, cockpitOf } from './models.js';
export { LIVERIES } from './designs.js';

const IDENTITY = new Matrix4();
const scratch = { p: new Vector3(), d: new Vector3(), c: new Color() };
const HEADLAMP = new Color(1, 0.92, 0.78);
const SIREN = new Color(0.1, 0.25, 1);
const SPOT = { position: scratch.p, direction: scratch.d, color: HEADLAMP, intensity: 0, distance: 55, angle: 0.42 };
const FLASH = { position: scratch.p, color: SIREN, intensity: 0, distance: 25 };
const SPOT_REQUEST = { kind: 'spot', priority: 1 };
const FLASH_REQUEST = { kind: 'point', priority: 2 };
const FAR = 2;
const POLICE_WHITE = 0xf0f1f0;
const level01 = (v) => (v === true ? 1 : v ? Math.min(Math.max(Number(v), 0), 1) : 0);

/** The plate a vehicle gets when none is given. @param {number} seed @returns {string} `CS·0000` */
export function plateFor(seed) {
  return 'CS·' + String(hash32(seed | 0, 7001) % 10000).padStart(4, '0');
}

/** Write paint, plate and seed of one vehicle into an instance buffer. Shared with the batch. */
export function writeLook(array, o, typeId, { color, plate, seed = 0, dirt, livery }) {
  const entry = entryOf(typeId);
  const hex = color ?? (livery === 'police' ? POLICE_WHITE : null) ?? entry.colors[hash32(seed | 0, 7002) % entry.colors.length];
  scratch.c.set(hex);
  array[o] = scratch.c.r; array[o + 1] = scratch.c.g; array[o + 2] = scratch.c.b;
  array[o + 3] = packPaint(paintOf(typeId, entry, hex, seed | 0), dirt ?? 0.06 + 0.5 * ((hash32(seed | 0, 7003) % 1000) / 1000) ** 3);
  array[o + 20] = encodePlate(plate ?? '') ?? encodePlate(plateFor(seed));
  array[o + 21] = (hash32(seed | 0, 7004) % 1000) / 1000;
}

class VehicleVisual {
  constructor(ctx, typeId, { color, plate, seed = 0, dirt, distance, livery, ground } = {}) {
    const entry = entryOf(typeId);
    this.ctx = ctx;
    this.type = typeId;
    /** Name of its model: the type, or `type:livery`. */
    this.model = modelName(typeId, livery);
    this._look = { color, plate, seed, dirt };
    this._lib = libraryOf(ctx);
    this._below = ground ?? ((x, z, y) => groundBelow(ctx, x, z, y));
    this._knobs = VEHICLE_KNOBS[ctx.config.quality];
    this._dims = entry.dims;
    this._seed = seed | 0;
    /** Set it on the vehicle that is driven: it then has the finest model and the reflections of its street whatever else is near. */
    this.followed = false;
    this._data = instanceBuffer(1);
    this._a = this._data.buffer.array;
    writeLook(this._a, 0, typeId, { color, plate, seed, dirt, livery });
    this._geometries = [];
    this._motion = new Motion();
    this._air = 1;                                            // 1 on the ground, 0 well above it
    this._own = [];                                           // per level: the deformed copy, once it was shown
    this._dents = [];
    this._dentCount = 0;
    this._shape = 0;                                          // changes when the copies must start afresh
    this._steer = [0, 0];
    this._hang = 0;
    this._lights = { head: 0, brake: 0, reverse: 0, indL: 0, indR: 0, fog: 0, siren: 0, beacon: 0 };
    this._dead = [false, false, false, false];                // lamps that damage has put out: front left, front right, rear left, rear right
    this._shed = null;                                        // the bumper that fell off, while it lies about
    this._lost = 0;                                           // TAG of the bumper that is gone
    this._place = new Vector3(NaN, 0, 0);                     // in the frame before, and how fast it went
    this._speed = new Vector3();
    this._placeAt = 0;
    this._spot = null;
    this._point = null;

    /** Add this to the scene. */
    this.object3D = new Object3D();
    this.object3D.name = 'vehicle.' + typeId;
    // Without a distance the far model stands in until the first `lod`: a vehicle that appears far away
    // never has its near model built.
    this.level = distance === undefined ? FAR : chooseLevel(this._knobs, distance, 0, this._lib.low);
    this._drawn = this.level;                                 // the same, or `HERO` instead of 0
    this._ground(distance ?? Infinity);
    const { mesh, glass } = makeMeshes(this._lib, this._geometry(this._drawn), 1, 'body');
    mesh.setMatrixAt(0, IDENTITY);
    this._mesh = mesh;
    this._glass = glass;
    this.object3D.add(mesh, glass);
    /** Local bounds of the whole model (Box3), the same on every level and tier. */
    const [lo, hi] = boundsOf(this.model);
    this.bounds = new Box3(new Vector3(...lo), new Vector3(...hi));
    mesh.boundingSphere = glass.boundingSphere = this.bounds.getBoundingSphere(new Sphere());
    mesh.boundingSphere.radius += 0.3;                        // room for dents and wheel travel
    this._show();

    // Handles at the wheel centres. The wheels themselves are posed in the shader.
    const d = entry.dims;
    const z = d.wheelbase / 2;
    const places = entry.wheels === 2 ? [[0, -z], [0, z]]
      : entry.wheels === 3 ? [[0, -z], [-d.trackR / 2, z], [d.trackR / 2, z]]
        : [[-d.trackF / 2, -z], [d.trackF / 2, -z], [-d.trackR / 2, z], [d.trackR / 2, z]];
    /** One Object3D per wheel, in the wheel order of the catalogue, posed by `setWheel`. */
    this.wheels = places.map(([x, wz], i) => {
      const w = new Object3D();
      w.name = 'wheel' + i;
      w.position.set(x, d.wheelRadius, wz);
      w.rotation.order = 'YXZ';
      this.object3D.add(w);
      return w;
    });
    this._front = entry.wheels === 4 ? 2 : 1;
  }

  /** Where it stands: `matrixWorld.elements`, up to date. */
  get _matrix() {
    this.object3D.updateWorldMatrix(true, false);
    return this.object3D.matrixWorld.elements;
  }

  _geometry(level) {
    this._geometries[level] ??= wrapGeometry(this._lib.model(this.model, level), this._data);
    this._sync(level);
    return this._geometries[level];
  }

  /** Draw the current level. */
  _show() {
    this._mesh.geometry = this._glass.geometry = this._geometry(this._drawn);
    dress(this._lib, this._mesh, this._glass, this._drawn === HERO);
    this._doors?.refresh();
    this._showGlass();
  }

  _showGlass() {
    this._glass.visible = this._mesh.visible && hasOverlay(this._mesh.geometry.userData);
    this._doors?.show(this._mesh.visible);
  }

  /** Sides on which it has a front door that opens: `[-1, 1]`, or none (two wheels, the bus, the three-wheeler). */
  get doors() { return hingesOf(this.model) ? [-1, 1] : []; }

  /**
   * Open a front door, or shut it. Nothing moves by itself: call it every frame of the movement.
   * @param {-1|1} side left or right @param {number} amount 0 shut … 1 wide open (62°)
   * @returns {boolean} whether there is such a door
   */
  setDoor(side, amount) {
    if (!this._doors) { if (!(amount > 0)) return this.doors.includes(side); this._doors = new Doors(this); }
    const had = this._doors.set(side, amount); this._showGlass(); return had;
  }

  /** Contact shadow and blur of the wheels; the lamps that burn by day. */
  _ground(distance) {
    const a = this._a;
    const { blur, day } = this._motion;
    const v = groundOf(this.ctx, this._knobs, this._drawn, distance, this._air, blur);
    const lamps = packThree(this._lights.head, day, this._lights.fog);
    if (a[22] === v && a[4] === lamps) return;
    a[22] = v; a[4] = lamps;
    this._data.buffer.needsUpdate = true;
  }

  /**
   * Pose one wheel.
   * @param {number} i wheel index
   * @param {{ steer?: number, spin?: number, travel?: number }} pose radians (positive steers right,
   *   positive rolls forward), metres of compression from static ride height (positive up)
   */
  setWheel(i, { steer, spin, travel }) {
    const w = this.wheels[i];
    if (!w) return;
    const a = this._a; const s0 = a[12]; const t0 = a[i < 3 ? 13 + i : 23]; const h0 = a[16 + i];
    if (steer !== undefined && i < this._front) {
      this._steer[i] = steer;
      a[12] = packSteer(this._steer[0], this._steer[1]);
      w.rotation.y = -steer;
    }
    if (spin !== undefined) {
      const turn = spin % (Math.PI * 2);
      a[i < 3 ? 13 + i : 23] = turn;
      if (i === this.wheels.length - 1) this._motion.spin = spin;
      w.rotation.x = -turn;
    }
    if (travel !== undefined) {
      a[16 + i] = travel;
      w.position.y = this._dims.wheelRadius + travel;
      if (i === this.wheels.length - 1) {                     // in the air: no contact shadow
        let sum = 0;
        for (let k = 0; k <= i; k++) sum += a[16 + k];
        this._air = Math.min(Math.max(1 + (sum / (i + 1) + 0.04) * 14, 0), 1);   // applied by `lod`
      }
    }
    if (a[12] !== s0 || a[i < 3 ? 13 + i : 23] !== t0 || a[16 + i] !== h0) this._data.buffer.needsUpdate = true;
  }

  /**
   * Set lamps; fields that are left out keep their state. Values 0..1 or booleans.
   * @param {{ head?, brake?, reverse?, indL?, indR?, fog?, siren?, beacon? }} lights `head` lights the tail lamps too;
   *   `fog` the fog lamps, front and rear; indicators are as given (the caller blinks them), a siren at more than 0 flashes by itself; `beacon`: the same blue
   *   lamps burn steadily, for a patrol that shows itself
   */
  setLights(lights) {
    const l = this._lights;
    let changed = false;
    for (const key in l) {
      if (lights[key] === undefined) continue;
      const v = level01(lights[key]);
      if (v !== l[key]) { l[key] = v; changed = true; }
    }
    if (!changed) return;
    const a = this._a;
    a[4] = packThree(l.head, this._motion.day, l.fog); a[5] = l.head; a[6] = l.brake; a[7] = l.reverse;
    a[8] = packPair(l.indL, l.indR); a[10] = packPair(l.siren, l.beacon);
    this._data.buffer.needsUpdate = true;
  }

  /**
   * Wear of the whole body: scratches and dull paint from the start, cracked glass from about
   * 0.35 lamps that fail one after the other, a hanging bumper from 0.65, which falls off at 0.88. 0 is a full
   * repair: it also takes out the dents and puts the bumper back.
   * @param {number} level 0..1
   */
  setDamage(level) {
    const v = level01(level);
    if (this._a[11] !== v) {
      this._a[11] = v;
      this._dead.forEach((_, i) => { this._dead[i] = v >= lampFails(this._a[21], i % 2 === 1, i > 1); });
      this._data.buffer.needsUpdate = true;
    }
    const hang = v < 0.65 ? 0 : Math.ceil(((v - 0.65) / 0.35) * 3) / 3 || 1 / 3;
    const repaired = v === 0 && this._dents.length > 0;
    if (repaired) this._dents.length = 0;
    if (v < 0.65 && this._lost) this._lost = 0;
    const falls = v >= 0.88 && !this._lost;
    if (!repaired && !falls && hang === this._hang) return;
    if (falls) this._loseBumper();
    this._hang = hang;
    this._shape++;
    if (repaired) this._own.forEach((_, level) => this._sync(level));   // give the copies back at once
    this._show();                                             // the other levels follow when they are shown
  }

  /**
   * Dent the body.
   * @param {{ x: number, y: number, z: number }} point local, on or near the surface
   * @param {{ x: number, y: number, z: number }} dir local direction of the push (into the body)
   * @param {number} amount depth in metres; the sum at one place is limited to 0.32
   */
  deform(point, dir, amount) {
    const l = Math.hypot(dir.x, dir.y, dir.z);
    if (!(amount > 0.002) || !(l > 0) || !Number.isFinite(point.x + point.y + point.z)) return;
    const dent = { x: point.x, y: point.y, z: point.z, dx: dir.x / l, dy: dir.y / l, dz: dir.z / l, amount: Math.min(amount, 0.32) };
    if (this._dents.length >= 24) this._dents.shift();
    dent.id = ++this._dentCount;
    this._dents.push(dent);
    this._show();                                             // the other levels follow when they are shown
  }

  /** The end that was hit more. */
  _loose() {
    let front = 0;
    for (const d of this._dents) front += d.z < 0 ? d.amount : -d.amount;
    return front >= 0 ? TAG.bumperF : TAG.bumperR;
  }

  _loseBumper() {
    this._lost = this._loose();
    const model = this._lib.model(this.model, this._drawn);
    if (this._drawn === 3 || !this.object3D.parent || !this._mesh.visible) return;   // nobody sees it fall
    this._shed?.dispose();
    this._shed = new Shed(this._lib, model, (this._own[this._drawn]?.position.array) ?? model.position, this._lost, this._a, this.object3D, this._speed, this.ctx.time.now, this._below);
  }

  /**
   * Bring the deformed copy of a level up to date with the dents and the bumper, or drop it. Only the
   * level that is shown is kept up to date, so that a crash never pays for more than one.
   */
  _sync(level) {
    if (level === 3) return;                                  // boxes stay boxes
    let own = this._own[level];
    const dented = this._dents.length > 0 || this._hang > 0;
    if (!dented && !own) return;
    const g = this._geometries[level];
    const model = this._lib.model(this.model, level);
    if (!dented) {
      this._own[level] = undefined;
      releaseGeometry(g, model, this._data);                  // frees the deformed copies
      const fresh = this._geometries[level] = wrapGeometry(model, this._data);
      if (this._mesh && (this._mesh.geometry === g || this._doors?.of === g)) { this._mesh.geometry = this._glass.geometry = fresh; this._doors?.refresh(); }
      return;
    }
    if (own && own.shape === this._shape && own.dent === this._dentCount && (own.settled || !(model.settling || own.local !== own.used))) return;
    if (!own) {
      own = this._own[level] = { position: new BufferAttribute(new Float32Array(model.position), 3), normal: new BufferAttribute(new Int16Array(model.normal), 4, true), extra: new BufferAttribute(new Float32Array(model.extra), 3), base: model.position, shape: -1, dent: 0, settled: false, local: null, used: null, covers: 0, asked: false };
      g.setAttribute('position', own.position);
      g.setAttribute('normal', own.normal);
      g.setAttribute('aExtra', own.extra);
    } else if (own.shape !== this._shape) {
      own.position.array.set(model.position);
      own.normal.array.set(model.normal);
      own.extra.array.set(model.extra);
    }
    if (own.shape !== this._shape) {
      own.shape = this._shape;
      own.dent = 0;
      own.base = model.position;
      if (this._hang) {
        hangBumper(own.position.array, model.tags, this._dims, this._lost || this._loose(), this._seed & 1 ? 1 : -1, this._hang);
        own.base = new Float32Array(own.position.array);
      }
    }
    for (const d of this._dents) if (d.id > own.dent) applyDent(own.position.array, own.normal.array, own.base, model.mat, d, own.extra.array);
    own.dent = this._dentCount;
    if (this._dents.length) {                                 // plates, lamps and gaps back on to the bent skin
      const table = model.settling ?? own.local;
      if (table) settle(own.position.array, own.base, table, this._hang ? model.tags : null);
      if (model.settling) { this._lib.settled.used(model); own.local = null; } else this._seat(own, model);
      own.used = own.local;
    }
    own.settled = Boolean(model.settling) || !this._dents.length;
    if (this._lost) dropPart(own.position.array, model.tags, this._lost);
    own.extra.needsUpdate = true;
    own.position.needsUpdate = true;
    own.normal.needsUpdate = true;
  }

  /** Have the tables made that put the parts back on the bent skin: one for these dents at once, that of the whole model after it. */
  _seat(own, model) {
    const { settled } = this._lib;
    if (own.covers !== this._dentCount) settled.patch(own, model, own.zones ??= () => ({ zones: this._dents.map((d) => ({ x: d.x, y: d.y, z: d.z, r: dentRadius(d.amount) + (this._hang ? 0.3 : 0) })), last: this._dentCount }), this.followed);
    settled.ask(model);
  }

  /** @param {number} mask bit i shows the dummy on seat i; bit 16: the one on seat 0 lies over the wheel */
  setOccupants(mask) {
    const v = mask & 0x1ffff;
    if (this._a[9] === v) return;
    this._a[9] = v;
    this._data.buffer.needsUpdate = true;
  }

  /**
   * Choose the level of detail and update the real lamps. At most once per frame.
   * @param {number} distance metres to the camera
   */
  lod(distance) {
    const k = this._knobs = VEHICLE_KNOBS[this.ctx.config.quality] ?? this._knobs;
    this._lib.handover(k);
    this._mesh.visible = distance < k.box;
    this._motion.update(this.ctx.time.now);
    const drawn = k.hero && this._single() && this._lib.claimHero(this, distance, k.hero) ? HERO : chooseLevel(k, distance, this.level, this._lib.low);
    if (drawn === HERO && k.cube && this.object3D.parent) this._lib.street.follow(this, this.object3D);
    const level = this.level = drawn === HERO ? 0 : drawn;
    const changed = drawn !== this._drawn;
    this._drawn = drawn;
    this._ground(distance);
    if (changed) this._show();
    else this._showGlass();
    const own = this._own[drawn];
    if (own?.settled === false) { this._sync(drawn); if (!own.settled && this._dents.length) this._seat(own, this._lib.model(this.model, drawn)); }   // as soon as what it takes is made
    else if (this.followed && level < (this._lib.low ? 2 : 1)) this._lib.settled.ahead(this._lib.model(this.model, drawn));
    this._mesh.castShadow = !this._lib.low && level < 2 && distance < k.shadow;
    this._lamps(distance, k);
    this._shed?.update(this.ctx.time.now, this.ctx.camera.position);
    if (this._shed && !this._shed.alive) this._shed = null;
    this._track();
  }

  /**
   * May it have the finest model and the mirror of its street? On a phone only the one that is driven: on foot every car he walked past was built
   * anew in the finest detail, most of a second of work each.
   */
  _single() { const { config, systems } = this.ctx; return this.followed || !config.phone || !systems?.player; }

  /** How fast it goes, for what falls off. */
  _track() {
    const { now } = this.ctx.time; const p = this.object3D.position;
    const dt = now - this._placeAt;
    if (dt <= 0) return;
    if (dt < 0.2 && this._place.x === this._place.x) this._speed.subVectors(p, this._place).divideScalar(dt).clampLength(0, 60);
    else this._speed.set(0, 0, 0);
    this._place.copy(p); this._placeAt = now;
  }

  /**
   * Put on or take off the clothes of a service, at any time (`LIVERIES`): lettering, light bar, the lamps of the unmarked car.
   * The model is built at once unless `warmVehicleVisuals(ctx, ['van_a:police'])` has made it. The body turns white with `police`
   * unless the vehicle was made with a colour.
   * @param {'police'|'unmarked'|null} livery @throws {RangeError} a livery that the type does not have
   */
  setLivery(livery) {
    const name = modelName(this.type, livery);
    if (name === this.model) return;
    this._doors?._clear();
    this._geometries.forEach((g, level) => { if (g) releaseGeometry(g, this._lib.model(this.model, level), this._data); });
    this._geometries.length = this._own.length = 0;
    this.model = name;
    // The finest model is made in slices when `lod` asks for it; the one below stands in.
    if (this._drawn === HERO && !this._lib.models.has(name + HERO)) this._drawn = this.level;
    const keep = this._a.slice(4, 20);
    const [misc, spin] = [this._a[22], this._a[23]];
    writeLook(this._a, 0, this.type, { ...this._look, livery });
    this._a.set(keep, 4); this._a[22] = misc; this._a[23] = spin;
    this._data.buffer.needsUpdate = true;
    const [lo, hi] = boundsOf(name);
    this.bounds.min.set(...lo); this.bounds.max.set(...hi);
    this.bounds.getBoundingSphere(this._mesh.boundingSphere);
    this._mesh.boundingSphere.radius += 0.3;
    this._show();
  }

  _lamps(distance, k) {
    const l = this._lights;
    const night = gloomOf(this.ctx);
    const left = this._dead[0] ? 0 : 1; const right = this._dead[1] ? 0 : 1;
    this._lib.road.begin();
    const beam = l.head > 0 || l.fog > 0 ? beamOf(this.ctx, k, distance) : 0;
    if (beam > 0 && left + right > 0) this._lib.road.add(this, this._matrix, this._dims, l.head * left * beam, l.head * right * beam, l.fog * (left + right) * 0.5 * beam, this._below);
    const spot = l.head * (left + right) > 0 && night > 0.05 && distance < k.spot;
    const point = l.siren > 0 && distance < k.spot * 1.3;
    if (!spot && this._spot) { this._spot.release(); this._spot = null; }
    if (!point && this._point) { this._point.release(); this._point = null; }
    if (!spot && !point) return;
    const o = this.object3D;
    o.updateWorldMatrix(true, false);
    const d = this._dims;
    if (spot) {
      this._spot ??= this.ctx.gfx.lights.request(SPOT_REQUEST);
      // From a metre inside the nose: the pool of light then starts ahead of the car and is not burnt out. And from
      // well above the lamps: asphalt sends light back to the driver, a matt surface lit that flat stays black.
      scratch.p.set((right - left) * d.width * 0.36, 1.9, -(d.wheelbase / 2 + d.overhangF) + 1).applyMatrix4(o.matrixWorld);
      scratch.d.set(0, -0.095, -1).transformDirection(o.matrixWorld);
      SPOT.intensity = this._lib.glare.ask(120 * (left + right) * l.head * night * (1 - 0.55 * this.ctx.gfx.uniforms.uWetness.value), this.followed, this.ctx.time);
      this._spot.set(SPOT);
    }
    if (point) {
      this._point ??= this.ctx.gfx.lights.request(FLASH_REQUEST);
      const t = (this.ctx.time.now * 1.35 + this._a[21]) % 0.5;
      scratch.p.set(0, d.height + 0.3, 0).applyMatrix4(o.matrixWorld);
      FLASH.intensity = t < 0.36 && (t * 7) % 1 > 0.35 ? 22 : 0;
      this._point.set(FLASH);
    }
  }

  /** Free the vehicle's own buffers and lamps. Remove `object3D` from the scene yourself. */
  dispose() {
    this._doors?.dispose();
    this._lib.releaseHero(this);
    this._shed?.dispose();
    this._spot?.release();
    this._point?.release();
    this._spot = this._point = null;
    this._geometries.forEach((g, level) => { if (g) releaseGeometry(g, this._lib.model(this.model, level)); });
    this._geometries.length = 0;
    this._own.length = 0;
    this._mesh.dispose();
    this._glass.dispose();
    this.object3D.clear();
  }
}

/**
 * Make the model of a catalogue vehicle.
 * @param {object} ctx @param {string} typeId
 * @param {{ color?: number, plate?: string, seed?: number, dirt?: number, distance?: number,
 *   livery?: 'police'|'unmarked', ground?: (x: number, z: number, y: number) => number }} [o] colour
 *   0xRRGGBB and plate default to ones drawn from `seed`; `distance`: metres to the camera, for the level it
 *   starts with (without it: far, until the first `lod`); `ground`: height of what is below a world place at the height `y`, for the light on the
 *   road and a bumper that falls (without it: the terrain, or the deck that physics knows of)
 * @returns {VehicleVisual}
 */
export function createVehicleVisual(ctx, typeId, o = {}) {
  return new VehicleVisual(ctx, typeId, o);
}

/** Many vehicles with one draw call per (type, level). See `batch.js`. */
export function createVehicleBatch(ctx) {
  return new VehicleBatch(ctx, libraryOf, writeLook);
}

/**
 * Build geometry ahead of use, in slices of the scheduler, so that no vehicle has to be built in
 * the middle of a frame.
 * @param {object} ctx @param {string[]} [ids] default: all @param {(number|string)[]} [levels] names of `LEVELS` or their
 *   indices; default: those of the tier, without `hero`, which a followed car asks for itself
 * @returns {Promise<void>} @throws {RangeError} an unknown type, livery or level, before anything is built
 */
export function warmVehicleVisuals(ctx, ids = Object.keys(VEHICLES), levels) {
  const lib = libraryOf(ctx);
  const list = levels ? levels.map(levelIndex) : lib.low ? [3, 2, 1] : [3, 2, 1, 0];
  for (const id of ids) modelName(...id.split(':'));
  lib.compile().catch((error) => ctx.debug.error('vehicles', error, 'compile'));   // while the loading screen shows
  return ctx.scheduler.add(function* () {
    for (const level of list) for (const id of ids) yield* lib.modelSteps(id, level);
  }, { priority: 3, label: 'vehicles.models' });
}

/** Index into `LEVELS` of a level given by name or index. */
export function levelIndex(level) {
  const i = typeof level === 'string' ? LEVELS.indexOf(level) : level;
  if (!Number.isInteger(i) || !(i in LEVELS)) throw new RangeError(`unknown level of detail: ${level}; there are ${LEVELS.join(', ')}, or 0 to ${LEVELS.length - 1}`);
  return i;
}

/** Free material, texture and geometry shared by all visuals. Only after every visual and batch is disposed. */
export function disposeVehicleVisuals(ctx) {
  disposeLibrary(ctx);
}
