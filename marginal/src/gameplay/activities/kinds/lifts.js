/** People who want to be taken somewhere: the driver without a car, the visitor and the sunset, the wedding party. */
import { Ride } from '../ride.js';


const DUSK = 21.05;                      // h, the last light over the water in the summer of the game
const HOUR = 120;                        // s of play in a game hour

/** Two cars nose to tail and two opinions. He may take the one to the yard, or pay for the peace. */
export function bump(s, d) {
  const { town, people, cars } = s; const { a, b } = people; let state = 'row'; let ride = null; let left = null; let turn = 0; let wait = 2; for (const v of [cars.front, cars.rear]) town.lamps(v);
  const face = () => { void a.face(b.position); void b.face(a.position); }; face(); s.after(1.5, () => { town.gesture(a); town.gesture(b); }); town.sound('horn.car', town.pose(cars.rear), { seconds: 1.4 }); town.sound('impact.light', town.pose(cars.front));
  const talk = s.use(a.position, 'ask', async () => {
    s.join(); state = 'card'; void a.face(town.me()); const yes = await s.ask('a'); if (yes === null) { if (!s.outcome) { state = 'row'; face(); } return; }
    if (yes) { talk.remove(); state = 'ride'; town.still(a); s.say('a', 'go'); const to = town.ctx.world.anchor(d.to); ride = new Ride(town, [a], { to, r: 24 }); const w = town.way(s.place, to); left = w ? w.seconds * d.par + 60 : null; return; }
    if (town.spend(d.settle, 'activity')) { talk.remove(); town.still(a); town.still(b); town.gesture(a, 'wave'); s.say('b', 'calm'); state = 'calm'; s.after(2.5, () => s.end('settled', { good: true })); } else { town.sound('ui.error'); state = 'row'; face(); }
  }, { r: 2.8, when: () => state === 'row' });
  return {
    leave: Infinity, ride: () => ride,
    tick(h, me, dist) {
      if (state === 'row') { if (dist > d.leave) { s.end('left'); return; } if ((wait -= h) <= 0) { wait = 5.5; s.say(turn ? 'a' : 'b', turn ? 'back' : 'cue', 3.5); town.sound('shout', (turn ? a : b).position, { gain: 0.8, pitch: 0.95 }); turn ^= 1; } return; }
      if (state !== 'ride') return; left -= h; const was = ride.in; const now = ride.tick(h); if (!was && ride.in && b.alive) town.gesture(b, 'phone');
      s.aim(now === 'ride' ? 'ride' : 'seat', null, { timer: left }); if (now === 'lost') s.end('lost'); else if (now === 'there') { const good = left > 0; s.say('a', good ? 'thanks' : 'late'); s.end(good ? 'done' : 'late', { pay: good ? d.pay : 10, good }); } else if (now === 'seat' && (town.far(a.position) > 160 || left < -30)) s.end('left');
    },
    goal: () => ride?.goal() ?? null, impact(v, dv) { if (v === ride?.v) ride.impact(dv); },
    hurt: () => false, end() { ride?.end(); if (cars.front.alive) town.lamps(cars.front, false); if (cars.rear.alive) town.lamps(cars.rear, false); },
  };
}

/** The lighthouse, and the sun as the clock. */
export function visitor(s, d) {
  const { town, people } = s; const { guest } = people; const { time, world } = town.ctx; const to = world.anchor(d.to); let state = 'wait'; let ride = null; let cry = 0.5; let left = 0;
  const talk = s.use(guest.position, 'ask', async () => {
    s.join(); state = 'card'; town.still(guest); void guest.face(town.me()); const yes = await s.ask('guest'); if (yes === null) { if (!s.outcome) state = 'wait'; return; } talk.remove(); if (!yes) { s.say('guest', 'no'); s.end('refused'); return; }
    state = 'ride'; s.say('guest', 'go'); ride = new Ride(town, [guest], { to, r: 26 }); const w = town.way(s.place, to); left = Math.max(Math.min((DUSK - time.clock) * HOUR, w ? w.seconds * d.par + 70 : Infinity), w ? w.seconds * 1.25 + 40 : 120);
  }, { r: 2.8, when: () => state === 'wait' });
  return {
    leave: Infinity,
    tick(h, me, dist) {
      if (state === 'wait') { if (dist > d.leave) { s.end('left'); return; } if ((cry -= h) <= 0) { cry = 9; town.gesture(guest, 'wave'); s.say('guest', 'cue'); if (dist < 45) town.sound('whistle', guest.position, { gain: 0.6 }); } return; } if (state !== 'ride') return;
      left -= h; const now = ride.tick(h); s.aim(now === 'ride' ? 'ride' : 'seat', null, { timer: Math.max(left, 0) }); if (now === 'lost') s.end('lost'); else if (now === 'there') { const good = left > 0; s.say('guest', good ? 'thanks' : 'late'); s.end(good ? 'done' : 'late', { pay: good ? d.pay : 15, good }); } else if (now === 'seat' && (town.far(guest.position) > 160 || left < 0)) s.end('left');
    },
    goal: () => ride?.goal() ?? null, impact(v, dv) { if (v === ride?.v) ride.impact(dv); }, end() { ride?.end(); },
  };
}

/** Their car, their dress, his driving. */
export function wedding(s, d) {
  const { town, people, cars } = s; const { bride, groom } = people; const { car } = cars; const { world } = town.ctx; let state = 'wait'; let ride = null; let cry = 1; let said = 0;
  const bow = town.things.mesh('ribbon'); const { dims } = car.spec; bow.position.set(0, (dims.beltline ?? dims.height * 0.6) + 0.07, -dims.wheelbase / 2 + 0.05); car.object3D?.add(bow); void bride.face(groom.position); void groom.face(bride.position); s.after(1, () => { town.gesture(bride); town.gesture(groom, 'phone'); });
  const goals = d.goals.map((id) => ({ id, a: world.anchor(id) })).filter((q) => q.a).map((q) => ({ ...q, m: Math.hypot(q.a.x - s.place.x, q.a.z - s.place.z) })).sort((p, q) => Math.abs(p.m - 1300) - Math.abs(q.m - 1300)); const goal = goals[0]; const vars = { place: town.placeName(goal.id) };
  const talk = s.use(bride.position, 'ask', async () => {
    s.join(); state = 'card'; void bride.face(town.me()); const yes = await s.ask('bride'); if (yes === null) { if (!s.outcome) state = 'wait'; return; } talk.remove(); if (!yes) { s.say('bride', 'no'); s.end('refused'); return; }
    state = 'ride'; town.still(bride); town.still(groom); s.say('groom', 'go'); ride = new Ride(town, [groom, bride], { to: goal.a, r: 26, only: car });
  }, { r: 2.8, when: () => state === 'wait' });
  return {
    leave: Infinity, ride: () => ride,
    tick(h, me, dist) {
      if (state === 'wait') { if (me.vehicle === car) { s.join(); if (dist > 25) { town.crime('carTheft', town.pose(car), true); s.end('stolen'); } return; } if (dist > d.leave) { s.end('left'); return; } if ((cry -= h) <= 0) { cry = 10; s.say('bride', 'cue'); town.sound('horn.car', town.pose(car), { seconds: 0.7, gain: 0.8 }); } return; }
      if (state !== 'ride') return; if (!car.alive || car.state.wrecked) { s.end('lost'); return; }
      const now = ride.tick(h); if (now === 'ride' && ride.comfort < 0.75 - said * 0.25) { said++; s.say('bride', 'rough', 2); } s.aim(now === 'ride' ? 'ride' : 'seat', now === 'ride' ? vars : null, now === 'ride' ? { meter: { label: s.key('do.comfort'), value: ride.comfort } } : null);
      if (now === 'lost') s.end('lost'); else if (now === 'there') { const good = ride.comfort > 0.55; s.say(good ? 'bride' : 'groom', good ? 'thanks' : 'poor'); town.sound('horn.car', town.pose(car), { seconds: 0.8 }); s.end(good ? 'done' : 'poor', { pay: good ? Math.round((d.pay * (0.6 + 0.4 * ride.comfort)) / 5) * 5 : 30, good }); } else if (now === 'seat' && dist > 160 && me.vehicle !== car) s.end('left');
    },
    goal: () => ride?.goal() ?? null, impact(v, dv) { if (v === car) ride?.impact(dv); }, middle: () => town.pose(car) ?? s.place,
    end() { ride?.end(); s.offs.push(() => { if (!car.alive) return; if (car.owner !== 'player') car.free = false; }); },
  };
}
