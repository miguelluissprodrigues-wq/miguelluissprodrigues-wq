/** `window.__game` (DESIGN 9): the handle tests and developers drive the game with. */
import { FIXED_STEP } from '../core/time.js';

export function createGameApi(ctx, loop, systems) {
  let resolveReady;
  let previousOwner = null;
  const api = {
    /** Resolves after `game:ready`; rejects never: check `errors`. */
    ready: new Promise((resolve) => { resolveReady = resolve; }),
    ctx,
    errors: ctx.debug.errors,
    host: ctx.debug.host,
    cmd: ctx.debug.cmd,

    /** Run n frames of the frame order without rendering. */
    step(n = 1, dt = FIXED_STEP) {
      if (!Number.isFinite(n) || !Number.isFinite(dt)) throw new TypeError('step(n, dt) needs numbers');
      for (let i = 0; i < n; i++) loop.advance(dt);
    },

    /** Draw one frame now: `preRender(0)`, then the render path. */
    render() {
      ctx.gfx.beginFrame();
      ctx.gfx.syncCamera();
      systems.call('preRender', 0);
      ctx.gfx.refresh();
      loop.draw();
    },

    settle: () => ctx.stream.settle(),
    teleport: (x, z, heading, y) => ctx.game.teleport(x, z, heading, y),

    /**
     * Put the debug camera somewhere and make it the owner. `y` in metres above sea level
     * (default 2 m above ground), `yaw` compass heading, `pitch` positive up, radians.
     * `view(null)` gives the camera back to its previous owner.
     */
    view(pose) {
      if (pose === null) {
        if (previousOwner) ctx.game.setCameraOwner(previousOwner);
        previousOwner = null;
        return;
      }
      if (ctx.game.cameraOwner !== 'debugcam') {
        previousOwner = ctx.game.cameraOwner;
        ctx.game.setCameraOwner('debugcam');
      }
      const { cam } = ctx.debug;
      cam.follow(null);
      const { x = cam.pose.x, z = cam.pose.z, yaw = 0, pitch = 0 } = pose;
      const y = pose.y === undefined ? Math.max(ctx.world.heightAt(x, z), 0) + 2 : pose.y;
      ctx.stream.setFocus(null);
      cam.set({ x, y, z, yaw, pitch });
    },

    /** Set the clock in hours. */
    setTime(h) {
      ctx.time.clock = h;
      ctx.env.clock = h;
      ctx.systems.environment?.setTime?.(h);
    },

    /** 'clear' | 'cloudy' | 'overcast' | 'fog' | 'rain' */
    setWeather(kind) {
      ctx.env.weather.kind = kind;
      ctx.systems.environment?.setWeather?.(kind);
    },

    /** @returns {Promise<void>} resolved when the tier is in effect */
    setQuality: (tier) => ctx.game.setQuality(tier),

    /** Numbers of the last drawn frame. */
    stats() {
      const world = ctx.systems.physics && ctx.systems.physics.world;
      return {
        ...ctx.gfx.stats(),
        bodies: world && world.bodies ? world.bodies.len() : 0,
        ms: systems.timings(),
      };
    },
  };
  return { api, resolveReady };
}
