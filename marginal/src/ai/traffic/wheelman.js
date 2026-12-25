/**
 * Hands and feet of a traffic driver whose vehicle is a real, dynamic one: reads where the body is on its way, and turns the
 * acceleration the driver wants into steering and pedals. The front axle follows the line, as on rails. Three-free.
 */
import { hyp } from './track.js';

const G = 9.81;
const AROUND = 1.2;                    // rad between him and his way
const P = { x: 0, y: 0, z: 0 };
const R = { x: 0, y: 0, z: 0, w: 1 };
const HIT = [0, 0];
const D = [0, 0, 0, 0];
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Read the body: `agent.X`, `agent.v`, `agent.body` and how far off the line it is. */
export function measure(agent, sim, h) {
  const { vehicle } = agent.phys;
  const p = vehicle.body.translation(P);
  const q = vehicle.body.rotation(R);
  const fx = -2 * (q.x * q.z + q.w * q.y); const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  const l = hyp(fx, fz) || 1;
  const heading = Math.atan2(fx, -fz);
  const b = agent.body ?? (agent.body = {});
  b.x = p.x; b.y = p.y; b.z = p.z; b.heading = heading;
  b.climb = -2 * (q.y * q.z - q.w * q.x);
  agent.v = Math.max(0, vehicle.state.speed);
  agent.back = vehicle.state.speed < -0.2;
  if (!agent.segs.length) { agent.off = agent.yaw = agent.away = 0; return; }   // no way yet
  const ax = p.x + (fx / l) * agent.wb * 0.5; const az = p.z + (fz / l) * agent.wb * 0.5;
  const A = agent.X - agent.over;
  let best = Infinity; let at = A; let off = 0;
  for (const { seg, x0 } of agent.segs) {
    if (x0 > A + 5) break;
    if (x0 + seg.len < A - 5) continue;
    seg.track.project(ax, az, A - x0, 4, HIT);
    const over = HIT[0] < 0 ? -HIT[0] : HIT[0] > seg.len ? HIT[0] - seg.len : 0;
    const d = Math.abs(HIT[1]) + over * 1.5;
    if (d < best) { best = d; at = x0 + HIT[0]; off = HIT[1]; }
  }
  if (best < Infinity) agent.X = clamp(at, A - 3, A + 3) + agent.over;
  agent.off = off;
  sim.point(agent, agent.X - agent.over, D);
  const along = Math.atan2(D[2], -D[3]);
  agent.yaw = wrap(along - heading);
  agent.away = Math.abs(off - agent.lat) > 2.6 || Math.abs(agent.yaw) > 1.4 || vehicle.state.upsideDown || vehicle.state.wrecked ? agent.away + h : 0;
}

/**
 * The driver's lamps and whatever somebody else switched on at this vehicle since the last tick (`vehicle.input.lights`): a siren above
 * all. What he gave stays until he gives something else.
 */
function lamps(agent, lights) {
  const { phys } = agent;
  const L = phys.lamps;
  const now = phys.vehicle.input.lights;
  if (now !== phys.sent) {
    const o = now === true ? HEAD : now || NONE;
    if (now !== L) { L.siren = Boolean(o.siren); L.also = { head: Boolean(o.head), left: Boolean(o.left), right: Boolean(o.right), hazard: Boolean(o.hazard) }; }
  }
  const also = L.also ?? NONE;
  L.head = Boolean(lights || also.head); L.left = Boolean(agent.blinkL || also.left); L.right = Boolean(agent.blinkR || also.right); L.hazard = Boolean(agent.hazard > 0 || also.hazard);
  phys.sent = L.head || L.left || L.right || L.hazard || L.siren ? L : undefined;
  return phys.sent;
}
const HEAD = { head: true };
const NONE = {};

/** Set the pedals and the wheel for the next `h` seconds. */
export function drive(agent, sim, lights, h = 1 / 60) {
  const { vehicle } = agent.phys;
  const { v, a } = agent;
  const { spec, tuning } = vehicle;
  const { input } = agent.phys;
  // ---- steering: along the line a little ahead, and back on to it
  sim.point(agent, agent.X - agent.over + 0.5 + v * 0.16, D);
  const along = Math.atan2(D[2], -D[3]);
  const miss = agent.off - agent.lat;                   // + the axle is right of where it should be
  let angle = wrap(along - agent.body.heading + Math.atan(agent.latRate)) - Math.atan2(1.5 * miss, 1.2 + v);
  angle = clamp(angle, -tuning.lock, tuning.lock);
  if (tuning.lean) {
    const f = clamp((v - 2) / 4, 0, 1);
    const most = Math.min(Math.tan(tuning.lean), 0.6, (v * v * Math.tan(tuning.lock)) / (agent.wb * G)) || 1;
    const ask = clamp((v * v * Math.tan(angle)) / (agent.wb * G * most), -1, 1);
    input.steer = ask * f + (angle / tuning.lock) * (1 - f);
  } else {
    const lock = Math.min(tuning.lock, Math.atan((agent.wb * tuning.steerG * G) / Math.max(v * v, 1)) + tuning.steerExtra);
    input.steer = clamp(angle / lock, -1, 1);
  }
  if (Math.abs(input.steer) > 0.998) input.steer *= 0.998;                       // ±1 would count as a key
  if (Math.abs(input.steer) < 0.0011) input.steer = 0.0011;
  // ---- pedals
  const { mass } = vehicle;
  const climb = mass * G * agent.body.climb;
  const need = mass * a + vehicle.drag * v * v + climb + mass * 0.12;
  const phys = agent.phys;
  if (agent.reverse > -Infinity) {                      // back a few metres, wheels straight
    const u = vehicle.state.speed;
    input.steer = 0.0011;
    input.throttle = u > -1.1 ? -0.35 : 0;
    input.brake = u < -1.6 ? 0.3 : 0;
    phys.trim = 0; phys.want = 0;
  } else if (v < 0.25 && a <= 0.02) {
    input.throttle = 0;
    input.brake = 0.45;
    phys.trim = 0;
  } else if (need > 0 && a > -0.5) {
    const first = (spec.torque * spec.gears[0] * spec.finalDrive * 0.8) / spec.dims.wheelRadius;
    const most = Math.min(first, (spec.power * 1000 * 0.62) / Math.max(v, 1.5), mass * G * 0.5);
    const want = phys.want = clamp((phys.want ?? v) + a * h, v - 0.6, v + 0.9);
    phys.trim = clamp((phys.trim ?? 0) + (want - v) * 1.2 * h, -0.15, 0.5);
    input.throttle = clamp(need / most + (want - v) * 0.35 + phys.trim, 0, 1);
    input.brake = 0;
  } else {
    phys.want = v;
    phys.trim = 0;
    input.throttle = 0;
    input.brake = clamp(-(a + climb / mass + 0.35) / (tuning.brakeG * G), 0, 1);
  }
  if (v < 0.8 && a > 0.1 && !(agent.reverse > -Infinity)) {      // downhill too: a standing body does not roll off by itself
    input.throttle = Math.max(input.throttle, 0.16);
    input.brake = 0;
  }
  if (Math.abs(agent.yaw) > AROUND && !(agent.reverse > -Infinity)) {      // spun round: turn at walking pace, not at full throttle against his own lane
    phys.trim = 0; phys.want = v;
    if (v > 1.2) { input.throttle = 0; input.brake = Math.max(input.brake, 0.3); } else input.throttle = Math.min(input.throttle, 0.3);
  }
  input.horn = agent.horn > 0;
  input.lights = lamps(agent, lights);
  vehicle.setInput(input);
}
