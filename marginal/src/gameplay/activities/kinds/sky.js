/** Fireworks over the bay, and the last battery. */
import { offset } from '../places.js';

export function fireworks(s, d) {
  const { town, people, rng } = s; const { master } = people; const { world } = town.ctx; const fire = town.things.fire(town.sparks); const from = over(world, s.place); let next = 3; let state = 'show'; let near = 0; let finale = 0; let use = null; let left = 40; let shots = 0;
  const spot = town.places.near(...((q) => [q.x, q.z])(offset(s.place, 5.5, 1.5)), { reach: 4 }) ?? offset(s.place, 2, 0.5); const box = s.put('mortar', { ...spot, heading: s.place.heading }); const toward = { x: from.x, z: from.z }; for (const a of Object.values(people)) void a.face(toward); s.after(2.5, () => s.say('master', 'cue'));
  const shot = (big) => { const u = rng.next() * 6.28; const r = rng.next() * 45; fire.launch(from.x + Math.sin(u) * r, from.y, from.z + Math.cos(u) * r, big); shots++; };
  s.offs.push(() => { town.leaving.push({ tick: () => { if (fire.alive) return false; if (town.things.sky === fire && !s.again) fire.remove(); return true; } }); });
  return {
    get shots() { return shots; },
    tick(h, me, dist) {
      if (dist < d.near) { near += h; if (near > 6) s.join(); } next -= h;
      if (state === 'show') { if (next <= 0) { next = rng.next() < 0.3 ? 0.25 : 0.7 + rng.next() * 1.1; shot(rng.next() < 0.15); } if (s.joined) s.aim('watch'); if (s.t > d.show && (s.joined || s.t > 2 * d.show)) { state = 'dud'; s.say('master', 'dud'); town.sound('empty', master.position); use = s.use(box, 'light', () => { use.remove(); s.join(); state = 'finale'; finale = 8; next = 0.8; town.sound('puff', box, { gain: 1.3 }); }, { r: 2.2 }); } return; }
      if (state === 'dud') { left -= h; if (s.joined || dist < 40) s.aim('light', null, { timer: left }); if (left <= 0) { s.say('master', 'end'); s.end(s.joined ? 'watched' : 'dud'); } return; }
      finale -= h; s.aim('watch'); if (next <= 0 && finale > 0) { next = 0.28; shot(true); } if (finale < -2.5) { s.say('master', 'thanks'); s.end('done', { pay: d.pay, good: true }); }
    },
    goal: () => (state === 'dud' && s.joined ? { x: box.x, y: box.y, z: box.z, r: 1.3, foot: true, over: true, top: 0.9 } : null),
  };
}
/** Over the water, where most of it lies open before the crowd: a place 130 to 230 m out. */
export function over(world, p) {
  const { sea } = world.ids.surface; const wet = (x, z) => world.surfaceAt(x, z) === sea || world.heightAt(x, z) < 0.2; let best = null; let most = -1;
  for (let k = 0; k < 24; k++) { const u = (k * Math.PI) / 12; let n = 0; for (let r = 60; r <= 260; r += 25) if (wet(p.x + Math.sin(u) * r, p.z - Math.cos(u) * r)) n++; const on = wet(p.x + Math.sin(u) * 180, p.z - Math.cos(u) * 180); if (on && n > most) { most = n; best = u; } }
  const u = best ?? p.heading ?? 0; const r = 165; const q = { x: p.x + Math.sin(u) * r, z: p.z - Math.cos(u) * r }; return { ...q, y: Math.max(world.heightAt(q.x, q.z), 0.3), wet: best !== null };
}
