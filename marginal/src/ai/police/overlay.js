/** Debug picture: sight lines (blue: sees him, grey: free line, red: hidden), the way he will probably take, his trail, each driver's aim. */
import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three';

const MOST = 3000;
export class Overlay {
  constructor(root, physics) {
    this.root = root; this.physics = physics;
    this.geometry = new BufferGeometry(); this.p = new Float32Array(MOST * 3); this.c = new Float32Array(MOST * 3);
    this.geometry.setAttribute('position', new BufferAttribute(this.p, 3)); this.geometry.setAttribute('color', new BufferAttribute(this.c, 3));
    this.lines = new LineSegments(this.geometry, new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true })); this.lines.frustumCulled = false; this.lines.renderOrder = 60;
    root.add(this.lines);
  }

  _line(ax, ay, az, bx, by, bz, r, g, b) {
    if (this.n + 2 > MOST) return;
    for (const [x, y, z] of [[ax, ay, az], [bx, by, bz]]) { const i = 3 * this.n++; this.p[i] = x; this.p[i + 1] = y; this.p[i + 2] = z; this.c[i] = r; this.c[i + 1] = g; this.c[i + 2] = b; }
  }

  draw(units, officers, him, way, trail) {
    this.n = 0;
    for (const u of [...units, ...officers]) this._line(u.x, u.y + 1.3, u.z, him.x, him.y + 1.1, him.z, ...(u.sees ? [0.2, 0.5, 1] : u.clear ? [0.7, 0.7, 0.7] : [0.8, 0.2, 0.1]));
    for (const u of units) if (u.lane) { for (let i = 1; i < u.lane.pts.length; i += 3) this._line(u.lane.pts[i - 1].x, u.y + 0.8, u.lane.pts[i - 1].z, u.lane.pts[i].x, u.y + 0.8, u.lane.pts[i].z, 1, 0.8, 0.1); } else if (u.driver) this._line(u.x, u.y + 0.8, u.z, u.aim.x, u.y + 0.8, u.aim.z, 1, 0.8, 0.1);
    const { pts } = trail; for (let i = 1; i < pts.length; i++) this._line(pts[i - 1].x, pts[i - 1].y + 0.4, pts[i - 1].z, pts[i].x, pts[i].y + 0.4, pts[i].z, 1, 0.4, 0.9);
    const { world } = this.root.userData; const { roads } = world;
    for (const w of way) { let q = null; const n = Math.max(1, Math.ceil(Math.abs(w.s1 - w.s0) / 8)); for (let i = 0; i <= n; i++) { const s = w.s0 + ((w.s1 - w.s0) * i) / n; const p = roads.pointAlong(w.edge, s); const y = roads.heightAlong(w.edge, s) + 0.5; if (q) this._line(q[0], q[3], q[1], p[0], y, p[1], 0.2, 1, 0.4); q = [p[0], p[1], 0, y]; } }
    this.geometry.setDrawRange(0, this.n); this.geometry.attributes.position.needsUpdate = this.geometry.attributes.color.needsUpdate = true;
  }

  dispose() { this.root.remove(this.lines); this.geometry.dispose(); this.lines.material.dispose(); }
}
