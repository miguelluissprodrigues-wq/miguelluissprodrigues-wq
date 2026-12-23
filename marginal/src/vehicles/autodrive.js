/**
 * Path follower that uses a vehicle like a person on a keyboard: steering left, straight or right,
 * pedals all or nothing. For the debug command `vehicles.follow` and the tests; traffic brings its own.
 */
const P = { x: 0, y: 0, z: 0 };
const Q = { x: 0, y: 0, z: 0, w: 1 };

export class AutoDrive {
  /**
   * @param {object} vehicle
   * @param {number[][]} points `[x, z]` or `[x, z, km/h]` (limit from here on), metres
   * @param {{ speed?: number, analogue?: boolean }} [o] `speed` km/h until a point says otherwise;
   *   `analogue`: proportional steering instead of keys
   */
  constructor(vehicle, points, { speed = 40, analogue = false } = {}) {
    this.vehicle = vehicle;
    this.points = points;
    this.limit = speed / 3.6;
    this.analogue = analogue;
    this.next = 1;
    this.done = points.length < 2;
    /** Largest distance from the path so far, and the present one, m. */
    this.worst = 0;
    this.off = 0;
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
  }

  /** Curvature-limited speed over the next metres, m/s. */
  _wanted(done, speed) {
    const { points } = this;
    let limit = this.limit;
    let along = -done;                 // the present piece counts from where the vehicle is
    let [ax, az] = points[this.next - 1];
    for (let i = this.next; i < points.length - 1 && along < 12 + (speed * speed) / 8; i++) {
      const [bx, bz] = points[i];
      const [cx, cz] = points[i + 1];
      const l1 = Math.hypot(bx - ax, bz - az);
      const l2 = Math.hypot(cx - bx, cz - bz);
      along += l1;
      let turn = Math.atan2(cx - bx, -(cz - bz)) - Math.atan2(bx - ax, -(bz - az));
      turn = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
      const radius = Math.max(Math.min(l1, l2, 25) / Math.max(2 * Math.sin(turn / 2), 1e-3), 4);
      const corner = l1 > 0.5 ? Math.sqrt(3 * radius) : 99;
      const stop = i === points.length - 2 ? Math.max(Math.sqrt(2 * 4 * Math.max(along + l2, 0)), 2) : 99;
      limit = Math.min(limit, Math.sqrt(corner * corner + 2 * 4 * Math.max(along - 4, 0)), stop);
      [ax, az] = [bx, bz];
    }
    return limit;
  }

  /** Once per tick, before `vehicle.tick`. */
  tick() {
    const { vehicle, points, input } = this;
    if (this.done || !vehicle.alive) return;
    const { x, z } = vehicle.body.translation(P);
    const speed = vehicle.state.speed;
    // Pass points that lie behind the projection on to their segment.
    let t; let l;
    for (;;) {
      const [ax, az] = points[this.next - 1];
      const [bx, bz] = points[this.next];
      l = Math.hypot(bx - ax, bz - az) || 1e-6;
      t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l;
      this.off = Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / l;
      if (l > 0.1 && (t < l || Math.hypot(bx - x, bz - z) > 12)) break;      // never past a point of a hairpin that is still far
      if (points[this.next][2]) this.limit = points[this.next][2] / 3.6;
      if (this.next === points.length - 1) {
        this.done = true;
        vehicle.setInput({ throttle: 0, brake: 1, steer: 0, handbrake: 0 });
        return;
      }
      this.next++;
    }
    this.worst = Math.max(this.worst, this.off);

    const done = t;

    // Aim at a point some way down the path.
    let ahead = 2.4 + 0.5 * Math.max(speed, 0) + Math.max(t, 0);
    let i = this.next;
    while (ahead > l && i < points.length - 1) {
      ahead -= l;
      i++;
      l = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]) || 1e-6;
    }
    const f = Math.min(ahead / l, 1);
    const tx = points[i - 1][0] + (points[i][0] - points[i - 1][0]) * f - x;
    const tz = points[i - 1][1] + (points[i][1] - points[i - 1][1]) * f - z;
    const q = vehicle.body.rotation(Q);
    const hx = -2 * (q.x * q.z + q.w * q.y);
    const hz = -(1 - 2 * (q.x * q.x + q.y * q.y));
    const side = tx * -hz + tz * hx;                      // + = target on the right
    const front = tx * hx + tz * hz;
    const d2 = tx * tx + tz * tz;
    const { wheelbase } = vehicle.spec.dims;
    const angle = front > 0 ? Math.atan((2 * wheelbase * side) / d2) : Math.sign(side) * 0.6;
    if (this.analogue) {
      input.steer = Math.max(-1, Math.min(1, angle / (vehicle.tuning.lock)));
    } else {
      // Press a key while the wheels are more than a little off the wanted angle.
      const have = vehicle.state.steerAngle;
      const slack = 0.012 + 0.03 / (1 + Math.max(speed, 0) * 0.2);
      input.steer = angle > have + slack ? 1 : angle < have - slack ? -1 : Math.abs(angle) < slack ? 0 : input.steer * (Math.abs(have) < Math.abs(angle) ? 1 : 0);
    }
    const want = this._wanted(done, speed);
    input.throttle = speed < want - 0.5 ? 1 : 0;
    input.brake = speed > want + 1 ? 1 : 0;
    vehicle.setInput(input);
  }
}

/**
 * Points for `AutoDrive` along the right-hand lanes of the shortest permitted way, corners rounded.
 * @param {object} world ctx.world @param {object} from @param {object} to as for `world.roads.route`
 * @returns {number[][]|null} `[x, z]` every few metres, null without a way
 */
export function laneRoute(world, from, to) {
  const { roads } = world;
  const plan = roads.route(from, to);
  if (!plan || !plan.edges.length) return null;
  const ring = roads.flagMask('roundabout');
  const points = [];
  const last = plan.edges.length - 1;
  let before = null;                   // [x, z, heading] at the end of the piece before
  plan.edges.forEach((de, i) => {
    const e = de >> 1;
    const back = (de & 1) === 1;
    const { length, flags } = roads.edges;
    const start = i === 0 ? plan.s0 : back ? length[e] : 0;
    const end = i === last ? plan.s1 : back ? 0 : length[e];
    const l = Math.abs(end - start);
    const pad = flags[e] & ring ? Math.min(3, l / 3) : Math.min(8, l / 3);     // left out at a corner
    const a = i === 0 ? 0 : pad;
    const b = i === last ? l : l - pad;
    const n = Math.max(1, Math.round((b - a) / 5));
    for (let k = 0; k <= n; k++) {
      const s = start + Math.sign(end - start) * (a + ((b - a) * k) / n);
      const p = roads.lanePoint(de, 0, s);
      if (k === 0 && before) round(points, before, p);
      const was = points[points.length - 1];
      if (!was || Math.hypot(p[0] - was[0], p[1] - was[1]) > 0.3) points.push([p[0], p[1]]);
      if (k === n) before = [...p];
    }
  });
  return points;
}

/** A smooth corner between two lane ends, given as [x, z, heading]. */
function round(points, p, q) {
  const d = Math.hypot(q[0] - p[0], q[1] - p[1]) * 0.36;
  const n = Math.max(2, Math.round(d / 0.7));
  const c1 = [p[0] + Math.sin(p[2]) * d, p[1] - Math.cos(p[2]) * d];
  const c2 = [q[0] - Math.sin(q[2]) * d, q[1] + Math.cos(q[2]) * d];
  for (let k = 1; k < n; k++) {
    const t = k / n;
    const u = 1 - t;
    const at = (i) => u * u * u * p[i] + 3 * u * u * t * c1[i] + 3 * u * t * t * c2[i] + t * t * t * q[i];
    points.push([at(0), at(1)]);
  }
}
