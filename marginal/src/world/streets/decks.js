/**
 * Bridges, footbridges and piers (DATA_FORMAT 7.10): the mesh of the shared builder `buildDeckMesh` (slab, abutments,
 * stairs, parapets), and what it leaves to the renderer: railings instead of solid parapets on footbridges, columns
 * under long spans, piles and planks of pontoons. Three-free.
 */
import { buildDeckMesh } from '../data/index.js';
import { CODE, rgb } from './writer.js';

const CONCRETE = rgb('#B7B3A8');
const DARK = rgb('#A19D93');
const RAILING = rgb('#7F9AA3');
const PLANK = rgb('#A58F70');
const PILE = rgb('#6B5F50');
const WOOD_WIDTH = 3.2;                             // piers up to this width are pontoons of planks
const SPAN = 26;                                    // metres a deck bridges without a column
const PILES = 6;

function copy(w, m, group, fourth = null) {
  if (!group.count) return;
  const map = new Map();
  const { positions: p, normals: n, indices } = m;
  for (let k = group.start; k < group.start + group.count; k++) {
    const v = indices[k];
    let j = map.get(v);
    if (j === undefined) {
      j = w.vertex(p[3 * v], p[3 * v + 1], p[3 * v + 2], n[3 * v], n[3 * v + 1], n[3 * v + 2], fourth || 0);
      map.set(v, j);
    }
    w.indices.push(j);
  }
}

/** Centreline of deck i: `{ length, at(s) → [x, y, z, dx, dz] }`. */
export function axis(decks, i) {
  const v0 = decks.vertStart[i];
  const n = decks.vertStart[i + 1] - v0;
  const cum = [0];
  for (let k = 1; k < n; k++) cum.push(cum[k - 1] + Math.hypot(decks.xz[2 * (v0 + k)] - decks.xz[2 * (v0 + k) - 2], decks.xz[2 * (v0 + k) + 1] - decks.xz[2 * (v0 + k) - 1]));
  return {
    length: cum[n - 1],
    at(s) {
      let k = 0;
      while (k < n - 2 && cum[k + 1] < s) k++;
      const v = v0 + k;
      const l = cum[k + 1] - cum[k] || 1;
      const t = (s - cum[k]) / l;
      const dx = decks.xz[2 * v + 2] - decks.xz[2 * v];
      const dz = decks.xz[2 * v + 3] - decks.xz[2 * v + 1];
      return [decks.xz[2 * v] + dx * t, decks.y[v] + (decks.y[v + 1] - decks.y[v]) * t, decks.xz[2 * v + 1] + dz * t, dx / l, dz / l];
    },
  };
}

/**
 * Where columns stand under a deck: arc lengths, none on a way of any kind below, at most about `SPAN` apart where the
 * ground allows. Physics has no colliders for them, so they never stand where something drives.
 */
export function columnsUnder(world, decks, i) {
  const kind = world.classes.deckKind[decks.kind[i]];
  if (kind.name === 'pier') return [];
  const { length, at } = axis(decks, i);
  if (length < SPAN) return [];
  const { surface } = world.classes;
  const half = kind.name === 'foot' ? 0.6 : decks.width[i] / 4 + 0.8;
  const free = (s) => {
    const [x, y, z, dx, dz] = at(s);
    if (y - kind.thickness - world.heightAt(x, z) < 2.6) return false;
    for (const a of [-1.2, 0, 1.2]) {
      for (const o of [-half, 0, half]) {
        const px = x + dx * a - dz * o;
        const pz = z + dz * a + dx * o;
        const c = surface[world.surfaceAt(px, pz)];
        if (c.family === 'road' || c.family === 'water' || c.name === 'ballast') return false;
        if (world.heightAt(px, pz) < 0.2) return false;
      }
    }
    return true;
  };
  const out = [];
  const divide = (a, b) => {
    if (b - a < SPAN) return;
    const mid = (a + b) / 2;
    for (let d = 0; d < (b - a) / 2 - 6; d++) {
      for (const s of d ? [mid - d, mid + d] : [mid]) {
        if (!free(s)) continue;
        divide(a, s);
        out.push(s);
        divide(s, b);
        return;
      }
    }
  };
  divide(0, length);
  return out;
}

/** Railing between two points at handrail height; `H` above the walking surface. */
function railing(out, a, b, H) {
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
  if (l < 0.05) return;
  const [dx, dz] = [(b[0] - a[0]) / l, (b[2] - a[2]) / l];
  const w = out.panel.look(1, RAILING);
  const i = w.vertex(a[0], a[1] - H, a[2], -dz, 0, dx, 0, 0);
  w.vertex(b[0], b[1] - H, b[2], -dz, 0, dx, l, 0);
  w.vertex(b[0], b[1], b[2], -dz, 0, dx, l, H);
  w.vertex(a[0], a[1], a[2], -dz, 0, dx, 0, H);
  w.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  const s = out.solid.look(CODE.METAL, RAILING);
  const at = (p, o, h) => [p[0] - dz * o, p[1] + h, p[2] + dx * o];
  const r = 0.03;
  s.quad(at(a, -r, 0.03), at(b, -r, 0.03), at(b, r, 0.03), at(a, r, 0.03), 0, 1, 0);
  s.quad(at(a, r, -0.03), at(b, r, -0.03), at(b, r, 0.03), at(a, r, 0.03), -dz, 0, dx);
  s.quad(at(a, -r, -0.03), at(b, -r, -0.03), at(b, -r, 0.03), at(a, -r, 0.03), dz, 0, -dx);
  const n = Math.max(1, Math.round(l / 2));
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    s.box(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - H, a[2] + (b[2] - a[2]) * t, dx, dz, 0.02, 0.02, H, false);
  }
}

/**
 * Append deck i. Generator.
 * @param {{ paved, solid, panel, shadow }} out writers; `shadow` may be null
 * @param {{ rich: boolean, tops?: boolean }} detail `tops: false`: the top goes to `solid` too (LOD1)
 */
export function* buildDeck(out, world, data, i, { rich, tops = true }) {
  const { decks } = data;
  const kind = world.classes.deckKind[decks.kind[i]];
  const m = buildDeckMesh(data, i, world);
  yield;
  const planks = kind.name === 'pier' && decks.width[i] <= WOOD_WIDTH;
  const line = axis(decks, i);
  if (planks) {
    // The seed of planks is the direction of the pier: 0…255 for half a turn.
    const [, , , dx, dz] = line.at(line.length / 2);
    const angle = (Math.atan2(dz, dx) + Math.PI) % Math.PI;
    copy(out.solid.look(CODE.WOOD, PLANK, Math.round((angle / Math.PI) * 255)), m, m.groups.top);
  } else if (tops) copy(out.paved, m, m.groups.top, world.ids.surface[kind.surface]);
  else copy(out.solid.look(CODE.PAINT, rgb(kind.surface === 'asphalt' ? '#626365' : '#9A968C')), m, m.groups.top);
  copy(out.solid.look(planks ? CODE.WOOD : CODE.CONCRETE, planks ? PILE : DARK), m, m.groups.slab);
  copy(out.solid.look(CODE.CONCRETE, CONCRETE), m, m.groups.ends);
  if (out.shadow) {
    for (const g of [m.groups.top, m.groups.parapet]) copyBare(out.shadow, m, g);
  }
  yield;
  if (kind.name === 'foot' && rich && out.panel) {
    // The upper faces of the parapets run along the handrail: corners outer 0, outer 1, inner 1, inner 0.
    const { positions: p, normals: n, indices, groups: { parapet: g } } = m;
    for (let k = g.start; k + 5 < g.start + g.count; k += 6) {
      const v = Math.min(...indices.slice(k, k + 6));
      if (n[3 * v + 1] < 0.9) continue;
      const mid = (a, b) => [0, 1, 2].map((c) => (p[3 * (v + a) + c] + p[3 * (v + b) + c]) / 2);
      railing(out, mid(0, 3), mid(1, 2), kind.parapet);
    }
  } else copy(out.solid.look(kind.name === 'foot' ? CODE.METAL : CODE.CONCRETE, kind.name === 'foot' ? RAILING : CONCRETE, 2), m, m.groups.parapet);
  yield;

  const w = out.solid;
  for (const s of columnsUnder(world, decks, i)) {
    const [x, y, z, dx, dz] = line.at(s);
    const top = y - kind.thickness;
    const half = decks.width[i] / 2;
    w.look(CODE.CONCRETE, CONCRETE, 3);
    const feet = kind.name === 'foot' ? [0] : [-half / 2, half / 2];
    for (const o of feet) {
      const px = x - dz * o;
      const pz = z + dx * o;
      w.column(px, world.heightAt(px, pz) - 0.5, pz, top, kind.name === 'foot' ? 0.32 : 0.55, rich ? 12 : 6);
    }
    if (feet.length > 1) w.box(x, top - 0.8, z, -dz, dx, half * 0.8, 0.6, 0.8);           // cross-head
  }
  if (kind.name === 'pier') {
    const n = Math.max(1, Math.round(line.length / PILES));
    const half = decks.width[i] / 2;
    w.look(planks ? CODE.WOOD : CODE.CONCRETE, planks ? PILE : CONCRETE, 128);
    for (let k = 0; k <= n; k++) {
      const [x, y, z, dx, dz] = line.at((line.length * k) / n);
      const own = planks ? 0.14 : 0.3;
      for (const side of half > 0.8 ? [-1, 1] : [1]) {
        const o = side * (planks ? half + own * 0.7 : half - own * 1.5);
        const px = x - dz * o;
        const pz = z + dx * o;
        const bed = Math.min(world.heightAt(px, pz), 0) - 0.6;
        if (bed < y - 6 && !planks && rich === false) continue;
        // Piles of pontoons stand proud of the deck.
        w.column(px, Math.max(bed, y - 7), pz, planks ? y + 0.7 : y - kind.thickness, own, rich ? 8 : 5);
        if (planks) w.quad([px - own, y + 0.7, pz - own], [px + own, y + 0.7, pz - own], [px + own, y + 0.7, pz + own], [px - own, y + 0.7, pz + own], 0, 1, 0);
      }
    }
  }
}

function copyBare(w, m, group) {
  const map = new Map();
  for (let k = group.start; k < group.start + group.count; k++) {
    const v = m.indices[k];
    if (!map.has(v)) map.set(v, w.raw(m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]));
    w.indices.push(map.get(v));
  }
}
