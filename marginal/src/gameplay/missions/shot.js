/** The camera of a talk: both of them in the picture, from the side that is free, a little nearer to who speaks. It owns the camera only while a talk is open. */
const EYES = 1.52;

export class Shot {
  constructor(ctx) { this.ctx = ctx; this.pose = null; }

  /** @param {object} player @param {object} him an Actor @param {string} key his */
  open(player, him, key) {
    this.key = key; this.pose = null; const { physics } = this.ctx.systems; const { camera, game } = this.ctx; if (!physics || !camera || game.cameraOwner !== 'player') return;
    const a = player.position; const b = him; const dx = b.x - a.x; const dz = b.z - a.z; const d = Math.max(Math.hypot(dx, dz), 0.6); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + EYES - 0.12, z: (a.z + b.z) / 2 };
    const wide = 1.9 + d * 0.75; let best = null; const { GROUPS, RAPIER } = physics; const ball = new RAPIER.Ball(0.25);
    for (const side of [1, -1]) for (const lean of [0.5, 0.15, 0.85, -0.3]) {
      // Sideways to the line between them, turned a little behind the player's shoulder.
      const c = Math.cos(lean); const s = Math.sin(lean); const v = { x: (side * -dz * c - dx * s) / d, y: 0.05, z: (side * dx * c - dz * s) / d };
      const hit = physics.shapeCast(ball, mid, null, v, wide, GROUPS.STATIC | GROUPS.TERRAIN | GROUPS.VEHICLE); const free = hit ? Math.max(hit.distance - 0.1, 0) : wide;
      if (!best || free > best.free + 0.25) best = { free, v };
    }
    if (best.free < 1.7) return;
    this.mid = mid; this.a = a; this.b = b; this.pose = { x: mid.x + best.v.x * best.free, y: mid.y + best.v.y * best.free, z: mid.z + best.v.z * best.free }; this.k = 0.5; this.want = 0.5; this.t = 0; game.setCameraOwner('missions');
  }

  speaker(who) { this.want = who === this.key ? 0.64 : 0.4; }

  /** In `lateUpdate`. */
  film(dt) {
    if (!this.pose) return; const { camera, gfx, game } = this.ctx; if (game.cameraOwner !== 'missions') { this.pose = null; return; }
    this.t += dt; this.k += (this.want - this.k) * Math.min(1, dt * 2.2); const { a, b, k, pose } = this;
    camera.position.set(pose.x, pose.y + Math.sin(this.t * 0.35) * 0.02, pose.z); camera.up.set(0, 1, 0);
    camera.lookAt(a.x + (b.x - a.x) * k, this.mid.y - 0.1, a.z + (b.z - a.z) * k); camera.fov = gfx.fovFor(40);
  }

  close() { if (this.pose && this.ctx.game.cameraOwner === 'missions') this.ctx.game.setCameraOwner('player'); this.pose = null; }
}
