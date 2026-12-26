/**
 * Rig of the police tests: `heat` and `police` on real physics, vehicles, traffic and player, in Node on the fixture, and scenes on its longest street. No pictures, no people. Holds no tests itself.
 */
import { PerspectiveCamera } from 'three';
import createPlayer from '../../src/player/index.js';
import createHeat from '../../src/gameplay/heat.js';
import createPolice from '../../src/ai/police/index.js';
import { FakeInput } from './player-rig.mjs';
import { H, trafficRig } from './traffic-rig.mjs';

export { H };

/** Everything in the order of the registry. `econ`: a wallet of the test. */
export async function rig({ at = [0, 0], cars = 0, systems = {} } = {}) {
  const r = await trafficRig({ at, systems }); const { ctx } = r;
  const input = new FakeInput(); input.push = () => () => {};
  Object.assign(ctx, {
    input, camera: new PerspectiveCamera(60, 1.78, 0.1, 3000), t: (k) => k,
    game: { phase: 'play', start: { x: at[0], z: at[1], heading: 0 }, setSubject(fn) { this.subject = fn; }, setCameraOwner(id) { this.cameraOwner = id; }, async teleport(x, z, h, y) { await r.go(x, z); ctx.events.emit('game:teleport', { x, y, z, heading: h }); } },
  });
  Object.assign(ctx.time, { realDt: H, scale: 1 });
  const make = async (id, create) => { const s = create(ctx); await s.init(); ctx.systems[id] = s; return s; };
  const player = await make('player', createPlayer); const heat = await make('heat', createHeat); const police = await make('police', createPolice);
  ctx.debug.cmd['traffic.force'](cars);
  const told = []; for (const type of ['heat:change', 'heat:crime', 'heat:report', 'police:order', 'police:arrest', 'police:spawn', 'police:stop', 'police:cut', 'player:hurt', 'crime', 'speech', 'badge:change', 'badge:stop', 'badge:run', 'badge:caught', 'badge:booked', 'badge:help']) ctx.events.on(type, (e) => told.push([type, e]));
  ctx.events.emit('game:ready', {});
  const step = (seconds, each = () => {}) => {
    for (let i = 0; i < Math.round(seconds / H); i++) {
      r.tick(1, () => { r.vehicles.fixedUpdate(H); player.fixedUpdate(H); r.traffic.fixedUpdate(H); heat.fixedUpdate(H); police.fixedUpdate(H); }, () => r.vehicles.postPhysics(H));
      ctx.time.now += H; player.update(H); r.traffic.update(H); police.update(H);
      const p = player.position; const h = player.heading; ctx.camera.position.set(p.x - Math.sin(h) * 8, p.y + 3, p.z + Math.cos(h) * 8); ctx.camera.rotation.set(0, -h, 0); ctx.camera.updateMatrixWorld(true);
      input.edges.clear();
      if (each(i) === false) return true;
    }
    return false;
  };
  const kinds = (type) => told.filter(([t]) => t === type).map(([, e]) => e.kind ?? e.level);
  return { ...r, ctx, player, heat, police, input, told, step, kinds, cmd: ctx.debug.cmd, end() { police.dispose(); heat.dispose(); player.dispose(); r.end(); } };
}


/** Scenes on the longest street with two directions. @param {object} r of `rig` */
export function stage(r) {
  const { roads } = r.world; let best = null;
  for (let e = 0; e < roads.edges.count; e++) { const l = roads.edges.length[e]; if (roads.isPermitted(2 * e + 1) && !(roads.edges.flags[e] & roads.flagMask('circuit', 'bridge', 'private')) && (!best || l > best.l)) best = { e, l }; }
  const pose = (s) => { const p = roads.lanePoint(2 * best.e, 0, s); return { x: p[0], z: p[1], heading: p[2] }; };
  return {
    street: best, pose,
    /** Him in a car or on foot, nobody else but `units`: `[kind, metres behind, turn]`. */
    async scene({ units = [], s = 70, foot = false } = {}) {
      r.heat.clear('arrest'); r.cmd['police.clear'](); if (r.player.vehicle) { r.player.leave(); r.step(1.5); }
      for (const v of [...r.vehicles.list]) v.despawn();
      r.step(0.1); const p = pose(s); await r.go(p.x, p.z); let car = null; if (r.player.armed) r.player.setArmed(null);
      if (foot) r.cmd['player.place'](p.x, p.z, p.heading); else { car = r.vehicles.spawn('hatch_a', p); r.player.enter(car, { now: true }); }
      r.input.axes = {}; r.input.held.clear(); r.step(0.3);
      const list = units.map(([kind, back, turn = 0]) => { const q = pose(s - back); return r.police.spawnUnit(kind, { ...q, heading: q.heading + turn }); });
      r.told.length = 0; return { car, units: list, p };
    },
    /** Until an arrest has put him before the station. */
    async settled() { for (let i = 0; i < 100 && (r.heat.level || r.police.arresting); i++) { await new Promise((q) => setTimeout(q, 20)); r.step(H); } for (let i = 0; i < 5; i++) await new Promise((q) => setTimeout(q, 5)); r.step(0.2); },
  };
}
