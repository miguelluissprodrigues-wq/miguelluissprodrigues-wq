/**
 * The streaming queue as arithmetic: real tiles, real rings, real routes, script times measured with `stream.drive.mjs`, a virtual clock.
 * For comparing rules (order, budget, repaints) without a browser and without noise.
 *   node tests/perf/stream.model.mjs [--tiers low,medium,high]
 */
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const root = 'file://' + (process.env.PERF_ROOT || new URL('../../', import.meta.url).pathname).replace(/\/?$/, '/');
const { loadFromDisk } = await import(new URL('tests/lib/node-world.mjs', root).href);
const { laneRoute } = await import(new URL('src/vehicles/autodrive.js', root).href);
const { TIER_KNOBS } = await import(new URL('src/core/config.js', root).href);
const { rectDistance } = await import(new URL('src/world/stream.js', root).href);
const world = await loadFromDisk(new URL('data/', root).pathname);

/**
 * ms a job at 4x throttling: averages of `stream.drive.mjs` along each route (24 December 2026); a tile that holds more costs more.
 * fps, run: frames a second and ms of jobs a frame (4 allowed) in the same runs.
 */
const T = (terrain, buildings, streets, flora, grid) => ({ terrain, buildings, streets, flora, grid });
const Q = (physics, terrain, buildings, streets, flora, decals, resize) => ({ physics, terrain, buildings, streets, flora, decals, resize });
const COSTS = {
  low: { near: 100, town: { fps: 38, run: 3.5, tile: T(165, 212, 8, 39, 15), quad: Q(50, 191, 73, 45, 4, 20, 145) }, a5: { fps: 31, run: 5.6, tile: T(208, 203, 14, 14, 37), quad: Q(29, 200, 40, 30, 16, 10, 139) } },
  medium: { near: 100, town: { fps: 16, run: 5.8, tile: T(200, 300, 12, 40, 25), quad: Q(53, 188, 170, 60, 20, 30, 180) }, a5: { fps: 17, run: 5.8, tile: T(200, 220, 14, 20, 36), quad: Q(27, 180, 55, 30, 36, 20, 150) } },
  high: { near: 150, town: { fps: 12.3, run: 6.2, tile: T(200, 300, 12, 40, 25), quad: Q(53, 188, 194, 60, 20, 40, 200) }, a5: { fps: 14.8, run: 6.1, tile: T(200, 220, 14, 20, 36), quad: Q(27, 180, 60, 30, 36, 25, 150) } },
};

const files = new Map();
let most = 0;
for (const key of world.tileSet) {
  const [ix, iz] = key.split('_').map(Number);
  const t = await world.loadTile(ix, iz);
  const w = [0, 1, 2, 3].map((q) => { let v = 0; for (let i = t.bld.qStart[q]; i < t.bld.qStart[q + 1]; i++) v += t.bld.vertStart[t.bld.ringStart[i + 1]] - t.bld.vertStart[t.bld.ringStart[i]]; return v; });
  files.set(key, { ix, iz, w, all: w.reduce((a, b) => a + b, 0) });
  most = Math.max(most, w.reduce((a, b) => a + b, 0));
}

/** Drive once. @returns numbers of the run */
function drive(points, kmh, tier, { order = 'now', budget = 1, resize = true, seconds = 120, scale = 1, cheap = {}, fps: given, r0: near0, r1: near1 } = {}) {
  const knobs = TIER_KNOBS[tier]; const r0 = near0 ?? knobs.lod0Radius; const r1 = near1 ?? knobs.lod1Radius; const c = { ...COSTS[tier][kmh > 80 ? 'a5' : 'town'], near: COSTS[tier].near }; const fps = given ?? c.fps;
  const at = [0]; for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const v = kmh / 3.6; const D = kmh > 80 ? 250 : 150; const ts = world.tileSize; const half = ts / 2;
  const tiles = new Map(); const queue = []; let n = 0; let seg = 1; let px = points[0][0]; let pz = points[0][1];
  const out = { late: 0, close: 0, oldest: 0, over2: 0, frames: 0, shown: [], tileAt: [], hole120: 0, hidden: 0, ms: 0 };
  // mean content of the tiles along the way, so that the mean job costs what was measured
  const along = [...files.values()].filter((f) => points.some(([x, z], i) => i % 5 === 0 && at[i] < v * seconds && rectDistance(x, z, world.bounds.xMin + f.ix * ts, world.bounds.zMin + f.iz * ts, world.bounds.xMin + (f.ix + 1) * ts, world.bounds.zMin + (f.iz + 1) * ts) < 200));
  const usual = Math.max(1, along.reduce((sum, f) => sum + f.all, 0) / along.length);
  const cost = (f, sys, q) => { const base = (q === null ? c.tile[sys] : c.quad[sys]) * (cheap[sys] ?? 1); const k = Math.min(4, (q === null ? f.all : 4 * f.w[q]) / usual); return base * (sys === 'buildings' || sys === 'physics' ? k : 0.6 + 0.4 * k); };
  const put = (t, sys, q, p) => { queue.push({ t, sys, q, p, left: Math.max(1, cost(t.f, sys, q)) * scale, at: clock, n: n++, warm: warming }); };
  let clock = 0; let warming = true;
  const alive = (j) => tiles.get(j.t.key) === j.t && (j.q === null || j.t.lod[j.q] === 0);
  const rank = (j) => {
    if (order === 'now') return j.p * 1e9 + j.n;
    const d = j.q === null ? j.t.d : j.t.dq[j.q];
    // what stands in for a missing thing: nothing for colliders, LOD1 for a quadrant, the far field for a tile
    const w = j.sys === 'grid' ? d - 201 : j.sys === 'physics' ? d - 200 : j.q === null ? (j.t.d <= r0 ? d - 100 : d - 150) : j.sys === 'resize' || j.sys === 'decals' ? d + 150 : d;
    return w * 1e6 + j.n;
  };
  const frame = 1000 / fps; const end = Math.min(seconds, at[at.length - 1] / v) * 1000;
  for (; clock < end; clock += frame) {
    const d = (v * clock) / 1000; while (seg < points.length - 1 && at[seg] < d) seg++;
    const k = Math.min(1, (d - at[seg - 1]) / Math.max(1e-6, at[seg] - at[seg - 1])); px = points[seg - 1][0] + (points[seg][0] - points[seg - 1][0]) * k; pz = points[seg - 1][1] + (points[seg][1] - points[seg - 1][1]) * k;
    for (const f of files.values()) {
      const x0 = world.bounds.xMin + f.ix * ts; const z0 = world.bounds.zMin + f.iz * ts; const dist = rectDistance(px, pz, x0, z0, x0 + ts, z0 + ts); const key = f.ix + '_' + f.iz;
      let t = tiles.get(key);
      if (!t && dist <= r1) { t = { key, f, x0, z0, d: dist, dq: [], lod: [1, 1, 1, 1], done: new Set(), size: [512, 512, 512, 512], near: false, want: [0, 0, 0, 0] }; tiles.set(key, t); put(t, 'grid', null, 0); for (const s of ['terrain', 'buildings', 'streets', 'flora']) put(t, s, null, dist <= r0 ? 1 : 2); }
      if (!t) continue;
      t.d = dist; if (dist > r1 + 40) { tiles.delete(key); continue; }
      if (!t.near && dist <= D) { t.near = true; if (!warming) { out.close++; if (['terrain', 'buildings', 'streets', 'flora'].some((s) => !t.done.has(s))) out.late++; } }
      for (let q = 0; q < 4; q++) {
        const qx = x0 + (q & 1) * half; const qz = z0 + (q >> 1) * half; const dq = rectDistance(px, pz, qx, qz, qx + half, qz + half); t.dq[q] = dq;
        const lod = dq <= (t.lod[q] ? r0 : r0 + 40) ? 0 : 1;
        if (lod !== t.lod[q]) { t.lod[q] = lod; for (const s of ['physics', 'terrain', 'buildings', 'streets', 'flora', 'decals', 'resize']) t.done.delete(s + q); if (!lod) { t.want[q] = clock; t.size[q] = 0; put(t, 'physics', q, 0); for (const s of ['terrain', 'buildings', 'streets', 'flora']) put(t, s, q, 1); } }
        if (resize && !lod && t.done.has('terrain' + q) && !queue.some((j) => j.t === t && j.q === q && j.sys === 'resize')) { const want = dq <= c.near ? 1024 : dq > c.near + 20 ? 512 : t.size[q]; if (t.size[q] && want !== t.size[q]) { put(t, 'resize', q, 1); } }
      }
    }
    let left = warming ? Infinity : budget * c.run * (given ? c.fps / given : 1);
    while (left > 0) {
      let best = -1; let r = Infinity;
      for (let i = queue.length - 1; i >= 0; i--) { if (!alive(queue[i])) { queue.splice(i, 1); if (best > i) best--; else if (best === i) { best = -1; r = Infinity; } continue; } }
      for (let i = 0; i < queue.length; i++) { const x = rank(queue[i]); if (x < r) { r = x; best = i; } }
      if (best < 0) break;
      const j = queue[best]; const use = Math.min(j.left, Math.min(left, 3)); j.left -= use; left -= use; if (!warming) out.ms += use;
      if (j.left > 0) continue;
      queue.splice(best, 1); const id = j.q === null ? j.sys : j.sys + j.q; if (j.sys !== 'resize') j.t.done.add(id);
      if (j.sys === 'terrain' && j.q !== null) { j.t.size[j.q] = j.t.dq[j.q] <= c.near ? 1024 : 512; put(j.t, 'decals', j.q, 2); }
      if (j.sys === 'resize') j.t.size[j.q] = j.t.dq[j.q] <= c.near ? 1024 : 512;
      if (j.q === null && !j.warm) { if (['terrain', 'buildings', 'streets', 'flora'].every((s) => j.t.done.has(s))) out.tileAt.push(j.t.d); }
      if (!j.warm && j.sys !== 'resize' && j.sys !== 'decals') for (let q = 0; q < 4; q++) { if (j.q !== null && j.q !== q) continue; const all = !j.t.lod[q] && ['terrain', 'buildings', 'streets', 'flora'].every((s) => j.t.done.has(s) && j.t.done.has(s + q)) && j.t.done.has('physics' + q); if (all && !(j.t.told ||= [])[q]) { j.t.told[q] = 1; out.shown.push([j.t.dq[q], (clock - j.t.want[q]) / 1000]); } }
    }
    if (warming) { warming = false; clock = 0; continue; }
    out.frames++;
    let old = 0; for (const j of queue) if (alive(j)) old = Math.max(old, clock - j.at);
    out.oldest = Math.max(out.oldest, old); if (old > 2000) out.over2++;
    let hole = false; for (const t of tiles.values()) for (let q = 0; q < 4 && !hole; q++) if (t.dq[q] <= 120 && !t.lod[q] && ['terrain', 'buildings', 'streets'].some((s) => !t.done.has(s) || !t.done.has(s + q))) hole = true;
    if (hole) out.hole120++;
  }
  out.seconds = clock / 1000;
  out.queue = queue.filter(alive).reduce((s, j) => s + j.left, 0);
  return out;
}
const med = (a, p = 0.5) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const ROUTES = {
  'town 50': [[-13, 188], [1866, -330], 50], 'A5 120': [[-1700, -2465], [5200, -2600], 120],
};
const RULES = {
  'as it is': {}, 'twice the job time': { budget: 2 }, 'four times the job time': { budget: 4 },
  'nearest first': { order: 'near' }, 'no repaint of maps': { resize: false }, 'maps at a third': { cheap: { terrain: 0.33, resize: 0.33 } },
  'nearest, no repaint, maps at a third': { order: 'near', resize: false, cheap: { terrain: 0.33 } },
  '  and twice the job time': { order: 'near', resize: false, cheap: { terrain: 0.33 }, budget: 2 },
  '  and rings 200 / 700 at speed': { order: 'near', resize: false, cheap: { terrain: 0.33 }, budget: 2, r0: 200, r1: 700 },
  '  and rings 150 / 500 at speed': { order: 'near', resize: false, cheap: { terrain: 0.33 }, budget: 2, r0: 150, r1: 500 },
  '  and four times the job time': { order: 'near', resize: false, cheap: { terrain: 0.33 }, budget: 4 },
};
for (const tier of arg('tiers', 'low,medium,high').split(',')) for (const [name, [a, b, kmh]] of Object.entries(ROUTES)) {
  const points = laneRoute(world, { x: a[0], z: a[1] }, { x: b[0], z: b[1] });
  console.log(`\n${tier}, ${name}, 4x: rule | LOD1 late at ${kmh > 80 ? 250 : 150} m | tile whole at (median, p10) m | quadrant whole at (median, p10) m, after p90 s | hole within 120 m % of time | oldest job s, over 2 s % | job ms/s | ms left at the end`);
  for (const [rule, o] of Object.entries(RULES)) {
    const r = drive(points, kmh, tier, o); const d = r.shown.map((x) => x[0]); const secs = Math.min(120, r.seconds);
    console.log(`  ${rule.padEnd(42)} ${String(r.late).padStart(3)} of ${String(r.close).padEnd(3)} ${med(r.tileAt).toFixed(0).padStart(5)} ${med(r.tileAt, 0.1).toFixed(0).padStart(4)}   ${med(d).toFixed(0).padStart(4)} ${med(d, 0.1).toFixed(0).padStart(4)}  ${med(r.shown.map((x) => x[1]), 0.9).toFixed(1).padStart(5)}   ${(100 * r.hole120 / r.frames).toFixed(0).padStart(3)} %   ${(r.oldest / 1000).toFixed(1).padStart(5)} ${(100 * r.over2 / r.frames).toFixed(0).padStart(3)} %  ${(r.ms / secs).toFixed(0).padStart(4)}  ${r.queue.toFixed(0).padStart(6)}`);
  }
}
