/** Would the player see it? The camera's cone, then rays through houses and ground. Nothing of ours may appear or vanish where this says yes. */
const FAR = { person: 125, car: 240 };   // m beyond which one may come by dissolving (people), or is too small to be noticed among the traffic

export class Eye {
  constructor(ctx) { this.ctx = ctx; this.o = { x: 0, y: 0, z: 0 }; this.d = { x: 0, y: 0, z: 0 }; this.hit = { out: {} }; }

  /** @param {number} size m from the middle to its edge: under 1.5 a person or a thing, else a vehicle */
  sees(x, y, z, size = 0.6) {
    const { camera, systems } = this.ctx; if (!camera) return false; const c = camera.position; const dx = x - c.x; const dy = y + 0.9 - c.y; const dz = z - c.z; const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l > (size < 1.5 ? FAR.person : FAR.car)) return false; if (l < 8 + size) return true;
    const e = camera.matrixWorld.elements; const depth = -(e[8] * dx + e[9] * dy + e[10] * dz); if (depth < -size) return false;
    const th = Math.tan((camera.fov * Math.PI) / 360); const tw = th * (camera.aspect || 1); const slack = size * 1.6 + 1 + l * 0.04;
    if (Math.abs(e[0] * dx + e[1] * dy + e[2] * dz) > depth * tw + slack || Math.abs(e[4] * dx + e[5] * dy + e[6] * dz) > depth * th + slack + 1) return false;
    const { physics } = systems; if (!physics?.raycast) return true;
    const mask = physics.GROUPS.TERRAIN | physics.GROUPS.STATIC; const { o, d } = this; o.x = c.x; o.y = c.y; o.z = c.z; const h = l || 1; const sx = -dz / h; const sz = dx / h;
    for (const w of size < 1.5 ? [0] : [-size * 0.8, 0, size * 0.8]) for (const up of [0.4, 1.7]) { d.x = dx + sx * w; d.y = y + up - c.y; d.z = dz + sz * w; const m = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z); if (!physics.raycast(o, d, Math.max(m - 0.6, 0.1), mask, this.hit)) return true; }
    return false;
  }
}
