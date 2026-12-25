/** On the pavement: the snatched bag, the busker and the pickpocket, market morning. */
import { Flight } from '../flight.js';
import { hyp, offset } from '../places.js';

/** The thief has the bag; he can be caught by the arm, knocked down or run down. Then the bag is the player's to give back, or to keep. */
export function snatch(s, d) {
  const { town, people, rng } = s; const { victim, thief } = people; const flight = new Flight(town, thief, { speed: d.speed, rng, past: true }); let state = 'run'; let bag = town.things.hang(thief.character, 'bag', 'handL', [0, -0.42, 0]); let drop = null; let since = 0; let shout = 0; let thing = null; let grab = null;
  s.say('victim', 'cue'); town.sound('shout', victim.position); town.gesture(victim, 'wave');
  const caught = (fell) => {
    if (state !== 'run') return; state = 'bag'; flight.stop(); grab.remove(); bag(); since = 0; if (!fell) { thief.stop(); void thief.face(town.me()); town.gesture(thief, 'handsUp'); s.say('thief', 'caught'); s.after(3, () => { town.still(thief); town.letGo(thief); }); }
    if (fell) { const p = thief.position; thing = s.put('bag', { x: p.x, z: p.z, heading: 0 }, true); const u = s.use(thing, 'give', () => { u.remove(); thing.remove(); have(); }, { r: 2.4 }); } else have();
  };
  const have = () => {
    drop = town.carry('bag'); state = 'back'; since = 0; void victim.stop(); s.aim('back');
    s.use(victim.position, 'give', () => { drop(); town.gesture(victim, 'wave'); s.say('victim', 'thanks'); s.end('done', { pay: d.pay, good: true }); }, { r: 2.6 });
  };
  grab = s.use(thief.position, 'grab', () => { s.join(); town.sound('cloth', thief.position); caught(false); }, { r: 2.5, when: () => state === 'run' && !thief.down });
  return {
    leave: 190,
    middle: () => (state === 'run' ? thief.position : state === 'bag' ? thing ?? victim.position : victim.position),
    tick(h, me, dist) {
      since += h;
      if (state === 'run') {
        flight.tick(h); if ((shout -= h) <= 0) { shout = 6; town.sound('shout', victim.position, { pitch: 1.15 }); if (since > 3) s.say('victim', 'cue'); }
        if (!s.joined && dist < 13 && me.speed > 3) s.join(); if (s.joined) s.aim('catch');
        const v = hyp(thief.position.x - victim.position.x, thief.position.z - victim.position.z); if (v > 25 && dist > d.keep && since > 12) { s.say('victim', 'away'); s.end('away'); }
      } else if (state === 'back') {
        // He walks off with it: a second thief, and she has a telephone.
        const v = hyp(me.x - victim.position.x, me.z - victim.position.z); if (since > 5 && (v > 75 || since > 100) && v > 30) { s.say('victim', 'kept'); town.gesture(victim, 'phone'); town.crime('bagTheft', victim.position, true); s.end('kept', { pay: 60 }); }
      }
    },
    goal: () => (!s.joined ? null : state === 'run' ? { ...at(thief.position), r: 2.5, over: true, foot: true, straight: true } : state === 'bag' ? { ...at(thing ?? thief.position), r: 2, over: true, foot: true } : { ...at(victim.position), r: 2.6, over: true, foot: true }),
    hurt(role) { if (role !== 'thief') return false; if (state === 'run') { s.join(); caught(true); s.aim('back'); } return true; },
    end() { bag(); drop?.(); flight.stop(); },
  };
}
const at = (p) => ({ x: p.x, y: p.y, z: p.z });

/** Notes of a plucked string through the desk of `audio`, near the busker only: a slow figure in a minor key, drawn note by note from the seeded numbers. */
class Strings {
  constructor(town, who) { this.town = town; this.who = who; this.next = 0; this.step = 0; }
  buffer(c) { if (this.b) return this.b; const n = Math.floor(c.sampleRate * 1.6); const b = c.createBuffer(1, n, c.sampleRate); const y = b.getChannelData(0); const period = Math.round(c.sampleRate / 220); let seed = 7; for (let i = 0; i < period; i++) { seed = (seed * 16807) % 2147483647; y[i] = (seed / 1073741824 - 1) * 0.5; } for (let i = period; i < n; i++) y[i] = (y[i - period] + y[i - period + 1]) * 0.4985; for (let i = 0; i < 200; i++) y[n - 1 - i] *= i / 200; return (this.b = b); }
  tick(rng) {
    const { audio } = this.town.s; const c = audio?.context; const bus = c && c.state === 'running' && audio.running ? audio.bus?.('world') : null; const d = this.town.far(this.who.position); if (!bus || d > 60) { this.next = 0; return; } const now = c.currentTime; if (!this.next || this.next < now - 0.5) this.next = now + 0.1;
    while (this.next < now + 0.35) {
      const roots = [0, -4, 3, -2]; const root = roots[Math.floor(this.step / 8) % 4]; const shape = [0, 7, 12, 15, 19, 15, 12, 7]; const note = root + shape[this.step % 8] + (rng.next() < 0.12 ? 2 : 0); const src = c.createBufferSource(); src.buffer = this.buffer(c); src.playbackRate.value = 2 ** ((note - 5) / 12); const g = c.createGain(); g.gain.value = (0.5 * (this.step % 8 === 0 ? 1 : 0.7)) / (1 + (d / 7) ** 1.7); const cam = this.town.ctx.camera; const e = cam?.matrixWorld.elements; const pan = c.createStereoPanner?.(); src.connect(g); if (pan && e) { const p = this.who.position; const dx = p.x - cam.position.x; const dz = p.z - cam.position.z; pan.pan.value = Math.max(-0.8, Math.min(0.8, ((e[0] * dx + e[2] * dz) / (hyp(dx, dz) || 1)) * Math.min(d / 6, 1))); g.connect(pan); pan.connect(bus); src.onended = () => { pan.disconnect(); }; } else { g.connect(bus); src.onended = () => { g.disconnect(); }; } src.start(this.next); this.next += this.step % 8 === 7 ? 0.27 : 0.23; this.step++;
    }
  }
}

/** He plays; one of those who listen cannot keep still. Holding the right one brings the wallets back. */
export function busker(s, d) {
  const { town, people, rng } = s; const { player } = people; const listeners = ['one', 'two', 'three'].filter((k) => people[k]); const sly = people[listeners[rng.int(0, listeners.length - 1)]]; const others = listeners.map((k) => people[k]).filter((a) => a !== sly); const strings = new Strings(town, player); const homes = new Map(listeners.map((k) => [people[k], { ...at(people[k].position), heading: people[k].heading }]));
  const guitar = town.things.hang(player.character, 'guitar', 'chest', [0, -0.18, -0.2], [0, 0, 0.12]); town.gesture(player, 'talk'); s.put('hat', offset({ ...s.place }, 0.2, 1.1)); let state = 'song'; let wait = 3; let goes = false; let tipped = false; let flight = null; const holds = [];
  const wrong = (a) => { s.join(); s.say(listeners.find((k) => people[k] === a), 'wrong', 3); for (const o of others) if (o !== a) void o.face(town.me()); s.end('wrong'); };
  const win = () => { state = 'over'; town.gesture(sly, 'handsUp'); s.say(listeners.find((k) => people[k] === sly), 'caught', 2.5); s.after(2.6, () => { s.say('player', 'thanks'); s.end('done', { pay: d.pay, good: true }); }); };
  const right = () => { s.join(); for (const u of holds) u.remove(); if (rng.next() < 0.5) { win(); return; } state = 'chase'; flight = new Flight(town, sly, { speed: 4.3, rng }); town.sound('shout', player.position); s.use(sly.position, 'grab', () => { flight.stop(); sly.stop(); win(); }, { r: 2.5 }); };
  for (const k of listeners) holds.push(s.use(people[k].position, 'hold', () => { if (people[k] === sly) right(); else wrong(people[k]); }, { r: 1.7, when: () => state === 'song' && s.t > 6 }));
  const tip = s.use(player.position, 'tip', () => { if (tipped) return; if (!town.spend(d.tip, 'activity')) { town.sound('ui.error'); return; } tipped = true; tip.remove(); s.join(); s.say('player', 'hint'); }, { r: 2.2, when: () => state === 'song' && !tipped });
  s.after(1, () => s.say('player', 'cue'));
  return {
    middle: () => (state === 'chase' ? sly.position : s.place), leave: 170,
    tick(h, me, dist) {
      if (state !== 'over') strings.tick(rng); if (!s.joined && dist < 9 && s.t > 5) s.join(); if (state === 'song' && s.joined) s.aim('watch'); if (s.t > 170 && state === 'song') { s.end('off'); return; }
      if (state === 'song' && !goes && (wait -= h) <= 0) {
        // Behind one of the others, a moment there, and back again.
        const mark = others[rng.int(0, others.length - 1)]; if (!mark) return; goes = true; const p = mark.position; const b = offset({ x: p.x, z: p.z, heading: mark.heading }, 0.55, -0.75); void sly.walkTo(b, { speed: 1.1, near: 0.3 }).then(() => { s.after(1.8, () => { if (state !== 'song') return; void sly.walkTo(homes.get(sly), { speed: 1.2 }).then(() => { goes = false; wait = 4 + rng.next() * 5; if (state === 'song') void sly.face(homes.get(sly).heading); }); }); });
      }
      if (state === 'chase') { s.aim('chase'); flight.tick(h); if (dist > 60) { s.say('player', 'away'); s.end('away'); } }
    },
    goal: () => (state === 'chase' ? { ...at(sly.position), r: 2.5, over: true, foot: true, straight: true } : null),
    hurt(role, mine) { if (people[role] !== sly || !mine || state === 'over') return false; for (const u of holds) u.remove(); flight?.stop(); s.join(); state = 'over'; s.after(1.5, () => { s.say('player', 'thanks'); s.end('done', { pay: d.pay, good: true }); }); return true; },
    end() { guitar(); flight?.stop(); },
  };
}

/** Two stalls, somebody who sells, crates that are not where they should be, and peaches. */
export function market(s, d) {
  const { town, people, rng } = s; const { seller, other } = people; const stall = { ...offset(s.place, -1.2, 0) }; s.put('stall', { ...stall, heading: s.place.heading }); if (other) s.put('stall', { ...offset(s.place, 1.9, 0.1), heading: s.place.heading + 0.03 });
  let pile = null; for (let i = 0; i < 8 && !pile; i++) { const u = rng.next() * 6.283; const q = town.places.near(s.place.x + Math.sin(u) * (12 - i), s.place.z + Math.cos(u) * (12 - i), { reach: 4, r: 0.7 }); if (q && !town.eye.sees(q.x, town.ctx.world.heightAt(q.x, q.z), q.z, 1.2)) pile = q; } pile ??= offset(s.place, -4, -2.2); const list = []; for (let i = 0; i < d.crates; i++) list.push(s.put('fruit', { ...offset({ ...pile, heading: s.place.heading }, (i % 2) * 0.62, i > 1 ? 0.44 : 0), heading: s.place.heading + i * 0.1 }));
  const down = { ...offset(s.place, -2.7, -0.6) }; let drop = null; let n = 0; let bought = false; let cry = 1;
  for (const c of list) { const u = s.use(c, 'take', () => { if (drop) return; s.join(); u.remove(); c.remove(); drop = town.carry('fruit'); town.sound('thump', c); }, { r: 1.9, when: () => !drop }); }
  s.use(down, 'put', () => { drop(); drop = null; n++; town.sound('thump', down); s.put('fruit', { ...offset({ ...down, heading: s.place.heading }, 0, (n - 1) * 0.42), heading: s.place.heading }, true); if (n === d.crates) { s.say('seller', 'thanks'); s.end('done', { pay: d.pay, good: true }); } }, { r: 2.2, when: () => Boolean(drop) });
  s.use(seller.position, 'buy', () => { if (!town.spend(d.price, 'food')) { s.say('seller', 'poor'); return; } bought = true; town.s.player.heal(35); town.sound('ui.confirm'); s.say('seller', 'bought'); }, { r: 2.6, when: () => !drop });
  return {
    tick(h, me, dist) { if ((cry -= h) <= 0) { cry = 14 + rng.next() * 8; if (dist < 38) { town.sound('shout', seller.position, { pitch: 1.25, gain: 0.7 }); s.say('seller', s.t > 10 && !n && dist < 14 ? 'help' : 'cue'); } } if (!s.joined && dist < 7) s.join(); if (drop) s.aim('put'); else if (n || dist < 16) s.aim('carry', { n, of: d.crates }); else s.card = null; if (s.t > 330) s.end(bought ? 'bought' : 'off'); },
    goal: () => (drop ? { x: down.x, z: down.z, r: 1.4, foot: true } : n && list.some((c) => c.alive) ? { ...at(list.find((c) => c.alive)), r: 2, over: true, foot: true, top: 0.7 } : null), end() { drop?.(); },
  };
}
