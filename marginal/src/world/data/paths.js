/**
 * `world.paths`: the pedestrian graph (docs/DATA_FORMAT.md 9). Every edge is walked both
 * ways; `adj` lists directed edges as on the road graph.
 */
import { scaled, sparse } from './decode.js';
import { decodeGraph, EdgeGraph } from './graph.js';

/** The pedestrian graph. Construct with `createPedGraph`. */
export class PedGraph extends EdgeGraph {
  constructor(j, world) {
    const g = decodeGraph(j);
    const e = j.edges;
    const E = e.a.length;
    const N = j.nodes.xz.length / 2;
    const adjStart = new Uint32Array(N + 1);
    for (let i = 0; i < E; i++) {
      adjStart[e.a[i] + 1]++;
      adjStart[e.b[i] + 1]++;
    }
    for (let i = 0; i < N; i++) adjStart[i + 1] += adjStart[i];
    const adj = new Uint32Array(2 * E);
    const next = adjStart.slice();
    for (let i = 0; i < E; i++) {
      adj[next[e.a[i]]++] = 2 * i;
      adj[next[e.b[i]]++] = 2 * i + 1;
    }
    super(
      { count: N, xz: g.nodeXZ, adjStart, adj },
      {
        count: E, a: Uint32Array.from(e.a), b: Uint32Array.from(e.b), vertStart: g.vertStart, xz: g.xz,
        cum: g.cum, length: g.length, kind: Uint8Array.from(e.kind), width: scaled(e.width, 0.1),
        ref: sparse(e.ref, E, -1, Int32Array), yStart: g.yStart, y: g.y,
      },
      world,
    );
    this._kindCost = Float32Array.from(world.classes.pathKind, (k) => k.cost);
    this._minCost = Math.min(...this._kindCost);
  }

  /**
   * Height a pedestrian stands at: the stored profile, else terrain plus the `raise` of the
   * surface underfoot (0.12 m on a raised pavement).
   */
  walkHeightAlong(edge, s, offset = 0) {
    if (this.edges.yStart[edge] >= 0) return this.heightAlong(edge, s);
    const p = this.pointAlong(edge, s, this._p || (this._p = [0, 0, 0]), offset);
    const w = this._world;
    return w.heightAt(p[0], p[1]) + w.classes.surface[w.surfaceAt(p[0], p[1])].raise;
  }

  _filter(opts) { return opts.kindMask === undefined ? null : opts; }

  _accepts(o, e) { return ((o.kindMask >> this.edges.kind[e]) & 1) === 1; }

  _perMetre(e) { return this._kindCost[this.edges.kind[e]]; }

  _minPerMetre() { return this._minCost; }

  /** `opts.avoid`: bit mask of `pathKind` ids a route may not use. */
  _excluded(e, opts) {
    return opts.avoid !== undefined && ((opts.avoid >> this.edges.kind[e]) & 1) === 1;
  }

  _snapOptions(t, opts) {
    return opts.avoid === undefined ? {} : { kindMask: ~opts.avoid };
  }
}

/** Decode `paths.json`. @returns {PedGraph} */
export function createPedGraph(j, world) {
  if (j.v !== 1) throw new Error('paths.json version');
  return new PedGraph(j, world);
}
