/**
 * The world as it was before something was built (`MASKS` of `content/eras.js`): one change of the world's own data, before any system reads it. So what is
 * drawn, what is solid, where people walk and cars drive, the small map and the far view all follow from the same records. Three-free; runs in Node.
 *
 * `new Dress(world).wear(ids)` with the ids of the masks in force; none: the world is the one of the files again, to the byte. Tiles in play keep
 * what they have: call it while no system exists (`game.reinit(change)`).
 */
import { MASKS } from '../../content/eras.js';
import { boxOf, inside, nearestOn, only, paintOver, withLines } from './shape.js';
import { closeWays } from './ways.js';

const STEP = 5;                        // m between two looks along an edge
const PIECE = 20;                      // m, the longest piece of a strip
const SHOULDER = 3;                    // m of bare earth beside the carriageway that is not there
const BESIDE = 4;                      // m beside it within which lamps and signs were its own
const FENCE = 1.8;                     // m high
const LEVEL = 0.6;                     // m; an edge further from the ground is on a deck
const FLOOR = -6;                      // m, the sea bed where made ground was

export class Dress {
  constructor(world) {
    this.world = world;
    /** Ids of the masks in force, sorted and joined. */
    this.worn = '';
    this.regions = []; this.hidden = new Set();
    this.strips = new Map(); this.lines = new Map();        // tile key → polygons, fences
    this.closed = null; this.boards = [];
    this._heights = null;
    this._loaders = null;
  }

  /** @param {string[]} ids @returns {boolean} whether the world has changed */
  wear(ids) {
    const masks = MASKS.filter((m) => ids.includes(m.id)); const key = masks.map((m) => m.id).join(' ');
    if (key === this.worn) return false;
    this.worn = key;
    const { world } = this;
    this._hook();
    this._ground(null);
    closeWays(world.roads, null);
    if (world.paths) closeWays(world.paths, null);
    this.regions = []; this.hidden = new Set(); this.strips = new Map(); this.lines = new Map(); this.boards = []; this.closed = null;
    if (masks.length) {
      for (const m of masks) { if (m.region) this._region(m); for (const id of m.anchors ?? []) this.hidden.add(id); }
      this._anchors();
      this._ways(masks);
      this._ground(this.regions.filter((r) => r.ground === 'sea'));
      if (world.paths) this._feet(world.paths);
    }
    /** Landmarks that are not there, for what is drawn without a record of its own. */
    world.gone = new Set(this.regions.map((r) => r.near));
    world.dress = masks.length ? (tile) => this.tile(tile) : null;
    world.forget();
    return true;
  }

  // ---- queries of the world that answer for this year -----------------------------------------------

  _hook() {
    if (this._loaders) return;
    const { world } = this; const { anchor, loadPaths, loadChart, loadFarChunk } = world;
    this._loaders = { anchor };
    world.anchor = (id) => (this.hidden.has(id) ? null : anchor(id));
    let first = true;
    world.loadPaths = async () => { const p = await loadPaths(); if (first) { first = false; if (this.worn) this._feet(p); } return p; };
    if (world.paths) first = false;
    world.loadChart = async () => { const c = await loadChart(); return this.regions.some((r) => r.ground === 'sea') ? this._chart(c) : c; };
    world.loadFarChunk = async (cx, cz) => { const c = await loadFarChunk(cx, cz); return this.regions.length ? this._far(c) : c; };
  }

  // ---- regions ---------------------------------------------------------------------------------------

  _region(m) {
    const { landmarks } = this.world.places; const i = landmarks.index.get(m.region.near);
    if (i === undefined) return;                     // the small map of the tests
    const [x, z] = [landmarks.xz[2 * i], landmarks.xz[2 * i + 1]];
    const ring = m.region.outline.map((v, k) => v + (k & 1 ? z : x)); const { shore } = m.region;
    this.regions.push({ id: m.id, near: m.region.near, landmark: i, ground: m.region.ground, ring, box: boxOf(ring), shore: shore ? ring.slice(2 * shore[0], 2 * shore[1] + 2) : null });
  }

  /** The region a point lies in, or null. */
  regionAt(x, z) {
    for (const r of this.regions) if (x > r.box[0] && z > r.box[1] && x < r.box[2] && z < r.box[3] && inside(r.ring, x, z)) return r;
    return null;
  }

  _anchors() {
    const a = this.world.places.anchors;
    for (let i = 0; i < a.count; i++) if (this.regionAt(a.xz[2 * i], a.xz[2 * i + 1])) this.hidden.add(a.id[i]);
  }

  /** Made ground becomes sea bed; null: as it is in the file. */
  _ground(regions) {
    const { world } = this; const { heightGrid, coverGrid, gridW, gridH, gridStep, bounds, ids } = world;
    if (this._heights) { for (const [p, h, c] of this._heights) { heightGrid[p] = h; coverGrid[p] = c; } this._heights = null; }
    if (!regions?.length) return;
    const { scale, offset } = world.manifest.grid; const was = this._heights = []; const near = [0, 0, 0, 0];
    for (const r of regions) {
      const i0 = Math.max(0, Math.ceil((r.box[0] - bounds.xMin) / gridStep)); const i1 = Math.min(gridW - 1, Math.floor((r.box[2] - bounds.xMin) / gridStep));
      const j0 = Math.max(0, Math.ceil((r.box[1] - bounds.zMin) / gridStep)); const j1 = Math.min(gridH - 1, Math.floor((r.box[3] - bounds.zMin) / gridStep));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const x = bounds.xMin + i * gridStep; const z = bounds.zMin + j * gridStep;
          if (!inside(r.ring, x, z)) continue;
          const d = nearestOn(r.shore, x, z, near)[2]; const p = i + j * gridW; const h = heightGrid[p] * scale + offset;
          // Rocks at the foot of the old shore, then down to the bed of the bay.
          const bed = d < 8 ? 1.2 - d * 0.3 : Math.max(FLOOR, -1.2 - (d - 8) * 0.12);
          if (h <= bed && coverGrid[p] === ids.surface.sea) continue;
          was.push([p, heightGrid[p], coverGrid[p]]);
          heightGrid[p] = Math.round((Math.min(h, bed) - offset) / scale); coverGrid[p] = Math.min(h, bed) > -0.6 ? ids.surface.rock : ids.surface.sea;
        }
      }
    }
  }

  // ---- ways ------------------------------------------------------------------------------------------

  _ways(masks) {
    const { world } = this; const { roads, ids } = world; const { edges } = roads;
    const names = new Set(); for (const m of masks) for (const n of m.roads?.names ?? []) names.add(roads.names.indexOf(n));
    names.delete(-1); names.delete(0);
    const { motorway, motorwayLink } = ids.roadClass; const closed = this.closed = new Uint8Array(edges.count);
    if (names.size) {
      for (let e = 0; e < edges.count; e++) if (edges.cls[e] === motorway && names.has(edges.name[e])) closed[e] = 1;
      this._links(closed, motorway, motorwayLink);
    }
    const earth = closed.slice(); const p = [0, 0, 0];
    if (this.regions.length) {
      for (let e = 0; e < edges.count; e++) {
        const n = Math.ceil(edges.length[e] / STEP); let deep = false;
        for (let k = 0; k <= n && !deep; k++) { roads.pointAlong(e, (edges.length[e] * k) / n, p); deep = this._deep(p[0], p[1]); }
        if (deep && !(edges.cls[e] === motorway || earth[e])) closed[e] = 1;
      }
    }
    if (names.size) this._earthwork(earth);
    closeWays(roads, closed, (1 << ids.edgeFlag.garage) | (1 << ids.edgeFlag.tunnel));
  }

  /** Inside a region by more than a pavement's width. */
  _deep(x, z) {
    const r = this.regionAt(x, z); if (!r) return false;
    for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) if (!inside(r.ring, x + dx, z + dz)) return false;
    return true;
  }

  /** Links go when every motorway they touch has gone. */
  _links(closed, motorway, motorwayLink) {
    const { edges, nodes } = this.world.roads; const at = Array.from({ length: nodes.count }, () => null);
    for (let e = 0; e < edges.count; e++) if (edges.cls[e] === motorway || edges.cls[e] === motorwayLink) for (const n of [edges.a[e], edges.b[e]]) (at[n] ??= []).push(e);
    const seen = new Uint8Array(edges.count);
    for (let e = 0; e < edges.count; e++) {
      if (edges.cls[e] !== motorwayLink || seen[e]) continue;
      const part = [e]; seen[e] = 1; let open = false; let touches = false;
      for (let i = 0; i < part.length; i++) {
        for (const n of [edges.a[part[i]], edges.b[part[i]]]) {
          for (const o of at[n]) { if (edges.cls[o] === motorway) { touches = true; if (!closed[o]) open = true; } else if (!seen[o]) { seen[o] = 1; part.push(o); } }
        }
      }
      if (touches && !open) for (const o of part) closed[o] = 1;
    }
  }

  /** What lies there instead of the road: bare earth, the streets that cross it on the ground whole again, and a fence where one could drive in. */
  _earthwork(earth) {
    const { world } = this; const { roads, ids } = world; const { edges } = roads; const [p, q, near] = [[0, 0, 0], [0, 0, 0], {}];
    const bare = ids.surface.bare; const asphalt = ids.surface.asphalt; const over = [];
    const put = (map, key, it) => { const list = map.get(key); if (list) list.push(it); else map.set(key, [it]); };
    const strip = (e, cls, half, use, into) => {
      const n = Math.max(1, Math.ceil(edges.length[e] / STEP)); let run = [];
      const flush = () => { if (run.length > 1) { const xz = [...run.map((r) => r.slice(0, 2)), ...run.map((r) => r.slice(2)).reverse()].flat(); into.push({ cls, xz: Float32Array.from(xz) }); } run = run.slice(-1); };
      for (let k = 0; k <= n; k++) {
        const s = (edges.length[e] * k) / n; roads.pointAlong(e, s, p, half); roads.pointAlong(e, s, q, -half);
        if (!use(e, s)) { flush(); run = []; continue; }
        run.push([p[0], p[1], q[0], q[1]]);
        if (run.length > PIECE / STEP) flush();
      }
      flush();
    };
    const onGround = (e, s) => { if (edges.yStart[e] < 0) return true; const a = roads.pointAlong(e, s, [0, 0, 0]); return Math.abs(roads.heightAlong(e, s) - world.heightAt(a[0], a[1])) < LEVEL; };
    const all = []; let widest = 0;
    for (let e = 0; e < edges.count; e++) if (earth[e]) { strip(e, bare, edges.width[e] / 2 + SHOULDER, onGround, all); widest = Math.max(widest, edges.width[e] / 2); }
    // Streets that stay: painted again where the earth would lie over them. Asked before the graph is closed, so by class.
    const mask = (1 << ids.roadClass.motorway) | (1 << ids.roadClass.motorwayLink); const beside = new Set();
    for (const s of all) { const b = boxOf(s.xz); for (const e of roads.edgesNear((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + 8)) if (!earth[e] && !(edges.flags[e] & ((1 << ids.edgeFlag.tunnel) | (1 << ids.edgeFlag.garage)))) beside.add(e); }
    for (const e of beside) {
      if (this.closed[e]) continue;
      strip(e, asphalt, edges.width[e] / 2, (o, s) => {
        roads.pointAlong(o, s, near.p ??= [0, 0, 0]); const hit = roads.nearestEdge(near.p[0], near.p[1], { classMask: mask, maxDist: widest + SHOULDER + edges.width[o] / 2 + STEP }, near.hit ??= {});
        return Boolean(hit && earth[hit.edge]) && onGround(o, s);
      }, over);
    }
    const share = (list, map) => {
      for (const it of list) {
        const b = boxOf(it.xz); const m = world.manifest.constants.surfMargin ?? 8; const [lo, hi] = [world.tileAt(b[0] - m, b[1] - m, {}), world.tileAt(b[2] + m, b[3] + m, {})];
        for (let iz = lo.iz; iz <= hi.iz; iz++) for (let ix = lo.ix; ix <= hi.ix; ix++) put(map, world.tileKey(ix, iz), it);
      }
    };
    share(all, this.strips); share(over, this.strips);
    // Fences at the ends.
    const streets = new Map();
    for (const e of beside) for (const n of [edges.a[e], edges.b[e]]) streets.set(n, Math.max(streets.get(n) ?? 0, edges.width[e] / 2));
    const fence = ids.barrierType.fence;
    for (let e = 0; e < edges.count; e++) {
      if (!earth[e]) continue;
      for (const end of [0, 1]) {
        const wide = streets.get(end ? edges.b[e] : edges.a[e]); if (wide === undefined) continue;
        const half = edges.width[e] / 2 + SHOULDER; let c = null;
        // Where the link has left the street that it runs beside.
        for (let s = wide + 5; s < Math.min(70, edges.length[e] - 2) && !c; s += 5) {
          const at = end ? edges.length[e] - s : s; if (!onGround(e, at)) continue;
          roads.pointAlong(e, at, p, half); roads.pointAlong(e, at, q, -half); const m = roads.pointAlong(e, at, [0, 0, 0]);
          if (!roads.edgesNear(m[0], m[1], half + 12).some((o) => !earth[o] && crosses(roads, o, [p[0], p[1], q[0], q[1]], edges.width[o] / 2 + 0.5))) c = m;
        }
        if (!c) continue;
        const t = world.tileAt(c[0], c[1], {});
        put(this.lines, world.tileKey(t.ix, t.iz), { type: fence, height: FENCE, xz: Float32Array.of(p[0], p[1], q[0], q[1]) });
        this.boards.push({ x: c[0], z: c[1], heading: end ? c[2] : c[2] + Math.PI, wide: edges.width[e], main: roads.names[edges.name[roads.nearestEdge(c[0], c[1], { classMask: 1 << ids.roadClass.motorway })?.edge ?? 0]] ?? '' });
      }
    }
  }

  /** Nobody walks where there is water, nor on what has gone. */
  _feet(paths) {
    const { edges } = paths; const p = [0, 0, 0]; const closed = new Uint8Array(edges.count); let any = false;
    for (let e = 0; e < edges.count && this.regions.length; e++) {
      const n = Math.max(1, Math.ceil(edges.length[e] / STEP));
      for (let k = 0; k <= n && !closed[e]; k++) { paths.pointAlong(e, (edges.length[e] * k) / n, p); if (this._deep(p[0], p[1])) { closed[e] = 1; any = true; } }
    }
    closeWays(paths, any ? closed : null);
  }

  // ---- records --------------------------------------------------------------------------------------

  /** Change a decoded tile, before anybody has seen it. */
  tile(t) {
    if (t.empty) return;
    const { world, closed } = this; const { ids, places } = world;
    const near = this.regions.filter((r) => r.box[0] < t.x1 + 60 && r.box[2] > t.x0 - 60 && r.box[1] < t.z1 + 60 && r.box[3] > t.z0 - 60);
    const strips = this.strips.get(t.key) ?? [];
    const gone = (e) => e >= 0 && closed[e] === 1;
    const middle = (s, i) => { let [x, z] = [0, 0]; const [a, b] = [s.vertStart[i], s.vertStart[i + 1]]; for (let v = a; v < b; v++) { x += s.xz[2 * v]; z += s.xz[2 * v + 1]; } return [x / (b - a), z / (b - a)]; };
    const lineOut = (s, i) => near.length > 0 && Boolean(this.regionAt(...middle(s, i)));
    const pointOut = (s, i) => near.length > 0 && Boolean(this.regionAt(s.xz[2 * i], s.xz[2 * i + 1]));
    const flag = ids.bldFlag; const a = places.anchors; const venue = 1 << flag.venue; const landmark = 1 << flag.landmark; const marks = new Set(near.map((r) => r.landmark));
    t.bld = only(t.bld, (i) => {
      const { flags, ref } = t.bld;
      if (flags[i] & venue && ref[i] >= 0 && this.hidden.has(a.id[ref[i]])) return false;
      if (flags[i] & landmark && ref[i] >= 0 && marks.has(ref[i])) return false;
      return !(near.length && this.regionAt(...middle({ xz: t.bld.xz, vertStart: t.bld.vertStart }, t.bld.ringStart[i])));
    });
    t.marks = only(t.marks, (i) => !gone(t.marks.edge[i]));
    t.decks = only(t.decks, (i) => !gone(t.decks.edge[i]) && !lineOut(t.decks, i));
    const own = strips.length ? this._own() : null;
    const roadside = (x, z) => own !== null && own(x, z);
    t.props = only(t.props, (i) => !pointOut(t.props, i) && !roadside(t.props.xz[2 * i], t.props.xz[2 * i + 1]));
    t.kerbs = only(t.kerbs, (i) => !lineOut(t.kerbs, i) && !(own && own(...middle(t.kerbs, i), SHOULDER)));
    if (near.length) {
      t.barriers = only(t.barriers, (i) => !lineOut(t.barriers, i));
      t.parking = only(t.parking, (i) => !pointOut(t.parking, i));
      t.trees = only(t.trees, (i) => { const r = this.regionAt(t.trees.xz[2 * i], t.trees.xz[2 * i + 1]); return !r || r.ground !== 'sea'; });
    }
    t.barriers = withLines(t.barriers, this.lines.get(t.key) ?? [], t);
    const over = near.map((r) => ({ cls: r.ground === 'sea' ? ids.surface.rock : ids.surface[r.ground], xz: Float32Array.from(r.ring) }));
    t.surf = paintOver(t.surf, [...over, ...strips]);
  }

  /** `(x, z, beside?)`: does a point beside the road that is gone belong to it, and not to a street that stays? */
  _own() {
    const { roads } = this.world; const { edges } = roads; const closed = this.closed; const list = [];
    return (x, z, beside = BESIDE) => {
      // The graph is closed: the edges that have gone are found by their own strips.
      const hit = this._goneNear(x, z); if (!hit || hit.dist > edges.width[hit.edge] / 2 + beside) return false;
      return !roads.edgesNear(x, z, 12, list).some((e) => !closed[e] && roads.nearestEdge(x, z, { maxDist: edges.width[e] / 2 + 3 }));
    };
  }

  _goneNear(x, z) {
    if (!this._gone || this._gone.of !== this.closed) {
      const { edges } = this.world.roads; const { motorway, motorwayLink } = this.world.ids.roadClass; const cells = new Map();
      for (let e = 0; e < edges.count; e++) {
        if (!this.closed[e] || (edges.cls[e] !== motorway && edges.cls[e] !== motorwayLink)) continue;
        for (let v = edges.vertStart[e]; v < edges.vertStart[e + 1] - 1; v++) {
          const [ax, az, bx, bz] = edges.xz.subarray(2 * v, 2 * v + 4);
          for (let i = Math.floor((Math.min(ax, bx) - 25) / 50); i <= Math.floor((Math.max(ax, bx) + 25) / 50); i++) for (let j = Math.floor((Math.min(az, bz) - 25) / 50); j <= Math.floor((Math.max(az, bz) + 25) / 50); j++) { const k = i + '_' + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push([e, ax, az, bx, bz]); }
        }
      }
      this._gone = { of: this.closed, cells };
    }
    let best = null; const at = [0, 0, 0, 0];
    for (const [edge, ...line] of this._gone.cells.get(Math.floor(x / 50) + '_' + Math.floor(z / 50)) ?? []) { const [, , dist] = nearestOn(line, x, z, at); if (!best || dist < best.dist) best = { edge, dist }; }
    return best;
  }

  /** Far houses: by the middle of their outline. */
  _far(c) {
    const keep = [];
    for (let i = 0; i < c.count; i++) {
      let [x, z] = [0, 0]; const [a, b] = [c.vertStart[i], c.vertStart[i + 1]];
      for (let v = a; v < b; v++) { x += c.xz[2 * v]; z += c.xz[2 * v + 1]; }
      keep.push(!this.regionAt(x / (b - a), z / (b - a)));
    }
    if (keep.every(Boolean)) return c;
    const rows = []; let start = 0;
    for (let r = 0; r < c.tiles.length; r += 4) {
      const [ix, iz, from, n] = c.tiles.subarray(r, r + 4); let m = 0; for (let i = from; i < from + n; i++) if (keep[i]) m++;
      if (m) rows.push(ix, iz, start, m); start += m;
    }
    const { tiles, cx, cz, ...records } = c;
    return { cx, cz, ...only(records, (i) => keep[i]), tiles: Uint16Array.from(rows) };
  }

  /** The chart: the coast draws back to the old shore. */
  _chart(c) {
    const at = [0, 0, 0, 0]; const { land } = c; const xz = []; const vertStart = [0];
    const sea = this.regions.filter((r) => r.ground === 'sea');
    const back = (x, z) => { for (const r of sea) if (inside(r.ring, x, z)) { nearestOn(r.shore, x, z, at); return [at[0], at[1]]; } return [x, z]; };
    for (let i = 0; i + 1 < land.vertStart.length; i++) {
      const [a, b] = [land.vertStart[i], land.vertStart[i + 1]];
      for (let v = a; v < b; v++) {
        const w = v + 1 < b ? v + 1 : a; const [x, z, u, y] = [land.xz[2 * v], land.xz[2 * v + 1], land.xz[2 * w], land.xz[2 * w + 1]];
        const close = sea.some((r) => Math.max(x, u) > r.box[0] && Math.min(x, u) < r.box[2] && Math.max(z, y) > r.box[1] && Math.min(z, y) < r.box[3]);
        const n = close ? Math.max(1, Math.ceil(Math.hypot(u - x, y - z) / STEP)) : 1;
        for (let k = 0; k < n; k++) { const [px, pz] = back(x + ((u - x) * k) / n, z + ((y - z) * k) / n); const l = xz.length; if (l > 2 * vertStart[i] && xz[l - 2] === px && xz[l - 1] === pz) continue; xz.push(px, pz); }
      }
      vertStart.push(xz.length / 2);
    }
    return { ...c, land: { ...land, vertStart: Uint32Array.from(vertStart), xz: Float32Array.from(xz) }, depth: only(c.depth, (i) => { const v = (c.depth.vertStart[i] + c.depth.vertStart[i + 1]) >> 1; return !sea.some((r) => inside(r.ring, c.depth.xz[2 * v], c.depth.xz[2 * v + 1])); }) };
  }
}

/** Does an edge come within `half` metres of a short line? */
function crosses(roads, e, line, half) {
  const at = [0, 0, 0, 0];
  for (let k = 0; k <= 8; k++) { const x = line[0] + ((line[2] - line[0]) * k) / 8; const z = line[1] + ((line[3] - line[1]) * k) / 8; const { vertStart, xz } = roads.edges; if (nearestOn(xz.subarray(2 * vertStart[e], 2 * vertStart[e + 1]), x, z, at)[2] < half) return true; }
  return false;
}
