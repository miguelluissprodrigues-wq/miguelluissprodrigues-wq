/**
 * Drives a vehicle of the free-drive build with two thumbs on the screen, as a person does: steer buttons and pedals are
 * pressed and let go by real touches (`phone.mjs`), one decision every four frames, from what was seen 0.07 s or more ago.
 *
 *   const thumbs = new Thumbs(session);
 *   const run = await thumbs.follow(await thumbs.route([x0, z0], [x1, z1]), { speed: 50 });   // { worst, mean, metres, … }
 */
export class Thumbs {
  /** @param {object} session of `launchPhone` */
  constructor({ game, touch }) {
    this.game = game;
    this.touch = touch;
    this.fingers = {};                 // control → finger
    this.presses = 0;
  }

  /** Hold exactly these controls: ids of `data-touch`. */
  async hold(ids) {
    for (const id of Object.keys(this.fingers)) {
      if (ids.includes(id)) continue;
      const finger = this.fingers[id];
      delete this.fingers[id];
      await finger.up();
    }
    for (const id of ids) {
      if (this.fingers[id]) continue;
      this.fingers[id] = await this.touch.down(`[data-touch=${id}]`);
      this.presses++;
    }
  }

  /** Position, heading, speed (m/s), `wrecked`, and health of the vehicle. */
  state() {
    return this.game.cmd('freedrive.state');
  }

  /** Points `[x, z]` along the lanes from one place to another. */
  route(from, to) {
    return this.game.eval(async ([[x, z], [x1, z1]]) => {
      const { world } = window.__game.ctx;
      const { laneRoute } = await import(window.__MARGINAL_ROOT__ + 'src/vehicles/autodrive.js');
      return laneRoute(world, { x, z }, { x: x1, z: z1 });
    }, [from, to]);
  }

  /**
   * Drive along points.
   * @param {number[][]} points `[x, z]`, metres @param {{ speed?: number, seconds?: number, metres?: number, each?: Function }} [o] km/h;
   *   at most so many seconds of play or metres; `each(state)` after every decision
   * @returns {Promise<{ worst: number, mean: number, metres: number, seconds: number, presses: number, top: number, done: boolean }>}
   *   distance from the line and driven, m; `top` km/h
   */
  async follow(points, { speed = 40, seconds = 60, metres: enough = Infinity, each } = {}) {
    await this.game.eval((list) => {
      const at = [];
      let along = 0;
      list.forEach((p, i) => {
        if (i) along += Math.hypot(p[0] - list[i - 1][0], p[1] - list[i - 1][1]);
        at.push(along);
      });
      const length = along;
      const point = (s) => {
        let i = 1;
        while (i < list.length - 1 && at[i] < s) i++;
        const f = Math.min(Math.max((s - at[i - 1]) / (at[i] - at[i - 1] || 1), 0), 1);
        return [list[i - 1][0] + (list[i][0] - list[i - 1][0]) * f, list[i - 1][1] + (list[i][1] - list[i - 1][1]) * f];
      };
      window.__thumbs = { length, point, s: 0, last: null };
    }, points);
    const before = this.presses;
    let worst = 0;
    let sum = 0;
    let n = 0;
    let metres = 0;
    let top = 0;
    let done = false;
    let steer = '';
    let frames = 0;
    while (!done && frames < seconds * 60) {
      const s = await this.game.eval(async ({ limit, stream }) => {
        // In a test the ground ahead is made only when asked for.
        if (stream) await window.__game.settle();
        const { step, cmd } = window.__game;
        const T = window.__thumbs;
        const c = cmd['freedrive.state']();
        // Where on the line: the nearest point a little way on.
        let best = Infinity;
        let on = T.s;
        for (let s1 = T.s; s1 < Math.min(T.s + 12, T.length); s1 += 0.5) {
          const [px, pz] = T.point(s1);
          const d = Math.hypot(px - c.x, pz - c.z);
          if (d < best) { best = d; on = s1; }
        }
        T.s = on;
        const v = Math.max(c.speed, 0.5);
        const rate = T.last ? Math.atan2(Math.sin(c.heading - T.last), Math.cos(c.heading - T.last)) / (4 / 60) : 0;
        T.last = c.heading;
        // A bend ahead limits the speed: 2.6 m/s² to the side, braking with 3.5.
        let safe = limit;
        for (let d = 0; d < 12 + (v * v) / 6; d += 3) {
          const [ax, az] = T.point(on + d - 4); const [bx, bz] = T.point(on + d); const [ex, ez] = T.point(on + d + 4);
          const area = Math.abs((bx - ax) * (ez - az) - (bz - az) * (ex - ax));
          const sides = Math.hypot(bx - ax, bz - az) * Math.hypot(ex - bx, ez - bz) * Math.hypot(ex - ax, ez - az);
          if (area < 1e-3 || on + d > T.length - 1) continue;
          const corner = 2.6 * Math.max(sides / (2 * area), 5);
          safe = Math.min(safe, Math.sqrt(corner + 2 * 3.5 * Math.max(d - 3, 0)));
        }
        // Aim: where the car will be in a moment, against where it should be.
        const ahead = Math.max(5.5, v * 0.8);
        const [tx, tz] = T.point(on + ahead);
        const will = c.heading + rate * 0.3;
        const off = Math.atan2(tx - c.x, -(tz - c.z)) - will;
        const error = Math.atan2(Math.sin(off), Math.cos(off));
        step(4);
        return { best, on, left: T.length - on, error, need: (2 * v * Math.sin(error)) / ahead - rate * 0.55, v: c.speed, safe, state: c };
      }, { limit: speed / 3.6, stream: frames % 32 === 0 });
      frames += 4;
      const slack = 0.05 + 0.06 * Math.min(8 / Math.max(s.v, 1), 1);
      steer = s.need > slack ? 'steerR' : s.need < -slack ? 'steerL' : '';
      const pedal = s.v < s.safe - 0.6 ? 'throttle' : s.v > s.safe + 1 ? 'brake' : '';
      await this.hold([steer, pedal].filter(Boolean));
      if (s.on > 6) {
        worst = Math.max(worst, s.best);
        sum += s.best;
        n++;
      }
      metres = s.on;
      top = Math.max(top, s.v * 3.6);
      done = s.left < 3 || s.on >= enough;
      if (each) await each(s);
    }
    await this.hold([]);
    return {
      worst: +worst.toFixed(2), mean: +(sum / Math.max(n, 1)).toFixed(2), metres: Math.round(metres), seconds: +(frames / 60).toFixed(1),
      presses: this.presses - before, top: Math.round(top), done,
    };
  }

  /** Hold the brake until the vehicle stands. @returns {Promise<number>} seconds */
  async stop() {
    let t = 0;
    await this.hold(['brake']);
    while ((await this.state()).speed > 0.4 && t < 600) {
      await this.game.step(3);
      t += 3;
    }
    await this.hold([]);
    await this.game.step(10);
    return t / 60;
  }
}
