/** A road block: vehicles across all that is driven on, both directions, with a gap at one side, officers beside it, and from level 4 a spike strip before it. */
import { POLICE } from '../../content/police.js';
import { hyp } from './helm.js';
import { closeRoad, howMany } from './roads.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const at = { x: 0, y: 0, z: 0 };
const SIZES = { intervention: { length: 5.25, width: 1.98 }, patrol: { length: 4.06, width: 1.76 } };

export class Block {
  /**
   * @param {object} sys @param {{ x, z, heading, width, edge, edges, side? }} spot see `blockSpot`; `heading`: the way he comes along, `side`: −1, 1, where the gap lies
   * @param {object} rules row of RESPONSE @param {object} o makers of index.js; `exit`: one of the streets closed round him at level 5: vehicles only, and it stays
   */
  constructor(sys, spot, rules, { make, officer, kit, traffic, random, exit = false }) {
    Object.assign(this, { sys, kit, x: spot.x, z: spot.z, heading: spot.heading, width: spot.width, edges: spot.edges, exit, age: 0, passed: 0 });
    const { physics } = sys;
    this.y = physics.groundAt(spot.x, spot.z);
    const side = spot.side ?? (random() < 0.5 ? -1 : 1);
    this.gapSide = side;
    this.gap = Math.min(POLICE.block.gap, Math.max(3, spot.width - 1.6));
    const kinds = [rules.heavy && !exit ? 'intervention' : 'patrol', 'patrol', 'patrol', 'patrol'];
    const chosen = kinds.slice(0, Math.min(kinds.length, howMany(spot.width, kinds.map((k) => SIZES[k]), this.gap)));
    const c = Math.cos(spot.heading); const s = Math.sin(spot.heading);
    this.units = []; this.officers = []; this.strip = null; this.cones = null;
    this.free = traffic.reserve?.({ edges: spot.edges }) ?? null;
    /** What is still to come, last first: one thing a tick, because each is up to a millisecond of work. */
    this.todo = [];
    const { todo } = this;
    todo.push(() => {
      this.cones = kit?.cones(this, physics) ?? null;
      sys.ctx.systems.audio?.play?.('whistle', { x: this.x, y: this.y + 1.5, z: this.z });
    });
    if (rules.spikes && !exit) {                                                            // across the lane of the vehicles, not across the gap
      todo.push(() => {
        const w = spot.width + 0.4 - this.gap;
        const k = -side * ((spot.width + 0.4) / 2 - w / 2); const a = -13;
        const strip = { x: spot.x + c * k + s * a, z: spot.z + s * k - c * a, half: w / 2, mesh: null };
        strip.y = physics.groundAt(strip.x, strip.z);
        strip.mesh = kit?.strip(strip, spot.heading) ?? null;
        this.strip = strip;
      });
    }
    for (let i = exit ? 0 : rules.heavy ? 2 : 1; i-- > 0;) {                                 // behind the vehicles, on the side away from the gap
      todo.push(() => {
        const k = -side * (spot.width / 2 + 1.1 + i * 0.4); const a = 5 + i * 2.4;
        const x = spot.x + c * k + s * a; const z = spot.z + s * k - c * a;
        const o = officer(rules.heavy ? 'intervention' : 'patrol', { x, z, y: physics.groundAt(x, z), heading: spot.heading + Math.PI });
        if (o) this.officers.push(o);
      });
    }
    for (const p of closeRoad(spot.width, chosen.map((k) => SIZES[k]), this.gap, side).reverse()) {
      todo.push(() => {
        const u = make(chosen[p.unit], { x: spot.x + c * p.s + s * p.a, z: spot.z + s * p.s - c * p.a, heading: wrap(spot.heading + p.turn) }, { driver: false });
        u.mode = 'block'; u.siren = true;
        this.units.push(u);
      });
    }
    todo.pop()();
  }

  /** @returns {boolean} false when it can go */
  tick(h, him, level) {
    this.age += h;
    if (this.todo.length) this.todo.pop()();
    const dx = him.x - this.x; const dz = him.z - this.z; const d = hyp(dx, dz);
    const along = dx * Math.sin(this.heading) - dz * Math.cos(this.heading);
    if (along > 8 && !this.exit) this.passed += h;
    if (this.strip && him.vehicle) this._spikes(him);
    if (this.exit) return level >= 5 && d < POLICE.block.keep * 3;
    return level > 0 && d < POLICE.block.keep * 3 && !(this.passed > 4 && d > 45) && !(this.age > POLICE.block.life && d > 90);
  }

  _spikes(him) {
    const v = him.vehicle; const { strip } = this;
    if (v.punctured || hyp(him.x - strip.x, him.z - strip.z) > 9) return;
    const c = Math.cos(this.heading); const s = Math.sin(this.heading);
    for (const w of v.wheels) {
      if (!w.on && !w.load) continue;
      const p = w.hit.point; const x = (p.x - strip.x) * c + (p.z - strip.z) * s; const a = (p.x - strip.x) * s - (p.z - strip.z) * c;
      if (Math.abs(x) < strip.half && Math.abs(a) < 0.55) { puncture(v); this.sys.ctx.systems.audio?.play?.('puff', { x: at.x = p.x, y: p.y, z: p.z, gain: 1.6 }); return; }
    }
  }

  /** The vehicles stay units that nobody needs; index.js takes them away out of sight. */
  end() {
    this.todo.length = 0;
    this.free?.(); this.free = null;
    if (this.strip?.mesh) this.kit.drop(this.strip.mesh);
    if (this.cones) this.kit.drop(this.cones);
    this.strip = this.cones = null;
  }
}

/** Tyres that have lost their air: less grip, until the vehicle is repaired. */
export function puncture(vehicle) {
  if (vehicle.punctured) return;
  const { tuning } = vehicle; const { grip, gripR, brakeG } = tuning;
  vehicle.punctured = { grip, gripR, brakeG };
  tuning.grip = grip * POLICE.spikes.grip; tuning.gripR = gripR * POLICE.spikes.grip * 0.94; tuning.brakeG = brakeG * 0.8;
  const { repair } = vehicle;
  vehicle.repair = function whole(...a) { Object.assign(tuning, { grip, gripR, brakeG }); vehicle.punctured = null; delete vehicle.repair; return repair.apply(vehicle, a); };
}
