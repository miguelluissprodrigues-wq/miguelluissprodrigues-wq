/** Debug picture of the traffic: lanes white, ways across junctions blue, stretches for one vehicle at a time orange, waiting lines, and every agent's way ahead. */
import { BufferAttribute, BufferGeometry, Color, LineBasicMaterial, LineSegments } from 'three';

const MOST = 60000;                    // vertices
const P = [0, 0, 0, 0];
const c = new Color();
const REASON = { signal: 0xff4040, yield: 0xffb030, busy: 0xff8030, room: 0xd040ff, zone: 0xff60a0, leader: 0x60a0ff, stop: 0xff2020, obstacle: 0xffffff, crossing: 0x40ffff };

export class Overlay {
  constructor(ctx, root) {
    this.ctx = ctx;
    this.root = root;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(MOST * 3), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(MOST * 3), 3));
    this.material = new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true });
    this.lines = new LineSegments(g, this.material);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 60;
    root.add(this.lines);
  }

  draw(net, sim, focus, radius = 160) {
    const g = this.lines.geometry;
    const p = g.attributes.position.array; const q = g.attributes.color.array;
    let n = 0;
    const { world } = this.ctx;
    const line = (ax, ay, az, bx, by, bz, hex) => {
      if (n + 2 > MOST) return;
      c.setHex(hex);
      for (const [x, y, z] of [[ax, ay, az], [bx, by, bz]]) { p[3 * n] = x; p[3 * n + 1] = y; p[3 * n + 2] = z; q[3 * n] = c.r; q[3 * n + 1] = c.g; q[3 * n + 2] = c.b; n++; }
    };
    const trackLines = (seg, hex, s0 = 0, s1 = seg.len, lift = 0.25) => {
      const t = seg.track;
      for (let i = Math.floor(s0 / t.step); i < Math.min(t.n, Math.ceil(s1 / t.step)); i++) {
        const y0 = net.height(seg, i * t.step, t.xs[i], t.zs[i]) + lift; const y1 = net.height(seg, (i + 1) * t.step, t.xs[i + 1], t.zs[i + 1]) + lift;
        line(t.xs[i], y0, t.zs[i], t.xs[i + 1], y1, t.zs[i + 1], hex);
      }
    };
    for (const lane of net.lanes.values()) {
      const { track } = lane;
      if (Math.hypot(track.xs[track.n >> 1] - focus.x, track.zs[track.n >> 1] - focus.z) > radius + lane.len / 2) continue;
      trackLines(lane, 0xd0d0d0);
      for (const z of lane.zones) trackLines(lane, 0xff9030, z.u0, z.u1, 0.3);
      for (const move of lane.moves ?? []) {
        trackLines(move, 0x3070ff);
        (move.hold < 0 ? lane.track : move.track).at(move.hold < 0 ? lane.len + move.hold : move.hold, P);
        const y = world.heightAt(P[0], P[1]) + 0.3;
        line(P[0] - P[3] * 1.4, y, P[1] + P[2] * 1.4, P[0] + P[3] * 1.4, y, P[1] - P[2] * 1.4, 0xff3030);
      }
    }
    for (const a of sim.agents) {
      const hex = a.reason ? REASON[a.reason] ?? 0xa0a0a0 : 0x40ff60;
      let x; let z;
      for (let d = 0; d < 36; d += 2) {
        sim.point(a, a.X + d, P, a.lat);
        const y = (a.body ? a.body.y : world.heightAt(P[0], P[1])) + 0.6;
        if (d) line(x, y, z, P[0], y, P[1], hex);
        else line(P[0], y, P[1], P[0], y + 2, P[1], hex);
        [x, z] = P;
      }
    }
    g.setDrawRange(0, n);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.root.remove(this.lines);
    this.lines.geometry.dispose();
    this.material.dispose();
  }
}
