/** Where and when something happens, on the real map: public ground, out of sight, clear of walls; the pace of the director. Skipped without `data/`. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ACQUAINTANCES, ITEMS, PLACES } from '../../src/content/acquaintances.js';
import { HAPPENINGS } from '../../src/content/happenings.js';
import { makePerson } from '../../src/characters/person.js';
import { createRng } from '../../src/core/hash.js';
import { Director, PACE } from '../../src/gameplay/activities/director.js';
import { Ground, find, hyp, offset } from '../../src/gameplay/activities/places.js';
import { VERBS } from '../../src/gameplay/activities/verbs.js';
import { KINDS } from '../../src/gameplay/activities/kinds/index.js';
import { PERKS } from '../../src/gameplay/activities/perks.js';
import { words } from '../../src/gameplay/activities/words.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const real = existsSync(new URL('../../data/manifest.json', import.meta.url)); const skip = real ? false : 'no data/';
const world = real ? await loadFromDisk('data') : null;
const around = async (x, z, r = 420) => { const a = world.tileAt(x - r, z - r); const b = world.tileAt(x + r, z + r); for (let i = a.ix; i <= b.ix; i++) for (let j = a.iz; j <= b.iz; j++) if (world.hasTile(i, j)) await world.loadTile(i, j); await world.loadPaths?.(); };
const run = (g) => { let n = 0; let worst = 0; for (;;) { const t = performance.now(); const r = g.next(); worst = Math.max(worst, performance.now() - t); n++; if (r.done) return { plan: r.value, n, worst }; } };
const everybody = (d) => ({ people: Object.keys(d.people), cars: Object.keys(d.cars) });
/** The player's cone: 45° to either side, 260 m. */
const cone = (me) => (x, y, z) => { const dx = x - me.x; const dz = z - me.z; const l = hyp(dx, dz); return l > 260 || (dx * Math.sin(me.heading) - dz * Math.cos(me.heading)) / (l || 1) < 0.7; };

/** Is a point in a house? Asked of the world itself, not of `Ground`. */
function indoors(x, z) {
  const t0 = world.tileAt(x - 80, z - 80); const t1 = world.tileAt(x + 80, z + 80);
  for (let i = t0.ix; i <= t1.ix; i++) for (let j = t0.iz; j <= t1.iz; j++) { const b = world.getTile(i, j)?.bld; if (!b) continue; for (let k = 0; k < b.count; k++) { const r = b.ringStart[k]; let odd = false; for (let v = b.vertStart[r], w = b.vertStart[r + 1] - 1; v < b.vertStart[r + 1]; w = v++) { const [ax, az, bx, bz] = [b.xz[2 * v], b.xz[2 * v + 1], b.xz[2 * w], b.xz[2 * w + 1]]; if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd; } if (odd) return true; } }
  return false;
}

const TOWNS = [['the station', 140, -55, 0.4], ['the old town', -49, 215, 2], ['the bay', 136, 167, 4], ['Estoril', 1911, -475, 1], ['Monte Estoril', 975, -484, 5], ['Alcabideche', 1108, -3380, 0], ['São João', 2984, -184, 3], ['Parede', 5530, 1500, 2], ['the market', -120, -120, 1.5], ['Alapraia', 3560, -680, 0.5]];

test('every place that is found is public, clear, off the houses, and out of his sight', { skip, timeout: 240000 }, async () => {
  const got = {}; const slow = []; const never = new Set(['garden', 'golf', 'sea', 'water', 'pool'].map((k) => world.ids.surface[k]));
  for (const [name, x, z, heading] of TOWNS) {
    await around(x, z); const ground = new Ground(world); const me = { x, z, heading, speed: 0 }; const hidden = cone(me);
    for (const d of HAPPENINGS) for (let k = 0; k < 2; k++) {
      const { plan, worst } = run(find(ground, d, me, createRng(20260).stream('t', name, k), hidden, everybody(d))); slow.push(worst); if (!plan) continue; (got[d.id] ??= new Set()).add(name);
      for (const [role, p] of [...Object.entries(plan.people).filter(([, q]) => !q.in), ...Object.entries(plan.cars)]) {
        const what = `${d.id}.${role} at ${name} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`; assert.ok(hidden(p.x, 0, p.z), what + ' in view'); assert.ok(!indoors(p.x, p.z), what + ' in a house'); assert.ok(!never.has(world.surfaceAt(p.x, p.z)), what + ' on private ground');
        const road = world.roads.nearestEdge(p.x, p.z, { maxDist: 4 }); if (road && plan.cars[role]) assert.ok(!(world.roads.edges.flags[road.edge] & world.roads.flagMask('private', 'garage')), what + ' on a private road');
      }
      const m = Object.values(plan.people).filter((p) => !p.in); for (let i = 0; i < m.length; i++) for (let j = 0; j < i; j++) assert.ok(hyp(m[i].x - m[j].x, m[i].z - m[j].z) > 0.35, d.id + ': two in one place');
    }
  }
  console.log('places', Object.entries(got).map(([k, v]) => `${k} ${v.size}`).join(', '), '| slowest slice ms', Math.max(...slow).toFixed(1), 'median of the worst', slow.sort((p, q) => p - q)[slow.length >> 1].toFixed(2));
  for (const d of HAPPENINGS) assert.ok((got[d.id]?.size ?? 0) >= 2, d.id + ' finds a place in two towns at least');
});

test('every acquaintance has a public place of his own', { skip, timeout: 120000 }, async () => {
  const list = [];
  for (const a of ACQUAINTANCES) { const at = world.anchor(a.at.anchor); assert.ok(at, a.id); await around(at.x, at.z, 60); const ground = new Ground(world); const w = offset(at, a.at.right, a.at.ahead); const p = ground.near(w.x, w.z, { reach: 28, r: 0.7 }); assert.ok(p, `${a.id} finds no place at ${a.at.anchor}`); assert.ok(!indoors(p.x, p.z)); list.push(p); }
  for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) assert.ok(hyp(list[i].x - list[j].x, list[i].z - list[j].z) > 4, 'two acquaintances in one place');
});

test('the content is whole: verbs, places, perks, words in both languages', { skip }, () => {
  assert.equal(HAPPENINGS.length, 13); assert.equal(ACQUAINTANCES.length, 20); const ids = new Set(); const w = words();
  for (const d of HAPPENINGS) { assert.ok(KINDS[d.id], d.id); assert.ok(d.ends.off || d.ends.past || d.ends.away || d.ends.dud, d.id + ' ends by itself'); assert.ok(Object.keys(d.ends).length >= 3); assert.ok(ACQUAINTANCES.some((a) => a.id === d.met), d.id); for (const id of [...(d.goals ?? []), ...(d.to ? [d.to] : []), ...(d.place.ids ?? [])]) assert.ok(world.anchor(id), id); for (const id of [...(d.goals ?? []), ...(d.to ? [d.to] : [])]) assert.ok(PLACES[id], id); }
  for (const a of ACQUAINTANCES) { assert.ok(!ids.has(a.id)); ids.add(a.id); assert.ok(PERKS[a.gives], a.gives); assert.ok(PLACES[a.at.anchor], a.at.anchor); assert.ok(a.favours.length >= 2 && a.favours.length <= 3, a.id); for (const f of a.favours) { assert.ok(VERBS[f.do], f.do); if (f.item) assert.ok(ITEMS[f.item]); for (const k of [f.to, f.at]) if (k) { assert.ok(world.anchor(k), k); assert.ok(PLACES[k], k); } } }
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[p + k, v]] : keys(v, p + k + '.'))); const en = keys(w.en); const pt = new Map(keys(w.pt)); assert.equal(en.length, pt.size); const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [k, v] of en) { assert.ok(v.length, k); assert.ok(pt.get(k)?.length, k); assert.equal(vars(v), vars(pt.get(k)), k); }
});

test('the director: a few in ten minutes, never the same twice, the quiet ones in a mission, none at an alert', () => {
  for (let seed = 1; seed < 6; seed++) {
    const d = new Director(createRng(seed), HAPPENINGS); const s = { mission: false, foot: true, clock: 12, rain: 0, people: 6, cars: 3 }; const got = []; let busy = 0; let t = 0;
    for (; t < 600; t += 0.5) { if (busy > 0) { busy -= 0.5; if (busy <= 0) d.ended(got.length % 2 === 0); continue; } if (d.tick(0.5, { busy: false, mission: false, heat: 0 })) { const [q] = d.order({ ...s, foot: got.length % 3 !== 2 }); assert.ok(q); assert.notEqual(q.id, got.at(-1)); got.push(q.id); d.began(q.id); busy = 40; } }
    assert.ok(got.length >= 4 && got.length <= 9, `${got.length} in ten minutes`); assert.ok(new Set(got).size >= 4, got.join());
  }
  const d = new Director(createRng(3), HAPPENINGS); assert.ok(d.order({ mission: true, foot: true, clock: 10, rain: 0, people: 6, cars: 3 }).every((q) => q.quiet)); assert.equal(d.tick(1e6, { busy: false, heat: 1 }), false); assert.equal(d.tick(1e6, { busy: true, heat: 0 }), false); assert.ok(d.order({ foot: true, clock: 12, rain: 1, people: 6, cars: 3 }).every((q) => !q.dry)); assert.ok(!d.order({ foot: true, clock: 12, rain: 0, people: 2, cars: 0 }).some((q) => Object.keys(q.cars).length));
  assert.ok(d.order({ foot: true, clock: 23, rain: 0, people: 6, cars: 3 }).some((q) => q.id === 'fireworks')); assert.ok(!d.order({ foot: true, clock: 12, rain: 0, people: 6, cars: 3 }).some((q) => q.id === 'fireworks'));
  d.began('snatch'); d.wait = 21; const e = new Director(createRng(3), HAPPENINGS); e.deserialize(JSON.parse(JSON.stringify(d.serialize()))); assert.deepEqual(e.serialize(), d.serialize()); assert.ok(PACE.mission > 1); e.deserialize({ n: 'x', recent: ['nobody', 'push'], wait: NaN }); assert.deepEqual(e.recent, ['push']); assert.equal(e.n, 0);
});

test('who is called she is a woman, and he a man', () => {
  const women = new Set(['celeste', 'fatima', 'odete', 'amparo', 'zulmira', 'ines', 'mirita', 'gina', 'leonor', 'dulce', 'snatch.victim', 'wedding.bride', 'film.director', 'market.seller']);
  for (const [id, look, name] of [...ACQUAINTANCES.map((a) => [a.id, a.look, a.name]), ...HAPPENINGS.flatMap((d) => Object.entries(d.people).map(([k, p]) => [`${d.id}.${k}`, p.look, p.name]))]) if (name && id !== 'visitor.guest') assert.equal(makePerson({ seed: (look[1] ?? 1) + 9000, preset: look[0], outfit: look[2] ?? null }).female, women.has(id), id);
});
