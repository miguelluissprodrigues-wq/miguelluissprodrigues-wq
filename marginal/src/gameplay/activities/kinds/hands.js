/** Work for arms and shoulders: crates on the road, a car that needs a push, a boat stuck on the slip. */
import { headingTo, hyp, offset, wrap } from '../places.js';

const at = (p) => ({ x: p.x, y: p.y, z: p.z });

/** Crates in the lane behind a van: he loads them one by one, and every vehicle of his that drives over one makes soup of it. */
export function crates(s, d) {
  const { town, people, cars } = s; const { driver } = people; const { van } = cars; const list = []; let n = 0; let broken = 0; let drop = null; let cry = 1; town.lamps(van); town.sound('clatter', s.place);
  for (let i = 0; i < d.crates; i++) { const q = offset(s.place, ((i * 37) % 5) * 0.42 - 0.9, -2.2 - i * 1.5); const c = s.put('fish', { ...q, y: town.ground(q.x, q.z, s.place.y), heading: s.place.heading + i * 1.3 }); c.use = s.use(c, 'take', () => { if (drop) return; s.join(); c.use.remove(); c.remove(); c.taken = true; drop = town.carry('fish'); town.sound('thump', c); if (!n) s.say('driver', 'more'); }, { r: 2, when: () => !drop && c.alive }); list.push(c); }
  const back = { x: 0, y: 0, z: 0 }; const tail = () => { const p = town.beside(van, 0, -town.tail(van) - 0.5); if (p) Object.assign(back, { x: p.x, y: p.y, z: p.z }); return back; }; tail();
  s.use(back, 'put', () => { drop(); drop = null; n++; town.sound('impact.prop', back, { gain: 0.5 }); check(); }, { r: 2.4, when: () => Boolean(drop) });
  const check = () => { if (n + broken < d.crates) return; if (broken) { s.say('driver', 'angry'); s.end('smashed', { pay: n * 5 }); return; } s.say('driver', 'thanks'); s.end('done', { pay: d.pay, good: true }); };
  s.after(1.2, () => { void driver.face(s.place); });
  return {
    tick(h, me, dist) {
      tail(); if ((cry -= h) <= 0 && !n && !drop) { cry = 9; s.say('driver', 'cue'); town.gesture(driver, 'wave'); } if (!s.joined && dist < 9 && me.foot) s.join();
      if (me.vehicle && Math.abs(me.speed) > 1.2) for (const c of list) if (c.alive && !c.taken) { const dx = c.x - me.x; const dz = c.z - me.z; const f = dx * Math.sin(me.heading) - dz * Math.cos(me.heading); const w = dx * Math.cos(me.heading) + dz * Math.sin(me.heading); const { width } = me.vehicle.spec.dims; if (Math.abs(w) < width / 2 + 0.2 && f > -1.4 && f < 3) { c.use.remove(); c.remove(); broken++; s.join(); town.sound('impact.prop', c); town.sound('splash', c, { gain: 0.4 }); s.say('driver', 'smash'); if (broken >= d.breaks) { s.say('driver', 'angry'); s.end('smashed'); return; } check(); if (s.outcome) return; } }
      if (s.joined || dist < 18) s.aim(drop ? 'into' : 'load', drop ? null : { n, of: d.crates }); if (!van.alive) s.end('left');
    },
    goal: () => (!s.joined ? null : drop ? { ...back, r: 1.5, foot: true } : (() => { const c = list.find((q) => q.alive); return c && { ...at(c), r: 1.5, over: true, foot: true, top: 0.6 }; })()),
    end() { drop?.(); if (van.alive) town.lamps(van, false); },
  };
}

/** He stands behind it and walks: it rolls as long as he keeps at it, and starts after so many metres. A soft bumper does as well. */
export function push(s, d) {
  const { town, cars } = s; const { car } = cars; const { input } = town.ctx; let gone = 0; let cry = 1; let v = 0; let last = town.pose(car); let runs = false; let grunt = 0; const spot = { x: 0, y: 0, z: 0 };
  const { dims } = car.spec; const smoke = town.things.fume(() => { const p = !runs && town.beside(car, 0, dims.wheelbase / 2 + 0.25); return p ? { x: p.x, y: p.y + dims.height * 0.62, z: p.z } : null; }); town.lamps(car); car.setInput({ throttle: 0, brake: 1, handbrake: 0 }); town.sound('cough', town.pose(car));
  return {
    /** Where one stands to push. */ spot, pushing: false,
    tick(h, me, dist) {
      if (!car.alive) { s.end('left'); return; } if (me.vehicle === car) { s.join(); s.end('stolen'); return; } const p = town.pose(car); const b = town.beside(car, 0, -town.tail(car) - 0.45); Object.assign(spot, b); if (runs) return;
      const f = (p.x - last.x) * Math.sin(p.heading) - (p.z - last.z) * Math.cos(p.heading); last = p; if (f > 0 && f < 1) gone += f;
      if ((cry -= h) <= 0) { cry = s.joined ? 12 : 8; s.say('driver', s.joined ? 'go' : 'cue'); if (!s.joined) { town.sound('cough', p); if (dist < 60) town.sound('horn.small', p, { seconds: 0.5, gain: 0.7 }); } }
      const dx = b.x - me.x; const dz = b.z - me.z; const side = Math.abs(dx * Math.cos(p.heading) + dz * Math.sin(p.heading)); const behind = dx * Math.sin(p.heading) - dz * Math.cos(p.heading); const stick = Math.hypot(input.axis?.('moveX') ?? 0, input.axis?.('moveY') ?? 0);
      const on = me.foot && !me.busy && side < dims.width / 2 + 0.15 && behind > -0.75 && behind < 0.8 && stick > 0.3 && Math.cos(wrap(me.heading - p.heading)) > 0.6; this.pushing = on;
      if (on && !s.joined) { s.join(); s.say('driver', 'go'); }
      if (on) { v = Math.min(d.speed, v + h * 0.9); if ((grunt -= h) <= 0) { grunt = 2.2; town.sound('cloth', me); } car.setInput({ brake: 0 }); const l = car.body.linvel(); const now = l.x * Math.sin(p.heading) - l.z * Math.cos(p.heading); if (now < v) { const { x: fx, y: fy, z: fz } = car.forward; car.body.setLinvel({ x: fx * v, y: fy * v + Math.min(l.y - fy * now, 0), z: fz * v }, true); } } else { v = Math.max(0, v - h * 2); if (v === 0) car.setInput({ brake: 0.6 }); }
      if (me.vehicle && !s.joined && f > 0.02 && dist < 8) s.join();
      if (s.joined || dist < 14) s.aim(on || (s.joined && hyp(dx, dz) < 1.6) ? 'push' : 'stand', null, s.joined ? { meter: { label: s.key('do.way'), value: Math.min(gone / d.metres, 1) } } : null);
      if (gone >= d.metres) { runs = true; s.card = null; for (const u of [...s.uses]) u.remove(); town.sound('cough', p); s.after(0.7, () => town.sound('starter.small', town.pose(car) ?? p)); s.after(1.5, () => { car.setInput({ brake: 0, lights: undefined }); s.say('driver', 'thanks'); s.end('done', { pay: d.pay, good: true }); }); }
    },
    goal: () => (s.joined && !runs ? { ...spot, r: 1.1, foot: true } : null), middle: () => (car.alive ? town.pose(car) : s.place),
    impact(vehicle, dv) { if (vehicle === car && dv > 3.2 && !runs) { s.join(); s.say('driver', 'hit'); s.end('hit'); } },
    end() { smoke(); if (car.alive) car.setInput({ brake: 0, throttle: 0, lights: undefined }); },
  };
}

/** The trailer on the slip: by hand, heave after heave, or on a rope behind a vehicle, gently. */
export function slip(s, d) {
  const { town, people } = s; const { fisher } = people; const boat = s.put('boat', { x: s.place.x, z: s.place.z, heading: s.place.heading, y: town.ground(s.place.x, s.place.z, s.place.y) }); const start = { x: boat.x, z: boat.z }; let n = 0; let rest = 0; let cry = 1; let tow = null; let slide = 0; const HITCH = 3.35;
  const stern = { x: 0, y: 0, z: 0 }; const nose = { x: 0, y: 0, z: 0 }; const ends = () => { Object.assign(stern, offset(boat, 0, -2.75), { y: boat.y }); Object.assign(nose, offset(boat, 0, HITCH + 0.3), { y: boat.y }); }; ends();
  const won = () => { s.say('fisher', 'thanks'); s.end('done', { pay: d.pay, good: true }); };
  const shove = s.use(stern, 'push', () => { if (rest > 0) return; s.join(); rest = 0.55; n++; slide += 0.42; town.sound('cloth', stern); town.sound('scrape', boat, { seconds: 0.35, gain: 0.35 }); town.s.player.character?.play?.('aim', { layer: 'upper', fade: 0.1 }); s.after(0.5, () => town.s.player.character?.stop?.({ layer: 'upper', fade: 0.2 })); if (n % 3 === 1) s.say('fisher', 'heave', 1.4); if (n >= d.pushes) { shove.remove(); s.after(0.8, won); } }, { r: 2.3, facing: true, when: () => !tow });
  const hook = s.use(nose, 'hook', () => { const v = town.me().vehicle; if (!v || v.spec.wheels === 2) { town.sound('ui.error'); return; } s.join(); tow = { v, l: hyp(boat.x - town.pose(v).x, boat.z - town.pose(v).z) }; boat.soft(); hook.remove(); shove.remove(); town.sound('door.van', nose); }, { r: 6.5, vehicle: true, when: () => !tow && Boolean(town.me().vehicle) && Math.abs(town.me().speed) < 1 });
  return {
    tick(h, me, dist) {
      rest -= h; if ((cry -= h) <= 0 && !s.joined) { cry = 10; s.say('fisher', 'cue'); town.gesture(fisher, 'wave'); town.sound('whistle', boat, { gain: 0.7 }); } if (!s.joined && dist < 6) s.join();
      if (slide > 0) { const m = Math.min(slide, h * 0.9); slide -= m; const q = offset(boat, 0, m); boat.soft(); boat.move(q.x, town.ground(q.x, q.z, boat.y), q.z, boat.heading); ends(); }
      if (tow) {
        const { v } = tow; const p = town.pose(v); if (!p || me.vehicle !== v) { s.end(p ? 'left' : 'broken'); return; } const back = town.beside(v, 0, -town.tail(v) - 0.25); let dx = back.x - boat.x; let dz = back.z - boat.z; const l = hyp(dx, dz); const pull = l - HITCH;
        if (pull > 0) { dx /= l; dz /= l; const want = headingTo(dx, dz); const turn = wrap(want - boat.heading); boat.move(boat.x + dx * pull, town.ground(boat.x + dx * pull, boat.z + dz * pull, boat.y), boat.z + dz * pull, wrap(boat.heading + Math.max(-1, Math.min(1, turn * 4 * h * Math.min(1, Math.abs(me.speed)))))); ends(); }
        const way = hyp(boat.x - start.x, boat.z - start.z); s.aim('tow', null, { meter: { label: s.key('do.way'), value: Math.min(way / d.tow, 1) } }); if (Math.abs(me.speed) > 7.5) { s.say('fisher', 'fast'); town.sound('pop', nose); s.end('broken'); return; } if (way >= d.tow) won(); return;
      }
      if (s.joined || dist < 14) { if (n) s.aim('push', null, { meter: { label: s.key('do.way'), value: n / d.pushes } }); else s.aim('help'); }
    },
    goal: () => (!s.joined || tow ? null : town.me().foot ? { ...stern, r: 1.3, foot: true } : { ...nose, r: 3 }), middle: () => boat, end() { town.s.player.character?.stop?.({ layer: 'upper', fade: 0.2 }); },
  };
}
