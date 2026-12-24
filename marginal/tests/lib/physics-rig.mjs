/**
 * Rig for the physics unit tests: the real system, stream and scheduler on a world loaded
 * from disk, without a browser. Holds no tests itself.
 */
import { Scene } from 'three';
import create from '../../src/physics/index.js';
import { EventBus } from '../../src/core/events.js';
import { JobScheduler } from '../../src/core/scheduler.js';
import { TileStream } from '../../src/world/stream.js';
import { loadFromDisk } from './node-world.mjs';

export const H = 1 / 60;

/** @param {{ at?: [number, number], settings?: object, lod0?: number, lod1?: number, root?: string, given?: object }} [o] `given`: a world instead of the one at `root` */
export async function rig({ at = [0, 0], settings = {}, lod0 = 150, lod1 = 500, root, given } = {}) {
  const errors = [];
  const report = (error, where) => errors.push(`${where}: ${error.message}`);
  const world = given || await loadFromDisk(root);
  const events = new EventBus(report);
  const scheduler = new JobScheduler({ onError: report });
  const camera = { position: { x: at[0], y: 50, z: at[1] } };
  const knobs = { lod0Radius: lod0, lod1Radius: lod1 };
  const systems = {};
  const cmd = {};
  const ctx = {
    world, events, scheduler, systems, camera,
    scene: new Scene(),
    time: { alpha: 0 },
    // Tests set the focus once and drive far from it: colliders reach as far as the quadrants, unless they ask otherwise.
    config: { knobs, get: (key, fallback) => settings[key] ?? (key === 'physics.reach' ? lod0 : fallback) },
    debug: { cmd, register(name, fn) { cmd[name] = fn; }, error: (id, e, where) => report(e, `${id} ${where}`) },
    stream: new TileStream({
      world, events, scheduler, knobs: () => knobs, slack: 40, camera: () => camera.position,
      physics: () => systems.physics, manual: true, onError: report,
    }),
  };
  const physics = create(ctx);
  await physics.init();
  systems.physics = physics;
  ctx.stream.setFrozen(false);

  return {
    ctx, world, physics, errors, R: physics.RAPIER,
    /** Move the focus and build everything around it. */
    async go(x, z) {
      ctx.stream.setFocus(x, z);
      await ctx.stream.settle();
    },
    /** n fixed ticks in the order of the frame loop; `fixed` is a system's fixedUpdate. */
    tick(n = 1, fixed = () => {}, post = () => {}) {
      for (let i = 0; i < n; i++) {
        physics.fixedUpdate(H);
        fixed(i);
        physics.step();
        physics.postPhysics(H);
        post(i);
      }
      physics.update(n * H);
      physics.frame(n * H);
    },
    /** A box body of kind `prop` or `vehicle`; half-extents in metres. */
    box(x, y, z, { hx = 0.5, hy = 0.5, hz = 0.5, mass = 500, friction = 0.5, kind = 'prop', ...rest } = {}) {
      return physics.createBody({
        kind, x, y, z, ...rest,
        colliders: physics.RAPIER.ColliderDesc.cuboid(hx, hy, hz).setMass(mass).setFriction(friction),
      });
    },
    done() {
      ctx.stream.reset();
      physics.dispose();
      if (errors.length) throw new Error('recorded errors: ' + errors.join(' | '));
    },
  };
}

/** Deterministic numbers in [a, b). */
export function numbers(seed) {
  let s = seed >>> 0;
  return (a = 0, b = 1) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return a + ((b - a) * s) / 4294967296;
  };
}
