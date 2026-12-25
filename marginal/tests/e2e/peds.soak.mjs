/**
 * Ten minutes of play on the fixture with the world, traffic and people: nobody inside a building, nobody standing in the carriageway, nobody who slides or
 * floats, and next to nobody run over by drivers who should see them. Then a car driven by nobody knocks one person down.
 * `PEDS_MINUTES` another length; `PEDS_WORLD=data` with `PEDS_AT=x,z` the real map (numbers only for the carriageway: some of its paths lie in it).
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const SYS = 'physics,environment,terrain,buildings,streets,vehicles,characters,player,traffic,peds';
const minutes = +process.env.PEDS_MINUTES || 10; const world = process.env.PEDS_WORLD || 'fixture';

/** Runs in the page. */
async function soak(seconds) {
  const { __game: g } = window; const { ctx } = g; const { peds } = ctx.systems; const { world } = ctx; const { net } = peds.sim; const S = world.ids.surface;
  const solid = []; for (const t of ctx.stream.active.values()) { const b = t.data.bld; for (let i = 0; i < b.count; i++) if (world.classes.buildingKind[b.kind[i]].solid) solid.push([b, i]); }
  const inside = (x, z) => solid.some(([b, i]) => { const v0 = b.vertStart[b.ringStart[i]]; const v1 = b.vertStart[b.ringStart[i] + 1]; let c = false; for (let v = v0, w = v1 - 1; v < v1; w = v++) { const ax = b.xz[2 * v]; const az = b.xz[2 * v + 1]; const bx = b.xz[2 * w]; const bz = b.xz[2 * w + 1]; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c; } return c; });
  const o = { samples: 0, inside: 0, street: 0, walkingInRoad: 0, crossing: 0, float: 0, fast: 0, slide: 0, knocked: 0, least: 1e9, most: 0, ms: 0, worst: '' }; let k = 0;
  const off = ctx.events.on('ped:knockdown', () => { o.knocked++; });
  for (let i = 0; i < seconds * 6; i++) {
    await g.step(10); o.least = Math.min(o.least, peds.list.length); o.most = Math.max(o.most, peds.list.length); o.ms += peds.stats().ms; k++;
    for (const p of peds.list) {
      if (p.state === 'ride' || p.state === 'down' || p.state === 'rise') continue;
      o.samples++; const deck = !Number.isNaN(p.deckY); const s = world.surfaceAt(p.x, p.z);
      const bad = (what) => { o[what]++; if (what !== 'walkingInRoad') o.worst = `${what} ${p.state} ${p.x.toFixed(1)},${p.z.toFixed(1)}`; };
      if (p.onto) o.crossing++; else if (!deck && s === S.asphalt) bad(p.speed < 0.2 && p.state !== 'dodge' ? 'street' : 'walkingInRoad');
      if (!deck && inside(p.x, p.z)) bad('inside');
      const q = p.character.object3D.position; const ground = deck ? p.deckY : world.heightAt(p.x, p.z);
      if (!p.seated && p.state !== 'settle' && Math.abs(q.y - ground) > 0.5) bad('float');
      if (Math.hypot(p.x - p.px, p.z - p.pz) > 6.5 / 60 * p.steps) bad('fast');
      if (p.state === 'stay' && !p.dipping && Math.hypot(p.x - p.px, p.z - p.pz) > 0.4 / 60 * p.steps) bad('slide');
    }
  }
  off(); o.ms /= k; const st = peds.stats(); return { ...o, minutes: seconds / 60, stuck: st.stuck, spawned: st.spawned, removed: st.removed, goal: st.goal, traffic: ctx.systems.traffic.stats().cars, net: net.componentLength.length };
}

/** A car on a straight line into somebody who stands and does not see it. */
async function hit(speed) {
  const { __game: g } = window; const { ctx } = g; const { peds, vehicles, traffic } = ctx.systems; const heard = []; const offs = ['ped:knockdown', 'vehicle:impact', 'crime'].map((t) => ctx.events.on(t, (e) => heard.push([t, e])));
  const f = ctx.stream.focus; const { roads } = ctx.world; let at = null;
  for (const e of roads.edgesNear(f.x, f.z, 150)) if (roads.edges.length[e] > 70) { at = roads.pointAlong(e, 20).concat(roads.pointAlong(e, 50)); if (vehicles.solidAt(at[0], at[1]) && vehicles.solidAt(at[3], at[4])) break; at = null; }
  traffic.density(0); traffic.clearArea(f.x, f.z, 1000); peds.clearArea(at[3], at[4], 12, 60);
  const a = peds.spawnScripted('casual', { x: at[3], z: at[4], heading: at[2] }); a.release(); const p = a.ped; p.state = 'stay'; p.until = 1e9; p.group = null;
  const v = vehicles.spawn('hatch_a', { x: at[0], z: at[1], heading: at[2] }); v.owner = 'test'; await g.step(20);
  const s = { knocked: false, y: p.y, x: p.x, z: p.z, states: [] };
  for (let i = 0; i < 480; i++) {
    const t = v.body.translation(); const h = Math.hypot(at[3] - t.x, at[4] - t.z); p.dodged = v.id; p.dodgedAt = p.age;
    v.setInput({ throttle: v.state.speed < speed && !s.knocked ? 0.6 : 0, brake: s.knocked ? 1 : 0, steer: 0, handbrake: 0 }); await g.step(1);
    if (heard.some((q) => q[0] === 'ped:knockdown')) s.knocked = true; if (s.states.at(-1) !== p.state) s.states.push(p.state); if (s.knocked && i > 460 && h > 0) break;
  }
  await g.step(420); if (s.states.at(-1) !== p.state) s.states.push(p.state); s.thrown = Math.hypot(p.x - s.x, p.z - s.z); s.alive = p.alive; s.stays = p.stays; s.events = heard.map((q) => q[0]); s.speed = heard.find((q) => q[0] === 'ped:knockdown')?.[1].speed;
  for (const o of offs) o(); v.owner = null; v.despawn(); traffic.density(1); return s;
}

await run({ task: 'peds.soak', sys: SYS, world, at: process.env.PEDS_AT || '0,100', time: 18, quality: 'high' }, async ({ game }) => {
  await game.step(30); const o = await game.eval(soak, minutes * 60); console.log(JSON.stringify(o));
  assert.ok(o.samples > 1000 && o.least > 8); assert.equal(o.inside, 0, 'inside a building: ' + o.worst); assert.equal(o.fast, 0, o.worst); assert.equal(o.slide, 0, o.worst);
  // Floating: a step from a pier down to the beach takes a moment.
  if (world === 'fixture') { assert.equal(o.street, 0, 'stands in the carriageway: ' + o.worst); assert.ok(o.float / o.samples < 1e-4, 'floats: ' + o.worst); assert.ok(o.walkingInRoad / o.samples < 0.005, 'walks in the road'); }
  assert.ok(o.crossing > 0, 'somebody crosses'); assert.ok(o.knocked <= Math.max(1, minutes / 5), 'run over: ' + o.knocked);
  const h = await game.eval(hit, 8); console.log('hit', JSON.stringify(h)); assert.ok(h.knocked && h.events.includes('vehicle:impact')); assert.ok(h.speed > 2 && h.thrown > 0.5); assert.ok(h.states.includes('down'));
});
