/**
 * Edges of a graph of the world (`world.roads`, `world.paths`) that are not there: no query finds them, no route and no driver takes them, and
 * they count as roads of a tunnel and of a garage, which nobody draws. Ids stay as they are. `closeWays(graph, null)` opens all again.
 */
const kept = new WeakMap();

/** @param {EdgeGraph} graph @param {Uint8Array|null} closed 1 for each edge that is gone @param {number} [flags] bits for them */
export function closeWays(graph, closed, flags = 0) {
  const { nodes, edges, _segCells: cells } = graph;
  let was = kept.get(graph);
  if (!was) {
    if (!closed) return;
    was = { adjStart: nodes.adjStart, adj: nodes.adj, degree: nodes.degree, flags: edges.flags, start: cells.start, items: cells.items };
    kept.set(graph, was);
  }
  Object.assign(nodes, { adjStart: was.adjStart, adj: was.adj });
  Object.assign(cells, { start: was.start, items: was.items });
  if (was.flags) edges.flags = was.flags;
  if (was.degree) nodes.degree = was.degree;
  delete graph.isPermitted;
  graph._connected = null;
  if (!closed) return;

  const thin = (start, items, gone) => {
    const out = []; const first = new Uint32Array(start.length);
    for (let c = 0; c + 1 < start.length; c++) { for (let p = start[c]; p < start[c + 1]; p++) if (!gone(items[p])) out.push(items[p]); first[c + 1] = out.length; }
    return [first, Uint32Array.from(out)];
  };
  [nodes.adjStart, nodes.adj] = thin(was.adjStart, was.adj, (de) => closed[de >> 1]);
  [cells.start, cells.items] = thin(was.start, was.items, (v) => closed[graph._segEdge[v]]);
  if (was.degree) {
    nodes.degree = was.degree.slice();
    for (let e = 0; e < edges.count; e++) if (closed[e]) { nodes.degree[edges.a[e]]--; nodes.degree[edges.b[e]]--; }
  }
  if (was.flags) edges.flags = was.flags.map((f, e) => (closed[e] ? f | flags : f));
  const permitted = Object.getPrototypeOf(graph).isPermitted;
  graph.isPermitted = function isPermitted(de) { return !closed[de >> 1] && permitted.call(this, de); };
}
