/** The arithmetic of combat: three-free, no state of the game, tested in Node. Metres, seconds, radians unless a name says degrees. */
import { AIM, CAR, ENEMY, WEAPONS, WOUND, ZONES } from '../../content/weapons.js';

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const RAD = Math.PI / 180;
/** Compass bearing of a way. */
export const bearing = (dx, dz) => Math.atan2(dx, -dz);

/** Health that one round, or one pellet, takes at a distance and in a zone. */
export function damageAt(def, distance, zone = 'torso') {
  if (distance > def.reach) return 0;
  const k = clamp((distance - def.near) / (def.far - def.near), 0, 1);
  return def.damage * (1 - k * (1 - def.least)) * (ZONES[zone] ?? 1);
}

/** Half angle of the cone in degrees. `speed` m/s of the shooter, `settled` 0…1: how long it has been up. */
export function spreadOf(def, { bloom = 0, speed = 0, settled = 1 } = {}) {
  return def.spread * (1 + (AIM.walk * Math.min(speed, 6)) / 3) * (1 + (AIM.loose - 1) * (1 - clamp(settled, 0, 1))) + bloom;
}

/** Degrees that somebody who is not the player misses by at most. */
export function missOf(def, { skill = ENEMY.skill, targetSpeed = 0, speed = 0 } = {}) {
  const m = ENEMY.miss;
  return def.spread + (1 - clamp(skill, 0, 1)) * m.skill + Math.min(targetSpeed, 12) * m.target + Math.min(speed, 6) * m.self;
}

/** A direction somewhere in the cone round `d` (unit); evenly over its area. `u`, `v` in [0, 1). */
export function scatter(d, degrees, u, v, out = {}) {
  const a = Math.tan(degrees * RAD) * Math.sqrt(u); const t = v * 2 * Math.PI;
  let rx = -d.z; let rz = d.x; const l = Math.hypot(rx, rz);
  if (l < 1e-4) { rx = 1; rz = 0; } else { rx /= l; rz /= l; }
  // up = right × ahead
  const ux = -rz * d.y; const uy = rz * d.x - rx * d.z; const uz = rx * d.y;
  const s = Math.cos(t) * a; const k = Math.sin(t) * a;
  const x = d.x + rx * s + ux * k; const y = d.y + uy * k; const z = d.z + rz * s + uz * k;
  const n = 1 / Math.hypot(x, y, z);
  out.x = x * n; out.y = y * n; out.z = z * n;
  return out;
}

/** One weapon in somebody's hand: `id clip reserve` are what `ui` draws. */
export class Arm {
  constructor(id, clip = 0, reserve = 0) {
    const def = WEAPONS[id];
    if (!def) throw new RangeError('no such weapon: ' + id);
    this.id = id;
    if (def.kind === 'gun') { this.clip = clip; this.reserve = reserve; }
    for (const [k, v] of Object.entries({ def, cool: 0, loading: 0, bloom: 0 })) Object.defineProperty(this, k, { value: v, writable: true });
  }

  /** Rounds put in, first into the clip. @returns {number} that found room */
  add(rounds) {
    const { def } = this;
    if (def.kind !== 'gun' || !(rounds > 0)) return 0;
    const first = Math.min(rounds, def.clip - this.clip); const rest = Math.min(rounds - first, def.reserve - this.reserve);
    this.clip += first; this.reserve += Math.max(0, rest);
    return first + Math.max(0, rest);
  }

  get dry() { return this.def.kind === 'gun' && this.clip === 0; }

  get empty() { return this.dry && this.reserve === 0; }

  get ready() { return this.cool <= 0 && !this.dry && (this.loading <= 0 || Boolean(this.def.single)); }

  /** @returns {boolean} whether a shot went off */
  fire() {
    if (!this.ready) return false;
    this.clip--; this.loading = 0; this.cool = this.def.every;
    this.bloom = Math.min(this.def.bloomMost, this.bloom + this.def.bloom);
    return true;
  }

  /** @returns {boolean} whether it has begun */
  reload() {
    if (this.def.kind !== 'gun' || this.loading > 0 || this.reserve <= 0 || this.clip >= this.def.clip) return false;
    this.loading = this.def.reload;
    return true;
  }

  /** @returns {'round'|'done'|null} what the hands have finished in this time */
  tick(dt) {
    this.cool = Math.max(0, this.cool - dt);
    this.bloom = Math.max(0, this.bloom - this.def.calm * dt);
    if (!(this.loading > 0)) return null;
    this.loading -= dt;
    if (this.loading > 1e-9) return null;
    const n = Math.min(this.def.single ? 1 : this.def.clip - this.clip, this.reserve);
    this.clip += n; this.reserve -= n; this.loading = 0;
    if (this.def.single && this.clip < this.def.clip && this.reserve > 0) { this.loading = this.def.reload; return 'round'; }
    return 'done';
  }
}

const BODY = [['leg', 0.17, 0, 0.47], ['torso', 0.205, 0.47, 0.86], ['head', 0.12, 0.86, 1.01], ['arm', 0.285, 0.46, 0.82]];

/**
 * Does a line meet somebody who stands? `o` origin, `d` unit vector, `p` `{ x, y, z, height }` with `y` at the feet, `max` m.
 * @param {object} [out] to reuse @returns {{ distance: number, zone: string } | null}
 */
export function meet(o, d, p, max = Infinity, out = null) {
  const h = p.height || 1.75; const flat = d.x * d.x + d.z * d.z;
  if (flat < 1e-6) return null;
  const t = ((p.x - o.x) * d.x + (p.z - o.z) * d.z) / flat;
  if (t < 0) return null;
  const off = Math.hypot(o.x + d.x * t - p.x, o.z + d.z * t - p.z);
  const y = (o.y + d.y * t - p.y) / h;
  for (const [zone, r, lo, hi] of BODY) {
    if (off > r || y < lo || y > hi) continue;
    const distance = Math.max(0, t - Math.sqrt((r * r - off * off) / flat));
    if (distance > max) return null;
    if (!out) return { distance, zone };
    out.distance = distance; out.zone = zone; return out;
  }
  return null;
}

/**
 * Whom assisted aim takes: of the threats in the cone the nearest, one at the edge of the cone counting as half as far again.
 * @param {{ x, z, heavy? }[]} list `heavy`: a vehicle, taken only when nobody on foot is about as near
 * @param {{ x, z, yaw, cone?, range? }} eye @param {(mark) => boolean} [clear] free line
 */
export function chooseTarget(list, { x, z, yaw, cone = AIM.cone, range = AIM.range }, clear = () => true) {
  const found = [];
  for (const m of list) {
    const d = Math.hypot(m.x - x, m.z - z);
    const a = Math.abs(wrap(bearing(m.x - x, m.z - z) - yaw));
    if (d > range || (a > cone && d > 1.5)) continue;
    found.push([d * (1 + (0.5 * a) / cone) * (m.heavy ? 1.6 : 1), m]);
  }
  found.sort((p, q) => p[0] - q[0]);
  for (const [, m] of found) if (clear(m)) return m;
  return null;
}

/** The next one to that side (`dir` 1 right, −1 left), by angle; the present one when there is none. */
export function nextTarget(list, now, { x, z, yaw, cone = AIM.cone * 2, range = AIM.range }, dir, clear = () => true) {
  const from = now ? bearing(now.x - x, now.z - z) : yaw;
  const found = [];
  for (const m of list) {
    if (m.entity === now?.entity || Math.hypot(m.x - x, m.z - z) > range) continue;
    const b = bearing(m.x - x, m.z - z); const a = wrap(b - from) * dir;
    if (a > 0.01 && Math.abs(wrap(b - yaw)) < cone) found.push([a, m]);
  }
  found.sort((p, q) => p[0] - q[0]);
  for (const [, m] of found) if (clear(m)) return m;
  return now;
}

/** May somebody in a vehicle fire that way? `heading` of the vehicle, `yaw` of the shot. */
export const inArc = (heading, yaw) => Math.abs(wrap(yaw - heading)) <= AIM.driveArc;

/**
 * Which part of a vehicle a point on its hull is. `p` in its own frame (nose −z, right +x, ground 0).
 * @returns {'glass'|'engine'|'body'}
 */
export function partOf(dims, p, wheels = 4) {
  if (wheels > 2 && p.y > dims.height * CAR.glassFrom && p.y < dims.height * 0.97) return 'glass';
  const nose = -(dims.wheelbase / 2 + dims.overhangF);
  return p.z < nose + dims.length * CAR.engine ? 'engine' : 'body';
}

/**
 * The first tyre on a line, all in the frame of the vehicle. @param {{ x, z }[]} wheels
 * @returns {{ wheel: number, distance: number } | null}
 */
export function tyreOn(dims, wheels, o, d) {
  let best = null; const r = dims.wheelRadius * 1.04;
  for (let i = 0; i < wheels.length; i++) {
    const w = wheels[i]; const cx = w.x + Math.sign(w.x) * 0.02; const half = (dims.wheelWidth ?? 0.2) / 2 + 0.03;
    // A disc across the axle first, then the tread as a ball.
    let t = null;
    if (Math.abs(d.x) > 0.05) {
      const s = (cx - Math.sign(d.x) * half - o.x) / d.x; const y = o.y + d.y * s - dims.wheelRadius; const z = o.z + d.z * s - w.z;
      if (s > 0 && y * y + z * z < r * r) t = s;
    }
    if (t === null) {
      const lx = cx - o.x; const ly = dims.wheelRadius - o.y; const lz = w.z - o.z; const s = lx * d.x + ly * d.y + lz * d.z;
      const px = o.x + d.x * s - cx; const py = o.y + d.y * s - dims.wheelRadius; const pz = o.z + d.z * s - w.z;
      if (s > 0 && Math.abs(px) < half && py * py + pz * pz < r * r * 0.96) t = Math.max(0, s - r * 0.9);
    }
    if (t !== null && (!best || t < best.distance)) best = { wheel: i, distance: t };
  }
  return best;
}

/**
 * The crime of a deed against somebody: null when the law has nothing to say to the player about it.
 * @param {{ gun?: boolean, down?: boolean, stay?: boolean, officer?: boolean, felled?: boolean, foe?: boolean, def?: object }} o `gun`: by a round, a blast or fire, not by hand;
 *   `stay`: he will not get up; `felled`: an officer who fell by our doing, not by that of `police`; `foe`: he had attacked first
 */
export function crimeOf({ gun, down, stay, officer, felled, foe, def }) {
  if (officer) return felled ? 'officerDown' : down || gun ? null : 'punch';       // `police` reports those that it lets fall; the shot itself is `gunfire`
  if (foe) return null;
  if (stay) return 'killing';                                                    // whatever the weapon was
  return gun || down ? 'assault' : def?.crime ?? 'punch';
}

// ---- being hit -------------------------------------------------------------------------------

/** 'full' | 'reduced' | 'off': what the player has chosen, and nothing else: a phone that is short of time draws less of each kind (`BLOOD.thin`), never a kind less. */
export function goreLevel(setting) { return setting === 'off' || setting === 'reduced' ? setting : 'full'; }

/** 0…1: how hard a hit of so many points is. */
export const energyOf = (amount) => clamp(amount / 70, 0.08, 1);

/** What a hit in a zone does to somebody who is not the player. @returns {'dead'|'leg'|'arm'|null} */
export function reactionTo(zone, amount, gun) {
  if (!gun) return null;
  if (zone === 'head') return amount >= WOUND.head.from ? 'dead' : null;
  if (zone === 'leg') return amount >= WOUND.leg.from ? 'leg' : null;
  if (zone === 'arm') return amount >= WOUND.arm.from ? 'arm' : null;
  return null;
}

/** Does it take a limb? `u` in [0, 1). @returns {boolean} */
export function severs({ zone, amount, distance = 0, pellets = 1, kind = 'shot', kills = false }, u) {
  const l = WOUND.limb;
  if (kind === l.kind) return amount >= l.blast && u < 0.7;
  if (kind !== 'shot' || pellets < 2 || distance > l.near) return false;
  if (zone === 'arm' || zone === 'leg') return amount >= l.least;
  return zone === 'torso' && kills && u < l.chance;
}
