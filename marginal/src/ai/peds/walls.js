/**
 * What stands in the way of people: walls of buildings, barriers, posts, trunks and furniture of one tile, in a
 * grid of small cells, for cheap questions about circles and lines. Three-free; built from `TileData` in slices.
 */
import { ALONG, OVER } from './net.js';
import { hyp, pause } from './pause.js';

const CELL = 5;
/** Anything is entered into every cell within this distance, so one cell answers for radii up to it (m). */
export const REACH = 0.7;

/** Does the segment a–b properly cross c–d? */
export function crosses(ax, az, bx, bz, cx, cz, dx, dz) {
  const o = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  const a = o(ax, az, bx, bz, cx, cz); const b = o(ax, az, bx, bz, dx, dz);
  if ((a > 0) === (b > 0)) return false;
  return (o(cx, cz, dx, dz, ax, az) > 0) !== (o(cx, cz, dx, dz, bx, bz) > 0);
}

export class TileWalls {
  constructor(tile) {
    this.tile = tile; this.n = Math.ceil((tile.x1 - tile.x0) / CELL);
    this.start = null; this.items = null;
    this.data = [];                                 // ax, az, bx, bz, radius per item; a circle has a = b
  }

  /** Generator that fills the grid from the tile's records. */
  * build(world) {
    const t = this.tile.data; const { classes } = world; const out = this.data; const n = this.n; const p = pause();
    for (let i = 0; i < t.bld.count; i++) {
      if (!classes.buildingKind[t.bld.kind[i]].solid) continue;
      for (let r = t.bld.ringStart[i]; r < t.bld.ringStart[i + 1]; r++) {
        const a = t.bld.vertStart[r]; const b = t.bld.vertStart[r + 1];
        for (let v = a; v < b; v++) { const w = v + 1 < b ? v + 1 : a; out.push(t.bld.xz[2 * v], t.bld.xz[2 * v + 1], t.bld.xz[2 * w], t.bld.xz[2 * w + 1], 0.02); }
      }
      if (p.due()) { yield; p.begin(); }
    }
    for (let i = 0; i < t.barriers.count; i++) {
      const k = classes.barrierType[t.barriers.type[i]]; if (!k.solid) continue;
      for (let v = t.barriers.vertStart[i]; v + 1 < t.barriers.vertStart[i + 1]; v++) out.push(t.barriers.xz[2 * v], t.barriers.xz[2 * v + 1], t.barriers.xz[2 * v + 2], t.barriers.xz[2 * v + 3], k.thickness / 2);
      if (p.due()) { yield; p.begin(); }
    }
    for (let i = 0; i < t.props.count; i++) {
      if (i % 16 === 0 && p.due()) { yield; p.begin(); }
      const k = classes.propType[t.props.type[i]]; if (!k.solid) continue;
      const x = t.props.xz[2 * i]; const z = t.props.xz[2 * i + 1];
      if (k.shape === 'box') {
        const long = Math.max(k.hx, k.hz); const r = Math.min(k.hx, k.hz); const h = t.props.heading[i] + (k.hx >= k.hz ? Math.PI / 2 : 0);
        const ex = Math.sin(h) * (long - r); const ez = -Math.cos(h) * (long - r);
        out.push(x - ex, z - ez, x + ex, z + ez, r);
      } else out.push(x, z, x, z, k.r);
    }
    for (let i = 0; i < t.trees.count; i++) {
      if (i % 64 === 0 && p.due()) { yield; p.begin(); }
      const k = classes.treeSpecies[t.trees.species[i]]; const x = t.trees.xz[2 * i]; const z = t.trees.xz[2 * i + 1];
      out.push(x, z, x, z, Math.max(0.05, k.trunkR * t.trees.scale[i]));
    }
    yield; p.begin();
    const items = out.length / 5; const start = new Uint32Array(n * n + 1);
    for (let pass = 0, next = null; pass < 2; pass++) {
      for (let i = 0; i < items; i++) {
        this.visit(i, (c) => { if (pass) this.items[next[c]++] = i; else start[c + 1]++; });
        if (i % 16 === 0 && p.due()) { yield; p.begin(); }
      }
      if (!pass) { for (let c = 0; c < n * n; c++) start[c + 1] += start[c]; this.items = new Uint32Array(start[n * n]); next = start.slice(); }
    }
    yield; this.data = Float32Array.from(out);
    this.start = start;
  }

  visit(i, put) {
    const { data, n } = this; const { x0, z0 } = this.tile; const o = i * 5; const pad = data[o + 4] + REACH;
    const ax = data[o] - x0; const az = data[o + 1] - z0; const bx = data[o + 2] - x0; const bz = data[o + 3] - z0;
    const c = (v) => Math.max(0, Math.min(n - 1, Math.floor(v / CELL)));
    const i0 = c(Math.min(ax, bx) - pad); const i1 = c(Math.max(ax, bx) + pad); const j0 = c(Math.min(az, bz) - pad); const j1 = c(Math.max(az, bz) + pad);
    const dx = bx - ax; const dz = bz - az; const l2 = dx * dx + dz * dz; const reach = CELL * Math.SQRT1_2 + pad;
    for (let j = j0; j <= j1; j++) {
      for (let k = i0; k <= i1; k++) {
        const px = (k + 0.5) * CELL - ax; const pz = (j + 0.5) * CELL - az;
        let t = l2 ? (px * dx + pz * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        if (hyp(px - dx * t, pz - dz * t) <= reach) put(k + j * n);
      }
    }
  }

  cell(x, z) {
    const { n } = this; const i = Math.floor((x - this.tile.x0) / CELL); const j = Math.floor((z - this.tile.z0) / CELL);
    return i < 0 || j < 0 || i >= n || j >= n ? -1 : i + j * n;
  }
}

/** The walls of all tiles near the player. */
export class Walls {
  constructor(world) { this.world = world; this.tiles = new Map(); this.last = null; this.t = { ix: 0, iz: 0 }; }
  add(walls) { this.tiles.set(walls.tile.ix * 4096 + walls.tile.iz, walls); this.last = null; }
  remove(tile) { this.tiles.delete(tile.ix * 4096 + tile.iz); this.last = null; }
  has(tile) { return this.tiles.has(tile.ix * 4096 + tile.iz); }
  at(x, z) {
    const l = this.last;
    if (l && x >= l.tile.x0 && x < l.tile.x1 && z >= l.tile.z0 && z < l.tile.z1) return l;
    this.world.tileAt(x, z, this.t);
    this.last = this.tiles.get(this.t.ix * 4096 + this.t.iz) || null;
    return this.last;
  }
  /** True when the walls round (x, z) are known. */
  known(x, z) { return !!this.at(x, z); }

  /** Free space from (x, z) to the nearest thing, m; at most `REACH`. */
  clearance(x, z) {
    const w = this.at(x, z); if (!w) return REACH;
    const c = w.cell(x, z); if (c < 0) return REACH;
    const { data, start, items } = w; let best = REACH;
    for (let k = start[c]; k < start[c + 1]; k++) {
      const o = items[k] * 5; const ax = data[o]; const az = data[o + 1]; const dx = data[o + 2] - ax; const dz = data[o + 3] - az;
      const l2 = dx * dx + dz * dz; let t = l2 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = x - ax - dx * t; const qz = z - az - dz * t; const q = Math.sqrt(qx * qx + qz * qz) - data[o + 4];
      if (q < best) best = q;
    }
    return best;
  }

  /** Push a circle of radius r out of everything. `p` = { x, z } is changed. @returns true when it was moved */
  resolve(p, r) {
    const w = this.at(p.x, p.z); if (!w) return false;
    const c = w.cell(p.x, p.z); if (c < 0) return false;
    const { data, start, items } = w; let moved = false;
    for (let k = start[c]; k < start[c + 1]; k++) {
      const o = items[k] * 5; const ax = data[o]; const az = data[o + 1]; const dx = data[o + 2] - ax; const dz = data[o + 3] - az;
      const l2 = dx * dx + dz * dz; let t = l2 ? ((p.x - ax) * dx + (p.z - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = p.x - ax - dx * t; const qz = p.z - az - dz * t; const q = Math.sqrt(qx * qx + qz * qz); const need = r + data[o + 4];
      if (q < need && q > 1e-5) { p.x += qx / q * (need - q); p.z += qz / q * (need - q); moved = true; }
    }
    return moved;
  }

  /** Is the straight way a–b free of walls (posts are ignored when `posts` is false)? */
  free(ax, az, bx, bz, posts = false) {
    const l = hyp(bx - ax, bz - az); const n = Math.max(1, Math.ceil(l / 2));
    for (let i = 0; i <= n; i++) {
      const x = ax + (bx - ax) * i / n; const z = az + (bz - az) * i / n; const w = this.at(x, z); if (!w) continue;
      const c = w.cell(x, z); if (c < 0) continue;
      const { data, start, items } = w;
      for (let k = start[c]; k < start[c + 1]; k++) {
        const o = items[k] * 5;
        if (data[o] === data[o + 2] && data[o + 1] === data[o + 3]) { if (posts && hyp(data[o] - x, data[o + 1] - z) < data[o + 4] + 0.25) return false; continue; }
        if (crosses(ax, az, bx, bz, data[o], data[o + 1], data[o + 2], data[o + 3])) return false;
      }
    }
    return true;
  }
}

/** Does the line dip into the sea? The shore of the height grid is a staircase of 5 m, and some paths run along it. */
function wet(world, ax, az, bx, bz) {
  const n = Math.max(1, Math.ceil(hyp(bx - ax, bz - az) / 4));
  for (let i = 0; i <= n; i++) if (world.heightAt(ax + (bx - ax) * i / n, az + (bz - az) * i / n) < -0.35) return true;
  return false;
}

/** Marks a path of this tile that lies on a carriageway, in `net.street`. */
const Q = [0, 0, 0];
function inRoad(net, tile, e) {
  const { paths, world } = net; const L = paths.edges.length[e]; paths.pointAlong(e, L / 2, Q); if (Q[0] < tile.x0 || Q[0] >= tile.x1 || Q[1] < tile.z0 || Q[1] >= tile.z1) return;
  const { asphalt } = world.ids.surface; let n = 0; for (let s = 0.5; s < L; s++) { paths.pointAlong(e, s, Q); if (world.surfaceAt(Q[0], Q[1]) === asphalt) n++; }
  net.street[e] = n > 14 && n > 0.3 * L ? ALONG : n >= 3 && L <= 30 ? OVER : 0;
}

/** Generator: marks in `net.closed` the path edges of the tile that run through a wall or the sea. */
export function* closeEdges(net, walls, tile) {
  const { edges } = net.paths; const x = (tile.x0 + tile.x1) / 2; const z = (tile.z0 + tile.z1) / 2;
  const list = net.paths.edgesNear(x, z, (tile.x1 - tile.x0) * 0.75, []); const p = pause();
  yield; p.begin();
  for (const e of list) {
    if (edges.yStart[e] >= 0 || net.closed[e]) continue; if (!net.isCrossing(2 * e)) inRoad(net, tile, e);
    for (let v = edges.vertStart[e]; v + 1 < edges.vertStart[e + 1]; v++) {
      const ax = edges.xz[2 * v]; const az = edges.xz[2 * v + 1]; const bx = edges.xz[2 * v + 2]; const bz = edges.xz[2 * v + 3];
      if (p.due()) { yield; p.begin(); }
      if (wet(net.world, ax, az, bx, bz) || !walls.free(ax, az, bx, bz)) { net.closed[e] = 1; break; }
    }
  }
}
