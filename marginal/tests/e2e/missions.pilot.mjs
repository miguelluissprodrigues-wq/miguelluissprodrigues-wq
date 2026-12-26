/**
 * Who plays the missions in the tests: `pilot` runs in the page (option `init` of `lib/browser.mjs`) and makes `window.__pilot`. No test by itself: run alone, it does nothing.
 * On foot and for every button he uses the player's own input (`ctx.input`) and follows the way that is drawn on the map. At the wheel a driver of `traffic` (`spawnScripted` on the player's
 * vehicle) takes the same vehicle along the streets to the present goal, by the rules, or fast when he is hunted; with `hands: true` the pilot steers it himself with the player's pedals, less well.
 */
export function pilot() {
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)); const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const axes = {}; const edges = new Set(); const held = new Set(); let ctx; let g; let stuck = 0; let back = 0; let side = 1; let frame = 0; let press = 0; let took = 0;
  const self = window.__pilot = {
    hands: false, hired: null,
    /** A step at which he drives on although he should stand; the anchors he flees to instead of the usual ones. */ past: null, goals: null,
    /** Rougher or gentler: m/s² sideways, km/h at most. */ grip: 3.6, top: 52, log: [],
    take() {
      g = window.__game; ctx = g.ctx; const { input } = ctx; ctx.events.on('vehicle:impact', ({ vehicle, other, impulse, point }) => { if (vehicle === ctx.systems.player.vehicle && self.log.length < 40) self.log.push(`${(impulse / vehicle.mass).toFixed(1)} ${other?.kind} ${other?.entity?.type ?? other?.type ?? other?.id ?? ''} (${point?.x?.toFixed(0)},${point?.z?.toFixed(0)})`); });
      for (const name of ['axis', 'down', 'pressed']) { const real = input[name].bind(input); input[name] = name === 'axis' ? (n) => axes[n] ?? real(n) : name === 'down' ? (n) => held.has(n) || real(n) : (n) => edges.has(n) || real(n); }
    },
    press(name) { edges.add(name); g.step(1); edges.clear(); },
    free() { for (const k of Object.keys(axes)) delete axes[k]; held.clear(); },
    async frames(n = 2) { g.step(1); edges.clear(); g.step(n - 1); frame += n; if (frame % 20 < n) await g.settle(); else await null; },
    /** While the game loads a place, the browser needs time of its own, or no file ever arrives. */ async loading() { g.step(1); await new Promise((ok) => { setTimeout(ok, 15); }); },
    /** Frames until something holds. */ async until(test, seconds) { for (let t = 0; t < seconds; t += 1 / 30) { if (test()) return true; while (ctx.time.paused && !test()) await self.loading(); await self.frames(2); } return false; },
    /** Walk to who has the job, and take it. */
    async begin(id) {
      const m = g.cmd['missions.state'](); if (!m.waiting.includes(id)) throw new Error(`${id} does not wait: ${JSON.stringify(m)}`);
      await self.frames(4); const at = g.cmd['missions.offers']().find((q) => q.id === id); if (!at) throw new Error('no marker of the offer');
      const p = ctx.systems.player.position; if (ctx.systems.player.vehicle) ctx.systems.player.leave();
      if (Math.hypot(at.x - p.x, at.z - p.z) > 150) { const c = self.before(at, 22); await g.teleport(c.x, c.z, 0, c.y); } await self.until(() => ctx.systems.player.state === 'foot', 5);
      for (let i = 0; i < 2400 && !g.cmd['missions.state']().current; i++) { const d = self.walk({ x: at.x, z: at.z, r: 1.2 }); if (d < 2.4 && ctx.systems.player.prompt?.key === 'missions.start' && i % 20 === 0) { self.free(); edges.add('interact'); } await self.frames(2); edges.clear(); }
      self.free(); if (!g.cmd['missions.state']().current) throw new Error('nobody gave him the job');
    },
    /** A place on the footpath to somewhere, so many metres before it. */
    before(at, metres) {
      const { paths } = ctx.world; const p = ctx.systems.player.position; const way = paths.route({ x: p.x, z: p.z }, { x: at.x, z: at.z }); if (!way) return { x: at.x, z: at.z + 5 };
      const l = paths.routeLine(way); let i = l.length / 2 - 1; let left = metres; let x = l[2 * i]; let z = l[2 * i + 1];
      while (i > 0 && left > 0) { const dx = l[2 * i - 2] - l[2 * i]; const dz = l[2 * i - 1] - l[2 * i + 1]; const d = Math.hypot(dx, dz); const t = d ? Math.min(left / d, 1) : 1; x = l[2 * i] + dx * t; z = l[2 * i + 1] + dz * t; left -= d; i--; }
      return { x, z, y: ctx.world.heightAt(x, z) };
    },
    /** On foot, a step towards it. @returns {number} metres left */
    walk(to) {
      const p = ctx.systems.player.position; const line = to.line; let x = to.x; let z = to.z; const d = Math.hypot(x - p.x, z - p.z);
      if (line && line.length > 3 && d > 6) {
        // The nearest point of the line, and from there a few metres on.
        const n = line.length / 2; let best = Infinity; let at = 0; let t = 0;
        for (let i = 0; i < n - 1; i++) { const ax = line[2 * i]; const az = line[2 * i + 1]; const dx = line[2 * i + 2] - ax; const dz = line[2 * i + 3] - az; const l = dx * dx + dz * dz || 1; const u = clamp(((p.x - ax) * dx + (p.z - az) * dz) / l, 0, 1); const q = Math.hypot(ax + dx * u - p.x, az + dz * u - p.z); if (q < best) { best = q; at = i; t = u; } }
        let run = -t * Math.hypot(line[2 * at + 2] - line[2 * at], line[2 * at + 3] - line[2 * at + 1]); while (at < n - 1) { const l = Math.hypot(line[2 * at + 2] - line[2 * at], line[2 * at + 3] - line[2 * at + 1]); if (run + l >= 3) { const u = l ? (3 - run) / l : 0; x = line[2 * at] + (line[2 * at + 2] - line[2 * at]) * u; z = line[2 * at + 1] + (line[2 * at + 3] - line[2 * at + 1]) * u; break; } run += l; at++; }
        if (at >= n - 1) { x = line[2 * n - 2]; z = line[2 * n - 1]; if (Math.hypot(x - p.x, z - p.z) < 1.5) { x = to.x; z = to.z; } }
      }
      let dir = Math.atan2(x - p.x, -(z - p.z)); const slow = Math.hypot(p.x - (self.lx ?? 0), p.z - (self.lz ?? 0)) < 0.012; self.lx = p.x; self.lz = p.z; stuck = slow ? stuck + 1 : Math.max(0, stuck - 2);
      if (stuck > 12) { side = -side; stuck = 0; back = 22 + Math.round(12 * (took++ % 3)); } if (back > 0) { back--; dir += side * 1.3; }
      // Round what stands before him: the first of these ways that is free for two metres, the side of last time first.
      const { physics } = ctx.systems; const mask = physics.GROUPS.VEHICLE | physics.GROUPS.STATIC | physics.GROUPS.PROP; const open = (a) => [0.35, 0.9].every((y) => [-0.32, 0.32].every((w) => !physics.raycast({ x: p.x + Math.cos(a) * w, y: p.y + y, z: p.z + Math.sin(a) * w }, { x: Math.sin(a), y: 0, z: -Math.cos(a) }, Math.min(1.8, d), mask)));
      if (back <= 0) for (const o of [0, 0.4, 0.8, 1.2, 1.6, 2.1]) { if (open(dir + side * o)) { dir += side * o; break; } if (o && o < 1.3 && open(dir - side * o)) { side = -side; dir += side * o; break; } }
      const yaw = g.cmd['player.state']().yaw; const push = d < 3 ? 0.5 : 1; axes.moveY = Math.cos(wrap(dir - yaw)) * push; axes.moveX = Math.sin(wrap(dir - yaw)) * push; if (d > 40) held.add('sprint'); else held.delete('sprint');
      return d;
    },
    /** At the wheel, along the line. `careful: false`: does not brake for what stands before him, only steers round it. */
    drive(line, goal, r) {
      const v = ctx.systems.player.vehicle; const p = v.body.translation(); const h = ctx.systems.player.heading; const speed = v.state.speed; const n = line ? line.length / 2 : 0; const { physics } = ctx.systems;
      const left = Math.hypot(goal.x - p.x, goal.z - p.z); let tx = goal.x; let tz = goal.z; let vmax = self.top / 3.6;
      if (n > 1) {
        let best = Infinity; let at = 0; for (let i = 0; i < Math.min(n - 1, 60); i++) { const l = Math.hypot(line[2 * i] - p.x, line[2 * i + 1] - p.z); if (l < best) { best = l; at = i; } }
        const look = 3.5 + Math.max(speed, 0) * 0.42; let run = 0; let i = at; while (i < n - 1 && run < look) { run += Math.hypot(line[2 * i + 2] - line[2 * i], line[2 * i + 3] - line[2 * i + 1]); i++; } tx = line[2 * i]; tz = line[2 * i + 1];
        // Bends ahead: how much the way turns over some metres.
        let s = 0; const reach = 12 + (speed * speed) / 5;
        for (let k = Math.max(at, 1); k < n - 1 && s < reach; k++) {
          const ax = line[2 * k] - line[2 * k - 2]; const az = line[2 * k + 1] - line[2 * k - 1]; let q = k + 1; let l = 0; while (q < n - 1 && l < 7) { l += Math.hypot(line[2 * q] - line[2 * q - 2], line[2 * q + 1] - line[2 * q - 1]); q++; }
          const bx = line[2 * q] - line[2 * q - 2]; const bz = line[2 * q + 1] - line[2 * q - 1]; const turn = Math.abs(wrap(Math.atan2(bx, -bz) - Math.atan2(ax, -az))); const radius = Math.max(l, 5) / Math.max(turn, 0.02); const can = Math.sqrt(self.grip * Math.max(radius, 5)); vmax = Math.min(vmax, Math.sqrt(can * can + 2 * 2.6 * s)); s += Math.hypot(ax, az);
        }
      }
      if (goal.stop !== false) vmax = Math.min(vmax, Math.sqrt(2 * 2.2 * Math.max(left - r * 0.45, 0)));
      let off = wrap(Math.atan2(tx - p.x, -(tz - p.z)) - h);
      // Somebody before him: three rays.
      const { dims } = v.spec; const nose = dims.length / 2; const ox = p.x + Math.sin(h) * nose; const oz = p.z - Math.cos(h) * nose; let gap = Infinity; let evade = 0;
      for (const s of [-1.02, -0.68, -0.34, 0, 0.34, 0.68, 1.02]) { const x = ox + Math.cos(h) * s; const z = oz + Math.sin(h) * s; const a = h + clamp(off, -0.35, 0.35); const hit = physics.raycast({ x, y: p.y + 0.75, z }, { x: Math.sin(a), y: 0, z: -Math.cos(a) }, 26, physics.GROUPS.VEHICLE | physics.GROUPS.STATIC | physics.GROUPS.CHARACTER, { exclude: v.body }); if (!hit) continue; gap = Math.min(gap, hit.distance); if (s && hit.distance < 10) evade -= Math.sign(s) * (1 - hit.distance / 10) * 0.3; }
      off += clamp(evade, -0.5, 0.5);
      if (self.careful !== false && gap < 26) vmax = Math.min(vmax, Math.sqrt(2 * 3 * Math.max(gap - 3.2, 0)));
      // Who crosses his way within the next two and a half seconds is let through.
      const a = h + clamp(off, -0.4, 0.4); if (speed > 1) for (const c of ctx.systems.traffic?.carsNear(p.x, p.z, 45) ?? []) {
        if (c.vehicle === v) continue; const dx = c.x - p.x; const dz = c.z - p.z; if (dx * Math.sin(h) - dz * Math.cos(h) < 1) continue;
        for (let t = 0.3; t < 2.6; t += 0.3) { const x = dx + Math.sin(c.heading) * c.speed * t - Math.sin(a) * speed * t; const z = dz - Math.cos(c.heading) * c.speed * t + Math.cos(a) * speed * t; const along = x * Math.sin(a) - z * Math.cos(a); const across = x * Math.cos(a) + z * Math.sin(a); if (Math.abs(along) < 5.4 && Math.abs(across) < 2.1) { vmax = Math.min(vmax, Math.max(0, speed * (t - 0.6) / 2.4)); break; } }
      }
      const still = Math.abs(speed) < 0.5; stuck = still ? stuck + 1 : 0; if (stuck > (gap < 26 ? 260 : 90) && back <= 0) { back = 70; side = -side; stuck = 0; }
      if (back > 0) { back--; axes.throttle = 0; axes.brake = 0.7; axes.steer = clamp(-off * 2, -1, 1) || side; return left; }
      if (Math.abs(off) > 1.9 && n > 1) { axes.throttle = 0.35; axes.brake = 0; axes.steer = Math.sign(off); if (gap < 3) back = 60; return left; }
      const want = vmax - speed; axes.throttle = want > 0 ? clamp(want * 0.35, 0, 0.75) : 0; axes.brake = want < -0.6 ? clamp(-want * 0.16, 0.05, 1) : 0; axes.steer = clamp(off * (2.4 - Math.min(speed, 20) * 0.055), -1, 1);
      if (vmax < 0.6) { axes.throttle = 0; axes.brake = still ? 0 : 0.5; }
      return left;
    },
    /** What the present step wants, until another step, a failure, the end, or the time is up. */
    async go({ seconds, talk = false, order = null }) {
      const at = () => { const c = g.cmd['missions.state']().current; return c ? `${c.id}.${c.step}.${c.state}` : ''; }; const from = at(); const out = { seconds: 0, words: 0 }; let lastTalk = null; let waited = 0; let spot = null; let mine = -1;
      const { player } = ctx.systems; stuck = 0; back = 0; press = -9;
      while (out.seconds < seconds && at() === from) {
        if (talk && ctx.input.context === 'dialog') { out.talks = true; break; }
        if (ctx.time.paused) { self.free(); await self.loading(); continue; }
        const s = g.cmd['missions.state'](); edges.clear(); const t = s.target; const guide = ctx.debug.cmd['missions.way']?.() ?? null; const v = player.vehicle; const p = player.position;
        if (ctx.input.context === 'dialog') { self.free(); if (out.seconds - (lastTalk ?? -9) > (self.haste ?? 1.2)) { lastTalk = out.seconds; edges.add('confirm'); out.words++; } } else if (player.state === 'busy') self.free();
        else if (order && v) { const c = ctx.systems.vehicles.list.find((q) => q.missionKey === order.key); if (c?.alive) self.hunt(v, c, order); }
        else if ((!t && v && s.current?.step !== 'lose' && s.hud?.meter?.label !== 'missions.meter.lead' && s.hud?.text !== 'missions.do.boxed' && self.past !== s.current?.step) || (v && t?.over && t.straight && t.r < 2)) { self.fire(); self.free(); if (Math.abs(v.state.speed) > 0.6) axes.brake = 0.5; } else if (!t && v) { const run = self.flee(); if (self.hands) self.drive(run.line, run, 1); else self.hire(v, run, 1, { speed: self.fast ?? 95, lawful: false }); } else if (!t) self.free();
        else if (t.foot || (!v && t.r > 0) || (v && s.hud?.text === 'missions.do.out')) {
          if (v) { self.fire(); self.free(); if (Math.abs(v.state.speed) > 0.6) axes.brake = 0.8; else if (out.seconds - press > 1.5) { press = out.seconds; edges.add('enterExit'); } } else {
            const wants = s.current && t.over && t.r === 2.5; const d = self.walk({ x: t.x, z: t.z, line: guide });
            const { prompt } = player; if (wants && d < 5 && prompt?.action === 'enterExit' && out.seconds - press > 1.5) { press = out.seconds; self.free(); edges.add('enterExit'); }
            if (prompt?.action === 'interact' && /^missions\.use/.test(prompt.key) && out.seconds - press > 0.7) { press = out.seconds; edges.add('interact'); }
          }
        } else if (v) {
          // The driver of the traffic waits in a jam for ever, or backs and comes on again; a player would go round. After 90 s within the same 8 m (a queue at a crossing may take one) he takes the wheel himself, for 20 s.
          if (!spot || Math.hypot(p.x - spot.x, p.z - spot.z) > 8) { spot = { x: p.x, z: p.z }; waited = 0; } else waited += 1 / 30; if (waited > 90 && self.hired) { self.fire(); mine = out.seconds + 20; waited = 0; (out.jams ??= []).push({ x: Math.round(p.x), z: Math.round(p.z), cars: g.cmd['traffic.at'](p.x, p.z, 40), people: (ctx.systems.peds?.list ?? []).filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 40).map((q) => [q.x.toFixed(1), q.z.toFixed(1), q.state].join(' ')) }); }
          if (self.hands || out.seconds < mine) { self.careful = false; self.drive(guide, t, t.r || 14); } else self.hire(v, t, t.r || 14, { speed: self.top, lawful: true });
        }
        g.step(1); edges.clear(); g.step(1); frame += 2; out.seconds += 1 / 30; if (frame % 24 < 2) { await g.settle(); await new Promise((ok) => { setTimeout(ok, 1); }); }   // time of its own for the browser: a file that is asked for before the pause would never arrive
      }
      edges.clear(); self.free(); self.fire(); const s = g.cmd['missions.state'](); const m = s.notes; const p = player.position; return { ...out, blows: self.log.splice(0), seconds: Math.round(out.seconds), notes: m, at: [Math.round(p.x), Math.round(p.z)], health: player.vehicle ? Math.round(player.vehicle.state.health * 100) / 100 : null };
    },
    /** The driver of the traffic at the player's wheel. */
    hire(v, t, r, o) {
      const { traffic } = ctx.systems; const key = `${Math.round(t.x / 6)},${Math.round(t.z / 6)}`; let q = self.hired;
      if (q && (q.v !== v || !q.d.alive)) { self.fire(); q = null; }
      const p = v.body.translation(); if (t.stop !== false && Math.hypot(t.x - p.x, t.z - p.z) < r * 0.8) { self.fire(); axes.throttle = 0; axes.brake = Math.abs(v.state.speed) > 0.5 ? 0.6 : 0; return; }
      if (!q) { q = self.hired = { v, d: traffic.spawnScripted(v, { x: p.x, z: p.z, y: p.y, heading: ctx.systems.player.heading }), key: '' }; }
      if (q.key !== key || q.again) { q.key = key; q.again = false; const mine = q; q.d.driveTo({ x: t.x, z: t.z }, o).then((ok) => { if (self.hired === mine && mine.key === key) setTimeout(() => { mine.again = !ok; }, 0); }); }
    },
    /** The driver of the traffic after a certain vehicle: `{ key, gap, speed }` stays behind it, `{ key, ram: true }` runs into it. */
    hunt(v, c, { gap, ram, speed = 90 }) {
      const { traffic } = ctx.systems; let q = self.hired; if (q && (q.v !== v || !q.d.alive || q.key !== 'hunt')) { self.fire(); q = null; }
      if (!q) { const p = v.body.translation(); q = self.hired = { v, d: traffic.spawnScripted(v, { x: p.x, z: p.z, y: p.y, heading: ctx.systems.player.heading }), key: 'hunt' }; if (ram) q.d.ram(c, { speed }); else q.d.follow(c, { gap, speed }); }
    },
    fire() { const q = self.hired; self.hired = null; if (q?.d.alive) q.d.release(); },
    /** Away from them: a far place on the streets, another one when he comes near it. */
    flee() {
      const { world } = ctx; const p = ctx.systems.player.position; const now = performance.now(); if (self.to && Math.hypot(self.to.x - p.x, self.to.z - p.z) > 90 && self.to.line) { const l = self.to.line; let best = Infinity; let at = 0; for (let i = 0; i < l.length / 2; i++) { const d = Math.hypot(l[2 * i] - p.x, l[2 * i + 1] - p.z); if (d < best) { best = d; at = i; } } if (best < 25) return { ...self.to, line: l.slice(2 * at), stop: false }; }
      const goals = (self.goals ?? ['meet.alcabideche_square', 'meet.drop_square', 'meet.station', 'meet.estoril_gardens', 'meet.guincho_dunes']).map((id) => world.anchor(id)).filter((a) => a && Math.hypot(a.x - p.x, a.z - p.z) > 700); const a = goals[took++ % goals.length]; void now;
      const way = world.roads.route({ x: p.x, z: p.z, heading: ctx.systems.player.heading }, { x: a.x, z: a.z }) ?? world.roads.route({ x: p.x, z: p.z }, { x: a.x, z: a.z }); self.to = { x: a.x, z: a.z, line: way ? world.roads.routeLine(way) : null }; return { ...self.to, stop: false };
    },
  };
}
