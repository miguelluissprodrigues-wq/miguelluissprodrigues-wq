/**
 * Rig for the player tests: the real player system on real physics and vehicles in Node, on the fixture or on a proving
 * ground, with an input whose sticks and buttons the test sets. No pictures, no characters. Holds no tests itself.
 */
import { PerspectiveCamera } from 'three';
import createPlayer from '../../src/player/index.js';
import { createRng } from '../../src/core/hash.js';
import { H, provingGround, vehiclesRig } from './vehicles-rig.mjs';

export { H, provingGround };

export class FakeInput {
  constructor() { this.axes = {}; this.held = new Set(); this.edges = new Set(); this.look = { dx: 0, dy: 0 }; this.device = 'kbm'; this.context = 'foot'; this.base = 'foot'; this.pointerLocked = true; this.prompts = new Map(); }
  axis(n) { return this.axes[n] ?? 0; }
  down(n) { return this.held.has(n); }
  pressed(n) { return this.edges.has(n); }
  setBase(b) { this.base = this.context = b; }
  setPrompt(a, on, look) { if (on) this.prompts.set(a, look); else this.prompts.delete(a); }
  setVehicleSpeed(v) { this.vehicleSpeed = v; }
  glyph(a) { return a; }
}

/** @param {{ at?: [number, number], heading?: number, given?: object, systems?: object, saved?: object }} [o] */
export async function playerRig({ at = [0, 0], heading = 0, given, systems = {}, saved } = {}) {
  const r = await vehiclesRig({ at, given });
  const { ctx } = r;
  const input = new FakeInput();
  Object.assign(ctx, {
    input, rng: createRng(1), camera: new PerspectiveCamera(), t: (k) => k,
    game: { start: { x: at[0], z: at[1], heading }, setSubject(fn) { this.subject = fn; }, setCameraOwner(id) { this.cameraOwner = id; }, async teleport(x, z, h, y) { ctx.events.emit('game:teleport', { x, y, z, heading: h }); } },
  });
  ctx.config.quality = 'high';
  ctx.time.realDt = H;
  Object.assign(ctx.systems, systems);
  const player = createPlayer(ctx);
  await player.init();
  ctx.systems.player = player;
  if (saved) player.deserialize(saved);
  const told = [];
  for (const type of ['player:spawn', 'player:enterVehicle', 'player:exitVehicle', 'player:hurt', 'player:down', 'player:knockdown', 'player:state', 'player:zone', 'player:street', 'player:prompt', 'player:respawn', 'player:alarm', 'player:attack', 'crime', 'vehicle:impact']) ctx.events.on(type, (e) => told.push([type, e]));
  ctx.events.emit('game:ready', {});
  const self = {
    ...r, ctx, player, input, told, cmd: ctx.debug.cmd,
    /** Whole frames of one tick; `each(i)` after every one, false ends it. @returns {number} seconds */
    go(seconds, each = () => {}) {
      const n = Math.round(seconds / H);
      for (let i = 0; i < n; i++) {
        r.tick(1, () => { r.system.fixedUpdate(H); player.fixedUpdate(H); }, () => r.system.postPhysics(H));
        player.update(H);
        input.edges.clear();
        if (each(i) === false) return (i + 1) * H;
      }
      return n * H;
    },
    press(name) { input.edges.add(name); },
    /** Push the stick: along world axes, whatever the camera does. */
    walk(dx, dz, push = 1) { const yaw = self.cmd['player.state']().yaw; input.axes.moveY = (dx * Math.sin(yaw) - dz * Math.cos(yaw)) * push; input.axes.moveX = (dx * Math.cos(yaw) + dz * Math.sin(yaw)) * push; },
    heard: (type) => told.filter(([t]) => t === type).map(([, e]) => e),
    end() { player.dispose(); r.end(); },
  };
  return self;
}
