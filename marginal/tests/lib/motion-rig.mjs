/**
 * Rig for how the player's figure moves in the picture: the real frame loop, physics, vehicles, characters and player with its cameras in Node,
 * driven with drawn frames of any length. `film` records every drawn frame; `steady`, `slips`, `pops` measure what an eye would see. Holds no tests itself.
 */
import { Group, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import createCharacters from '../../src/characters/index.js';
import { B, BALL, HEEL, rotate } from '../../src/characters/skeleton.js';
import { FrameLoop } from '../../src/core/loop.js';
import { createTime } from '../../src/core/time.js';
import { createRng } from '../../src/core/hash.js';
import { extendMaterial, litMaterial } from '../../src/core/gfx/materials.js';
import createPlayer from '../../src/player/index.js';
import { angleTo, headingOfQuat } from '../../src/player/util.js';
import { FakeInput } from './player-rig.mjs';
import { H, provingGround, vehiclesRig } from './vehicles-rig.mjs';

export { H, provingGround };
const v = new Vector3(); const q = new Quaternion();
/** Bones whose places are compared from frame to frame. */
const SHOWN = ['hips', 'chest', 'head', 'handL', 'handR', 'footL', 'footR', 'shinL', 'shinR'];

/** @param {{ at?: [number, number], heading?: number, given?: object, hz?: number, device?: string }} [o] */
export async function motionRig({ at = [0, 0], heading = 0, given, hz = 60, device = 'kbm' } = {}) {
  const r = await vehiclesRig({ at, given });
  const { ctx } = r; const input = new FakeInput(); input.device = device; input.pointerLocked = device === 'kbm';
  Object.assign(input, { poll() {}, beginFixed() {}, endFixed() {} });
  const time = createTime();
  Object.assign(ctx, {
    input, time, scene: new Scene(), rng: createRng(1), camera: new PerspectiveCamera(58, 16 / 9, 0.1, 1000), t: (k) => k, i18n: { register() {} },
    gfx: { width: 960, height: 540, fovFor: (d) => d, litMaterial: (p) => litMaterial(false, p), extendMaterial, registerMaterial: (m) => m, uniforms: { uNight: { value: 0 } } },
    game: { start: { x: at[0], z: at[1], heading }, setSubject() {}, setCameraOwner(id) { this.cameraOwner = id; }, async teleport(x, z, h, y) { ctx.events.emit('game:teleport', { x, y, z, heading: h }); } },
  });
  ctx.config.quality = 'low'; ctx.scheduler.manual = true;
  const characters = createCharacters(ctx); await characters.init(); ctx.systems.characters = characters;
  const player = createPlayer(ctx); await player.init(); ctx.systems.player = player;
  const order = [r.physics, r.system, characters, player]; const more = [];
  const call = (hook, arg) => { for (const s of [...order, ...more]) s[hook]?.(arg); };
  const loop = new FrameLoop({ time, input, stream: { update() {} }, systems: { call, step: () => r.physics.step() }, gfx: { beginFrame() {}, syncCamera() {}, refresh() {}, render() {} }, scheduler: { run() {} }, budget: () => 0 });
  ctx.events.emit('game:ready', {});
  ctx.config.quality = 'high'; const errors = []; ctx.debug.error = (id, e) => errors.push(`${id}: ${e.stack}`);

  /** What a drawn frame shows, copied. */
  function look() {
    const { object3D: o, anim } = player.character; o.updateWorldMatrix(true, false); const m = o.matrixWorld;
    const world = (x, y, z) => v.set(x, y, z).applyMatrix4(m).toArray();
    const bone = (n) => { const i = B[n] * 3; return [anim.P[i], anim.P[i + 1], anim.P[i + 2]]; };
    const k = anim.skel.legScale; const sole = (n) => { const i = B[n]; return [BALL, HEEL].map((p) => { const out = [0, 0, 0]; rotate(anim.Q, i * 4, p[0] * k, p[1] * k, p[2] * k, out); return world(anim.P[i * 3] + out[0], anim.P[i * 3 + 1] + out[1], anim.P[i * 3 + 2] + out[2]); }); };
    const c = ctx.camera; const e = new Vector3(0, 0, -1).applyQuaternion(c.quaternion);
    return {
      t: time.now, dt: time.dt, at: world(0, 0, 0), heading: headingOfQuat(o.getWorldQuaternion(q)), camera: c.position.toArray(), yaw: Math.atan2(e.x, -e.z), pitch: Math.asin(e.y),
      soles: [sole('footL'), sole('footR')], local: SHOWN.map(bone), world: SHOWN.map((n) => world(...bone(n))), speed: player.speed, state: player.state, phase: player.phase, visible: o.visible, clip: anim.clip?.name ?? null,
    };
  }
  const self = {
    ...r, ctx, player, characters, input, loop, errors, hz, order: more, cmd: ctx.debug.cmd, look,
    /** Drawn frames for so many seconds; `each(frame, i)` before every one, false ends it. `jitter`: share by which a frame may be longer or shorter. @returns {object[]} */
    film(seconds, each = () => {}, { jitter = 0 } = {}) {
      const out = []; const n = Math.round(seconds * self.hz); let s = 7;
      for (let i = 0; i < n; i++) {
        if (each(i / self.hz, i, out) === false) break;
        s = (s * 16807) % 2147483647; const dt = (1 + jitter * ((s / 2147483647) * 2 - 1)) / self.hz;
        loop.frame(dt); input.edges.clear(); out.push(look());
      }
      return out;
    },
    /** A vehicle with an empty object in the place of its model, that nobody locks. */
    car(id, o) {
      const { gfx } = ctx; ctx.gfx = null; const car = r.system.spawn(id, o); ctx.gfx = gfx; car.free = true;
      car.object3D = new Group(); ctx.scene.add(car.object3D); r.physics.addInterpolated(car.body, car.object3D); return car;
    },
    press(name) { input.edges.add(name); },
    /** Push the stick: along world axes, whatever the camera does. */
    walk(dx, dz, push = 1) { const { yaw } = self.cmd['player.state'](); input.axes.moveY = (dx * Math.sin(yaw) - dz * Math.cos(yaw)) * push; input.axes.moveX = (dx * Math.cos(yaw) + dz * Math.sin(yaw)) * push; },
    end() { player.dispose(); characters.dispose(); r.end(); if (errors.length) throw new Error(errors.join('\n')); },
  };
  return self;
}

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** How evenly he goes: `uneven` the largest deviation of the speed over the ground from its mean, as a share; `against` m by which the camera moves against him from one frame to the next, at most. */
export function steady(frames) {
  const v = []; let against = 0; let twist = 0;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]; const b = frames[i]; v.push(flat(a.at, b.at) / b.dt);
    against = Math.max(against, Math.hypot(b.camera[0] - b.at[0] - a.camera[0] + a.at[0], b.camera[2] - b.at[2] - a.camera[2] + a.at[2]));
    twist = Math.max(twist, Math.abs(angleTo(a.heading, b.heading)));
  }
  const mean = v.reduce((x, y) => x + y, 0) / v.length;
  return { speed: mean, uneven: Math.max(...v.map((x) => Math.abs(x - mean))) / mean, against, twist };
}

/**
 * How far a foot that carries him slips: for every stance, the way over the ground of the part of the sole that is down, m.
 * Down: within 6 mm of the lowest it gets, of the ground given by `floor(x, z)`.
 */
export function slips(frames, floor = () => 0, near = 0.006) {
  const list = [];
  for (let side = 0; side < 2; side++) for (let part = 0; part < 2; part++) {
    let from = null; let way = 0; let n = 0;
    const close = () => { if (from && n > 1) list.push(way); from = null; };
    for (const f of frames) {
      const p = f.soles[side][part];
      if (p[1] - floor(p[0], p[2]) < near) { if (!from) { from = p; way = 0; n = 0; } way = Math.max(way, flat(p, from)); n++; } else close();
    }
    close();
  }
  list.sort((a, b) => a - b);
  return { stances: list.length, median: list[list.length >> 1] ?? 0, most: list[list.length - 1] ?? 0 };
}

/**
 * Jumps of the pose: the largest change, from one drawn frame to the next, of the velocity of a bone in his own frame (`local`) or in the world, m/s.
 * @returns {{ most: number, bone: string, t: number }}
 */
export function pops(frames, key = 'local') {
  let out = { most: 0, bone: '', t: 0 };
  for (let i = 2; i < frames.length; i++) if (frames[i].visible && frames[i - 1].visible && frames[i - 2].visible) for (let b = 0; b < SHOWN.length; b++) {
    const [p, q2, r] = [frames[i - 2][key][b], frames[i - 1][key][b], frames[i][key][b]]; let d = 0;
    for (let j = 0; j < 3; j++) d += ((r[j] - q2[j]) / frames[i].dt - (q2[j] - p[j]) / frames[i - 1].dt) ** 2;
    d = Math.sqrt(d); if (d > out.most) out = { most: d, bone: SHOWN[b], t: frames[i].t };
  }
  return out;
}
/** Largest step of anything in one frame, m: `pick(frame)` gives the place. */
export function leap(frames, pick) { let most = 0; let t = 0; for (let i = 1; i < frames.length; i++) { const d = gap(pick(frames[i - 1]), pick(frames[i])); if (d > most) { most = d; t = frames[i].t; } } return { most, t }; }
export { angleTo, flat, gap };
