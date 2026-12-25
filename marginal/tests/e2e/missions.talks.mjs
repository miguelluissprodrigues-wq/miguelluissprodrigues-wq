/**
 * The picture of every talk of the story that takes the controls away: begun at its step, both heads have to be in the picture, on a wide screen and on an upright phone.
 * Each is walked up to from several sides (of eight, 4.2 m away, those from which there is a way; WAYS=3 of them): the line of sight to each head has to pass the other person, too, and no head may lie behind the display.
 *   PHONE=tall|wide one layout      TALKS=regresso.graca,…  some only      WAYS=8 from how many sides
 * Pictures: tests/out/missions/talk-<layout>-<mission>-<step>.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MISSIONS } from '../../src/content/missions/index.js';
import { MANIFEST } from '../../src/systems.manifest.js';
import { REGISTRY } from '../../src/systems.registry.js';
import { PHONES, runPhone } from './lib/phone.mjs';
import { pilot } from './missions.pilot.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const all = new Set([...MANIFEST, 'landmarks', 'missions', 'economy']); const manifest = REGISTRY.map((r) => r.id).filter((id) => all.has(id));
const WAYS = Number(process.env.WAYS ?? 3);
const talks = MISSIONS.flatMap((m) => m.steps.filter((s) => s.do === 'talk').map((s) => ({ id: m.id, step: s.id, name: `${m.id}.${s.id}` }))).filter((t) => !process.env.TALKS || process.env.TALKS.split(',').includes(t.name));

for (const way of ['tall', 'wide'].filter((w) => !process.env.PHONE || process.env.PHONE === w)) {
  const bad = [];
  await runPhone(PHONES.pro[way], { task: 'missions.talks', page: 'index', world: 'data', quality: 'low', lang: way === 'tall' ? 'pt' : 'en', manifest, init: pilot, context: { deviceScaleFactor: 1 } }, async ({ game, touch, shot, page }) => {
    await touch.tap('#card-menu li:first-child button'); await page.waitForSelector('#card', { state: 'hidden' }); await game.eval(() => window.__pilot.take());
    for (const t of talks) for (let way0 = 0, went = 0, turn = 0; way0 < 8 && went < WAYS; way0++, turn = (turn + 3) % 8) {
      const open = await game.eval(async ({ id, step, turn }) => {
        const g = window.__game; const p = window.__pilot; const state = () => g.cmd['missions.state'](); let ready = false; g.cmd['missions.start'](id, step, true).then(() => { ready = true; const q = state().target; if (q) g.cmd['player.place'](q.x + Math.sin(turn * Math.PI / 4) * 4.2, q.z - Math.cos(turn * Math.PI / 4) * 4.2, 0); });   // before the next step, or a checkpoint beside somebody would open the talk
        for (let i = 0; i < 6000 && !ready; i++) await p.loading();
        await p.until(() => { const c = state().current; return c?.step === step && c.state === 'play'; }, 25);
        // `place` loads nothing, `teleport` does: without the walls no side is judged rightly.
        const to = state().target; if (to) { const x = to.x + Math.sin(turn * Math.PI / 4) * 4.2; const z = to.z - Math.cos(turn * Math.PI / 4) * 4.2; await g.teleport(x, z, 0, to.y); await p.until(() => false, 0.5); }
        // From that side, if there is level ground and nothing in between.
        const { physics, player } = g.ctx.systems; const q0 = state().target; if (!q0) return g.ctx.input.context === 'dialog' ? 'open' : 'nobody'; const v = { x: Math.sin(turn * Math.PI / 4), y: 0, z: -Math.cos(turn * Math.PI / 4) }; const x = q0.x + v.x * 4.2; const z = q0.z + v.z * 4.2; const mask = physics.GROUPS.STATIC | physics.GROUPS.PROP | physics.GROUPS.VEHICLE; const y0 = q0.y ?? player.position.y;
        for (let s = 0.7; s <= 4.3; s += 0.6) if (Math.abs(physics.groundAt(q0.x + v.x * s, q0.z + v.z * s, y0 + 1.2) - y0) > 0.5) return `no way: ground ${(physics.groundAt(q0.x + v.x * s, q0.z + v.z * s, y0 + 1.2) - y0).toFixed(2)} at ${s.toFixed(1)}`; const y1 = physics.groundAt(x, z, y0 + 1.2);
        for (const side of [-0.45, -0.2, 0, 0.2, 0.45]) for (const up of [0.2, 0.35, 0.9, 1.3]) { const hit = physics.raycast({ x: x - v.z * side, y: y1 + up, z: z + v.x * side }, { x: -v.x, y: (y0 - y1) / 4.2, z: -v.z }, 3.8, mask); if (hit) return 'no way: something at ' + hit.distance.toFixed(1); }
        if (g.ctx.input.context === 'dialog') return 'open'; g.cmd['player.place'](x, z, 0); await p.until(() => false, 0.4);
        return p.until(() => { const q = state().target; if (q) p.walk({ x: q.x, z: q.z }); return g.ctx.input.context === 'dialog'; }, 25);
      }, { ...t, turn }); if (String(open).startsWith('no way')) { console.log(way, t.name, turn * 45 + '°', open); if (way0 === 7) assert.ok(went, t.name + ': nobody can come to him'); continue; } went++; assert.notEqual(open, 'open', t.name + ': the talk began before he had come'); assert.notEqual(open, 'nobody', t.name);
      if (!open) { await shot(`talk-${way}-${t.id}-${t.step}-stuck`); throw new Error(`${t.name}: he does not get to talk ${JSON.stringify({ s: await game.cmd('missions.state'), p: await game.eval(() => { const q = window.__game.ctx.systems.player; const { x, y, z } = q.position; return { x, y, z, state: q.state, context: window.__game.ctx.input.context }; }) })}`); } await game.eval(() => window.__pilot.free()); await game.step(75); await game.settle(); await game.render();
      const heads = await game.cmd('missions.heads'); const name = `${t.name} from ${turn * 45}°`; const hidden = await game.eval((list) => { const v = document.querySelector('canvas').getBoundingClientRect(); return (list ?? []).filter((h) => { const x = v.left + ((h.x + 1) / 2) * v.width; const y = v.top + ((1 - h.y) / 2) * v.height; return [...document.querySelectorAll('#hud *')].some((e) => { if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || (e.childElementCount && e.tagName !== 'CANVAS')) return false; const r = e.getBoundingClientRect(); return r.width * r.height < v.width * v.height * 0.3 && x > r.left && x < r.right && y > r.top && y < r.bottom; }); }).length; }, heads); await shot(`talk-${way}-${t.id}-${t.step}${went > 1 ? '-' + went : ''}`); console.log(way, name, `hidden ${hidden}`, JSON.stringify(heads));
      if (!heads?.every((h) => h.front && Math.abs(h.x) < 0.95 && Math.abs(h.y) < 0.8) || hidden || heads.some((h) => h.clear < 0.4) || heads[1].facing < 0.8) bad.push(name + (hidden ? ' (behind the display)' : heads?.some((h) => h.clear < 0.4) ? ' (behind the other)' : ''));
    }
    await game.cmd('missions.leave');
  });
  assert.deepEqual(bad, [], `${way}: somebody is not in the picture`);
}
