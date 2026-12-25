/**
 * The town in 1987 and back today, in the real game in free roam: the bay without its marina, the motorway without its road, the date and the escudos on the display, and today's
 * pictures to the byte. ERA_ONLY=desktop|phone|high runs one part. Pictures: tests/out/era/.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { MANIFEST } from '../../src/systems.manifest.js';
import { play } from '../lib/phoneperf.mjs';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';

if (!existsSync('data/manifest.json')) { console.log('era.years: no data/, nothing to do'); process.exit(0); }
const only = process.env.ERA_ONLY;
const files = MANIFEST.includes('era') ? {} : { 'src/systems.manifest.js': `export const MANIFEST = ${JSON.stringify(['era', ...MANIFEST])};` };
/** x, z, height over the ground, heading in degrees, pitch. */
const VIEWS = {
  bay: { at: [60, 470], eye: [40, 520, 45], look: [260, 800, 0] },
  motorway: { at: [-300, -2930], eye: [-330, -2900, 16], look: [-120, -3010, 0] },
  shopping: { at: [1690, -4080], eye: [1690, -4060, 30], look: [1830, -4250, 0] },
};
const digest = (file) => createHash('sha1').update(readFileSync(file)).digest('hex');

async function look(game, { at, eye, look: to }) {
  await game.teleport(at[0], at[1], 0);
  await game.eval(([e, l]) => {
    const { ctx } = window.__game; const { world, camera } = ctx;
    ctx.game.setCameraOwner('era.test');
    const y = Math.max(0, world.heightAt(e[0], e[1])) + e[2]; camera.position.set(e[0], y, e[1]); camera.lookAt(l[0], l[2], l[1]); camera.fov = 55; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }, [eye, to]);
  await game.settle(); await game.render(); await game.render();
}

const state = (game) => game.eval(() => {
  const { ctx } = window.__game; const { world, systems } = ctx; const q = (s) => [...document.querySelectorAll(s)].filter((e) => e.offsetWidth > 0).map((e) => e.textContent).filter(Boolean);
  const near = (n, x, z) => world.roads.nearestEdge(x, z, { maxDist: 40, classMask: 1 << world.ids.roadClass[n] }) !== null;
  return { era: window.__game.cmd['era.state'](), date: q('.date'), money: q('.purse .money')[0], motorway: near('motorway', -300, -2960), sea: world.heightAt(230, 790) < 0 && world.heightAt(406, 745) < 0, quay: Boolean(world.anchor('meet.fish_quay')), traffic: systems.traffic?.stats?.().cars ?? null };
});

/** As a player does it: the page of the pause menu; the card; the game goes on. */
async function travel(game, part) {
  await game.eval((p) => { window.__era = { over: false }; window.__game.ctx.era.set(p).then(() => { window.__era.over = true; }, (e) => { window.__era.over = String(e); }); }, part);
  for (let i = 0; i < 400; i++) { await game.step(1); await game.settle().catch(() => {}); if (await game.eval(() => window.__era.over)) break; }
  assert.equal(await game.eval(() => window.__era.over), true, 'the year has changed');
}

async function walk({ game, shot, page }, name, { phone = false } = {}) {
  await play({ page, game });
  const pictures = async (label) => {
    const out = {};
    for (const [v, o] of Object.entries(VIEWS)) { if (phone && v === 'shopping') continue; await look(game, o); out[v] = digest(await shot(`${name}-${v}-${label}`)); }
    await game.eval(() => window.__game.ctx.game.setCameraOwner('player'));
    return out;
  };
  await game.eval(() => { const { ctx } = window.__game; ctx.systems.traffic.density(0); ctx.systems.peds.density(0); ctx.systems.traffic.clearArea?.(0, 0, 9000); });
  await game.step(30);
  const before = await state(game); assert.equal(before.era.id, 'now'); assert.deepEqual(before.date, []); assert.match(before.money, /€/); assert.ok(before.motorway && before.quay && !before.sea);
  await pictures('today');

  await game.eval(() => window.__game.ctx.systems.economy.add(250, 'test')); await game.step(60);
  await travel(game, 1); await page.waitForTimeout(100); await shot(`${name}-card`);
  assert.equal(await game.eval(() => document.querySelector('#era-card b')?.textContent.length > 3), true, 'the card of the part');
  for (let i = 0; i < 30; i++) await game.step(10);
  assert.equal(await game.eval(() => document.querySelector('#era-card')), null, 'the card has gone');
  await game.eval(() => { const { ctx } = window.__game; ctx.systems.traffic.density(0); ctx.systems.peds.density(0); });
  const then = await state(game); console.log(name, JSON.stringify(then));
  assert.equal(then.era.year, 1987); assert.equal(then.date.length, 1); assert.match(then.date[0], /1987$/); assert.match(then.money, /^\d+\u00a0\d{3}\$00$/); assert.ok(!then.motorway && !then.quay && then.sea);
  await pictures('1987');
  await game.teleport(-41, 345, 1); await game.step(20); await game.settle(); await game.render(); await shot(`${name}-street-1987`);

  await travel(game, 'now'); for (let i = 0; i < 40; i++) await game.step(10);
  const after = await state(game); assert.equal(after.era.id, 'now'); assert.deepEqual(after.date, []); assert.match(after.money, /€/); assert.ok(after.motorway && after.quay && !after.sea);
  await game.eval(() => { const { ctx } = window.__game; ctx.systems.traffic.density(0); ctx.systems.peds.density(0); });
  await pictures('again');
}

const o = { page: 'index', world: 'data', files };
if (!only || only === 'desktop') await run({ ...o, task: 'era.years', quality: 'low', viewport: { width: 1280, height: 720 } }, (s) => walk(s, 'desk'));
if (!only || only === 'high') await run({ ...o, task: 'era.years', quality: 'high', viewport: { width: 960, height: 540 } }, (s) => walk(s, 'high'));
if (!only || only === 'phone') { await runPhone(PHONES.pro.tall, { ...o, task: 'era.years', quality: 'low', lang: 'pt' }, (s) => walk(s, 'phone', { phone: true })); await runPhone(PHONES.pro.wide, { ...o, task: 'era.years', quality: 'low', lang: 'pt' }, async ({ game, shot, page }) => { await play({ page, game }); await travel(game, 1); for (let i = 0; i < 30; i++) await game.step(10); await game.settle(); await game.render(); await shot('phone-wide-1987'); }); }
console.log('era.years: ok');
