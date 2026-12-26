/**
 * A pursuit with a plan: the ways he can take from where he is and how likely each is, who can be at which junction before him, and the two ways out on which a block pays. On the lanes of the road graph. Three-free;
 * no object is made for a street that is only looked at.
 */
import { PLAN } from '../../content/police.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Plan {
  constructor(world) {
    this.world = world; const { roads } = world; const n = 2 * roads.edges.count;
    this.bar = roads.flagMask('circuit', 'private', 'garage');
    this.rank = (e) => world.classes.roadClass[roads.edges.cls[e]].rank;
    /** Junctions he may come to: `{ node, x, z, p, m, t }`: probability, metres and seconds from him; the likeliest first. */
    this.spots = [];
    this.steps = []; this.used = 0;                        // the tree of his ways: { de, from, p, t, up, leaf }
    this.time = new Float32Array(n); this.mark = new Int32Array(n); this.turnNo = 0; this.heap = []; this.key = [];
    this.byNode = new Map();
  }

  /** Heading at the start (`end` false) or the end of a directed street. */
  _dir(de, end) { const { roads } = this.world; const e = de >> 1; const l = roads.edges.length[e]; const p = roads.pointAlong(e, (de & 1) !== (end ? 1 : 0) ? l : 0, AT); return p[2] + (de & 1 ? Math.PI : 0); }

  _step(de, from, p, t, up) { const s = this.steps[this.used] ?? (this.steps[this.used] = {}); s.de = de; s.from = from; s.p = p; s.t = t; s.up = up; s.leaf = true; return this.used++; }

  /**
   * Looks at the ways he can take now. @param {{ x, y, z, heading, speed }} him @returns {boolean} whether he is on a street at all
   */
  look({ x, y, z, heading, speed }) {
    const { world, spots, byNode } = this; const { roads } = world; const { edges, nodes } = roads; spots.length = 0; this.used = 0; byNode.clear(); this.s0 = 0;
    NEAR.heading = heading; NEAR.y = y; const hit = roads.nearestEdge(x, z, NEAR, HIT) ?? roads.nearestEdge(x, z, WIDE, HIT); if (!hit) return false;
    const along = Math.cos(roads.pointAlong(hit.edge, hit.s, AT)[2] - heading) >= 0; const v = Math.max(speed, 11); this.s0 = hit.s;
    const first = 2 * hit.edge + (along ? 0 : 1); const l0 = along ? edges.length[hit.edge] - hit.s : hit.s;
    this._step(first, 0, 1, 0, -1);
    for (let i = 0; i < this.used && this.used < 260; i++) {
      const { de, from, p, t } = this.steps[i]; const e = de >> 1; const l = i ? edges.length[e] : l0; const m = from + l; const at = t + l / Math.min(v, Math.max(9, (edges.speed[e] || 50) / 2));
      const node = roads.endNode(de); const a = nodes.adjStart[node]; const b = nodes.adjStart[node + 1]; const out = this._dir(de, true); let sum = 0; let arms = 0;
      for (let k = a; k < b; k++) {
        const next = nodes.adj[k]; W[k - a] = 0; if (next >> 1 === e || !roads.turnAllowed(de, next) || edges.flags[next >> 1] & this.bar) continue;
        arms++; sum += W[k - a] = Math.exp(-PLAN.turn * Math.abs(wrap(this._dir(next, false) - out)) - PLAN.rank * Math.max(0, this.rank(next >> 1) - this.rank(e)));
      }
      if (arms > 1) { const q = byNode.get(node); if (q) { q.p = Math.min(1, q.p + p); if (at < q.t) { q.t = at; q.m = m; } } else { const s = { node, x: nodes.xz[2 * node], z: nodes.xz[2 * node + 1], p, m, t: at }; byNode.set(node, s); spots.push(s); } }
      if (m > PLAN.reach) continue;
      for (let k = a; k < b; k++) { const w = W[k - a]; if (!w || (p * w) / sum < PLAN.least) continue; this.steps[i].leaf = false; this._step(nodes.adj[k], m, (p * w) / sum, at, i); }
    }
    spots.sort((q, r) => r.p - q.p);
    return true;
  }

  /** The likeliest ways out, at most `n`, each as `predict` in roads.js gives one; the second leaves the first before `split` metres. */
  ways(n = 2, split = 260) {
    const { steps, used } = this; const leaves = []; for (let i = 0; i < used; i++) if (steps[i].leaf) leaves.push(i);
    leaves.sort((a, b) => steps[b].p * Math.min(1, steps[b].from / 400) - steps[a].p * Math.min(1, steps[a].from / 400));
    const out = []; const chains = [];
    for (const leaf of leaves) {
      if (out.length >= n) break; const chain = []; for (let i = leaf; i >= 0; i = steps[i].up) chain.unshift(i);
      if (chains.some((c) => { let k = 0; while (k < c.length && k < chain.length && c[k] === chain[k]) k++; return k >= chain.length || steps[chain[k]].from > split; })) continue;
      chains.push(chain); const { length } = this.world.roads.edges;
      out.push(chain.map((i, k) => { const { de, from } = steps[i]; const e = de >> 1; return { de, edge: e, from, s0: k ? (de & 1 ? length[e] : 0) : this.s0, s1: de & 1 ? 0 : length[e] }; }));
    }
    return out;
  }

  /** Seconds from a place to the ends of the streets, by the lanes. @param {{ x, y, z, heading }} o @param {number} most s */
  reach({ x, y, z, heading }, most) {
    const { world, time, mark, heap, key } = this; const { roads } = world; const { edges, nodes } = roads; const no = ++this.turnNo; heap.length = key.length = 0;
    NEAR.heading = heading; NEAR.y = y; const hit = roads.nearestEdge(x, z, NEAR, HIT) ?? roads.nearestEdge(x, z, WIDE, HIT); if (!hit) return no;
    const go = (e) => Math.min(28, Math.max(11, ((edges.speed[e] || 50) / 3.6) * 1.2));
    const along = Math.cos(roads.pointAlong(hit.edge, hit.s, AT)[2] - heading) >= 0 || !roads.isPermitted(2 * hit.edge + 1);
    // The way he faces: nobody turns round in the street for it (`Unit.road` does not either).
    const de0 = 2 * hit.edge + (along ? 0 : 1); if (!roads.isPermitted(de0)) return no;
    const t0 = (de0 & 1 ? hit.s : edges.length[hit.edge] - hit.s) / go(hit.edge); time[de0] = t0; mark[de0] = no; push(heap, key, de0, t0);
    while (heap.length) {
      const de = heap[0]; const t = key[0]; pop(heap, key); if (t > time[de] || t > most) continue;
      const node = roads.endNode(de);
      for (let k = nodes.adjStart[node]; k < nodes.adjStart[node + 1]; k++) {
        const next = nodes.adj[k]; const e = next >> 1; if (e === de >> 1 || !roads.turnAllowed(de, next) || edges.flags[e] & this.bar) continue;
        const u = t + 0.7 + edges.length[e] / go(e); if (mark[next] === no && time[next] <= u) continue;
        time[next] = u; mark[next] = no; push(heap, key, next, u);
      }
    }
    return no;
  }

  /** s until somebody from the last `reach` is at a junction, Infinity when he cannot be. */
  until(node) { const { nodes } = this.world.roads; let t = Infinity; for (let k = nodes.adjStart[node]; k < nodes.adjStart[node + 1]; k++) { const de = nodes.adj[k] ^ 1; if (this.mark[de] === this.turnNo && this.time[de] < t) t = this.time[de]; } return t; }

  /**
   * Where one of them can be before him. @param {{ x, y, z, heading }} unit @param {{ node: number, x, z }[]} taken places of the others @param {{ node }|null} old his place so far: kept as long as it is any good
   * @returns {{ node, x, z, p, m, t, spare } | null} `spare`: s that he is there before him
   */
  cut(unit, taken, old = null) {
    const { spots } = this; let most = 0; for (const s of spots) most = Math.max(most, s.t); if (!spots.length) return null;
    this.reach(unit, Math.min(most, 45)); const [least, limit] = PLAN.margin; let best = null; let score = 0;
    for (const s of spots) {
      if (s.m < PLAN.near && s.node !== old?.node) continue; if (taken.some((q) => (q.x - s.x) ** 2 + (q.z - s.z) ** 2 < PLAN.apart ** 2)) continue;
      const spare = s.t - this.until(s.node); if (spare < (s.node === old?.node ? 0 : least) || spare > limit) continue;
      const w = s.p * Math.min(1, 0.4 + spare / 10) * (s.node === old?.node ? 1.6 : 1); if (w > score) { score = w; best = s; best.spare = spare; }
    }
    return best && { ...best };
  }
}

/** Does somebody who moves along `heading` drive against the traffic of a fast road here? */
export function against(world, x, y, z, heading) {
  const { roads } = world; ON.y = y; const hit = roads.nearestEdge(x, z, ON, HIT); if (!hit || (roads.edges.speed[hit.edge] || 50) < PLAN.fast || Math.abs(hit.offset) > roads.edges.width[hit.edge] / 2 + 1) return false;
  const c = Math.cos(roads.pointAlong(hit.edge, hit.s, AT)[2] - heading); if (Math.abs(c) < 0.6) return false;
  if (!roads.isPermitted(2 * hit.edge + (c > 0 ? 0 : 1))) return true;
  if (!roads.isPermitted(2 * hit.edge + (c > 0 ? 1 : 0))) return false;
  const mid = roads.dividerOffset(hit.edge); return c > 0 ? hit.offset < mid - 1.2 : hit.offset > mid + 1.2;      // two directions on one carriageway: beyond the middle line
}

const AT = [0, 0, 0]; const HIT = {}; const W = new Float64Array(64); const NEAR = { maxDist: 25, heading: 0, headingTol: Math.PI / 2, y: 0, connected: true }; const WIDE = { maxDist: 60, connected: true }; const ON = { maxDist: 14, y: 0 };

function push(heap, key, v, k) { let i = heap.length; heap.push(v); key.push(k); while (i > 0) { const p = (i - 1) >> 1; if (key[p] <= k) break; heap[i] = heap[p]; key[i] = key[p]; i = p; } heap[i] = v; key[i] = k; }
function pop(heap, key) { const v = heap.pop(); const k = key.pop(); const n = heap.length; if (!n) return; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && key[c + 1] < key[c]) c++; if (key[c] >= k) break; heap[i] = heap[c]; key[i] = key[c]; i = c; } heap[i] = v; key[i] = k; }
