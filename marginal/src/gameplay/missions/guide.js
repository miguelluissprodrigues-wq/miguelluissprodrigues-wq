/** Marker and way to the present goal, on the map, the tape and the ground. `nav.guide` does the way as soon as a system `nav` has it; until then it is worked out here. */
import { wayJob } from './spots.js';

const OFF = 28;                          // m beside the line: another way
const AGAIN = 2.5;                       // s between two plans at least

export class Guide {
  constructor(ctx, marks) { Object.assign(this, { ctx, marks }); this.goal = null; this.line = null; this.i = 0; this.wait = 0; this.key = ''; this.distance = null; }

  /** @param {{ x: number, z: number, y?: number, r?: number, foot?: boolean, over?: boolean, straight?: boolean }|null} goal @param {{ kind?: string }} [o] */
  set(goal, me, h) {
    const { ui, nav } = this.ctx.systems;
    if (!goal || !Number.isFinite(goal.x)) { if (this.goal) this.clear(); return; }
    const foot = Boolean(goal.foot) || !me.vehicle; const key = `${Math.round(goal.x / 12)},${Math.round(goal.z / 12)},${foot}`;
    this.goal = goal; this.wait -= h; this.marks?.show(goal, goal.top ?? 2.2);
    if (key !== this.key) { this.key = key; this.line = null; this.planned = false; this.wait = Math.min(this.wait, 0); }
    if (nav?.guide) { this.distance = nav.guide('mission', { x: goal.x, z: goal.z, y: goal.y, foot })?.distance ?? null; } else this.way(goal, me, foot, ui);
    ui?.setMarker('mission', { kind: 'mission', x: goal.x, z: goal.z, active: true, ...(this.distance ? { distance: this.distance } : {}) });
  }

  way(goal, me, foot, ui) {
    if (this.line) this.along(me);
    if (this.wait <= 0 && (!this.planned || (this.line && this.off > OFF))) {
      this.wait = AGAIN; this.planned = true;
      // Worked out beside the game; the old line stays until the new one is there. Whoever asks later wins.
      const turn = this.turn = (this.turn ?? 0) + 1; const from = { x: me.x, y: me.y, z: me.z, heading: me.heading, vehicle: me.vehicle }; const to = { ...goal }; const { world, scheduler } = this.ctx;
      scheduler.add(() => wayJob(world, from, to, foot), { priority: 1, label: 'missions.way' }).then((line) => {
        if (turn !== this.turn || !this.goal || line === undefined) return;
        this.line = line; this.i = 0; this.off = 0; this.drawn = -1; if (!line) { this.distance = null; ui?.setRoute(null); }
      }).catch(() => {});
    }
    if (!this.line) { this.distance = null; return; }
    if (this.drawn !== this.i) { this.drawn = this.i; ui?.setRoute(this.line.slice(2 * this.i)); }
  }

  /** Where he is on the line, what is left of it, how far off he is. */
  along(me) {
    const p = this.line; const n = p.length / 2; let best = Infinity; let at = this.i; let run = 0;
    for (let i = this.i; i < n - 1 && run < 140; i++) {
      const ax = p[2 * i]; const az = p[2 * i + 1]; const dx = p[2 * i + 2] - ax; const dz = p[2 * i + 3] - az; const l = dx * dx + dz * dz || 1; const t = Math.min(Math.max(((me.x - ax) * dx + (me.z - az) * dz) / l, 0), 1);
      const d = Math.hypot(ax + dx * t - me.x, az + dz * t - me.z); if (d < best - 0.01) { best = d; at = i; } run += Math.sqrt(l);
    }
    this.off = best; this.i = at; let left = Math.hypot(p[2 * at + 2] - me.x, p[2 * at + 3] - me.z);
    for (let i = at + 1; i < n - 1; i++) left += Math.hypot(p[2 * i + 2] - p[2 * i], p[2 * i + 3] - p[2 * i + 1]);
    this.distance = left;
  }

  clear() { this.turn = (this.turn ?? 0) + 1; const { ui, nav } = this.ctx.systems; this.goal = null; this.line = null; this.key = ''; this.distance = null; this.marks?.show(null); ui?.setMarker('mission', null); if (nav?.guide) nav.guide('mission', null); else ui?.setRoute(null); }
}
