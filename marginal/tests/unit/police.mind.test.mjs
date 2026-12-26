/** What the police think, without a world or on its graph alone: tempers, what comes of an answer, memory and its fading, getting ahead of him by the streets, the two ways out, the search, cover, and nobody run over. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import LINES from '../../src/content/dialogue/police.js';
import { BADGE, CHECK, CRIMES, FOOT, HEAT, MEMORY, PLAN, STOP, TEMPERS } from '../../src/content/police.js';
import { Rounds, behind, beside, coverFrom, fanned } from '../../src/ai/police/foot.js';
import { Memory } from '../../src/ai/police/memory.js';
import { Plan, against } from '../../src/ai/police/plan.js';
import { Trail, avoid, swerve, touching, yieldTo } from '../../src/ai/police/pursuit.js';
import { blockSpot } from '../../src/ai/police/roads.js';
import { answerLamp, carries, chance, judge, mood, temperOf, worst } from '../../src/ai/police/temper.js';
import { routeTrack } from '../../src/ai/traffic/driver.js';
import { Badge } from '../../src/gameplay/heat/badge.js';
import { loadFromDisk } from '../lib/node-world.mjs';
import { CAR, HOUR } from '../lib/police-words.mjs';

const seeded = (s = 5) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const share = (n, f) => { let k = 0; const r = seeded(11); for (let i = 0; i < n; i++) if (f(r)) k++; return k / n; };

test('tempers: the same person is always the same, and all four are on the street', () => {
  const seen = {}; for (const kind of ['patrol', 'foot', 'traffic', 'detective']) for (let s = 1; s <= 24; s++) { const t = temperOf(kind, s); assert.equal(temperOf(kind, s), t); seen[t] = (seen[t] ?? 0) + 1; }
  assert.deepEqual(Object.keys(seen).sort(), Object.keys(TEMPERS).sort()); assert.ok(seen.book > 18 && seen.bent < 30 && seen.bent > 4, JSON.stringify(seen)); assert.ok(Math.abs(Object.values(TEMPERS).reduce((n, t) => n + t.share, 0) - 1) < 1e-9);
});

test('papers: clean is clean with every temper; the first offence is a word, then the fine; a stolen car is an arrest', () => {
  for (const temper of Object.keys(TEMPERS)) {
    const r = seeded(); assert.equal(judge({ answer: 'papers', temper, offence: null }, r).act, 'pass'); assert.equal(judge({ answer: 'papers', temper, offence: 'speeding', spared: true }, r).act, 'warn');
    const fined = share(300, (q) => judge({ answer: 'papers', temper, offence: 'speeding' }, q).act === 'fine'); assert.ok(Math.abs(fined - (1 - TEMPERS[temper].mercy)) < 0.09, `${temper} ${fined}`);
    assert.equal(judge({ answer: 'papers', temper, offence: null, stolen: true }, r).act, 'hold');
  }
});

test('the card never promises less than it costs: every temper, offence, and what he carries', () => {
  for (const temper of Object.keys(TEMPERS)) for (const offence of [null, 'crash']) for (const spared of [false, true]) for (const pocket of [false, true]) for (const known of [false, true]) for (const answer of ['papers', 'talk']) {
    const c = { answer, temper, offence, known, spared, pocket, stolen: false }; const q = seeded(3); let most = 0; for (let i = 0; i < 200; i++) { const e = judge(c, q); if (e.act === 'fine') most = Math.max(most, e.times); } assert.equal(most, answer === 'papers' && TEMPERS[temper].mercy === 1 ? 0 : worst(c), JSON.stringify(c));
  }
});

test('the lines: none that can be drawn on foot speaks of a car, none names an hour, and both languages have the same ones', () => {
  const shape = (o) => (Array.isArray(o) ? o.length : typeof o === 'string' ? 0 : Object.fromEntries(Object.entries(o).map(([k, v]) => [k, shape(v)]))); assert.deepEqual(shape(LINES.en), shape(LINES.pt));
  const wheel = ['stolen', 'out', 'body', 'notHere'];                       // only ever said to one who came in a vehicle
  for (const lang of ['en', 'pt']) for (const [temper, all] of Object.entries(LINES[lang].talk)) {
    const { foot, ...rest } = all; for (const what of Object.keys(foot)) assert.ok(rest[what], `${temper}.foot.${what} has a line at the wheel`);
    for (const [what, lines] of Object.entries({ ...rest, ...foot })) if (!wheel.includes(what)) for (const line of lines) assert.doesNotMatch(line, CAR[lang], `${lang} ${temper} ${what}`);
    for (const line of [...Object.values(rest).flat(), ...Object.values(foot).flat()]) { assert.doesNotMatch(line, HOUR[lang], `${lang} ${temper}`); assert.ok(line.length <= 80, line); }
  }
  for (const lang of ['en', 'pt']) for (const line of [...Object.values(LINES[lang].badge).flat(), ...Object.values(LINES[lang].call).flat()]) assert.doesNotMatch(line, HOUR[lang], line);
});

test('talk: it helps with the easy-going, hardly by the book, less after something worse and when they know him', () => {
  const won = (temper, o = {}) => share(600, (q) => judge({ answer: 'talk', temper, offence: 'speeding', ...o }, q).act === 'warn');
  assert.ok(won('easy') > 0.6 && won('book') < 0.2, `${won('easy')} ${won('book')}`); assert.ok(won('nervous') > won('book') && won('nervous') < won('easy'));
  for (const temper of Object.keys(TEMPERS)) { assert.ok(chance({ temper, offence: 'punch', known: true }) < chance({ temper, offence: 'redLight', known: false })); assert.ok(chance({ temper, offence: null, known: false, out: true }) < chance({ temper, offence: null, known: false })); }
  assert.notEqual(judge({ answer: 'talk', temper: 'book', offence: null }, () => 0.99).act, 'fine', 'words never make a clean check worse');
});

test('money: the bent one takes it and remembers the giver; with everybody else it raises the alert', () => {
  for (const temper of ['book', 'easy', 'nervous']) for (const offence of [null, 'speeding']) assert.equal(judge({ answer: 'money', temper, offence }, seeded()).act, 'raise');
  assert.ok(CRIMES.bribe.level > 1); const first = judge({ answer: 'money', temper: 'bent', offence: 'speeding' }, seeded()); const again = judge({ answer: 'money', temper: 'bent', offence: 'speeding', giver: true }, seeded()); assert.equal(first.act, 'bribed'); assert.equal(again.line, 'again'); assert.ok(again.times < first.times);
  const m = new Memory(); m.paid('patrol.7', 40); m.paid('patrol.7', 24); assert.deepEqual(m.givers.get('patrol.7'), { times: 2, sum: 64 }); m.clear(); assert.ok(m.givers.has('patrol.7'), 'he remembers it longer than the force remembers him');
});

test('on foot: a firearm put away is a fine at the most, never an arrest', () => {
  for (const temper of Object.keys(TEMPERS)) { const seen = new Set(); const q = seeded(3); for (let i = 0; i < 200; i++) seen.add(judge({ answer: 'papers', temper, offence: 'punch', pocket: true }, q).act); assert.ok(!seen.has('hold') && !seen.has('raise'), [...seen].join()); }
  const found = (temper) => share(500, (q) => judge({ answer: 'papers', temper, offence: null, pocket: true }, q).line === 'pocket'); assert.ok(found('book') > found('easy') + 0.4);
});

test('lines: every temper has a line for everything that can happen, in both languages, short enough for a phone', () => {
  const flat = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (Array.isArray(v) ? v.map((s, i) => [`${at}${k}.${i}`, s]) : typeof v === 'object' ? flat(v, `${at}${k}.`) : [[at + k, v]])); const en = flat(LINES.en); const pt = flat(LINES.pt); assert.deepEqual(en.map((l) => l[0]), pt.map((l) => l[0]));
  for (const [k, s] of [...en, ...pt]) assert.ok(s.length > 2 && s.length <= 80, `${k}: ${s.length}`);
  for (const lang of ['en', 'pt']) for (const [temper, l] of Object.entries(LINES[lang].talk)) for (const what of ['hello', 'why', 'known', 'pass', 'warn', 'fine', 'talkYes', 'talkNo', 'stolen', 'out', 'drop', 'thanks', 'pocket', 'body', 'wait', 'notHere', temper === 'bent' ? 'take' : 'refuse']) assert.ok(l[what]?.length, `${lang} ${temper} ${what}`);
  for (const [kind, c] of Object.entries(CRIMES)) if (c.level === 1 && !['stolen', 'carried'].includes(kind)) assert.ok(LINES.en.reason[kind], kind);
});

const RED = { plate: '12-AB-34', type: 'hatch_a', color: 0xaa2211, clothes: 'coat' };
test('memory: a plate, a kind of car, a face; the graver the longer', () => {
  const m = new Memory(); m.note(RED, 'speeding', 1); assert.equal(m.knows(RED).by, 'plate'); assert.equal(m.knows({ ...RED, plate: '99-XX-99' }).by, 'car'); assert.equal(m.knows({ plate: null, type: null, color: null, clothes: 'coat' }).by, 'face'); assert.equal(m.knows({ plate: '1', type: 'van_a', color: 1, clothes: 'shirt' }), null);
  const time = (level, look = RED) => { const q = new Memory(); q.note(RED, 'speeding', level); let t = 0; while (q.list.length && t < 5000) { q.tick(1, look); t++; } return t; };
  for (let l = 1; l < 5; l++) assert.ok(time(l + 1) > time(l)); assert.equal(time(2), MEMORY.seconds[2]);
  const close = (a, b, why) => assert.ok(Math.abs(a - b) <= 1, `${why}: ${a}, ${b}`); close(time(2, { ...RED, plate: 'x' }), MEMORY.seconds[2] / MEMORY.other, 'another vehicle'); close(time(2, { ...RED, clothes: 'shirt' }), MEMORY.seconds[2] / MEMORY.clothes, 'other clothes'); close(time(2, { plate: 'x', type: 'x', color: 0, clothes: 'shirt' }), MEMORY.seconds[2] / 4, 'both');
});

test('memory: new paint ends what they know of the car; what was not seen is not remembered; a second offence lasts longer; not more than a handful', () => {
  const m = new Memory(); m.note(RED, 'crash', 2); m.respray(); assert.equal(m.knows({ ...RED, clothes: 'shirt' }), null); assert.equal(m.knows({ ...RED, plate: 'new' }).by, 'face'); assert.equal(m.list[0].left, MEMORY.seconds[2] * MEMORY.paint);
  const n = new Memory(); n.note({ ...RED, clothes: null }, 'speeding', 1); assert.equal(n.knows({ plate: null, type: null, color: null, clothes: 'coat' }), null); n.respray(); assert.equal(n.list.length, 0); assert.equal(n.note({ plate: null, type: null, color: null, clothes: null }, 'speeding'), null);
  const q = new Memory(); q.note(RED, 'crash', 2); q.tick(50, RED); const left = q.list[0].left; q.note(RED, 'speeding', 1); assert.equal(q.list.length, 1); assert.ok(q.list[0].left > left); assert.equal(q.list[0].kind, 'crash', 'the graver one stays'); for (let i = 0; i < 20; i++) q.note({ ...RED, plate: 'P' + i }, 'speeding'); assert.equal(q.list.length, MEMORY.most);
});

const world = await loadFromDisk(new URL('../../data', import.meta.url).pathname).catch(() => null); const real = { skip: world ? false : 'no data/' };
const lanes = (r) => { const { roads } = world; for (;;) { const e = Math.floor(r() * roads.edges.count); if (!roads.isConnected(e) || world.classes.roadClass[roads.edges.cls[e]].rank > 6 || roads.edges.flags[e] & roads.flagMask('circuit', 'private', 'tunnel') || roads.edges.length[e] < 12) continue; const p = roads.lanePoint(2 * e, 0, r() * roads.edges.length[e]); return { x: p[0], z: p[1], heading: p[2], y: undefined }; } };

test('getting ahead by the graph: at a junction he is likely to come to, before him, by the lanes', real, () => {
  const plan = new Plan(world); const { roads } = world; const r = seeded(8); let cuts = 0; let looked = 0;
  for (let i = 0; i < 400; i++) {
    const him = { ...lanes(r), speed: 16 }; if (!plan.look(him)) continue; const near = roads.edgesNear(him.x, him.z, 260).filter((e) => roads.isConnected(e)); const q = roads.lanePoint(2 * near[Math.floor(r() * near.length)], 0, 4); const me = { x: q[0], z: q[1], heading: q[2] }; looked++;
    const spots = plan.spots.map((s) => ({ ...s })); const c = plan.cut(me, []); if (!c) continue; cuts++;
    assert.ok(c.m >= PLAN.near && c.spare >= PLAN.margin[0], JSON.stringify(c)); const s = spots.find((o) => o.node === c.node); assert.ok(s && s.p >= PLAN.least * 0.9);
    if (cuts % 6 === 0) { const way = roads.route(me, { node: c.node }); assert.ok(way, 'there is a lawful way'); assert.ok(way.length / 28 <= c.t - c.spare + 6, 'and it is no longer than he thinks'); }
    const other = plan.cut(me, [c]); assert.ok(!other || Math.hypot(other.x - c.x, other.z - c.z) >= PLAN.apart, 'two do not go to one corner'); const kept = plan.cut(me, [], c); assert.ok(kept);
  }
  assert.ok(looked > 300 && cuts > 40, `${cuts} of ${looked}`);
});

test('the ways out: probabilities add up, the likeliest first, the second parts from it early, and blocks find room on both', real, () => {
  const plan = new Plan(world); const r = seeded(21); let two = 0; let n = 0; let both = 0;
  for (let i = 0; i < 250; i++) {
    const him = { ...lanes(r), speed: 20 }; if (!plan.look(him)) continue; n++; for (const s of plan.spots) assert.ok(s.p > 0 && s.p <= 1.0001); for (let k = 1; k < plan.spots.length; k++) assert.ok(plan.spots[k].p <= plan.spots[k - 1].p);
    const ways = plan.ways(2); assert.ok(ways.length >= 1); for (const w of ways) for (let k = 1; k < w.length; k++) { assert.ok(world.roads.turnAllowed(w[k - 1].de, w[k].de), 'by the lanes'); assert.ok(w[k].from > w[k - 1].from); }
    if (ways.length < 2) continue; two++; assert.notDeepEqual(ways[0].map((p) => p.de), ways[1].map((p) => p.de)); let k = 0; while (k < ways[1].length && ways[0][k]?.de === ways[1][k].de) k++; assert.ok(ways[1][k].from <= 260);
    if (i % 5 === 0) { const a = blockSpot(world, ways[0], { ahead: [60, 600], room: 14, most: 18.5 }, () => true); const b = blockSpot(world, ways[1].filter((p) => !ways[0].some((q) => q.edge === p.edge)), { ahead: [60, 700], room: 14, most: 18.5 }, () => true); if (a && b) { both++; assert.notEqual(a.edge, b.edge); } }
  }
  assert.ok(two > n * 0.6 && both > 8, `${two} of ${n}, ${both}`);
});

test('nobody drives against the traffic of a fast road: it is told from the lane', real, () => {
  const { roads } = world; let n = 0; for (let e = 0; e < roads.edges.count && n < 60; e++) { if ((roads.edges.speed[e] || 0) < PLAN.fast || roads.isPermitted(2 * e + 1) || roads.edges.length[e] < 60) continue; const p = roads.pointAlong(e, 30); const y = roads.heightAlong(e, 30); const a = against(world, p[0], y, p[1], p[2]); const b = against(world, p[0], y, p[1], p[2] + Math.PI); if (!a && b) n++; }
  assert.ok(n >= 40, `${n}`); const town = lanes(seeded(2)); assert.equal(against(world, town.x, undefined, town.z, town.heading + Math.PI) && (roads.edges.speed[roads.nearestEdge(town.x, town.z).edge] || 50) < PLAN.fast, false);
});

/**
 * A thousand pursuits through the town on real lanes, everything in them that keeps people safe and nothing else: the line, `avoid`, `yieldTo`, a car that brakes with 8 m/s². People cross where and when they like, without looking, but nobody steps out nearer than a car can stand
 * from, or walks into the flank of one that is passing: that no driver can mend, and the people of `peds` do not do it.
 */
test('a thousand seeded pursuits and no bystander run over', real, () => {
  const H = 1 / 30; let hits = 0; let km = 0; let stood = 0; let crossed = 0; let worst = '';
  for (let run = 0; run < 1000; run++) {
    const r = seeded(100 + run * 7); let track = null; for (let k = 0; k < 12 && !track; k++) { const a = lanes(r); const near = world.roads.edgesNear(a.x, a.z, 420).filter((e) => world.roads.isConnected(e)); const e = near[Math.floor(r() * near.length)]; const q = world.roads.pointAlong(e, 3); try { track = routeTrack(world, a, { x: q[0], z: q[1] })?.track ?? null; } catch { track = null; } if (track && track.len < 140) track = null; } if (!track) continue;
    const line = new Trail({ step: track.step, count: Infinity }); for (let k = 0; k <= track.n; k++) line.pts.push({ x: track.xs[k], z: track.zs[k] });
    const people = []; for (let k = 0; k < 10; k++) { const m = 40 + r() * (track.len - 50); const i = Math.floor(m / track.step); const a = line.pts[i]; const b = line.pts[Math.min(i + 1, track.n)]; const h = Math.atan2(b.x - a.x, a.z - b.z); const side = r() < 0.5 ? -1 : 1; const d = 3 + r() * 3; const px = a.x + Math.cos(h) * side * d; const pz = a.z + Math.sin(h) * side * d; if (line.pts.some((q) => Math.hypot(q.x - px, q.z - pz) < 2.6)) continue; people.push({ i, h, side, x: px, z: pz, vx: 0, vz: 0, hl: 0.55, hw: 0.55, heading: 0, vehicle: null, pace: 0.9 + r() * 1.8, at: r() * 14, goes: false, gone: 0 }); }
    const me = { x: line.pts[0].x, z: line.pts[0].z, v: 8, hw: 0.9, pts: line.pts, i: 0, step: line.step, self: null, other: null }; const way = {}; let m = 0; let beside = 0; let heading = 0;
    for (let t = 0; t < 40 && m < track.len - 6; t += H) {
      const i = Math.min(track.n - 1, Math.floor(m / track.step)); const a = line.pts[i]; const b = line.pts[i + 1]; heading = Math.atan2(b.x - a.x, a.z - b.z); const k = m / track.step - i; me.x = a.x + (b.x - a.x) * k + Math.cos(heading) * beside; me.z = a.z + (b.z - a.z) * k + Math.sin(heading) * beside; me.i = i;
      for (const p of people) {
        const dx = p.x - me.x; const dz = p.z - me.z; const ahead = dx * Math.sin(heading) - dz * Math.cos(heading); if (!p.goes && t > p.at && (ahead < -4 || ahead > 5 + me.v * 0.6 + (me.v * me.v) / 9)) { p.goes = true; crossed++; p.vx = -Math.cos(p.h) * p.side * p.pace; p.vz = -Math.sin(p.h) * p.side * p.pace; p.heading = Math.atan2(p.vx, -p.vz); }
        const c0 = Math.abs(dx * Math.cos(heading) + dz * Math.sin(heading)); if (ahead < 2 && ahead > -3 && c0 < 1.75 && c0 > 1.05) continue;      // nobody walks into the side of a car that passes him
        if (p.goes && p.gone < 12) { p.x += p.vx * H; p.z += p.vz * H; p.gone += p.pace * H; if (p.gone >= 12) p.vx = p.vz = 0; }
        const c = Math.abs(dx * Math.cos(heading) + dz * Math.sin(heading)); if (Math.abs(ahead) < 2.2 && c < 1.1 && me.v > 1.5 && ahead > 0) { hits++; worst ||= `run ${run} at ${me.v.toFixed(1)} m/s, ahead ${ahead.toFixed(1)}, across ${c.toFixed(1)}`; p.goes = true; p.x += 50; }
      }
      const v = me.v; me.over = beside; avoid(me, line.pts[Math.min(track.n, i + 6)], people, way); const over = Math.max(-4.2 * H, Math.min(4.2 * H, way.side - beside)); const held = Math.abs(over) > 0.01 && touching(me, heading, people, Math.sign(over)); const most = Math.min(28, line.speed(i, 14 + (v * v) / 9, 6.4, 5, v), way.slow, swerve(way, beside, held), yieldTo(me, heading, people)); me.v = Math.max(0, v + Math.max(-8 * H, Math.min(4 * H, most - v))); if (!held) beside += over; if (me.v < 0.3) stood += H; m += me.v * H; km += (me.v * H) / 1000;
    }
  }
  assert.ok(km > 150 && crossed > 4000, `${km.toFixed(0)} km, ${crossed} crossed`); assert.equal(hits, 0, `${hits} hit; ${worst}`); assert.ok(stood / 3600 < km / 12, `stood ${stood.toFixed(0)} s`);
});

test('the search: behind things first, then rounds that widen, nobody sent twice to one place', () => {
  const s = new Rounds(); s.begin({ x: 100, z: 50 }, [{ x: 108, z: 50 }, { x: 100, z: 44 }]); const a = { x: 100, z: 40 }; const first = s.next(a, 40); assert.ok(first.hide && first.z === 44, 'the nearest to him'); assert.ok(s.next(a, 40).hide); const r = []; for (let i = 0; i < 30; i++) { const q = s.next(a, 40); assert.equal(q.hide, false); r.push(q); }
  assert.ok(r[0].r < r[10].r && r[10].r < r[29].r && r.every((q, i) => !i || q.r >= r[i - 1].r - 1e-9) && r.every((q) => q.r <= 40)); const quarters = new Set(r.map((q) => `${q.x > 100}${q.z > 50}`)); assert.equal(quarters.size, 4, 'all round'); for (let i = 1; i < r.length; i++) assert.ok(Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z) > 3);
});

test('running after him: the nearest straight, the others beside; in a fight behind something, one round his side, never at him', () => {
  const him = { x: 0, z: 0, vx: 0, vz: -5 }; const o = { x: 0, z: 25 }; assert.deepEqual(fanned(o, him, 0), { x: 0, z: 0 }); const l = fanned(o, him, 1, {}); const r = fanned(o, him, 2, {}); assert.ok(l.x * r.x < 0 && Math.abs(l.x - r.x) > FOOT.spread, `${l.x} ${r.x}`); assert.ok(l.z < -2, 'ahead of him');
  const car = { x: 0, z: 14, heading: Math.PI / 2, hl: 2, hw: 0.9, vx: 0, vz: 0, vehicle: {} }; const q = behind(car, him); assert.ok(q.z > 15 && Math.abs(q.x) < 0.1); const c = coverFrom({ x: 4, z: 18 }, him, [car, { ...car, z: 3 }, { ...car, x: 5, vx: 9 }]); assert.equal(c.box, car); assert.ok(Math.hypot(c.x, c.z) > 14); assert.equal(coverFrom({ x: 4, z: 18 }, him, [car], [{ x: c.x, z: c.z }]), null, 'taken'); assert.equal(coverFrom({ x: 4, z: 60 }, him, [car]), null, 'too far');
  for (const hand of [1, -1]) { const s = beside({ x: 0, z: 18 }, him, hand); assert.ok(Math.hypot(s.x, s.z) >= FOOT.keep * 0.84); assert.ok(s.x * hand < 0 || s.x * hand > 0); assert.ok(Math.abs(Math.atan2(s.x, -s.z)) < Math.PI); }
});

test('people of the town before the lamp: most stop; the guilty weigh it; boxed in and before a name fewer run; a taxi at noon has nothing, a pick-up from the dunes at three often', () => {
  const runs = (c) => share(2000, (q) => answerLamp({ temper: 'nervous', load: 0, ...c }, q).how === 'runs'); assert.equal(runs({ temper: 'book' }), 0); assert.ok(runs({}) < 0.06); assert.ok(runs({ load: 0.9 }) > 0.5); assert.ok(runs({ load: 0.9, boxed: true }) < runs({ load: 0.9 }) * 0.5); assert.ok(runs({ load: 0.9, standing: 95 }) < runs({ load: 0.9, standing: 5 }));
  for (let i = 0; i < 200; i++) { const a = answerLamp({ temper: 'easy', load: 0 }, seeded(i + 1)); assert.ok(a.after <= BADGE.answer * 2); } const has = (c) => { let n = 0; for (let s = 0; s < 3000; s++) if (carries({ seed: s, ...c }).length) n++; return n / 3000; };
  assert.ok(has({ hours: 12, type: 'taxi_a' }) < 0.02); assert.ok(has({ hours: 27, type: 'pickup_a pickup', wild: true }) > 0.5); assert.ok(has({ hours: 12, type: 'sedan_a' }) < 0.08); assert.deepEqual(carries({ seed: 9, hours: 27, type: 'pickup_a', wild: true }), carries({ seed: 9, hours: 28, type: 'pickup_a', wild: true })); assert.ok(['book', 'easy', 'nervous', 'bent'].includes(mood(4)));
});

test('suspicion: by quarters, twice as slow for who is well thought of; the fifth eye suspends; halved into another part', () => {
  const told = []; const b = new Badge({ standing: 40, change: (e) => told.push(e) }); b.mark('nothing'); b.mark('nothing'); assert.equal(b.eyes, 0); b.mark('letGo', { seen: false }); assert.equal(b.eyes, 0, 'nobody saw it'); b.mark('letGo', { seen: true }); assert.equal(b.eyes, 1); assert.equal(told.at(-1).reason, 'letGo'); b.mark('arrest'); assert.equal(b.eyes, 0);
  const good = new Badge({ standing: 90 }); good.mark('letGo'); assert.equal(good.eyes, 0); b.mark('bystander'); assert.ok(b.eyes >= 3 && b.lamp); b.mark('short'); assert.equal(b.lamp, false); b.month(); const { eyes } = b; assert.ok(eyes >= 3); b.mark('force'); assert.ok(b.suspended && !b.trusted); b.back(); assert.equal(b.eyes, 3);
  const n = Badge.from(b.serialize(), () => {}, true); assert.equal(n.eyes, 1); assert.ok(Math.abs(n.standing - b.standing / 3) < 1e-9); assert.throws(() => b.mark('nonsense'), RangeError); assert.ok(HEAT.fines[1] > 0 && CHECK.apart === 600 && STOP.fast === 80);
});
