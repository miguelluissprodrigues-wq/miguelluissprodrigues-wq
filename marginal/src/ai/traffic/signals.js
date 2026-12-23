/**
 * Signal controller (DESIGN 5.6, DATA_FORMAT 8.5): every junction and crossing signal of `roads.json` on clocks that follow
 * from the time alone, so that the same moment always shows the same lamps. Three-free.
 *
 * Junction signals whose nodes are joined by an edge of 30 m or less run on one clock. A cycle is a list of
 * phases; a phase gives green to one group. Group 2 are pedestrians: at a junction they have a phase of their own in
 * which every vehicle waits, at a crossing they walk while group 0 waits.
 */
const AMBER = 3;                       // s
const ALL_RED = 2;                     // s after an amber
const CLEAR = 4;                       // s: pedestrians on the crossing finish, nobody starts
const NEAR = 30;                       // m

const JUNCTION = [[0, 26], [1, 16], [2, 8]];                                   // [group, seconds of green]
const SINGLE = [[0, 28], [2, 10]];
const CROSSING = [[0, 34], [2, 9]];

/** Phases with their start in the cycle. */
function plan(list) {
  let t = 0;
  const phases = list.map(([group, green]) => {
    const p = { group, start: t, green, tail: group === 2 ? CLEAR : AMBER };
    t += green + p.tail + (group === 2 ? 1 : ALL_RED);
    return p;
  });
  return { phases, cycle: t };
}

export class Signals {
  /**
   * @param {object} world WorldData
   * @param {() => number} clock seconds, growing
   */
  constructor(world, clock) {
    this.clock = clock;
    const { roads, ids } = world;
    const { signals, nodes, edges } = roads;
    this.count = signals.count;
    /** Clock of each signal. */
    this.of = new Array(signals.count);
    this.clocks = [];
    const parent = Array.from({ length: signals.count }, (_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const at = new Map();
    for (let i = 0; i < signals.count; i++) if (signals.kind[i] === ids.signalKind.junction) at.set(signals.ref[i], i);
    for (const [node, i] of at) {
      for (let e = 0; e < edges.count; e++) {
        if (edges.length[e] > NEAR || (edges.a[e] !== node && edges.b[e] !== node)) continue;
        const j = at.get(edges.a[e] === node ? edges.b[e] : edges.a[e]);
        if (j !== undefined) parent[find(j)] = find(i);
      }
    }
    const made = new Map();
    for (let i = 0; i < signals.count; i++) {
      const root = find(i);
      if (!made.has(root)) {
        const junction = signals.kind[i] === ids.signalKind.junction;
        const c = { id: this.clocks.length, junction, members: [], groups: new Set(), offset: (root * 17.3) % 40, plan: null, x: 0, z: 0 };
        if (junction) { c.x = nodes.xz[2 * signals.ref[i]]; c.z = nodes.xz[2 * signals.ref[i] + 1]; } else {
          const x = roads.crossings;
          const p = roads.pointAlong(x.edge[signals.ref[i]], x.s[signals.ref[i]]);
          [c.x, c.z] = p;
        }
        made.set(root, c);
        this.clocks.push(c);
      }
      const c = made.get(root);
      c.members.push(i);
      for (let p = signals.appStart[i]; p < signals.appStart[i + 1]; p++) c.groups.add(signals.group[p]);
      this.of[i] = c;
    }
    for (const c of this.clocks) c.plan = plan(c.junction ? (c.groups.has(1) ? JUNCTION : SINGLE) : CROSSING);
  }

  _phase(c) {
    const { cycle } = c.plan;
    return (((this.clock() + c.offset) % cycle) + cycle) % cycle;
  }

  /**
   * Lamp of a phase group.
   * @param {number} signal index into `world.roads.signals` @param {number} group 0, 1; 2 = pedestrians
   * @returns {'green'|'amber'|'red'|'flash'} `flash`: the pedestrians' lamp while they may finish but not start
   */
  state(signal, group) {
    const c = this.of[signal];
    if (!c) throw new RangeError('traffic: no signal ' + signal);
    const t = this._phase(c);
    for (const p of c.plan.phases) {
      if (p.group !== group || t < p.start) continue;
      if (t < p.start + p.green) return 'green';
      if (t < p.start + p.green + p.tail) return group === 2 ? 'flash' : 'amber';
    }
    return 'red';
  }

  /** Seconds until the lamp of a group changes. */
  remaining(signal, group) {
    const c = this.of[signal];
    if (!c) throw new RangeError('traffic: no signal ' + signal);
    const t = this._phase(c);
    let next = Infinity;
    for (const p of c.plan.phases) {
      if (p.group !== group) continue;
      for (const edge of [p.start, p.start + p.green, p.start + p.green + p.tail]) next = Math.min(next, (edge - t + c.plan.cycle) % c.plan.cycle || c.plan.cycle);
    }
    return next;
  }
}
