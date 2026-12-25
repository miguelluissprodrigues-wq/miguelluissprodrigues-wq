/** At the wheel: a challenge at the lights, somebody else's chase, a stunt for the camera. */
import { headingTo, hyp, offset, wrap } from '../places.js';

const at = (p) => ({ x: p.x, y: p.y, z: p.z });

/** She comes up from behind, stops beside him at the lights, and names a stake. Both have the same way to go. */
export function challenge(s, d) {
  const { town, drivers, cars, rng } = s; const { world } = town.ctx; const { rival } = cars; const driver = drivers.rival; let state = 'come'; let wait = 0; let goal = null; let count = 3; let since = 0; let cry = 0;
  const anchors = () => { const me = town.me(); const list = []; for (const id of Object.keys(PLACES_TO)) { const a = world.anchor(id); if (!a) continue; const m = hyp(a.x - me.x, a.z - me.z); if (m < d.length[0] * 0.6 || m > d.length[1]) continue; const w = town.way({ x: me.x, z: me.z }, a); if (!w || w.metres < d.length[0] || w.metres > d.length[1] * 1.5) continue; const ahead = Math.cos(wrap(headingTo(a.x - me.x, a.z - me.z) - me.heading)); list.push({ id, a, score: ahead + rng.next() * 0.4 - Math.abs(w.metres - 1100) / 1500 }); } list.sort((p, q) => q.score - p.score); return list[0] ?? null; };
  const talk = async () => {
    state = 'card'; s.join(); driver.stop(); goal = anchors(); if (!goal) { s.end('off'); return; } town.ctx.events.emit('speech', { kind: 'happening', speaker: s.name('rival'), key: s.key('ask'), card: true, talk: { get done() { return !town.card.open; } } }); const yes = await town.card.ask({ name: s.name('rival'), text: s.key('ask'), answers: [{ id: 'yes', text: s.key('yes') }, { id: 'no', text: s.key('no') }] }); if (s.outcome) return; if (yes !== 'yes') { s.say('rival', 'no'); s.end('refused'); return; }
    state = 'ready'; count = 3.99;
  };
  const spot = { ...town.pose(rival) }; const door = s.use(spot, 'ask', () => { door.remove(); void talk(); }, { r: 11, vehicle: true, priority: 3, when: () => state === 'come' && Boolean(town.me().vehicle) });
  void driver.follow(town.me().vehicle ?? town.s.player.position, { gap: 6, speed: 75 });
  return {
    leave: Infinity,
    tick(h, me, dist) {
      if (!rival.alive || rival.state.wrecked) { s.end('off'); return; } const p = town.pose(rival); Object.assign(spot, p); dist = hyp(p.x - me.x, p.z - me.z); wait -= h; since += h; cry -= h;
      if (state === 'come') { if (!me.vehicle || dist > 260) { s.end('off'); return; } if (dist < 24 && cry <= 0) { cry = 11; s.say('rival', 'cue'); town.sound('horn.sport', p, { seconds: 0.35 }); town.sound('horn.sport', p, { seconds: 0.5, delay: 0.5 }); s.join(); } if (s.joined) s.aim('stop'); if (s.t > d.wait) s.end('off'); return; }
      if (state === 'ready') { count -= h; const n = Math.floor(count); if (n !== wait) { wait = n; town.sound('ui.move'); } s.aim('ready', { n: Math.max(n, 1) }); if (count <= 1) { state = 'race'; since = 0; town.sound('ui.confirm'); s.say('rival', 'go', 1.4); void driver.driveTo({ x: goal.a.x, z: goal.a.z }, { speed: d.speed, lawful: false }); } return; }
      if (state !== 'race') return; s.aim('race', { place: town.placeName(goal.id) }); const mine = hyp(goal.a.x - me.x, goal.a.z - me.z); const hers = hyp(goal.a.x - p.x, goal.a.z - p.z);
      if (mine < 22 && me.vehicle) { s.say('rival', 'won'); town.sound('ui.passed'); s.end('won', { pay: d.pay, good: true }); } else if (hers < 24 || driver.arrived) { town.spend(d.stake, 'activity', true); s.say('rival', 'lost'); s.end('lost'); } else if (!me.vehicle && since > 25) s.end('left'); else if (driver.order === 'idle' && since > 3) { since = 0.1; void driver.driveTo({ x: goal.a.x, z: goal.a.z }, { speed: d.speed, lawful: false }); }
    },
    goal: () => (state === 'race' || state === 'ready' ? { ...at(goal.a), r: 20 } : null), middle: () => town.me(),
  };
}
/** Where a race may end. */
const PLACES_TO = Object.fromEntries(['meet.station', 'meet.boca', 'meet.view_guia', 'meet.monte_view', 'meet.estoril_gardens', 'meet.drop_square', 'meet.sprint_start', 'meet.sprint_finish', 'meet.deliver_marina', 'meet.vans_3', 'meet.alcabideche_square', 'meet.view_parede', 'meet.view_pedra_do_sal', 'meet.beach_guincho', 'meet.view_raso', 'meet.deliver_bicesse', 'meet.drop_layby', 'activity.taxi_estoril'].map((id) => [id, true]));

/** A runner and the police behind him come past. One may stop him, take what he throws away, or watch. */
export function chase(s, d) {
  const { town, drivers, cars } = s; const { runner, patrol } = cars; const { world } = town.ctx; let state = 'come'; let still = 0; let sack = null; let near = Infinity; let cry = 0; let hit = 0; let own = false; let lost = 0;
  drivers.patrol.siren = true; void drivers.patrol.follow(runner, { gap: 9, speed: 95 });
  const run = () => { const me = town.me(); const e = world.roads.nearestEdge(me.x, me.z, { connected: true, maxDist: 80 }); const q = e && world.roads.pointAlong(e.edge, e.s); return q ? { x: q[0], z: q[1] } : { x: me.x, z: me.z }; }; const to = run(); void drivers.runner.driveTo(to, { speed: 88, lawful: false });
  const flee = () => { state = 'past'; drivers.runner.flee(town.me(), { speed: 95 }); };
  return {
    leave: Infinity, middle: () => (sack?.alive ? sack : town.pose(runner) ?? s.place),
    tick(h, me) {
      const p = town.pose(runner); const q = town.pose(patrol); if (!p) { s.end('past'); return; } const dist = hyp(p.x - me.x, p.z - me.z); near = Math.min(near, dist); if ((cry -= h) <= 0 && q && hyp(q.x - me.x, q.z - me.z) < 60) { cry = 12; town.say(q, s.name('patrol'), s.key('say.cue')); }
      if (state === 'come' && (dist < 26 || drivers.runner.order === 'idle')) flee(); if (state === 'past' && drivers.runner.order === 'idle' && still < 0.5) drivers.runner.flee(me, { speed: 95 });
      if (!sack && !own && dist < 34 && Math.abs(runner.state.speed) > 3 && state === 'past') { const b = offset(p, 1.6, -1.5); sack = s.put('sack', { ...b, y: p.y, heading: p.heading }, true); town.sound('thump', b); const u = s.use(sack, 'take', () => { u.remove(); sack.remove(); s.join(); me = town.me(); const c = town.pose(patrol); const seen = c && hyp(c.x - me.x, c.z - me.z) < 45; if (seen) { s.say('patrol', 'seen'); town.crime('bagTheft', me, true); } s.end(seen ? 'seen' : 'loot', { pay: d.loot, good: !seen }); }, { r: 2.3 }); }
      if (sack?.alive && hyp(sack.x - me.x, sack.z - me.z) < 45) s.aim('loot'); else if (dist < 70) s.aim('block'); else s.card = null;
      still = Math.abs(runner.state.speed) < 1.3 || runner.state.wrecked ? still + h : 0; if (hit > 0) hit -= h; if (me.vehicle && dist < 9) own = true;
      if (still > 2.4 && (own || hit > 0) && dist < 40) { s.join(); drivers.runner.stop(); drivers.patrol.stop(); s.say('patrol', 'thanks'); s.end('done', { pay: d.pay, good: true }); return; }
      lost = (dist > 230 && (near < 70 || s.t > 45)) || (q && !sack?.alive && dist > 130 && state === 'past') ? lost + h : 0; const wants = sack?.alive && hyp(sack.x - me.x, sack.z - me.z) < 60 && s.t < 150; if (!wants && (lost > 6 || s.t > 110)) s.end('past');
    },
    goal: () => (sack?.alive && s.card ? { ...at(sack), r: 2, over: true, top: 0.7, foot: true } : null),
    impact(vehicle, dv, other) { const { vehicle: mine } = town.me(); if (mine && ((vehicle === runner && other?.entity === mine) || (vehicle === mine && other?.entity === runner))) { hit = 12; s.join(); } },
    end() { drivers.patrol.siren = false; },
  };
}

/** A closed street: a run-up, the camera, the brakes. Three takes. */
export function film(s, d) {
  const { town, people } = s; const { director, camera } = people; const { traffic } = town.s; const lane = s.place; const free = traffic?.reserve?.({ edges: [lane.edge] }); if (free) s.offs.push(free); const y = (q) => town.ground(q.x, q.z, lane.y);
  const wide = Math.min(6, town.ctx.world.roads.edges.width[lane.edge]); const cones = []; const wait = []; const cone = (r, a) => { const q = offset(lane, r, a); wait.push({ ...q, y: y(q), heading: 0 }); }; const spots = [1.2, -0.6, -2.4].filter((r) => r > 1.4 - wide); for (const r of spots) { cone(r, d.room); cone(r, -d.run - 9); }
  const tripod = { x: camera.position.x, z: camera.position.z }; s.put('camera', { ...offset({ ...tripod, heading: lane.heading }, -0.75, 0.35), heading: lane.heading - 1.2 }); void camera.face(offset(lane, 0, -8)); void director.face(offset(lane, 0, -4));
  let state = 'wait'; let takes = 0; let cry = 0.5; let look = 0; const frame = (p) => { const dx = p.x - lane.x; const dz = p.z - lane.z; return { along: dx * Math.sin(lane.heading) - dz * Math.cos(lane.heading), side: dx * Math.cos(lane.heading) + dz * Math.sin(lane.heading) }; }; const start = { ...offset(lane, 0, -d.run), heading: lane.heading }; start.y = y(start); const stop = offset(lane, 0, d.room - 6); stop.y = y(stop);
  const talk = s.use(director.position, 'ask', async () => { s.join(); state = 'card'; void director.face(town.me()); const yes = await s.ask('director'); if (yes === null) { if (!s.outcome) state = 'wait'; return; } talk.remove(); if (!yes) { s.say('director', 'no'); s.end('refused'); return; } state = 'line'; }, { r: 3, when: () => state === 'wait' });
  return {
    leave: 420,
    tick(h, me, dist) {
      // The cones stand far apart: each comes when nobody looks there.
      if (wait.length && (look -= h) <= 0) { look = 0.3; for (let i = wait.length - 1; i >= 0; i--) { const c = wait[i]; if (!town.eye.sees(c.x, c.y, c.z, 0.4)) { wait.splice(i, 1); cones.push(s.put('cone', c)); } } }
      const q = frame(me); const kmh = Math.abs(me.speed) * 3.6;
      if (me.vehicle && Math.abs(me.speed) > 1) for (const c of cones) if (c.alive && hyp(c.x - me.x, c.z - me.z) < 2) { c.remove(); town.sound('impact.prop', c, { gain: 0.6 }); if (state !== 'stop' && state !== 'wait') continue; }
      if (state === 'wait') { if (dist > d.leave) { s.end('left'); return; } if ((cry -= h) <= 0) { cry = 12; s.say('director', 'cue'); town.sound('whistle', director.position); } if (me.vehicle && kmh > 15 && Math.abs(q.along) < 7 && Math.abs(q.side) < 5) { s.join(); s.say('director', 'ruin'); s.end('ruined'); } return; }
      if (state === 'line') { if (!me.vehicle) { s.aim('car'); return; } s.aim('start'); if (q.along < -d.run + 7 && q.along > -d.run - 16 && Math.abs(q.side) < 3.4 && kmh < 2.5 && Math.cos(wrap(me.heading - lane.heading)) > 0.8) { state = 'ready'; s.say('director', 'ready', 2); s.after(1.6, () => { if (state === 'ready') { state = 'go'; town.sound('tock', director.position, { gain: 1.4 }); } }); } return; }
      if (state === 'ready') { s.aim('go', { n: d.fast }); return; }
      if (state === 'go') { s.aim('go', { n: d.fast }); if (!me.vehicle || dist > 130) { state = 'line'; return; } if (q.along >= 0) { if (kmh >= d.fast) { state = 'stop'; town.sound('ui.ping'); } else again('slow'); } return; }
      if (state === 'stop') { s.aim('stop'); if (q.along > d.room - 1.2 && Math.abs(q.side) < 6) again('over'); else if (kmh < 2) { s.say('director', 'thanks'); town.gesture(director, 'wave'); s.end('done', { pay: d.pay - takes * 25, good: true }); } }
    },
    goal: () => (state === 'line' ? (town.me().vehicle ? { ...start, r: 4.5 } : null) : state === 'ready' || state === 'go' ? { ...at(lane), y: lane.y, r: 4, straight: true } : state === 'stop' ? { ...stop, r: 4, straight: true } : null),
  };
  function again(line) { takes++; s.say('director', line); if (takes >= 3) { s.end('failed'); return; } state = 'line'; }
}
