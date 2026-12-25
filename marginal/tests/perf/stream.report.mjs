/** Tables from the JSON of `stream.drive.mjs`: node tests/perf/stream.report.mjs <file.json> [--jobs] [--tiles] */
import { readFile } from 'node:fs/promises';

const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flag = (n) => process.argv.includes('--' + n);
const TILE = ['terrain.tile', 'buildings.tile', 'streets.tile', 'flora.tile'];
const QUAD = ['physics.quad', 'terrain.quad', 'buildings.quad', 'streets.quad', 'flora.quad'];
const pct = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const sum = (a) => a.reduce((x, y) => x + y, 0);
const rectD = (x, z, x0, z0, s) => Math.hypot(Math.max(x0 - x, 0, x - x0 - s), Math.max(z0 - z, 0, z - z0 - s));

for (const file of files) {
  const r = JSON.parse(await readFile(file, 'utf8'));
  const { world: w, knobs, jobs, frames, quads, marks, got } = r;
  const r0 = knobs.lod0Radius; const r1 = knobs.lod1Radius;
  console.log(`\n===== ${file}  ${r.tier} ${r.slow}x  rings ${r0}/${r1}  ${JSON.stringify(r.results)} ${r.error || ''}  load ${r.load.map(([, l]) => l.toFixed(0)).join(' ')}  pace ms (least/median) ${r.load.map((x) => (x[2] || []).join('/')).join(' ')}`);
  const hasFile = new Set(); for (let i = 0; i < w.files.length; i += 2) hasFile.add(w.files[i] + '_' + w.files[i + 1]);
  const origin = (k) => { const [ix, iz] = k.split('_').map(Number); return [w.bounds.xMin + ix * w.tileSize, w.bounds.zMin + iz * w.tileSize]; };
  // done times per label and key, in order
  const done = new Map();
  for (const j of jobs) { if (j.end !== 'done' || !j.k) continue; const k = `${j.l}|${j.k}|${j.q ?? ''}`; if (!done.has(k)) done.set(k, []); done.get(k).push(j.e); }
  // Tiles that stood when the books were opened, and had nothing queued then, count as done.
  for (const [k, list] of Object.entries(r.tiles)) if (list[0].in === 0) for (const l of TILE) { const id = `${l}|${k}|`; if (!jobs.some((j) => j.old && j.l === l && j.k === k)) done.set(id, [0, ...(done.get(id) || [])]); }
  const first = (k, from) => (done.get(k) || []).find((t) => t >= from) ?? Infinity;
  const at = Object.fromEntries(marks);
  const windows = [['start', at.play, at['start drained'] ? at.walk ?? at.town ?? at['start drained'] : 0, 150], ['walk', at.walk, at['walk end'], 150], ['town', at.town, at['town end'], 150], ['a5', at.a5, at['a5 end'], 250]];
  const back = {};
  for (const j of jobs) if (!j.k && (!j.e || j.e > at.play)) { const o = back[j.l] ||= { n: 0, open: 0, last: 0, ms: 0 }; o.n++; o.ms += j.ms; if (!j.e) o.open++; else o.last = Math.max(o.last, j.e - at.play); }
  console.log('work of no tile after Play (jobs, last finished s after Play, ms, still open at the end): ' + Object.entries(back).sort((x, y) => y[1].ms - x[1].ms).slice(0, 24).map(([l, o]) => `${l} ${o.n}, ${f(o.last / 1000, 0)} s, ${f(o.ms, 0)} ms${o.open ? ', open ' + o.open : ''}`).join(' | '));
  for (const [name, a, b, D] of windows) {
    if (!a || !b) continue;
    const fr = frames.filter((x) => x[0] >= a && x[0] <= b);
    if (fr.length < 2) continue;
    const secs = (b - a) / 1000;
    const run = fr.map((x) => x[3]); const gap = fr.map((x) => x[1]); const script = fr.map((x) => x[2]);
    console.log(`\n--- ${name}: ${f(secs)} s, ${f(fr.length / secs)} frames/s; gap median ${f(pct(gap, 0.5))} p95 ${f(pct(gap, 0.95))} max ${f(Math.max(...gap), 0)}; script a frame median ${f(pct(script, 0.5))} p95 ${f(pct(script, 0.95))} max ${f(Math.max(...script), 0)}`);
    console.log(`jobs a frame median ${f(pct(run, 0.5))} p95 ${f(pct(run, 0.95))} max ${f(Math.max(...run), 0)} ms; ${f(sum(run) / secs, 0)} ms/s; frames with over 5 ms ${f(100 * run.filter((x) => x > 5).length / run.length, 0)} %, over 16 ms ${f(100 * run.filter((x) => x > 16).length / run.length, 1)} %; busy (tile jobs queued) ${f(100 * fr.filter((x) => x[6] > 0).length / fr.length, 0)} % of frames`);
    if (fr[0].length > 20) { const mb = fr.map((x) => x[21] / 1e6); console.log(`uploads: ${f(sum(mb) / secs)} MB/s, a frame p95 ${f(pct(mb, 0.95), 2)} max ${f(Math.max(...mb))} MB; time in the calls ${f(sum(fr.map((x) => x[20])) / secs, 0)} ms/s, max ${f(Math.max(...fr.map((x) => x[20])), 0)} ms a frame`); }
    const worst = fr.reduce((m, x) => (x[7] > m[7] ? x : m));
    console.log(`tile jobs queued: median ${pct(fr.map((x) => x[6]), 0.5)} max ${Math.max(...fr.map((x) => x[6]))}; oldest tile job: median ${f(pct(fr.map((x) => x[7] / 1000), 0.5))} s, max ${f(worst[7] / 1000)} s (${worst[8]}); older than 2 s in ${f(100 * fr.filter((x) => x[7] > 2000).length / fr.length, 0)} % of frames; any job: max ${f(Math.max(...fr.map((x) => x[17])) / 1000)} s (${fr.reduce((m, x) => (x[17] > m[17] ? x : m))[18]})`);

    if (fr[0].length > 24) {
      for (const [i, what] of [[23, 'all'], [25, 'the rule: not passed yet, no decals']]) {
        if (fr[0].length <= i) continue;
        const top = fr.reduce((m, x) => (x[i] > m[i] ? x : m));
        console.log(`K3, oldest tile job within 300 m, ${what}: p95 ${f(pct(fr.map((x) => x[i] / 1000), 0.95))} s, max ${f(top[i] / 1000)} s (${top[i + 1]}), older than 2 s in ${f(100 * fr.filter((x) => x[i] > 2000).length / fr.length, 0)} % of frames`);
      }
    }
    {
      // Second versions (`resize`) are other work, asked for once each time he comes near.
      const runs = new Map();
      for (const j of jobs) if (j.k && j.s >= a && j.s <= b && !/resize/.test(j.l)) { const k = `${j.l}|${j.k}|${j.q ?? ''}`; runs.set(k, (runs.get(k) || 0) + 1); }
      const twice = [...runs].filter(([, n]) => n > 1);
      const by = {}; for (const [k, n] of twice) { const l = k.split('|')[0]; by[l] = (by[l] || 0) + n - 1; }
      console.log(`jobs of a tile begun again: ${twice.length} of ${runs.size}  ${Object.entries(by).map(([l, n]) => l + ' ' + n).join(', ')}; tiles in play without their data, whole run: ${(r.lost || []).length}`);
    }

    // --- tiles by position
    const near = new Map();                       // tile → times
    const step = Math.max(1, Math.floor(fr.length / 3000));
    const pos = fr.filter((_, i) => i % step === 0);
    for (let iz = 0; iz < w.tilesZ; iz++) for (let ix = 0; ix < w.tilesX; ix++) {
      const k = ix + '_' + iz; const [x0, z0] = origin(k);
      let wanted = 0; let inD = 0; let min = Infinity;
      for (const x of pos) { const d = rectD(x[9], x[10], x0, z0, w.tileSize); if (!wanted && d <= r1) wanted = x[0]; if (!inD && d <= D) inD = x[0]; if (d < min) min = d; }
      if (wanted) near.set(k, { x0, z0, wanted, inD, min, fresh: wanted > pos[0][0] + 1 });
    }
    const posAt = (t) => { let lo = 0; let hi = fr.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (fr[m][0] < t) lo = m + 1; else hi = m; } return fr[lo]; };
    const rows = {}; for (const l of TILE) rows[l] = { wait: [], dist: [], never: 0 };
    const all = { wait: [], dist: [] }; let late = 0; let close = 0; const lates = [];
    const enter = (k, t) => { const e = (r.tiles[k] || []).filter((x) => x.in <= t || !t); return e.length ? e[e.length - 1].in : Infinity; };
    for (const [k, n] of near) {
      if (!hasFile.has(k)) continue;
      const base = n.fresh ? n.wanted : 0;
      const ts = TILE.map((l) => first(`${l}|${k}|`, Math.min(n.fresh ? n.wanted - 50 : n.wanted, r.tiles[k]?.filter((x) => x.in <= n.wanted && (!n.fresh || !x.out || x.out > n.wanted)).pop()?.in ?? Infinity)));
      const last = Math.max(...ts);
      if (n.fresh) TILE.forEach((l, i) => { if (ts[i] <= b) { rows[l].wait.push((ts[i] - base) / 1000); const p = posAt(ts[i]); rows[l].dist.push(rectD(p[9], p[10], n.x0, n.z0, w.tileSize)); } else rows[l].never++; });
      if (n.fresh && last <= b) { const p = posAt(last); all.wait.push((last - base) / 1000); all.dist.push(rectD(p[9], p[10], n.x0, n.z0, w.tileSize)); }
      if (n.inD && n.inD > pos[0][0] + 1) { close++; if (last > n.inD) { late++; lates.push([k, f((last - n.inD) / 1000)]); } }
    }
    console.log(`LOD1 of tiles that came into the ring (${[...near.values()].filter((n) => n.fresh).length}): seconds from wanted to done, and how far the player still was`);
    for (const l of TILE) { const x = rows[l]; console.log(`  ${l.padEnd(16)} median ${f(pct(x.wait, 0.5)).padStart(5)} s  p90 ${f(pct(x.wait, 0.9)).padStart(5)}  max ${f(Math.max(0, ...x.wait)).padStart(5)}   distance median ${f(pct(x.dist, 0.5), 0).padStart(4)} m  least ${f(Math.min(...x.dist), 0).padStart(4)}   not done by the end ${x.never}`); }
    console.log(`  whole tile       median ${f(pct(all.wait, 0.5)).padStart(5)} s  p90 ${f(pct(all.wait, 0.9)).padStart(5)}  max ${f(Math.max(0, ...all.wait)).padStart(5)}   distance median ${f(pct(all.dist, 0.5), 0).padStart(4)} m  least ${f(Math.min(...all.dist), 0).padStart(4)}`);
    console.log(`K3: tiles whose LOD1 was not whole when the player came within ${D} m: ${late} of ${close}  ${lates.map((x) => x.join(':')).join(' ')}`);

    // --- quadrants
    const Q = {}; for (const l of [...QUAD, 'shown']) Q[l] = { wait: [], dist: [], never: 0 };
    let early = 0; const held = []; let total = 0; let again = 0; const seenQ = new Set();
    const ev = quads.filter((q) => q[2] === 0 && q[3] >= a && q[3] <= b);
    const half = w.tileSize / 2;
    const missing = [];                           // [label, x0, z0, from, to]
    for (const [k, q, , t] of ev) {
      if (!hasFile.has(k)) continue;
      total++; if (seenQ.has(k + q)) again++; seenQ.add(k + q);
      const off = quads.find((x) => x[0] === k && x[1] === q && x[2] === 1 && x[3] > t)?.[3] ?? Infinity;
      const [tx, tz] = origin(k); const x0 = tx + (q & 1) * half; const z0 = tz + (q >> 1) * half;
      const since = (r.tiles[k] || []).filter((x) => x.in <= t).pop()?.in ?? 0;
      const lod1 = Object.fromEntries(TILE.map((l) => [l.split('.')[0], first(`${l}|${k}|`, since)]));
      let lastShown = 0; let lastQuad = 0;
      for (const l of QUAD) {
        const e = first(`${l}|${k}|${q}`, t); const sys = l.split('.')[0];
        const shown = Math.max(e, lod1[sys] ?? 0);
        lastShown = Math.max(lastShown, shown); if (l !== 'physics.quad') lastQuad = Math.max(lastQuad, e);
        missing.push([l, x0, z0, t, Math.min(shown, off)]);
        if (e <= b && e < off) { const p = posAt(e); Q[l].wait.push((e - t) / 1000); Q[l].dist.push(rectD(p[9], p[10], x0, z0, half)); } else Q[l].never++;
      }
      if (lastShown <= b && lastShown < off) { const p = posAt(lastShown); Q.shown.wait.push((lastShown - t) / 1000); Q.shown.dist.push(rectD(p[9], p[10], x0, z0, half)); } else Q.shown.never++;
      if (lastShown > lastQuad + 1) { early++; if (Number.isFinite(lastShown)) held.push((lastShown - lastQuad) / 1000); }
    }
    console.log(`LOD0 quadrants wanted: ${total}, a second time ${again}. From wanted to done:`);
    for (const l of [...QUAD, 'shown']) { const x = Q[l]; console.log(`  ${l.padEnd(16)} median ${f(pct(x.wait, 0.5)).padStart(5)} s  p90 ${f(pct(x.wait, 0.9)).padStart(5)}  max ${f(Math.max(0, ...x.wait)).padStart(5)}   distance median ${f(pct(x.dist, 0.5), 0).padStart(4)} m  p10 ${f(pct(x.dist, 0.1), 0).padStart(4)} least ${f(Math.min(...x.dist), 0).padStart(4)}   never ${x.never}`); }
    console.log(`  built but hidden behind a missing LOD1: ${early} quadrants, for median ${f(pct(held, 0.5))} s, max ${f(Math.max(0, ...held))} s`);
    // --- holes: share of time with something missing within so many metres
    const share = (test, m) => { let n = 0; for (const x of pos) if (missing.some(([l, x0, z0, s, e]) => test(l) && x[0] >= s && x[0] < e && rectD(x[9], x[10], x0, z0, half) <= m)) n++; return 100 * n / pos.length; };
    const lodShare = (sys, m) => { let n = 0; for (const x of pos) { for (const [k, t] of near) { if (!hasFile.has(k) || rectD(x[9], x[10], t.x0, t.z0, w.tileSize) > m) continue; const since = (r.tiles[k] || []).filter((y) => y.in <= x[0]).pop(); const d = since ? first(`${sys}|${k}|`, since.in) : Infinity; if (d > x[0]) { n++; break; } } } return 100 * n / pos.length; };
    console.log(`share of time with something missing within   40 m  120 m`);
    for (const l of QUAD) console.log(`  LOD0 ${l.padEnd(15)} ${f(share((x) => x === l, 40), 0).padStart(20)} % ${f(share((x) => x === l, 120), 0).padStart(4)} %`);
    for (const l of TILE) console.log(`  LOD1 ${l.padEnd(15)} ${f(lodShare(l, 40), 0).padStart(20)} % ${f(lodShare(l, 120), 0).padStart(4)} %`);

    // --- K3 again, without names of jobs and sizes of rings: a tile or quadrant is not complete while it is not active or any job of it is open
    {
      const open = jobs.filter((j) => j.k && hasFile.has(j.k) && j.t < b && (!j.e || j.e > a)).map((j) => { const [x0, z0] = origin(j.k); const whole = j.q === null || j.q === undefined; return { l: j.l, k: j.k, t: j.t, e: j.e || Infinity, x0: whole ? x0 : x0 + (j.q & 1) * half, z0: whole ? z0 : z0 + (j.q >> 1) * half, s: whole ? w.tileSize : half }; });
      const active = (k, t) => (r.tiles[k] || []).some((x) => x.in <= t && (!x.out || x.out > t));
      const by = {}; let any = 0; let absent = 0; let old = 0; const ages = [];
      const stood = new Set();                                // tiles in work within D m of him while he comes
      for (const x of pos) {
        const now = open.filter((j) => x[0] >= j.t && x[0] < j.e);
        const seen = new Set(); let age = 0;
        for (const j of now) { const d = rectD(x[9], x[10], j.x0, j.z0, j.s); if (d <= 120) seen.add(j.l); if (d <= D) { age = Math.max(age, x[0] - j.t); stood.add(j.k); } }
        for (const l of seen) by[l] = (by[l] || 0) + 1;
        if (seen.size) any++;
        if (age > 2000) old++;
        ages.push(age / 1000);
        for (const [k, n] of near) if (hasFile.has(k) && rectD(x[9], x[10], n.x0, n.z0, w.tileSize) <= 120 && !active(k, x[0])) { absent++; break; }
      }
      console.log(`K3 by open jobs of any kind: within 120 m something open in ${f(100 * any / pos.length)} % of the time, a tile not there at all ${f(100 * absent / pos.length)} %; oldest job within ${D} m: median ${f(pct(ages, 0.5))} p95 ${f(pct(ages, 0.95))} max ${f(Math.max(...ages))} s, over 2 s ${f(100 * old / pos.length)} % of the time; tiles with work open within ${D} m: ${stood.size}`);
      console.log('  by job within 120 m, % of the time: ' + Object.entries(by).sort((x, y) => y[1] - x[1]).map(([l, n]) => `${l} ${f(100 * n / pos.length)}`).join(', '));
    }

    const lot = (r.park || []).filter((x) => x[0] >= a && x[0] <= b);
    if (lot.length) console.log(`parked cars: ${f(pct(lot.map((x) => x[1]), 0.5), 0)} wanted, missing median ${pct(lot.map((x) => x[2]), 0.5)} p90 ${pct(lot.map((x) => x[2]), 0.9)}; one missing within 60 m in ${f(100 * lot.filter((x) => x[3] !== null && x[3] <= 60).length / lot.length, 0)} % of looks`);
    // --- what the jobs cost
    const inW = jobs.filter((j) => j.s >= a && j.s <= b);
    const by = {}; for (const j of inW) { const o = by[j.l] ||= { n: 0, ms: 0, max: 0, cancel: 0, waste: 0, steps: 0 }; o.n++; o.ms += j.ms; o.steps += j.n; o.max = Math.max(o.max, j.max); if (j.end === 'cancel') { o.cancel++; o.waste += j.ms; } }
    const allMs = sum(Object.values(by).map((o) => o.ms));
    console.log(`script of the jobs: ${f(allMs, 0)} ms`);
    for (const [l, o] of Object.entries(by).sort((x, y) => y[1].ms - x[1].ms).slice(0, 18)) console.log(`  ${l.padEnd(20)} ${String(o.n).padStart(4)} jobs ${f(o.ms, 0).padStart(6)} ms ${f(100 * o.ms / allMs, 0).padStart(3)} %   a job ${f(o.ms / o.n).padStart(6)}   slices ${String(o.steps).padStart(5)}  longest ${f(o.max).padStart(5)}   cancelled ${o.cancel} (${f(o.waste, 0)} ms)`);
    const g = got.filter((x) => x[1] >= a && x[1] <= b).map((x) => x[2] - x[1]);
    console.log(`tile files: ${g.length}, asked to decoded median ${f(pct(g, 0.5), 0)} ms, max ${f(Math.max(0, ...g), 0)}; long tasks ${r.long.filter((x) => x[0] >= a && x[0] <= b).length}, longest ${f(Math.max(0, ...r.long.filter((x) => x[0] >= a && x[0] <= b).map((x) => x[1])), 0)} ms`);
  }
}
