/**
 * Rig for the traffic tests: the simulation alone (`simRig`), or the whole system with real physics and vehicles
 * (`trafficRig`), in Node on a world from disk. Holds no tests itself.
 */
import createTraffic from '../../src/ai/traffic/index.js';
import createVehicles from '../../src/vehicles/index.js';
import { Network } from '../../src/ai/traffic/network.js';
import { Signals } from '../../src/ai/traffic/signals.js';
import { Sim } from '../../src/ai/traffic/sim.js';
import { specOf } from '../../src/ai/traffic/fleet.js';
import { createRng } from '../../src/core/hash.js';
import { loadFromDisk } from './node-world.mjs';
import { H, numbers, rig } from './physics-rig.mjs';

export { H, specOf };

/** @param {{ root?: string, at?: [number, number], reach?: number, seed?: number, crossing?: (i: number) => number }} [o] */
export async function simRig({ root, at = [0, 0], reach = 700, seed = 3, crossing } = {}) {
  const world = await loadFromDisk(root);
  const a = world.tileAt(at[0] - reach, at[1] - reach); const b = world.tileAt(at[0] + reach, at[1] + reach);
  for (let i = a.ix; i <= b.ix; i++) for (let j = a.iz; j <= b.iz; j++) await world.loadTile(i, j);
  const net = new Network(world);
  for (const _ of net.prepare());                       // eslint-disable-line no-unused-vars
  let sim = null;
  const signals = new Signals(world, () => sim.time);
  sim = new Sim({ net, signals, seed, crossing });
  const random = numbers(seed);
  const lanes = [];
  for (const e of world.roads.edgesNear(at[0], at[1], reach)) for (const dir of [0, 1]) if (net.alive[2 * e + dir]) for (let k = 0; k < world.roads.laneCount(2 * e + dir); k++) lanes.push([2 * e + dir, k]);
  const P = [0, 0, 0, 0];
  return {
    world, net, sim, signals, random,
    /** Put a vehicle on a lane; `s` counts from its start, negative from its end. */
    put(type, de, k, s, v = 0) {
      const lane = net.lane(de, k);
      return sim.add(specOf(type), lane, s < 0 ? lane.len + s : s, v);
    },
    /** Fill up to `n` vehicles of these types at random. */
    fill(n, types) {
      for (let i = 0; i < 40 && sim.agents.length < n; i++) {
        const [de, k] = lanes[Math.floor(random() * lanes.length)];
        const lane = net.lane(de, k);
        if (!lane || random() > net.weight[lane.cls] + 0.1) continue;
        const type = types[Math.floor(random() * types.length)];
        if (type === 'bus_a' && (net.weight[lane.cls] < 0.5 || lane.zones.length)) continue;
        sim.add(specOf(type), lane, random() * lane.len, 3);
      }
    },
    /** Drop who has left the circle. */
    keep(radius) {
      for (const o of [...sim.agents]) { sim.point(o, o.X, P); if (Math.hypot(P[0] - at[0], P[1] - at[1]) > radius) sim.remove(o); }
    },
    where(o) { const p = o.segs[o.front]; return { seg: p.seg, s: o.X - p.x0 }; },
    /** `seconds` of steps; `each(sim, i)` after every one; false ends it. */
    run(seconds, each = () => {}) {
      for (let i = 0; i < Math.round(seconds / H); i++) { sim.step(H); if (each(sim, i) === false) return i * H; }
      return seconds;
    },
  };
}

/** The whole system. @param {{ root?: string, at?: [number, number], quality?: string, phone?: boolean, clock?: number, lod0?: number, systems?: object }} [o] */
export async function trafficRig({ root, at = [0, 0], quality = 'high', phone = false, clock = 18, lod0 = 350, systems = {} } = {}) {
  const r = await rig({ at, root, lod0, lod1: 900 });
  const { ctx } = r;
  Object.assign(ctx.config, { quality, phone });
  Object.assign(ctx.time, { day: 1, clock, now: 0, alpha: 1 });
  ctx.env = { weather: { wetness: 0, kind: 'clear', rain: 0, fog: 0, cloud: 0.1 }, night: 0, dusk: 0 };
  ctx.rng = createRng(1);
  Object.assign(ctx.systems, systems);
  const vehicles = createVehicles(ctx);
  await vehicles.init();
  ctx.systems.vehicles = vehicles;
  const traffic = createTraffic(ctx);
  const init = traffic.init();
  await ctx.scheduler.drain?.(init) ?? init;
  await init;
  ctx.systems.traffic = traffic;
  await r.go(...at);
  const heard = [];
  for (const type of ['vehicle:impact', 'traffic:spawn', 'traffic:despawn', 'traffic:horn', 'traffic:crossing']) ctx.events.on(type, (e) => heard.push([type, e]));
  ctx.events.emit('game:ready', {});
  return {
    ...r, vehicles, traffic, heard, sim: traffic._sim,
    /** Whole frames of one tick each. */
    run(seconds, each = () => {}) {
      for (let i = 0; i < Math.round(seconds / H); i++) {
        r.tick(1, () => { vehicles.fixedUpdate(H); traffic.fixedUpdate(H); }, () => { vehicles.postPhysics(H); });
        ctx.time.now += H;
        traffic.update(H);
        if (each(i) === false) return i * H;
      }
      return seconds;
    },
    end() { traffic.dispose(); vehicles.dispose(); r.tick(1); r.done(); },
  };
}
