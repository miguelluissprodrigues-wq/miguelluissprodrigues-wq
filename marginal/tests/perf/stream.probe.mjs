/**
 * What `stream.drive.mjs` puts into the page before any script: books on every scheduler job (when wanted, first slice, finished or
 * cancelled, slices, script time), every tile (asked for, delivered), every frame (gap, script, jobs, queue, oldest job, position),
 * and a rail that moves the player at an exact speed by the clock. Draw calls are left out while `__sp.draw` is false.
 */
export function probe(draw = false) {
  const now = () => performance.now();
  const sp = window.__sp = { jobs: [], frames: [], tiles: {}, quads: [], long: [], marks: [], draw, on: false, rail: null, frame: 0, spent: 0 };
  // --- the GPU out of the picture
  const P = WebGL2RenderingContext.prototype;
  let tiny = false;                                // core's test drawings of a few pixels decide the tier: they are always carried out
  const viewport = P.viewport;
  P.viewport = function sized(x, y, w, h) { tiny = w <= 8 && h <= 8; viewport.call(this, x, y, w, h); };
  const mute = (o, name) => {
    const f = o[name];
    if (typeof f !== 'function') return;
    o[name] = function muted(...a) { return sp.draw || tiny || (sp.small && /^draw(Arrays|Elements)$/.test(name) && (name === 'drawArrays' ? a[2] : a[1]) <= 6) ? f.apply(this, a) : undefined; };
  };
  for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear', 'clearBufferfv', 'blitFramebuffer', 'generateMipmap']) mute(P, n);
  const get = P.getExtension;
  const seen = new WeakSet();
  P.getExtension = function getExtension(name) {
    const e = get.call(this, name);
    if (e && /multi_draw/i.test(name) && !seen.has(e)) {
      seen.add(e);
      for (const n of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']) mute(e, n);
    }
    return e;
  };
  // --- uploads: [ms, bytes, calls] since the last frame
  sp.up = [0, 0, 0];
  const bytesOf = (a) => { for (const v of a) if (v && typeof v === 'object') return v.byteLength ?? (v.width ? 4 * v.width * v.height : 0); return 0; };
  for (const n of ['bufferData', 'bufferSubData', 'texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D']) {
    const f = P[n];
    P[n] = function upload(...a) {
      const t0 = now();
      const r = f.apply(this, a);
      sp.up[0] += now() - t0; sp.up[2]++;
      sp.up[1] += n === 'bufferSubData' && a[4] ? a[4] * a[2].BYTES_PER_ELEMENT : bytesOf(a);
      return r;
    };
  }
  // --- script time of a frame
  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = (cb) => raf.call(window, (t) => {
    const t0 = now();
    try { cb(t); } finally { sp.spent += now() - t0; }
  });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) sp.long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });

  const install = (g) => {
    const { ctx } = g;
    const s = ctx.scheduler;
    for (const j of s._queue) sp.jobs.push(j.rec = { l: j.label, p: j.priority, k: j.tile ? j.tile.key : null, q: j.q, t: now(), s: 0, e: 0, n: 0, ms: 0, max: 0, end: '', old: 1 });
    for (const t of ctx.stream?.active.values() ?? []) sp.tiles[t.key] = [{ ask: 0, in: 0, out: 0 }];
    const add = s.add;
    s.add = function added(fn, o = {}) {
      const r = add.call(this, fn, o);
      const job = this._queue.find((j) => j.fn === fn && !j.rec);
      if (job) {
        const rec = { l: job.label, p: job.priority, k: job.tile ? job.tile.key : null, q: job.q, t: now(), s: 0, e: 0, n: 0, ms: 0, max: 0, end: '' };
        job.rec = rec;
        sp.jobs.push(rec);
      }
      return r;
    };
    const slice = s._slice;
    s._slice = function sliced(job) {
      const t0 = now();
      if (job.rec && !job.rec.s) job.rec.s = t0;
      slice.call(this, job);
      const d = now() - t0;
      const { rec } = job;
      if (!rec) return;
      rec.n++;
      rec.ms += d;
      if (d > rec.max) rec.max = d;
    };
    const cancel = s._cancel;
    s._cancel = function cancelled(job) { if (job.rec && !job.rec.end) job.rec.end = 'cancel'; cancel.call(this, job); };
    const finish = s._finish;
    s._finish = function finished(job) { if (job.rec && !job.rec.e) { job.rec.e = now(); job.rec.end ||= 'done'; } finish.call(this, job); };
    let last = 0;
    const run = s.run;
    s.run = function ran(ms) {
      const t0 = now();
      if (sp.quota) {                                // ms of jobs a second: the pace of a slower processor without slowing anything else
        sp.credit = Math.min(20, (sp.credit || 0) + ((t0 - last) / 1000) * sp.quota);
        if (sp.credit > 0) run.call(this, Math.min(ms, sp.credit));
        sp.credit -= now() - t0;
      } else run.call(this, ms);
      const t1 = now();
      if (!ctx.stream) return;
      let oldest = null;
      let old2 = null;
      let by300 = null;
      let rule = null;                              // of these without what he has passed and decals: `scheduler.waiting`
      let tile = 0;
      const byP = [0, 0, 0, 0, 0];
      for (const j of this._queue) {
        byP[Math.min(4, j.priority)]++;
        if (!j.rec) continue;
        if (j.tile) { tile++; if (!oldest || j.rec.t < oldest.t) oldest = j.rec; if (j.distance <= 300 && (!by300 || j.rec.t < by300.t)) by300 = j.rec; if (j.distance <= 300 && !j.passed && !((j.q ?? null) !== null && j.priority > 1) && (!rule || j.rec.t < rule.t)) rule = j.rec; }
        if (!old2 || j.rec.t < old2.t) old2 = j.rec;
      }
      const { focus } = ctx.stream;
      sp.frames.push([t1, t0 - last, sp.spent, t1 - t0, ms, this._queue.length, tile, oldest ? t1 - oldest.t : 0, oldest ? oldest.l : '', focus.x, focus.z, ...byP, ctx.stream._wanted, old2 ? t1 - old2.t : 0, old2 ? old2.l : '', ctx.time.paused ? 1 : 0, ...sp.up, by300 ? t1 - by300.t : 0, by300 ? by300.l : '', rule ? t1 - rule.t : 0, rule ? rule.l : '']);
      for (const t of ctx.stream.active.values()) if (!t.data.empty && ctx.world.getTile(t.ix, t.iz) !== t.data) (sp.lost ||= {})[t.key] = 1;
      sp.up[0] = sp.up[1] = sp.up[2] = 0;
      const lot = ctx.systems.traffic?._parking;
      if (lot && t1 - (sp.looked || 0) > 300) {          // parked cars that should stand there and do not: how many, how near
        sp.looked = t1;
        const most = Math.min(lot.order.length, lot.knobs().parked);
        let gone = 0; let near = Infinity;
        for (let i = 0; i < most; i++) { const r = lot.order[i]; if (r.full && !r.item && !r.vehicle) { gone++; if (r.d < near) near = r.d; } }
        (sp.park ||= []).push([t1, most, gone, near]);
      }
      sp.spent = 0;
      last = t0;
    };
    const { events } = ctx;
    events.on('tile:enter', ({ tile }) => { const t = sp.tiles[tile.key] ||= []; t.push({ ask: sp.asked?.[tile.key] || 0, in: now(), out: 0 }); });
    events.on('tile:exit', ({ tile }) => { const t = sp.tiles[tile.key]; if (t?.length) t[t.length - 1].out = now(); });
    events.on('quad:lod', ({ tile, q, lod }) => { sp.quads.push([tile.key, q, lod, now()]); });
    sp.asked = {};
    sp.got = [];
    const wait = setInterval(() => {
      if (!ctx.world) return;
      clearInterval(wait);
      const load = ctx.world.loadTile;
      ctx.world.loadTile = (ix, iz) => {
        const k = ix + '_' + iz;
        const t = now();
        sp.asked[k] = t;
        const p = load(ix, iz);
        p.then(() => sp.got.push([k, t, now()]), () => {});
        return p;
      };
    }, 1);
  };
  if (window.__game) install(window.__game);         // put in later: jobs asked for before are not in the books
  else {
    let game;
    Object.defineProperty(window, '__game', { configurable: true, get: () => game, set(v) { game = v; install(v); } });
  }
  sp.mark = (name) => sp.marks.push([name, now()]);
  /** How slow the thread is just now: ms of a fixed piece of work, [least, median] of 25, one a frame. */
  sp.pace = async () => {
    const all = [];
    const work = new Float64Array(4096);
    for (let i = 0; i < 25; i++) {
      const t0 = now();
      let x = 1;
      for (let k = 0; k < 200000; k++) { x = (x * 16807) % 2147483647; work[k & 4095] += Math.sqrt(x); }
      all.push(now() - t0);
      await new Promise((r) => { raf.call(window, r); });              // timers starve when frames fill the thread
    }
    all.sort((a, b) => a - b);
    return [all[0], all[12]].map((v) => Math.round(v * 100) / 100);
  };

  /**
   * Move the player's vehicle along points at a speed by the clock; resolves at the end or after `seconds`. The body is moved before each
   * step, as a sensor, so that nothing stops it.
   */
  sp.go = (points, kmh, seconds) => new Promise((done) => {
    const { ctx } = window.__game;
    const { player, physics } = ctx.systems;
    const car = player.vehicle;
    const v = kmh / 3.6;
    for (let i = 0; i < car.body.numColliders(); i++) car.body.collider(i).setSensor(true);
    const at = [0];
    for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const all = at[at.length - 1];
    const t0 = now();
    let i = 1;
    sp.rail = () => {
      const t = (now() - t0) / 1000;
      const d = Math.min(all, v * t);
      while (i < points.length - 1 && at[i] < d) i++;
      const [ax, az] = points[i - 1]; const [bx, bz] = points[i];
      const f = (d - at[i - 1]) / Math.max(1e-6, at[i] - at[i - 1]);
      const x = ax + (bx - ax) * f; const z = az + (bz - az) * f;
      const h = Math.atan2(bx - ax, -(bz - az));
      const p = car.body.translation();
      let y = physics.groundAt(x, z, p.y + 1.5);
      if (!Number.isFinite(y)) y = ctx.world.heightAt(x, z);
      const end = d >= all || t > seconds;
      const u = end ? 0 : v;
      car.body.setTranslation({ x, y: y + 0.02, z }, true);
      car.body.setRotation(physics.headingQuat(h), true);
      car.body.setLinvel({ x: Math.sin(h) * u, y: 0, z: -Math.cos(h) * u }, true);
      car.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      if (end) { sp.rail = null; for (let k = 0; k < car.body.numColliders(); k++) car.body.collider(k).setSensor(false); done({ metres: d, seconds: t }); }
    };
  });
  sp.addRail = () => window.__game.ctx._host.addInternal('perf.rail', { fixedUpdate() { if (sp.rail) sp.rail(); if (sp.walk) sp.walk(); } });
}
