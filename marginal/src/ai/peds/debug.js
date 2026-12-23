/** Debug commands `peds.*` and the overlay of the graph, targets and states. */
import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three';

const COLOURS = { walk: [0.2, 1, 0.3], kerb: [1, 0.8, 0.1], goto: [0.2, 0.8, 1], stay: [0.7, 0.7, 1], settle: [0.7, 0.4, 1], dodge: [1, 0.4, 0], cower: [1, 0.2, 0.6], hands: [1, 0.2, 0.6], call: [1, 1, 1], down: [1, 0, 0], rise: [1, 0.3, 0.3], ride: [0, 0.5, 1], busy: [0.5, 0.5, 0.5] };
const KINDS = [[0.9, 0.9, 0.9], [1, 0.9, 0.1], [0.1, 0.9, 0.9], [0.6, 0.9, 0.4], [0.9, 0.4, 0.9], [1, 0.8, 0.5], [0.6, 0.7, 1], [1, 0.6, 0.1]];

export function registerDebug(ctx, system, sim, tools) {
  let lines = null; const p = [0, 0, 0];
  function overlay(on = !lines) {
    if (on && !lines) { lines = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ vertexColors: true, depthTest: false })); lines.frustumCulled = false; lines.renderOrder = 99; ctx.scene.add(lines); }
    if (!on && lines) { ctx.scene.remove(lines); lines.geometry.dispose(); lines.material.dispose(); lines = null; } return !!lines;
  }
  function draw() {
    const pos = []; const col = []; const { world, net } = sim; const f = ctx.stream.focus; const line = (a, b, c) => { pos.push(...a, ...b); col.push(...c, ...c); };
    const E = world.paths.edges;
    for (const e of world.paths.edgesNear(f.x, f.z, 90)) {
      const c = net.closed[e] ? [1, 0, 0] : net.usable(e) ? KINDS[E.kind[e]] : [0.3, 0.3, 0.3];
      for (let v = E.vertStart[e]; v + 1 < E.vertStart[e + 1]; v++) { const y = (i) => (E.yStart[e] >= 0 ? E.y[E.yStart[e] + i - E.vertStart[e]] : world.heightAt(E.xz[2 * i], E.xz[2 * i + 1])) + 0.2; line([E.xz[2 * v], y(v), E.xz[2 * v + 1]], [E.xz[2 * v + 2], y(v + 1), E.xz[2 * v + 3]], c); }
    }
    for (const q of system.list) {
      const c = COLOURS[q.state] || [1, 1, 1]; line([q.x, q.y, q.z], [q.x, q.y + 2.3, q.z], c); line([q.x, q.y + 2.3, q.z], [q.x + Math.sin(q.h) * 0.7, q.y + 2.3, q.z - Math.cos(q.h) * 0.7], c);
      if (q.target) line([q.x, q.y + 0.3, q.z], [q.target.x, q.y + 0.3, q.target.z], c); else if (q.group && q.state === 'walk') { net.point(q.edge(), Math.min(net.length(q.edge()), q.d + 2), q.laneOn(q.edge()), p); line([q.x, q.y + 0.3, q.z], [p[0], q.y + 0.3, p[1]], c); }
    }
    for (const t of tools.tiles.values()) if (t.spots) for (const s of t.spots) if (Math.hypot(s.x - f.x, s.z - f.z) < 90) for (const o of s.slots) { const y = (Number.isNaN(o.y) ? world.heightAt(o.x, o.z) : o.y) + 0.1; line([o.x, y, o.z], [o.x + Math.sin(o.heading) * 0.5, y, o.z - Math.cos(o.heading) * 0.5], [1, 0.4, 0.9]); }
    lines.geometry.dispose(); lines.geometry = new BufferGeometry(); lines.geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); lines.geometry.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  }
  const reg = (n, fn) => ctx.debug.register('peds.' + n, fn);
  reg('stats', () => system.stats());
  reg('overlay', overlay);
  reg('fill', () => { tools.fill(); return system.stats().count; });
  reg('density', (k) => system.density(k));
  reg('clear', (x = 0, z = 0, r = 1e9, s = 0) => system.clearArea(x, z, r, s));
  reg('alarm', (x, z, o) => system.alarm(x, z, o));
  reg('spawn', (preset, o) => { const a = system.spawnScripted(preset, o); return a.ped.id; });
  reg('list', () => system.list.map((q) => ({ id: q.id, preset: q.preset, state: q.state, context: q.context, x: +q.x.toFixed(2), y: +q.y.toFixed(2), z: +q.z.toFixed(2), speed: +q.speed.toFixed(2), spot: q.spot?.kind || null, scripted: q.scripted })));
  reg('contexts', () => { const out = {}; for (const e of sim.world.paths.edgesNear(ctx.stream.focus.x, ctx.stream.focus.z, tools.tier().radius)) { const c = tools.contextOf(e); out[c] = Math.round((out[c] || 0) + sim.world.paths.edges.length[e]); } return out; });
  reg('spots', () => { const out = {}; for (const t of tools.tiles.values()) for (const s of t.spots || []) out[s.kind] = (out[s.kind] || 0) + 1; return out; });
  return { update() { if (lines && sim.net) draw(); }, dispose() { overlay(false); } };
}
