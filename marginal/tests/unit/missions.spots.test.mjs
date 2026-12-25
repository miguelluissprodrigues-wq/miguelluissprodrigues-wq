/** The places of chapter 1 on the real map: people on dry clear ground, vehicles where they fit, ways between them. SKIPPED without `data/`. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { VEHICLES } from '../../src/content/vehicles.js';
import { ARCHIVE } from '../../src/content/missions/archive.js';
import { MISSIONS } from '../../src/content/missions/index.js';
import { behind, par, resolve, room, standings, wayTo } from '../../src/gameplay/missions/spots.js';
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
