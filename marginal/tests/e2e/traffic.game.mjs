/**
 * Driving among traffic in the game itself: `index.html`, the whole manifest, the real map, on Low and High on the reference phone on
 * its side, with the numbers of vehicles a phone gets, and on High on a desktop.
 *   lap      twice round the 8.1 km of `game.freedrive`, with a driver at the wheel of the player's car who keeps to the law
 *   meet     the player's car stands in a lane, creeps in front of others, comes the wrong way, runs into a parked car
 *   views    places and hours of docs/systems/traffic.md: vehicles in view and pictures (tests/out/traffic/game-*.png)
 * TRAFFIC_GAME=part[,part] and TRAFFIC_TIER=low|phone|high take some (`phone`: High there), TRAFFIC_LAPS the number of laps, TRAFFIC_VIEW=name[,name] some views. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { PHONE_BUDGETS } from '../../src/core/config.js';
import { tableOf } from '../../src/ai/traffic/knobs.js';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const { TRAFFIC_GAME: PARTS, TRAFFIC_TIER: TIERS = 'low,phone,high', TRAFFIC_LAPS = 2, TRAFFIC_VIEW: VIEW } = process.env;
const wanted = (part) => !PARTS || PARTS.split(',').includes(part);

/** Vehicles that have a body beyond the number of the tier, because the player may touch them. */
const TOUCHED = 6;
const onPhone = (tier) => tier !== 'high';
const limitsOf = (tier) => tableOf({ phone: onPhone(tier) })[tier === 'low' ? 'low' : 'high'];

/** `index.html` with the whole manifest, after Play. */
const open = (tier, fn) => {
  const quality = tier === 'low' ? 'low' : 'high';
  const o = { task: 'traffic.game', page: 'index', world: 'data', quality };
  const start = async (session) => {
    const { page, game } = session;
    if (onPhone(tier)) await game.eval(() => { const { ctx, cmd } = window.__game; ctx.config.phone = true; cmd['traffic.clear'](0, 0, 1e5); });      // no test is one until it says so: the town filled up without
    if (session.touch) await session.touch.tap('#card-menu li:first-child button'); else await page.click('#card-menu li:first-child button');
    await page.waitForSelector('#card', { state: 'hidden' });
    await game.cmd('freedrive.reset');                    // the game begins on foot, these tests at the wheel
    await game.step(30);
    await game.settle();
    await fn(session);
  };
  return onPhone(tier) ? runPhone(PHONES.pro.wide, o, start) : run({ ...o, viewport: { width: 1280, height: 720 } }, start);
};

/** Books on everything that must not happen, kept in the page and filled by `watch.step(ticks)`. */
const watch = (game) => game.eval(() => {
  const g = window.__game;
  const { ctx } = g;
  const { traffic, vehicles, physics, freedrive } = ctx.systems;
  const { appear, reach } = window.__knobs;
  const log = { struck: [], hits: [], between: 0, pairs: [], popped: [], rails: 1e9, stuck: { still: 0 }, most: { cars: 0, real: 0, parked: 0, bodies: 0 }, ticks: 0, promoted: 0 };
  const speed = new Map();
  const was = new Map();                                // where everybody was a tick ago: who goes has no place any more
  const standing = new WeakMap();                       // record of a slot → is something drawn there?
  const at = { x: 0, y: 0, z: 0 };
  const P = [0, 0, 0, 0];
  /** Could somebody see a car of the traffic there, nearer than the distance beyond which they may come and go? */
  const seen = (x, z, reach = appear) => {
    const c = ctx.camera; c.updateMatrixWorld(true);
    const y = physics.groundAt(x, z) + 0.9;
    const v = c.position.clone().set(x, y, z);
    const d = v.distanceTo(c.position);
    if (d > reach) return false;
    if (v.clone().applyMatrix4(c.matrixWorldInverse).z > 0) return false;
    v.project(c);
    if (Math.abs(v.x) > 0.98 || Math.abs(v.y) > 0.98) return false;
    const from = c.position;
    return !physics.raycast({ x: from.x, y: from.y, z: from.z }, { x: x - from.x, y: y - from.y, z: z - from.z }, d - 3, physics.GROUPS.STATIC | physics.GROUPS.TERRAIN);
  };
  const place = (a) => { if (a.body) return [a.body.x, a.body.z]; traffic._sim.point(a, a.X, P); return [P[0], P[1]]; };
  ctx.events.on('traffic:spawn', ({ car, vehicle }) => { if (vehicle) { log.promoted++; return; } if (!w.quiet) { const [x, z] = place(car); if (seen(x, z)) log.popped.push(['came', Math.round(x), Math.round(z)]); } });
  ctx.events.on('traffic:despawn', ({ car }) => { const last = was.get(car); if (!w.quiet && last) { const [x, z] = last; if (seen(x, z)) log.popped.push(['went', Math.round(x), Math.round(z), car.reason]); } });
  ctx.events.on('vehicle:impact', ({ vehicle, other, impulse, normal }) => {
    const b = other.entity;
    if (vehicle.agent && b?.agent) {
      log.between += 0.5;
      const p = vehicle.body.translation(); const a = vehicle.agent;
      const [seg] = [a.segs[a.front].seg];
      log.pairs.push(`tick ${log.ticks}: ${vehicle.type}#${a.id} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}, ${a.v.toFixed(1)} m/s, ${a.reason}, beside ${a.off.toFixed(2)} of ${a.lat.toFixed(2)}, ${seg.kind} of ${seg.edge ?? seg.to.edge}${a.bypass ? ', going round' : ''}${a.ghost ? ', changing' : ''}${a.reverse > -Infinity ? ', backing' : ''}, blow ${(impulse / vehicle.mass).toFixed(2)}`);
      return;
    }
    if (vehicle !== freedrive.car || !b || !(b.agent || b.slot || b.owner)) return;
    // Whose speed closed the gap? Both as they were before the blow, along the line of the blow.
    const n = normal ?? { x: 0, z: 0 };
    const into = (v, sign) => { const s = speed.get(v) ?? [0, 0]; return Math.max(0, (s[0] * n.x + s[1] * n.z) * sign); };
    const mine = into(vehicle, 1); const his = into(b, -1);
    const p = vehicle.body.translation();
    (b.agent && his > mine ? log.struck : log.hits).push({ x: Math.round(p.x), z: Math.round(p.z), mine: +mine.toFixed(1), his: +his.toFixed(1), dv: +(impulse / vehicle.mass).toFixed(1), type: b.type, reason: b.agent?.reason });
  });
  const w = window.__watch = {
    log, quiet: false, seen,
    /** The browser clears up only between tasks: minutes of steps in one go took it 5 GB. */
    breathe: () => new Promise((resolve) => { setTimeout(resolve, 0); }),
    step(n = 1) {
      for (let i = 0; i < n; i++) {
        for (const v of vehicles.list) { const u = v.body.linvel(); speed.set(v, [u.x, u.z]); }
        for (const a of traffic._sim.agents) was.set(a, place(a));
        g.step(1);
        log.ticks++;
        const { car } = freedrive;
        if (car) {
          car.body.translation(at);
          // Whoever is on rails has no body: nothing of the player may come near him.
          if (vehicles.solidAt(at.x, at.z)) for (const c of traffic.carsNear(at.x, at.z, 40)) if (!c.vehicle) log.rails = Math.min(log.rails, Math.hypot(c.x - at.x, c.z - at.z) - c.length / 2 - car.spec.dims.length / 2);
        }
        for (const r of traffic._parking.records.values()) {                           // parked ones: the same rule, nearer
          const there = Boolean(r.item || r.vehicle);
          if (there !== (standing.get(r) ?? there) && !w.quiet && r.d < reach * 0.75 && seen(r.slot.x, r.slot.z, reach * 0.75)) log.popped.push([there ? 'parked came' : 'parked went', Math.round(r.slot.x), Math.round(r.slot.z), Math.round(r.d)]);
          standing.set(r, there);
        }
        if (log.ticks % 30) continue;
        const s = traffic.stats();
        for (const [k, v] of [['cars', s.cars], ['real', s.real], ['parked', s.parked], ['bodies', s.parkedBodies]]) log.most[k] = Math.max(log.most[k], v);
        for (const a of traffic._sim.agents) {
          if (!(a.still > log.stuck.still)) continue;
          const [x, z] = place(a);
          if (seen(x, z, 200)) log.stuck = { still: +a.still.toFixed(1), reason: a.reason, x: Math.round(x), z: Math.round(z), type: a.type };
        }
      }
      if (speed.size > 400) speed.clear();
      if (was.size > 400) was.clear();
    },
  };
});
const begin = async (game, quality) => { await game.eval((k) => { window.__knobs = k; }, limitsOf(quality)); await watch(game); };
const books = (game) => game.eval(() => window.__watch.log);
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

/** Budgets of the tier for a whole frame; on High those of a desktop too. */
function inside(quality, s, where) {
  if (quality === 'low') assert.ok(sum(s.calls) <= 150 && sum(s.triangles) <= 400000, `${where}: ${JSON.stringify(s)}`);
  else assert.ok(s.calls.main <= 450 && s.calls.shadow <= 200 && s.calls.post <= 25 && s.triangles.main <= 2.2e6 && s.triangles.shadow <= 350000, `${where}: ${JSON.stringify(s)}`);
  assert.ok(s.gpuMB <= PHONE_BUDGETS[quality === 'low' ? 'low' : 'high'].gpu, `${where}: ${s.gpuMB} MB`);
}

async function lap({ game, shot }, quality, round) {
  let metres = 0;
  // Hours pass at 120 s each: hold the busy ones.
  for (const [name, x, z] of [['saojoao', 2560, -185], ['estoril', 1911, -475], ['station', 139, -45]]) {
    await game.setTime(17.5);
    const r = await game.eval(async ([tx, tz]) => {
      const g = window.__game;
      const { ctx } = g;
      const { freedrive, traffic, physics } = ctx.systems;
      const { car } = freedrive;
      window.__driver ??= traffic.spawnScripted(car, { driver: car.driver });
      const out = { seconds: 0, metres: 0, off: 0, frozen: 0, jumps: 0, still: 0, longest: 0, moving: 0, looks: 0, empty: 0, backed: 0, where: null, calls: 0 };
      let there = null;
      const place2 = (a) => { const q = a.body ?? traffic._sim.pose(a, a.X, {}); return [q.x, q.z]; };
      window.__driver.driveTo({ x: tx, z: tz }, { speed: 80 }).then((ok) => { there = ok; });
      let last = g.cmd['freedrive.state']();
      let peak = null; let ticks = 0;
      while (there === null && out.seconds < 900 && out.still < 240) {
        window.__watch.step(6);
        out.seconds += 0.1;
        const tick = ++ticks;
        if (tick % 5 === 0) { await g.settle(); await window.__watch.breathe(); }
        const s = g.cmd['freedrive.state']();
        const d = Math.hypot(s.x - last.x, s.z - last.z);
        out.metres += d;
        if (d > 6) out.jumps++;
        out.still = d < 0.02 ? out.still + 0.1 : 0;
        if (out.still > out.longest) { out.longest = out.still; out.where = [Math.round(s.x), Math.round(s.z)]; }
        if (out.still > 60 && !out.held) {                                         // for the report: who stands round him
          out.held = traffic.carsNear(s.x, s.z, 14).map((c) => { const a = traffic.agentOf(c.vehicle); return [c.type, Math.round(c.x), Math.round(c.z), a?.reason, Math.round(a?.still ?? 0)].join(' '); })
            .concat(ctx.systems.vehicles.list.filter((v) => !v.agent && v !== car && Math.hypot(v.object3D.position.x - s.x, v.object3D.position.z - s.z) < 14).map((v) => `${v.type} of ${v.owner} ${Math.round(v.object3D.position.x)} ${Math.round(v.object3D.position.z)} wrecked ${v.state.wrecked}`));
          // and who is at the head of the queue, however far
          const say = (a) => { if (!a.segs.length) return `${a.type}#${a.id} is gone and still in the lane`; const [seg] = [a.segs[a.front].seg]; const g = a.gates.find((q) => !q.ok); const at = a.body ?? traffic._sim.pose(a, a.X, {}); return `${a.type}#${a.id} ${Math.round(at.x)} ${Math.round(at.z)} ${a.reason} ${Math.round(a.still)} s, edge ${seg.edge ?? seg.to.edge}, beside ${a.off.toFixed(1)}, gate ${g?.kind} ${g?.deny} ${g?.by}, in the way ${a.block ? a.block.agent?.id ?? (a.block.vehicle?.owner || a.block.vehicle?.type || (a.block.person ? 'somebody on foot' : '?')) : 'none'}`; };
          let head = traffic._sim.agents.filter((a) => a.still > 40).sort((m, n) => Math.hypot(...[0, 1].map((i) => place2(m)[i] - [s.x, s.z][i])) - Math.hypot(...[0, 1].map((i) => place2(n)[i] - [s.x, s.z][i])))[0];
          for (let i = 0; i < 40 && head?.reason === 'leader' && head.ahead; i++) head = head.ahead.agent;
          out.head = head ? [say(head), ...traffic._sim.agents.filter((a) => a !== head && a.still > 20 && a.reason !== 'leader' && a.reason !== 'signal').slice(0, 6).map(say)] : [];
          out.wheel = [window.__driver.a.phys.input, window.__driver.stuck, window.__driver.backing, window.__driver.a.X, s.heading].map((q) => JSON.stringify(q)).join(' ');
        }
        out.off = Math.max(out.off, Math.abs(s.y - physics.groundAt(s.x, s.z, s.y + 1)));
        if (!ctx.systems.vehicles.solidAt(s.x, s.z)) out.frozen++;
        last = s;
        if (tick % 100 === 0) {
          const c = g.cmd['traffic.visible'](200);
          out.looks++; out.moving += c.moving; if (!c.moving) out.empty++;
        }
        if (tick % 300 === 0) {
          g.render();                                    // the first in half a minute draws every cascade of the shadow, as after a jump; in play they take turns
          for (let i = 0; i < 4; i++) {
            window.__watch.step(1);
            g.render();
            const f = g.stats();
            const n = f.calls.main + f.calls.shadow + f.calls.post;
            if (n > out.calls) { out.calls = n; peak = f; }
          }
          out.seconds += 4 / 60;
        }
      }
      const s = g.cmd['freedrive.state']();
      return { ...out, there, left: Math.hypot(s.x - tx, s.z - tz), health: s.health, moving: out.moving / Math.max(1, out.looks), peak };
    }, [x, z]);
    const { peak, ...rest } = r;
    console.log(`${quality} lap ${round} to ${name}: ${JSON.stringify(rest)}`);
    console.log(`${quality} lap ${round}, contacts so far: ${JSON.stringify(await game.eval(() => ({ struck: window.__watch.log.struck, hits: window.__watch.log.hits, popped: window.__watch.log.popped })))}`);
    console.log(`${quality} lap ${round} to ${name}: heaviest ${JSON.stringify({ calls: peak?.calls, triangles: peak?.triangles, gpuMB: peak?.gpuMB })}`);
    metres += r.metres;
    if (peak) inside(quality, peak, name);
    assert.ok(r.there && r.left < 60, `arrived ${r.left} m from the goal`);
    assert.ok(r.off < 0.5 && r.jumps === 0 && r.frozen === 0, 'stays on the road, on solid ground');
    await game.render();
    await shot(`game-${quality}-lap-${name}`);
  }
  return metres;
}

const VIEWS = [
  // name, place, hour, moving vehicles in view up to 200 m on High as docs/systems/traffic.md has them
  ['marginal-1830', 1750, -345, 18.5, 16.0], ['signals-1800', 1505, -486, 18, 20.3], ['roundabout-1736', -1990, -2700, 17.6, 11.5],
  ['oldtown-1100', -49, 215, 11, 4.4], ['station-1830', 134, -57, 18.5, 2.3], ['a5-0830', 1683, -2812, 8.5, 12.3], ['marginal-2330', 1750, -345, 23.5, 0],
];

for (const quality of TIERS.split(',')) {
  if (wanted('lap')) {
    await open(quality, async (session) => {
      const { game } = session;
      await begin(game, quality);
      const held = [];
      for (let round = 1; round <= TRAFFIC_LAPS; round++) {
        assert.ok(await lap(session, quality, round) > 5000, 'several kilometres');
        held.push(await game.eval(() => { const { memory } = window.__game.ctx.renderer.info; return { geometries: memory.geometries, textures: memory.textures, vehicles: window.__game.ctx.systems.vehicles.list.length }; }));
      }
      console.log(`${quality} held after each lap: ${JSON.stringify(held)}`);
      const log = await books(game);
      const t = await game.cmd('traffic.stats');
      console.log(`${quality} laps: ${JSON.stringify(log)}`);
      console.log(`${quality} traffic: ${JSON.stringify(t)}`);
      const k = limitsOf(quality);
      const [one, two] = [held[0], held[held.length - 1]];
      assert.ok(two.geometries <= one.geometries + 12 && two.textures <= one.textures + 3 && two.vehicles <= k.dynamic + TOUCHED + k.parked, 'nothing is left lying about');
      assert.deepEqual(log.struck, [], 'nobody of the traffic drove into the player');
      assert.deepEqual(log.popped, [], 'nobody came or went in view');
      assert.equal(log.between, 0, `no contact between two of the traffic: ${log.pairs.join('; ')}`);
      assert.ok(log.rails > 3, `a vehicle without a body ${log.rails} m from the player's`);
      assert.ok(log.stuck.still <= 90, `stuck in view: ${JSON.stringify(log.stuck)}`);
      // Those that were touched or stood beside somebody are vehicles of their own for a while, beside the ones the tier draws.
      assert.ok(log.most.cars <= k.cars && log.most.real <= k.dynamic + TOUCHED && log.most.parked <= k.parked + 16 && log.most.bodies <= k.bodies, JSON.stringify(log.most));
    });
  }

  if (wanted('meet')) {
    await open(quality, async ({ game, shot }) => {
      await begin(game, quality);
      await game.setTime(18);
      /** The player's car in the right-hand lane of the street nearest to a point; `speed` m/s, 0: standing there. */
      const put = (place, speed = 0) => game.eval(async ([px, pz, v]) => {
        const g = window.__game; const { ctx } = g; const { roads } = ctx.world; const { car } = ctx.systems.freedrive;
        const hit = roads.nearestEdge(px, pz, { connected: true });
        const de = [2 * hit.edge, 2 * hit.edge + 1].filter((d) => roads.isPermitted(d)).sort((m, n) => roads.laneCount(n) - roads.laneCount(m))[0];
        const [x, z, h] = roads.lanePoint(de, roads.laneCount(de) - 1, hit.s);
        ctx.systems.traffic.clearArea(x, z, 25);
        car.setPose(x, undefined, z, h);
        if (v) car.setSpeed(v);
        return { x, z, h, lanes: roads.laneCount(de), oneway: !roads.isPermitted(de ^ 1) };
      }, [...place, speed]);

      // ---- it stands in a lane, with many about: they go round it
      const stands = [];
      for (const place of [[1664, -397], [1487, -587]]) {
        await game.eval(() => { window.__watch.quiet = true; });
        await game.teleport(...place, 0); await game.settle();
        await game.cmd('traffic.force', limitsOf(quality).cars * 2);
        await game.step(300);
        const at = await put(place);
        await game.eval(() => { window.__watch.quiet = false; });
        const r = await game.eval(async ({ x, z, h }) => {
          const g = window.__game; const { ctx } = g; const { traffic } = ctx.systems;
          const side = new Map(); let past = 0; let longest = 0; const round = new Set();
          for (let i = 0; i < 1500; i++) {                                          // 150 s
            window.__watch.step(6);
            if (i % 10 === 0) { await g.settle(); await window.__watch.breathe(); }
            for (const a of traffic._sim.agents) {
              if (!a.body) continue;
              const dx = a.body.x - x; const dz = a.body.z - z;
              const along = dx * Math.sin(h) - dz * Math.cos(h); const across = Math.abs(dx * Math.cos(h) + dz * Math.sin(h));
              if (Math.abs(along) > 40 || across > 8 || Math.cos(a.body.heading - h) < 0.5) { side.delete(a); continue; }
              if (!side.has(a)) side.set(a, along);
              if (a.bypass || a.slides) round.add(a.id);
              if (along < 0 && along > -15) longest = Math.max(longest, a.still);
              if (side.get(a) < -8 && along > 6) { past++; side.delete(a); }
            }
          }
          return { past, round: round.size, longest: +longest.toFixed(1) };
        }, at);
        stands.push(r);
        console.log(`${quality} standing at ${place}, ${JSON.stringify(at)}: ${JSON.stringify(r)}`);
        await game.render(); await shot(`game-${quality}-round-me-${stands.length}`);
      }
      await game.cmd('traffic.force', null);

      // ---- it creeps along at 15 km/h: nobody runs into it
      await game.eval(() => { window.__watch.quiet = true; });
      await game.teleport(1664, -397, 0); await game.settle(); await game.step(300);
      await game.cmd('traffic.force', limitsOf(quality).cars * 1.5); await game.step(300);
      await put([1664, -397], 4);
      await game.eval(() => { window.__watch.quiet = false; });
      const slow = await game.eval(async () => {
        const g = window.__game; const { traffic, freedrive } = g.ctx.systems; const { car } = freedrive;
        const p = car.body.translation(); const f = car.forward; const to = g.ctx.world.roads;
        const e = to.nearestEdge(p.x + f.x * 280, p.z + f.z * 280, { connected: true });
        g.cmd['vehicles.driveTo'](car.id, e.x ?? p.x + f.x * 280, e.z ?? p.z + f.z * 280, { speed: 15 });
        let behind = 0; let closest = Infinity;
        for (let i = 0; i < 450; i++) {
          window.__watch.step(6);
          if (i % 10 === 0) { await g.settle(); await window.__watch.breathe(); }
          const q = car.body.translation(); const h = car.forward;
          for (const c of traffic.carsNear(q.x, q.z, 25)) {
            const along = (c.x - q.x) * h.x + (c.z - q.z) * h.z; const across = Math.abs((c.x - q.x) * h.z - (c.z - q.z) * h.x);
            if (along < 0 && across < 1.5) { behind++; closest = Math.min(closest, -along - c.length / 2 - car.spec.dims.length / 2); }
          }
        }
        g.cmd['vehicles.follow'](car.id, []);
        return { behind, closest, speed: car.state.speed };
      });
      console.log(`${quality} creeping: ${JSON.stringify(slow)}`);
      await game.cmd('traffic.force', null);
      const log = await books(game);
      console.log(`${quality} meet: ${JSON.stringify(log)}`);
      for (const r of stands) assert.ok(r.past >= 3 && r.round > 0 && r.longest < 60, `they go round it: ${JSON.stringify(r)}`);
      assert.ok(slow.behind > 0 && slow.closest > 0.3, 'they keep behind it');
      assert.ok(log.rails > 2, `a vehicle without a body ${log.rails} m from the player's`);
      assert.deepEqual(log.struck, [], 'nobody drove into the player');
      assert.equal(log.between, 0, log.pairs.join('; '));

      // ---- on the wrong side, fast: whoever comes has a body in time
      await game.eval(() => { window.__watch.quiet = true; });
      await game.teleport(1664, -397, 0); await game.settle(); await game.step(600);
      const wrong = await game.eval(async () => {
        const g = window.__game; const { ctx } = g; const { traffic, freedrive } = ctx.systems; const { car } = freedrive; const { roads } = ctx.world;
        const { log } = window.__watch; log.rails = 1e9;
        const hit = roads.nearestEdge(1664, -397, { connected: true });
        const de = [2 * hit.edge, 2 * hit.edge + 1].find((d) => roads.isPermitted(d));
        const [x, z, h] = roads.lanePoint(de, 0, hit.s);
        // Down the lane against them, 260 m.
        const way = [];
        for (let e = hit.edge, node = roads.endNode(de ^ 1), left = 300, from = hit.s; left > 0;) {
          const back = roads.nodes ? roads.endNode(2 * e) === node : false;          // travelling from b to a when the node behind the traffic is b
          const len = roads.edges.length[e]; const to = back ? len : 0;
          for (let s = from; Math.abs(s - to) > 6; s += Math.sign(to - s) * 6) { const p = roads.lanePoint(2 * e + (back ? 1 : 0), 0, s); way.push([p[0], p[1], 110]); left -= 6; }
          const { adjStart, adj } = roads.nodes; let best = -1; let most = 0.3;
          const [, , at] = roads.lanePoint(2 * e + (back ? 1 : 0), 0, to);
          for (let i = adjStart[node]; i < adjStart[node + 1]; i++) {                 // the street that comes to this node
            const into = adj[i] ^ 1; if (into >> 1 === e || !roads.isPermitted(into)) continue;
            const l = roads.edges.length[into >> 1]; const c = Math.cos(roads.lanePoint(into, 0, into & 1 ? 0 : l)[2] - at);
            if (c > most) { most = c; best = into; }
          }
          if (best < 0) break;
          e = best >> 1; node = roads.endNode(best ^ 1); from = best & 1 ? 0 : roads.edges.length[e];
        }
        car.setPose(x, undefined, z, h + Math.PI); car.setSpeed(30);
        g.cmd['vehicles.follow'](car.id, way);
        let met = 0;
        for (let i = 0; i < 480; i++) {
          const p = car.body.translation();
          window.__watch.step(1);
          met = Math.max(met, traffic.carsNear(p.x, p.z, 30).length);
        }
        g.cmd['vehicles.follow'](car.id, []);
        return { met, rails: log.rails, hits: log.hits.length };
      });
      console.log(`${quality} the wrong way at 110 km/h: ${JSON.stringify(wrong)}`);
      assert.ok(wrong.met > 0 && wrong.rails > 3, JSON.stringify(wrong));

      // ---- into a parked car: it is solid and moves
      await game.teleport(-1990, -2700, 0); await game.settle(); await game.step(300);
      const ram = await game.eval(async () => {
        const g = window.__game; const { ctx } = g; const { traffic, freedrive, physics } = ctx.systems; const { car } = freedrive;
        const { GROUPS } = physics; const p0 = car.body.translation();
        for (const r of [...traffic._parking.records.values()].filter((q) => q.item && q.body).sort((a, b) => a.d - b.d)) {
          for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
            const h = r.slot.heading + turn; const d = { x: Math.sin(h), y: 0, z: -Math.cos(h) };
            const from = { x: r.pose.x - d.x * 15, y: r.pose.y + 0.8, z: r.pose.z - d.z * 15 };
            const way = physics.shapeCast(new physics.RAPIER.Ball(1.1), { ...from, y: from.y + 0.6 }, null, d, 11, GROUPS.STATIC | GROUPS.VEHICLE);
            if (way || Math.abs(physics.groundAt(from.x, from.z) - r.pose.y) > 0.6) continue;
            car.setPose(from.x, undefined, from.z, h); car.setSpeed(12);
            const was = { x: r.pose.x, z: r.pose.z };
            let least = 12;
            for (let i = 0; i < 90; i++) { window.__watch.step(1); least = Math.min(least, car.state.speed); }
            const v = r.vehicle ?? ctx.systems.vehicles.nearest(was.x, was.z, 12, (o) => o !== car && o.type === r.type);
            const q = v?.body?.translation();
            return { real: Boolean(v), moved: q ? Math.hypot(q.x - was.x, q.z - was.z) : 0, least, health: v?.state.health, from: p0.x };
          }
        }
        return null;
      });
      console.log(`${quality} into a parked car at 43 km/h: ${JSON.stringify(ram)}`);
      await game.render(); await shot(`game-${quality}-parked`);
      assert.ok(ram && ram.real && ram.moved > 0.2 && ram.least < 9, JSON.stringify(ram));
    });
  }

  if (wanted('views')) {
    await open(quality, async ({ game, shot }) => {
      const failures = [];
      for (const [name, x, z, hour, reported] of VIEWS) {
        if (VIEW && !VIEW.split(',').includes(name)) continue;
        await game.setTime(hour); await game.teleport(x, z, 0); await game.settle(); await game.step(600);
        // Eye behind a point of the busiest street here, looking along it, where most vehicles are in sight.
        const list = await game.eval(({ x, z }) => {
          const { ctx } = window.__game; const { roads } = ctx.world; const { edges } = roads; const { physics, traffic } = ctx.systems;
          const w = (i) => ctx.world.classes.roadClass[edges.cls[i]].traffic * 100 + Math.min(60, edges.length[i]);
          const some = [...roads.edgesNear(x, z, 60)].filter((i) => traffic._net.usable[i]).sort((a, b) => w(b) - w(a)).slice(0, 4);
          const all = [];
          for (const e of some) for (let s = 8; s < edges.length[e]; s += 20) for (const dir of [0, 1]) {
            const p = roads.pointAlong(e, s); const h = p[2] + (dir ? Math.PI : 0);
            const v = { x: p[0] + Math.cos(h) * 1.6, y: roads.heightAlong(e, s) + 2.6, z: p[1] + Math.sin(h) * 1.6, yaw: h, pitch: -0.04 };
            if (Math.hypot(v.x - x, v.z - z) > 130 || physics.raycast({ x: v.x, y: v.y, z: v.z }, { x: Math.sin(h), y: 0, z: -Math.cos(h) }, 12, physics.GROUPS.TERRAIN | physics.GROUPS.STATIC)) continue;
            all.push(v);
          }
          return all;
        }, { x, z });
        const look = (v) => game.eval((v) => { const { ctx, cmd } = window.__game; ctx.camera.position.set(v.x, v.y, v.z); ctx.camera.rotation.set(v.pitch, -v.yaw, 0, 'YXZ'); ctx.camera.updateMatrixWorld(true); return cmd['traffic.visible'](120); }, v);
        const score = list.map(() => 0);
        for (let round = 0; round < 4; round++) { await game.step(240); for (const [i, v] of list.entries()) { await game.view(v); const c = await look(v); score[i] += c.moving * 2 + c.parked * 0.5 + c.within25; } }
        const best = list[score.indexOf(Math.max(...score))];
        await game.view(best); await game.settle();
        let total = 0; let empty = 0;
        for (let i = 0; i < 12; i++) { await game.step(150); const c = await game.cmd('traffic.visible'); total += c.moving; if (!c.moving) empty++; }
        await game.step(2); await game.render(); for (let i = 0; i < 4; i++) { await game.step(1); await game.render(); } await shot(`game-${quality}-${name}`);
        const seen = await game.cmd('traffic.visible'); const s = await game.stats(); const t = await game.cmd('traffic.stats');
        console.log(`${quality} ${name}: moving in view, mean over 30 s ${(total / 12).toFixed(1)}, empty ${empty} of 12, now ${JSON.stringify(seen)}, cars ${t.cars}, real ${t.real}, parked ${t.parked}, calls ${JSON.stringify(s.calls)}, triangles ${JSON.stringify(s.triangles)}, gpuMB ${s.gpuMB}`);
        inside(quality, s, name);
        // Another half minute of the same street gives other numbers, by a third either way in the runs of the report.
        if (quality === 'high' && total / 12 < reported * 0.6) failures.push(`${name}: ${total / 12} moving in view, reported ${reported}`);
        if (quality === 'low' && reported > 10 && total / 12 < 2) failures.push(`${name}: ${total / 12} moving in view`);
      }
      assert.deepEqual(failures, []);
    });
  }
}
