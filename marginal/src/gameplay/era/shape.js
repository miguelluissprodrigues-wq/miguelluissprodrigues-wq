/** Plane geometry and record keeping of the dress (`dress.js`). Pure; metres. Outlines are flat lists x, z. */

export function inside(ring, x, z) {
  let is = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const az = ring[i + 1]; const bz = ring[j + 1];
    if ((az > z) !== (bz > z) && x < ((ring[j] - ring[i]) * (z - az)) / (bz - az) + ring[i]) is = !is;
  }
  return is;
}

/** Nearest point of an open line. @returns {number[]} `out` = [x, z, distance, along] */
export function nearestOn(line, x, z, out = [0, 0, 0, 0]) {
  let best = Infinity; let run = 0;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const dx = line[i + 2] - line[i]; const dz = line[i + 3] - line[i + 1]; const l2 = dx * dx + dz * dz || 1;
    const t = Math.min(1, Math.max(0, ((x - line[i]) * dx + (z - line[i + 1]) * dz) / l2));
    const px = line[i] + dx * t; const pz = line[i + 1] + dz * t; const d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; out[0] = px; out[1] = pz; out[2] = d; out[3] = run + t * Math.sqrt(l2); }
    run += Math.sqrt(l2);
  }
  return out;
}

export function boxOf(ring) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) { b[0] = Math.min(b[0], ring[i]); b[1] = Math.min(b[1], ring[i + 1]); b[2] = Math.max(b[2], ring[i]); b[3] = Math.max(b[3], ring[i + 1]); }
  return b;
}

const pick = (a, list, per = 1) => {
  const out = new a.constructor(list.length * per);
  for (let i = 0; i < list.length; i++) for (let k = 0; k < per; k++) out[i * per + k] = a[list[i] * per + k];
  return out;
};

/** The records of a section of points or lines (DATA_FORMAT 7.12) that stay. `keep(i)`. The section itself when all do. */
export function only(s, keep) {
  const list = [];
  for (let i = 0; i < s.count; i++) if (keep(i)) list.push(i);
  if (list.length === s.count) return s;
  const rings = s.ringStart; const lines = s.vertStart;
  const out = { ...s, count: list.length };
  if (s.qStart) {
    out.qStart = new Uint32Array(5);
    let q = 0;
    for (const i of list) { while (i >= s.qStart[q + 1]) q++; out.qStart[q + 1]++; }
    for (q = 0; q < 4; q++) out.qStart[q + 1] += out.qStart[q];
  }
  const verts = []; const own = new Set(['count', 'qStart', 'ringStart', 'vertStart', 'xz']);
  const total = lines ? lines[rings ? rings[s.count] : s.count] : 0;
  if (rings) {
    const [r, v] = [[0], [0]];
    for (const i of list) {
      for (let k = rings[i]; k < rings[i + 1]; k++) { for (let p = lines[k]; p < lines[k + 1]; p++) verts.push(p); v.push(verts.length); }
      r.push(v.length - 1);
    }
    out.ringStart = Uint32Array.from(r); out.vertStart = Uint32Array.from(v);
  } else if (lines) {
    const v = [0];
    for (const i of list) { for (let p = lines[i]; p < lines[i + 1]; p++) verts.push(p); v.push(verts.length); }
    out.vertStart = Uint32Array.from(v);
  }
  if (s.xz) out.xz = lines ? pick(s.xz, verts, 2) : pick(s.xz, list, 2);
  for (const [k, a] of Object.entries(s)) {
    if (own.has(k) || !ArrayBuffer.isView(a)) continue;
    // By vertex or by record: told by the name, for a section may have as many of one as of the other.
    out[k] = lines && (k === 'party' || k === 'y') && a.length === total ? pick(a, verts) : k === 'bbox' ? pick(a, list, 4) : pick(a, list);
  }
  return out;
}

/** A section of `surf` with polygons of one ring painted over the others: `[{ cls, xz }]`. */
export function paintOver(s, polygons) {
  if (!polygons.length) return s;
  const n = polygons.length; const R = s.ringStart[s.count]; const V = s.vertStart[R];
  let more = 0; for (const p of polygons) more += p.xz.length / 2;
  const grow = (a, size) => { const out = new a.constructor(size); out.set(a); return out; };
  const out = { count: s.count + n, cls: grow(s.cls, s.count + n), ringStart: grow(s.ringStart, s.count + n + 1), vertStart: grow(s.vertStart, R + n + 1), xz: grow(s.xz.subarray(0, 2 * V), 2 * (V + more)), bbox: grow(s.bbox, 4 * (s.count + n)) };
  let v = V;
  polygons.forEach((p, i) => {
    out.cls[s.count + i] = p.cls; out.xz.set(p.xz, 2 * v); v += p.xz.length / 2;
    out.vertStart[R + i + 1] = v; out.ringStart[s.count + i + 1] = R + i + 1; out.bbox.set(boxOf(p.xz), 4 * (s.count + i));
  });
  return out;
}

/** `barriers` with more lines in it: `[{ type, height, xz }]`, each in the quadrant of its middle. */
export function withLines(s, lines, tile) {
  if (!lines.length) return s;
  const [mx, mz] = [(tile.x0 + tile.x1) / 2, (tile.z0 + tile.z1) / 2];
  const rows = [];
  for (let q = 0; q < 4; q++) {
    for (let i = s.qStart[q]; i < s.qStart[q + 1]; i++) rows.push({ q, type: s.type[i], height: s.height[i], xz: s.xz.subarray(2 * s.vertStart[i], 2 * s.vertStart[i + 1]) });
    for (const l of lines) if (((l.xz[0] + l.xz[2]) / 2 >= mx ? 1 : 0) + ((l.xz[1] + l.xz[3]) / 2 >= mz ? 2 : 0) === q) rows.push({ q, ...l });
  }
  const out = { count: rows.length, qStart: new Uint32Array(5), type: Uint8Array.from(rows, (r) => r.type), height: Float32Array.from(rows, (r) => r.height), vertStart: new Uint32Array(rows.length + 1), xz: null };
  rows.forEach((r, i) => { out.vertStart[i + 1] = out.vertStart[i] + r.xz.length / 2; out.qStart[r.q + 1]++; });
  for (let q = 0; q < 4; q++) out.qStart[q + 1] += out.qStart[q];
  out.xz = new Float32Array(2 * out.vertStart[rows.length]);
  rows.forEach((r, i) => out.xz.set(r.xz, 2 * out.vertStart[i]));
  return out;
}
