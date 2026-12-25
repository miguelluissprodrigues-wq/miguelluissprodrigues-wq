/** The camera of a talk: both of them in the picture, from the side that is free, a little nearer to who speaks. It owns the camera only while a talk is open. */
const EYES = 1.52;

export class Shot {
  constructor(ctx) { this.ctx = ctx; this.pose = null; }

  /** @param {object} player @param {object} him an Actor @param {string} key his */
  open(player, him, key) {
    this.key = key; this.pose = null; const { physics } = this.ctx.systems; const { camera, game } = this.ctx; if (!physics || !camera || game.cameraOwner !== 'player') return;
    const a = player.position; const b = him; let dx = b.x - a.x; let dz = b.z - a.z; let d = Math.hypot(dx, dz); if (d < 0.5) { dx = Math.sin(player.heading); dz = -Math.cos(player.heading); d = 1; } const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + EYES - 0.12, z: (a.z + b.z) / 2 };
    const wide = 1.9 + d * 0.75; let best = null; const { GROUPS, RAPIER } = physics; const ball = new RAPIER.Ball(0.22); const mask = GROUPS.STATIC | GROUPS.TERRAIN | GROUPS.VEHICLE;
    // All round them, sideways to the line between them first, a little behind the player's shoulder; low, then from above. In a narrow place from over one of the heads.
    for (const from of [mid, { x: b.x, y: b.y + EYES + 0.25, z: b.z }, { x: a.x, y: a.y + EYES + 0.25, z: a.z }]) {
      for (const up of [0.05, 0.4]) for (const side of [1, -1]) for (const lean of [0.5, 0.15, 0.85, -0.3, 1.2, -0.8]) {
        const c = Math.cos(lean); const s = Math.sin(lean); const l = Math.hypot(1, up); const v = { x: (side * -dz * c - dx * s) / d / l, y: up / l, z: (side * dx * c - dz * s) / d / l };
        const hit = physics.shapeCast(ball, from, null, v, wide, mask); const free = hit ? Math.max(hit.distance - 0.1, 0) : wide; if (free < 1.1) continue;
        const eye = { x: from.x + v.x * free, y: from.y + v.y * free, z: from.z + v.z * free };
        // Both have to be seen from there.
        let blind = 0; for (const p of [a, b]) { const r = { x: p.x - eye.x, y: p.y + EYES - eye.y, z: p.z - eye.z }; const far = Math.hypot(r.x, r.y, r.z); if (physics.raycast(eye, r, far - 0.3, mask)) blind++; }
        const score = free - blind * 4 - up * 1.2 - Math.abs(lean - 0.5) * 0.5; if (!best || score > best.score) best = { score, free, eye };
      }
      if (best && best.score > 1) break;
    }
    if (!best || best.score < -3) return;
    this.mid = mid; this.a = a; this.b = b; this.pose = best.eye; this.fov = Math.min(40 * Math.max(1, (wide / best.free) * 0.9), 62); this.k = 0.5; this.want = 0.5; this.t = 0; game.setCameraOwner('missions');
  }

  speaker(who) { this.want = who === this.key ? 0.64 : 0.4; }

  /** In `lateUpdate`. */
  film(dt) {
    if (!this.pose) return; const { camera, gfx, game } = this.ctx; if (game.cameraOwner !== 'missions') { this.pose = null; return; }
    this.t += dt; this.k += (this.want - this.k) * Math.min(1, dt * 2.2); const { a, b, k, pose } = this;
    camera.position.set(pose.x, pose.y + Math.sin(this.t * 0.35) * 0.02, pose.z); camera.up.set(0, 1, 0);
    camera.lookAt(a.x + (b.x - a.x) * k, this.mid.y - 0.1, a.z + (b.z - a.z) * k); camera.fov = gfx.fovFor(this.fov);
  }

  close() { if (this.pose && this.ctx.game.cameraOwner === 'missions') this.ctx.game.setCameraOwner('player'); this.pose = null; }
}
