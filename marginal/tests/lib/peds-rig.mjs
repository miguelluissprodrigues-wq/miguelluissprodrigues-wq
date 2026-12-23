/** Rig of the peds tests: the real system on the real physics with stand-in figures, a camera and traffic. Holds no tests. */
import { PerspectiveCamera } from 'three';
import create from '../../src/ai/peds/index.js';
import { createRng } from '../../src/core/hash.js';
import { H, rig } from './physics-rig.mjs';

export { H };
/** Figures without a body: they remember what they were told. */
export function figures() {
  return {
    root: { add() {} }, made: 0,
    create({ preset, seed }) {
      this.made++;
      const c = { preset, seed, height: 1.7, person: { female: false }, log: [], speed: 0, alive: true, object3D: { position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, rotation: { y: 0, set() {} } } };
      return Object.assign(c, { play(n, o) { c.log.push(n); c.last = [n, o]; return Promise.resolve(true); }, stop() { c.log.push('stop'); }, setLocomotion(v, t) { c.speed = v; c.turn = t; }, lookAt(p) { c.look = p; }, fadeOut() { return Promise.resolve(); }, fadeIn() { return Promise.resolve(); }, dispose() { c.alive = false; } });
    },
  };
}

/** @param {{ at, hour, weather, root, quality, traffic, seed, vehicles }} o */
export async function pedsRig({ at = [0, 0], hour = 12, weather = { kind: 'clear', rain: 0 }, root, quality = 'high', traffic, seed = 20260, lod0 = 350, fill = true, vehicles = null } = {}) {
  const r = await rig({ at, root, lod0, lod1: 700 }); const { ctx } = r;
  const cam = new PerspectiveCamera(60, 16 / 9); cam.position.set(at[0], r.world.heightAt(...at) + 60, at[1]); cam.updateMatrixWorld(); ctx.camera = cam;
  ctx.config.quality = quality; ctx.rng = createRng(seed); ctx.env = { weather }; Object.assign(ctx.time, { clock: hour, now: 0 });
  ctx.systems.characters = figures(); if (traffic) ctx.systems.traffic = traffic; if (vehicles) ctx.systems.vehicles = vehicles;
  const heard = []; for (const t of ['ped:knockdown', 'ped:flee', 'crime', 'vehicle:impact']) ctx.events.on(t, (e) => heard.push([t, e]));
  const peds = create(ctx); peds.init(); ctx.systems.peds = peds;
  await r.go(...at); await ctx.scheduler.drain?.(new Promise((done) => { setTimeout(done, 30); })); await ctx.stream.settle();
  if (fill) ctx.events.emit('game:ready', {});
  const self = {
    ...r, peds, heard, camera: cam,
    run(seconds, each) { const n = Math.round(seconds / H); for (let i = 0; i < n; i++) { ctx.time.now += H; r.tick(1, () => peds.fixedUpdate(H)); peds.update(H); if (each && each(i) === false) break; } },
    async wait(promise, seconds = 60) { let out; let done = false; promise.then((v) => { out = v; done = true; }); for (let i = 0; i < seconds / H && !done; i++) { self.run(H); await null; await null; } return done ? out : 'timeout'; },
    end() { peds.dispose(); r.tick(1); r.done(); },
  };
  return self;
}

/** A vehicle of the least kind the system reads; `step(h)` moves it straight on. */
export function fakeVehicle(x, z, heading, speed, { y = 0, id = 1 } = {}) {
  const v = {
    id, alive: true, mode: 'dynamic', driver: null, state: { speed }, spec: { dims: { length: 4.2, width: 1.8, wheelbase: 2.6, overhangF: 0.8 } }, seats: [{ x: -0.35, y: 0.5, z: 0, door: 'L' }, { x: 0.35, y: 0.5, z: 0, door: 'R' }],
    x, y, z, heading, speed, occupants: [], object3D: { position: { x, y, z }, add() {} }, get forward() { return { x: Math.sin(this.heading), y: 0, z: -Math.cos(this.heading) }; }, setOccupant(i, who) { this.occupants[i] = who; },
    step(h) { this.x += Math.sin(this.heading) * this.speed * h; this.z -= Math.cos(this.heading) * this.speed * h; Object.assign(this.object3D.position, { x: this.x, z: this.z }); },
  };
  v.body = {
    translation: () => ({ x: v.x, y: v.y, z: v.z }), rotation: () => ({ x: 0, y: Math.sin(-v.heading / 2), z: 0, w: Math.cos(v.heading / 2) }),
    linvel: () => ({ x: Math.sin(v.heading) * v.speed, y: 0, z: -Math.cos(v.heading) * v.speed }), angvel: () => ({ x: 0, y: 0, z: 0 }), isValid: () => true,
  };
  return v;
}
