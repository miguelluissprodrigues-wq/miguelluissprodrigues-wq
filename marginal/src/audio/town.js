/** Bells of the churches, the train, the bleeps of the signals for people on foot. */
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** Strokes of the bell at an hour: twelve at most, none at night. */
export const strokes = (hour) => (hour < 8 || hour > 22 ? 0 : hour % 12 || 12);

export class Town {
  constructor({ ctx, voices, listener }) {
    Object.assign(this, { ctx, voices, listener }); const { world } = ctx; this.queue = []; this.trains = new Map(); this.signals = []; this.near = null; this.wait = 0; this.churches = [];
    const f = world.places?.facilities; const church = world.ids?.facilityKind?.church;
    if (f) for (let i = 0; i < f.count; i++) if (f.kind[i] === church) this.churches.push({ x: f.xz[2 * i], y: f.y[i] + 14, z: f.xz[2 * i + 1], k: i });
    const s = world.roads?.signals; const junction = world.ids?.signalKind?.junction ?? 0; const p = [0, 0, 0];
    if (s) for (let i = 0; i < s.count; i++) {
      let x; let z;
      if (s.kind[i] === junction) { x = world.roads.nodes.xz[2 * s.ref[i]]; z = world.roads.nodes.xz[2 * s.ref[i] + 1]; } else { const c = world.roads.crossings; world.roads.pointAlong(c.edge[s.ref[i]], c.s[s.ref[i]], p); [x, z] = p; }
      this.signals.push({ i, x, z });
    }
  }

  /** The hour is struck by the two nearest churches, each with its own bell and its own idea of the time. What was left of the last hour is dropped. */
  hour(hour) {
    this.queue.length = 0; const n = strokes(hour); if (!n) return; const l = this.listener;
    const near = this.churches.map((c) => ({ c, d: l.distance(c.x, c.y, c.z) })).filter((e) => e.d < 1000).sort((a, b) => a.d - b.d).slice(0, 2);
    near.forEach(({ c }, i) => { for (let k = 0; k < n; k++) this.queue.push({ t: 0.5 + i * 3.3 + k * 1.75, c, pitch: 0.82 + 0.09 * (c.k % 5) }); });
  }

  /** The clock was set: nobody rings for an hour that did not come. */
  hush() { this.queue.length = 0; }

  update(dt) {
    for (let i = this.queue.length - 1; i >= 0; i--) { const q = this.queue[i]; q.t -= dt; if (q.t <= 0) { this.queue.splice(i, 1); this.voices.play('bell.church', { x: q.c.x, y: q.c.y, z: q.c.z, pitch: q.pitch }); } }
    const { traffic } = this.ctx.systems; if (!traffic) return; const l = this.listener;
    this.wait -= dt; const look = this.wait <= 0; if (look) this.wait = 0.5;
    if (traffic.trains && (look || this.trains.size)) for (const t of traffic.trains()) {
      let h = this.trains.get(t.id); const d = t.shown ? l.distance(t.x, t.y, t.z) : Infinity;
      if (h && (d > 460 || (t.stopped && Math.abs(t.speed) < 0.2))) { h.loop.stop(0.4); this.trains.delete(t.id); continue; }
      if (!h && d < 420 && Math.abs(t.speed) > 0.5) { h = { loop: this.voices.loop('train', { x: t.x, y: t.y + 1, z: t.z, wet: 0.1 }), v: Math.abs(t.speed) }; this.trains.set(t.id, h); }
      if (h) {
        const v = Math.abs(t.speed); h.loop.set({ x: t.x, y: t.y + 1, z: t.z, vx: Math.sin(t.heading) * t.speed, vz: -Math.cos(t.heading) * t.speed, gain: clamp(0.25 + v / 16, 0.25, 1.1), pitch: clamp(v / 12, 0.35, 1.7) });
        if (h.v >= 6 && v < 6) this.voices.play('train.brake', { x: t.x, y: t.y + 1, z: t.z }); h.v = v;
      }
    }
    if (look && traffic.signalState) {
      let best = null; let least = 34; for (const s of this.signals) { const d = Math.hypot(s.x - l.x, s.z - l.z); if (d < least) { least = d; best = s; } }
      const name = best && traffic.signalState(best.i, 2) === 'green' ? 'crossing.go' : best ? 'crossing.wait' : null;
      if (this.near && (this.near.name !== name || this.near.s !== best)) { this.near.loop.stop(0.03); this.near = null; }
      if (name && !this.near) this.near = { name, s: best, loop: this.voices.loop(name, { x: best.x, y: this.ctx.world.heightAt(best.x, best.z) + 2.2, z: best.z }) };
    }
  }

  dispose() { for (const h of this.trains.values()) h.loop.stop(); this.trains.clear(); this.near?.loop.stop(); this.near = null; this.queue.length = 0; }
}
