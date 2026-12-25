/** The places of chapter 1 on the real map: people on dry clear ground, vehicles where they fit, ways between them. SKIPPED without `data/`. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { VEHICLES } from '../../src/content/vehicles.js';
import { ARCHIVE } from '../../src/content/missions/archive.js';
import { MISSIONS } from '../../src/content/missions/index.js';
import { behind, known, par, resolve, room, standings, wayTo } from '../../src/gameplay/missions/spots.js';
import { Stage } from '../../src/gameplay/missions/stage.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const DATA = fileURLToPath(new URL('../../data/', import.meta.url)); const there = await access(DATA + 'manifest.json').then(() => true, () => false); const world = there ? await loadFromDisk(DATA) : null; const o = { skip: !there && 'no data/' };
/** The world keeps a few tiles only: asked for every time. */
const load = async (x, z) => { const t = world.tileAt(x, z); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) await world.loadTile(t.ix + i, t.iz + j).catch(() => {}); };
const ground = async (def) => { let p = resolve(world, def); await load(p.x, p.z); p = resolve(world, def); return p; };
const wet = (p) => [world.ids.surface.sea, world.ids.surface.water].includes(world.surfaceAt(p.x, p.z)) || world.heightAt(p.x, p.z) < 0.5;

test('people and where he begins again: dry, clear, not in the carriageway', o, async () => {
  for (const m of MISSIONS) for (const s of m.steps) for (const [what, def] of [...Object.entries(s.actors ?? {}).filter(([, a]) => a.at).map(([k, a]) => [k, a.at]), ...(s.checkpoint?.at ? [['he', s.checkpoint.at]] : []), ...(s.pile ? [['pile', s.pile]] : [])]) {
    const p = await ground(def); const at = `${m.id}.${s.id} ${what} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`; assert.ok([p.x, p.z, p.heading].every(Number.isFinite), at); assert.ok(!wet(p), at + ' in the water'); assert.ok(room(world, p.x, p.z, 1) > 0.35, at + ' in something'); assert.notEqual(world.surfaceAt(p.x, p.z), world.ids.surface.asphalt, at + ' in the street');
  }
});

test('vehicles stand where they fit, and from each place there is a way to the next', o, async () => {
  for (const m of MISSIONS) for (const s of m.steps) for (const def of Object.values({ ...s.vehicles, ...s.checkpoint?.vehicles })) if (def.kerb) { const p = await ground(def); const { dims } = VEHICLES[Object.values(m.vehicles)[0].type]; const l = standings(world, p.x, p.z, dims, def.reach ?? 50); assert.ok(l.slice(0, 400).some((q) => q.fits()), `${m.id}.${s.id}: nowhere near ${def.kerb}`); }
  const chain = [['meet.fish_quay', 'meet.drop_layby'], ['meet.drop_layby', 'meet.drop_beach'], ['meet.drop_beach', 'meet.drop_square'], ['venue.nortada', 'meet.fish_quay'], ['venue.nigel_boat', 'meet.monte_view']];
  for (const [a, b] of chain) { const me = { ...resolve(world, { lane: a }), vehicle: {} }; const line = wayTo(world, me, { ...resolve(world, { lane: b }), r: 18 }, false); assert.ok(line?.length > 20, `no way ${a} → ${b}: ${line?.length}`); }
  await world.loadPaths(); const foot = wayTo(world, { ...resolve(world, 'spawn.default'), vehicle: null }, { ...await ground(MISSIONS[0].steps[0].to), r: 5 }, true); assert.ok(foot?.length > 10, `${foot?.length}`);
});

test('`toward`: the side of the Marginal from which it goes on without turning round', o, () => {
  const cost = (from) => { const p = resolve(world, from); const b = resolve(world, { lane: 'meet.drop_beach' }); return world.roads.route({ x: p.x, z: p.z, heading: p.heading }, { x: b.x, z: b.z }).length; }; assert.ok(cost({ lane: 'meet.drop_layby', toward: 'meet.drop_beach' }) < cost({ lane: 'meet.drop_layby' }) - 300);
});

test('the clock of mission 2 leaves time to drive by the rules, and is not endless', o, () => { const { ice } = MISSIONS[1].steps.find((s) => s.id === 'layby').begin; const s = par(world, ice.par); assert.ok(s > 480 && s < 950, `${s} s`); });

test('cars that hunt him begin on a street behind him, out of sight, not on top of each other', o, async () => {
  const me = { ...resolve(world, { lane: 'meet.monte_view' }) }; await load(me.x, me.z); const a = behind(world, me, 95); const b = behind(world, me, 125, { taken: [a] }); for (const q of [a, b]) { const d = Math.hypot(q.x - me.x, q.z - me.z); assert.ok(d > 50 && d < 200, String(d)); } assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 9);
});

test('eight tiles at eight public places, on clear ground, of missions no part', o, async () => { const seen = new Set(); for (const q of ARCHIVE) { const p = await ground(q.at); assert.ok(!wet(p), q.id); assert.ok(room(world, p.x, p.z, 1) >= 0.99, `${q.id} ${room(world, p.x, p.z, 1)}`); assert.ok(q.at.anchor.startsWith('meet.'), q.id); seen.add(q.at.anchor); } assert.equal(seen.size, 8); });

test('brought before the tile of the place is there: each of them stands where he would after a restart, as soon as it has come', o, async () => {
  const actors = MISSIONS.flatMap((m) => m.steps.flatMap((s) => Object.entries(s.actors ?? {}).filter(([, a]) => a.at?.loose).map(([key, a]) => ({ name: `${m.id}.${s.id} ${key}`, key, a })))); assert.ok(actors.length >= 6);
  let moved = 0;
  for (const { name, key, a } of actors) {
    const fresh = await loadFromDisk(DATA); const ctx = { world: fresh, input: {}, game: {}, camera: null, systems: { player: { position: { x: 0, y: 0, z: 0 }, heading: 0, speed: 0, vehicle: null, state: 'foot' } } };
    const stage = new Stage(ctx, { marks: null, screen: null }); const raw = resolve(fresh, a.at); assert.equal(known(fresh, raw.x, raw.z), false);
    stage.bring(key, a); stage.tick(1 / 60); await stage.load(raw); assert.equal(known(fresh, raw.x, raw.z), true); stage.tick(1 / 60);
    const who = stage.actor(key); const want = resolve(fresh, a.at); assert.ok(Math.hypot(who.x - want.x, who.z - want.z) < 0.01, `${name}: ${who.x}, ${who.z}, not ${want.x}, ${want.z}`); if (Math.hypot(raw.x - want.x, raw.z - want.z) > 0.5) moved++;
  }
  assert.ok(moved > 0, 'the case does occur');
});

test('at the kiosk nobody stands near the menu board, which the map does not know of, and the talk can begin from the table', o, async () => {
  const a = world.anchor('venue.nortada'); await load(a.x, a.z); const at = (m, id) => MISSIONS.find((q) => q.id === m).steps.find((s) => s.id === id);
  // `nortada` in world/landmarks/venues.js puts the board there.
  const board = { x: a.x + Math.cos(a.heading) * 4.4 + Math.sin(a.heading) * 3.6, z: a.z + Math.sin(a.heading) * 4.4 - Math.cos(a.heading) * 3.6 };
  const graca = resolve(world, at('regresso', 'walk').actors.graca.at); const he = resolve(world, at('regresso', 'lamps').checkpoint.at);
  for (const p of [graca, he, resolve(world, at('carga', 'evening').actors.graca.at)]) assert.ok(Math.hypot(p.x - board.x, p.z - board.z) > 1.8, JSON.stringify(p)); assert.ok(Math.hypot(graca.x - he.x, graca.z - he.z) < 3.2);
});

test('Nigel stands at the head of a pontoon on level ground, the car a few steps away, and he comes along to it', o, async () => {
  const [talk, car] = MISSIONS[2].steps; const he = await ground(talk.checkpoint.at); const nigel = await ground(talk.actors.nigel.at);
  for (const p of [he, nigel]) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert.ok(Math.abs(world.heightAt(p.x + dx, p.z + dz) - world.heightAt(p.x, p.z)) < 0.3, 'no slope');
  const t = world.tileAt(nigel.x, nigel.z); const { decks } = world.getTile(t.ix, t.iz); let pier = Infinity; for (let v = 0; v < decks.xz.length / 2; v++) pier = Math.min(pier, Math.hypot(decks.xz[2 * v] - nigel.x, decks.xz[2 * v + 1] - nigel.z)); assert.ok(pier < 10, `${pier} m to a pontoon`);
  const middle = await ground(talk.checkpoint.vehicles.classic); const stand = standings(world, middle.x, middle.z, VEHICLES.classic_a.dims).find((q) => q.fits()); for (const p of [he, nigel]) { const d = Math.hypot(stand.x - p.x, stand.z - p.z); assert.ok(d > 4.5 && d < 25, String(d)); }
  const door = await ground(car.actors.nigel.at); const ctx = { world, input: {}, game: {}, camera: null, systems: { player: { position: { x: he.x, y: 4, z: he.z }, heading: 0, speed: 0, vehicle: null, state: 'foot' } } }; const stage = new Stage(ctx, { marks: null, screen: null });
  stage.bring('nigel', talk.actors.nigel); const n = stage.actor('nigel'); stage.bring('nigel', car.actors.nigel); for (let s = 0; s < 20 && n.goal; s += 1 / 30) stage.tick(1 / 30); assert.equal(stage.actor('nigel'), n, 'the same man'); assert.ok(Math.hypot(n.x - door.x, n.z - door.z) < 0.6); assert.ok(Math.hypot(n.x - stand.x, n.z - stand.z) > 1.8, 'not in the car');
});
