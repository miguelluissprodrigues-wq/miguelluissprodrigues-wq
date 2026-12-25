/** Somebody who runs away along the paths, always to where the player is not; `past`: at first by him, so that he sees it and may cut him off. After the first leg he is out of breath. */
import { hyp } from './places.js';

export class Flight {
  constructor(town, actor, { speed = 4.6, rng, past = false }) { Object.assign(this, { town, actor, speed, rng, past }); this.wait = 0; this.on = false; this.n = 0; }
  tick(h) {
    this.wait -= h; const { actor } = this; if (this.on || this.wait > 0 || !actor.alive || actor.down) return; const goal = this.choose(); this.wait = 1; if (!goal) return; const pace = this.speed * (this.legs ? 0.87 : 1); this.legs = (this.legs ?? 0) + 1;
    this.on = true; const n = ++this.n; void actor.runTo(goal, { speed: pace, near: 1.5 }).then((ok) => { if (n === this.n) { this.on = false; this.wait = ok ? 0 : 0.6; } });
  }
  choose() {
    const { paths } = this.town.ctx.world; const { x, z } = this.actor.position; const me = this.town.me(); if (!paths) return null; const p = [0, 0, 0]; let best = null; let most = -Infinity; const list = paths.edgesNear(x, z, 120); const step = Math.max(1, Math.floor(list.length / 60));
    const from = paths.nearestEdge(x, z, { maxDist: 25 });
    for (let i = this.rng.int(0, step - 1); i < list.length; i += step) { const e = list[i]; paths.pointAlong(e, paths.edges.length[e] / 2, p); const d = hyp(p[0] - x, p[1] - z); if (d < 35) continue; const ax = me.x - x; const az = me.z - z; const l = hyp(ax, az) || 1; const toward = ((p[0] - x) * ax + (p[1] - z) * az) / (l * d); const beyond = (p[0] - me.x) * ax + (p[1] - me.z) * az; const score = (this.past && !this.legs ? toward * 1.5 + (beyond > 0 ? 0.6 : 0) : -toward * 1.2) + d / 200 + this.rng.next() * 0.5; if (score > most) { most = score; best = { x: p[0], z: p[1] }; } }
    return best && from ? best : null;
  }
  stop() { this.n++; this.on = true; }
}
