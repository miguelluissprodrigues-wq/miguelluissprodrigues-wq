/** The camera of a talk: both of them in the picture and neither before the other nor behind the display, on a wide screen as on an upright phone, from the side that is free, a little nearer to who speaks. It owns the camera only while a talk is open. */
const EYES = 1.52;
const DEG = Math.PI / 180;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * How two people are seen from somewhere: the way between their heads, and the least vertical field of view that holds both, shoulders too. Pure.
 * @param {{ x, y, z }} eye @param {{ x, y, z }} a @param {{ x, y, z }} b feet @param {number} aspect @param {object} [out]
 * @returns {{ yaw: number, pitch: number, half: number, fov: number, near: number, toB: number }} rad, `fov` in degrees; `half`: half the width needed, `near`: m to the nearer, `toB`: 1 when b is on the right
 */
export function framing(eye, a, b, aspect, out = {}) {
  const ax = a.x - eye.x; const az = a.z - eye.z; const bx = b.x - eye.x; const bz = b.z - eye.z; const da = Math.max(Math.hypot(ax, az), 0.05); const db = Math.max(Math.hypot(bx, bz), 0.05);
  const ya = Math.atan2(ax, -az); const apart = wrap(Math.atan2(bx, -bz) - ya); const near = Math.min(da, db);
  const pa = Math.atan2(a.y + EYES - eye.y, da); const pb = Math.atan2(b.y + EYES - eye.y, db);
  const half = Math.abs(apart) / 2 + Math.atan(0.42 / near); const tall = Math.abs(pa - pb) / 2 + Math.atan(0.42 / near);
  out.yaw = ya + apart / 2; out.pitch = (pa + pb) / 2 - 0.05; out.half = half; out.near = near; out.toB = apart < 0 ? -1 : 1;
  out.fov = half > 1.4 ? 179 : (2 * Math.atan(Math.max(Math.tan(half) / aspect, Math.tan(tall)))) / DEG;
  return out;
}

/**
 * How the camera at `eye` looks at the two: a little more than both need, and within that turned to who speaks. Pure.
 * @param {number} k −1 to a, 1 to b @param {number} [drop] how much lower the heads stand in the picture, halves of its height @param {object} [out] of `framing`, with `look` (rad), `tilt` (rad) and `open` (degrees) added
 */
export function view(eye, a, b, aspect, k, out = {}, drop = 0) {
  const f = framing(eye, a, b, aspect, out); const fov = Math.min(Math.max(f.fov * 1.12, 30), 88); const tan = Math.tan((fov * DEG) / 2);
  const room = Math.max(Math.atan(tan * aspect) - f.half, 0);
  // The heads a little under the middle, on an upright phone more so: the map and the clock hang down to there.
  out.look = f.yaw + k * f.toB * Math.min(room, 0.16) * 0.8; out.tilt = f.pitch + Math.atan(tan * ((aspect < 1 ? 0.3 : 0.1) + drop)); out.open = fov;
  return out;
}

/** Where the head of somebody is in the picture of `view`, −1…1 to the right and up, and `size`: its half height there. Pure. @param {{ x, y, z }} p feet */
export function onPicture(eye, p, v, aspect, out = {}) {
  const x = p.x - eye.x; const y = p.y + EYES - eye.y; const z = p.z - eye.z; const ahead = Math.sin(v.look) * x - Math.cos(v.look) * z; const right = Math.cos(v.look) * x + Math.sin(v.look) * z;
  const depth = Math.max(ahead * Math.cos(v.tilt) + y * Math.sin(v.tilt), 0.05); const t = Math.tan((v.open * DEG) / 2) * depth;
  out.x = right / t / aspect; out.y = (y * Math.cos(v.tilt) - ahead * Math.sin(v.tilt)) / t; out.size = 0.17 / t; return out;
}

/** Metres by which the line from `eye` to the head of `to` passes the middle of somebody else, whose head and body are in its way: `Infinity` when he is not between, or it goes over him. Pure. */
export function clearance(eye, to, body) {
  const dx = to.x - eye.x; const dz = to.z - eye.z; const l = Math.hypot(dx, dz) || 1; const t = ((body.x - eye.x) * dx + (body.z - eye.z) * dz) / l / l;
  if (t <= 0 || t >= 1 || eye.y + (to.y + EYES - eye.y) * t > body.y + 1.95) return Infinity;
  return Math.abs((body.x - eye.x) * dz - (body.z - eye.z) * dx) / l;
}

const FREE = 0.5;                        // m beside the other's middle: past his shoulder
const DROP = 0.3;                        // so much lower in the picture when a head would lie behind the display
const APART = 1.1;                       // m: nearer than this no picture holds both faces

export class Shot {
  constructor(ctx) { this.ctx = ctx; this.pose = null; this.f = {}; this.h = {}; }

  /** Parts of the display that hide the picture now, in its coordinates −1…1: `{ x0, x1, y0, y1 }`. Asked once a talk. */
  covered() {
    const { canvas, uiRoot } = this.ctx; const v = canvas?.getBoundingClientRect?.(); if (!(v?.width > 0)) return []; const out = [];
    for (const e of uiRoot?.querySelectorAll?.('#hud [data-hud]') ?? []) {
      if (['postal', 'slip', 'subtitles', 'prompt', 'station', 'cluster'].includes(e.dataset.hud)) continue; const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0) || Number(getComputedStyle(e).opacity) < 0.05) continue;
      out.push({ x0: ((r.left - v.left) / v.width) * 2 - 1, x1: ((r.right - v.left) / v.width) * 2 - 1, y0: 1 - ((r.bottom - v.top) / v.height) * 2, y1: 1 - ((r.top - v.top) / v.height) * 2 });
    }
    return out;
  }

  /** How often a head lies behind the display, when either of them speaks: 0…4. */
  _hid(eye, a, b, aspect, hud, drop) {
    let n = 0;
    for (const k of [-1, 1]) { view(eye, a, b, aspect, k, this.f, drop); for (const p of [a, b]) { const h = onPicture(eye, p, this.f, aspect, this.h); const w = h.size / aspect; for (const r of hud) if (h.x + w > r.x0 && h.x - w < r.x1 && h.y + h.size > r.y0 && h.y - h.size < r.y1) { n++; break; } } }
    return n;
  }

  /** Too near to each other: the other one stands back, at the cut to this camera, where there is room. */
  _part(a, b) {
    if (!b.place || Math.hypot(b.x - a.x, b.z - a.z) >= APART) return; const { physics } = this.ctx.systems; const { GROUPS } = physics; const mask = GROUPS.STATIC | GROUPS.VEHICLE | GROUPS.PROP | GROUPS.TERRAIN; const { home } = b;
    const d = Math.hypot(b.x - a.x, b.z - a.z); const from = d > 0.1 ? Math.atan2(b.x - a.x, a.z - b.z) : b.heading + Math.PI;
    for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, Math.PI]) {
      const u = from + turn; const v = { x: Math.sin(u), y: 0, z: -Math.cos(u) }; const x = a.x + v.x * 1.5; const z = a.z + v.z * 1.5; const y = physics.groundAt(x, z, a.y + 1.5);
      if (Math.abs(y - a.y) > 0.35 || [0.4, 1.2].some((up) => physics.raycast({ x: a.x, y: a.y + up, z: a.z }, v, 1.9, mask))) continue;
      b.place({ x, z, y, heading: u + Math.PI }); b.home = home; return;
    }
  }

  get aspect() { const { gfx } = this.ctx; return gfx?.height >= 2 ? gfx.width / gfx.height : 16 / 9; }

  /** The place is chosen when he stands: whoever comes running slides on for a step, and a place chosen before would not hold both. @param {object} player @param {object} him an Actor @param {string} key his @param {object|null} [car] the vehicle at whose window they talk: he sits in it */
  open(player, him, key, car = null) { this.pose = null; this.want = 0; this.key = key; this.coming = { player, him, t: 0, car }; }

  /**
   * At the window: from before the vehicle along its side into the face of whoever stands there and looks in; with something in the way from behind, then from farther out.
   */
  _window(player, him, car) {
    this.pose = null; const { physics } = this.ctx.systems; const { camera, game } = this.ctx; if (!physics || !camera || game.cameraOwner !== 'player') return;
    const h = him; const at = car.object3D.position; const f = { x: car.forward.x, z: car.forward.z }; const l = Math.hypot(f.x, f.z) || 1; f.x /= l; f.z /= l; const r = { x: -f.z, z: f.x }; const s = (h.x - at.x) * r.x + (h.z - at.z) * r.z < 0 ? -1 : 1;
    const seat = car.seats[0]; const a = { x: at.x + r.x * seat.x - f.x * seat.z, z: at.z + r.z * seat.x - f.z * seat.z, y: at.y + seat.y + 0.72 - EYES }; const b = him; const { aspect } = this; const hud = this.covered();
    const { GROUPS, RAPIER } = physics; const ball = new RAPIER.Ball(0.22); const mask = GROUPS.STATIC | GROUPS.TERRAIN | GROUPS.VEHICLE | GROUPS.PROP; let best = null; const from = { x: b.x + r.x * s * 0.3, y: b.y + EYES, z: b.z + r.z * s * 0.3 };
    for (const [ahead, side, up] of [[3.3, -0.75, 0.05], [3.0, -0.35, 0.08], [2.6, 0.1, 0.08], [-2.7, -0.2, 0.1], [-2.4, 0.3, 0.1], [2.4, 1.1, 0.1], [-2.2, 1.6, 0.1], [0.4, 2.8, 0.1]]) {
      const v = { x: f.x * ahead + r.x * s * side, y: up, z: f.z * ahead + r.z * s * side }; const wide = Math.hypot(v.x, v.y, v.z); const hit = physics.shapeCast(ball, from, null, v, wide, mask, { exclude: car.body }); const free = hit ? Math.max(hit.distance - 0.1, 0) : wide; if (free < 1.3) continue;
      const eye = { x: from.x + (v.x / wide) * free, y: from.y + (v.y / wide) * free, z: from.z + (v.z / wide) * free }; const g = framing(eye, a, b, aspect, this.f); if (g.fov > 88) continue; let drop = 0; let hid = hud.length ? this._hid(eye, a, b, aspect, hud, 0) : 0; if (hid) { const low = this._hid(eye, a, b, aspect, hud, DROP); if (low < hid) { hid = low; drop = DROP; } }
      const face = { x: b.x - eye.x, y: b.y + EYES - eye.y, z: b.z - eye.z }; const far = Math.hypot(face.x, face.y, face.z); const blind = physics.raycast(eye, face, far - 0.25, mask) ? 1 : 0;
      const score = -blind * 4 - hid * 1.3 - Math.max(side - 0.2, 0) * 1.2 - Math.max(g.fov - 46, 0) * 0.05 - (ahead < 0 ? 1 : 0) - (wide - free) * 0.8 - Math.max(1.6 - g.near, 0); if (!best || score > best.score) best = { score, eye, drop };
    }
    if (!best) return; this.a = a; this.b = b; this.pose = best.eye; this.drop = best.drop; this.k = 0; this.t = 0; game.setCameraOwner('missions');
  }

  _choose(player, him) {
    this.pose = null; const { physics } = this.ctx.systems; const { camera, game } = this.ctx; if (!physics || !camera || game.cameraOwner !== 'player') return;
    const a = player.position; const b = him; this._part(a, b); const hud = this.covered(); let dx = b.x - a.x; let dz = b.z - a.z; let d = Math.hypot(dx, dz); if (d < 0.5) { dx = Math.sin(player.heading); dz = -Math.cos(player.heading); d = 1; } const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + EYES - 0.12, z: (a.z + b.z) / 2 };
    const { GROUPS, RAPIER } = physics; const ball = new RAPIER.Ball(0.22); const mask = GROUPS.STATIC | GROUPS.TERRAIN | GROUPS.VEHICLE | GROUPS.PROP; const { aspect } = this; const wide = 2.1 + d * 0.8; let best = null;
    // All round them, sideways to the line between them, over his shoulder, over the other's; low, then from above. What counts is that both are seen, whole and near.
    for (const from of [mid, { x: b.x, y: b.y + EYES + 0.25, z: b.z }, { x: a.x, y: a.y + EYES + 0.25, z: a.z }]) {
      for (const up of [0.05, 0.4]) for (const side of [1, -1]) for (const lean of [0.5, 0.15, 0.85, 1.15, -0.3, -0.8]) {
        const c = Math.cos(lean); const s = Math.sin(lean); const l = Math.hypot(1, up); const v = { x: (side * -dz * c - dx * s) / d / l, y: up / l, z: (side * dx * c - dz * s) / d / l };
        const hit = physics.shapeCast(ball, from, null, v, wide, mask); const free = hit ? Math.max(hit.distance - 0.1, 0) : wide; if (free < 0.9) continue;
        const eye = { x: from.x + v.x * free, y: from.y + v.y * free, z: from.z + v.z * free }; const f = framing(eye, a, b, aspect, this.f); if (f.fov > 88 || f.near < 0.8) continue;
        let blind = 0; for (const p of [a, b]) { const r = { x: p.x - eye.x, y: p.y + EYES - eye.y, z: p.z - eye.z }; const far = Math.hypot(r.x, r.y, r.z); if (physics.raycast(eye, r, far - 0.3, mask)) blind++; }
        const face = ((eye.x - b.x) * (a.x - b.x) + (eye.z - b.z) * (a.z - b.z)) / (Math.hypot(eye.x - b.x, eye.z - b.z) * d || 1);   // 1: straight into his face
        const pass = Math.min(clearance(eye, b, a), clearance(eye, a, b), FREE);
        // Behind the map or the clock, whoever of them speaks.
        let hid = 0; let drop = 0; if (hud.length) { hid = this._hid(eye, a, b, aspect, hud, 0); if (hid) { const low = this._hid(eye, a, b, aspect, hud, DROP); if (low < hid) { hid = low; drop = DROP; } } }
        const score = -blind * 4 - (FREE - pass) * 8 - hid * 1.3 - Math.max(0.35 - face, 0) * 2 - Math.max(f.fov - 44, 0) * 0.06 - Math.max(1.5 - f.near, 0) * 1.5 - up * 3 - Math.abs(lean - 0.5) * 0.5; if (!best || score > best.score) best = { score, eye, drop };
      }
      if (best && best.score > -1.2) break;
    }
    if (!best || best.score < -5) return;
    this.a = a; this.b = b; this.pose = best.eye; this.drop = best.drop; this.k = 0; this.t = 0; game.setCameraOwner('missions');
  }

  speaker(who) { this.want = who === this.key ? 1 : -1; }

  /** In `lateUpdate`. */
  film(dt) {
    const c0 = this.coming; if (c0 && ((c0.t += dt) > 0.7 || (c0.t > 0.08 && Math.abs(c0.player.speed) < 0.15))) { this.coming = null; if (c0.car?.alive) this._window(c0.player, c0.him, c0.car); else this._choose(c0.player, c0.him); }
    if (!this.pose) return; const { camera, game } = this.ctx; if (game.cameraOwner !== 'missions') { this.pose = null; return; }
    this.t += dt; this.k += (this.want - this.k) * Math.min(1, dt * 2.2); const { pose } = this; const f = view(pose, this.a, this.b, this.aspect, this.k, this.f, this.drop); const c = Math.cos(f.tilt);
    const y = pose.y + Math.sin(this.t * 0.35) * 0.02; camera.position.set(pose.x, y, pose.z); camera.up.set(0, 1, 0); camera.lookAt(pose.x + Math.sin(f.look) * c, y + Math.sin(f.tilt), pose.z - Math.cos(f.look) * c); camera.fov = f.open;
  }

  /** Where both heads are in the picture, −1…1 to the right and up, as last drawn; null without a talk; of the other also `facing`: 1 when he looks at the player, −1 when away; `clear`: m by which the line of sight to the head passes the other one (99: he is not in the way). For tests. */
  heads() { const { camera } = this.ctx; if (!this.pose) return null; return [this.a, this.b].map((p) => { const v = camera.position.clone().set(p.x, p.y + EYES, p.z).project(camera); return { x: v.x, y: v.y, front: v.z < 1 && v.z > -1, clear: Math.min(clearance(this.pose, p, p === this.b ? this.a : this.b), 99), ...(p === this.b ? { facing: Math.cos(wrap(p.heading - Math.atan2(this.a.x - p.x, p.z - this.a.z))) } : {}) }; }); }

  close() { this.coming = null; if (this.pose && this.ctx.game.cameraOwner === 'missions') this.ctx.game.setCameraOwner('player'); this.pose = null; }
}
