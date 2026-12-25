/**
 * Happenings and acquaintances played through in the game itself, on the real map, by the player's own sticks, prompts and buttons of the card: on a desktop and, with `phone`, on the owner's phone.
 *   node tests/e2e/activities.play.mjs [desktop|phone|tall] [ids…]     e.g. `desktop snatch odete.tray`
 * Pictures of each beat: tests/out/activities/<profile>-<id>-<n>-<beat>.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { REGISTRY } from '../../src/systems.registry.js';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { player } from './activities.player.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const [profile = 'desktop', ...ids] = process.argv.slice(2); const all = new Set([...MANIFEST, 'activities']); const manifest = REGISTRY.map((r) => r.id).filter((id) => all.has(id));
/** Where he is when it begins, the hour, and the end that counts. */
const PLAYS = { snatch: ['meet.station', 12], crates: ['meet.estoril_gardens', 12], push: ['meet.station', 11], slip: ['meet.view_marina', 12], market: ['meet.vans_1', 9], bump: ['meet.station', 12, 'settled'], busker: ['meet.station', 16], wedding: ['meet.estoril_gardens', 12, 'done', 'poor'], film: ['meet.monte_view', 12], fireworks: ['meet.view_bay', 22] };
const FAVOURS = { 'odete.tray': 12, 'celeste.wreath': 11, 'fatima.fare': 14, 'valdemar.keys': 13, 'amparo.home': 16 };
const wanted = ids.length ? ids : ['snatch', 'slip', 'market', 'bump', 'fireworks', 'celeste.wreath', 'odete.tray', 'amparo.home'];

const options = { task: 'activities.play', page: 'index', world: 'data', quality: process.env.ACT_TIER ?? (profile === 'desktop' ? 'medium' : 'low'), manifest, init: player };
const play = async ({ page, game, shot, touch }) => {
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('PAGE', m.text().slice(0, 300)); });
  if (touch) await touch.tap('#card-menu li:first-child button'); else await page.click('#card-menu li:first-child button'); await page.waitForSelector('#card', { state: 'hidden' });
  await page.exposeFunction('__shot', async (name) => { await shot(`${profile}-${name}`); }); await game.eval(() => { window.__act.take(); window.__game.ctx.systems.economy?.add(100, 'test'); }); const bad = [];
  // The one who plays is no clever walker: what he does not reach, he tries once more from the same place, where something else is found.
  const again = new Set(); for (const id of wanted) {
    const [at, hour, ...good] = PLAYS[id] ?? [null, FAVOURS[id], 'done']; assert.ok(hour !== undefined, 'unknown: ' + id); await game.setTime(hour); const from = (await game.cmd('activities.log')).length; const t = Date.now();
    const got = await game.eval(async ([what, where]) => { const A = window.__act; try { if (where) { await A.go(where); return await A.plays[what](); } const [who, f] = what.split('.'); return await A.favour(who, f); } catch (e) { return 'threw ' + (e?.stack ?? e); } finally { window.__game.cmd['activities.end'](); A.free(); if (window.__game.ctx.systems.heat?.level) window.__game.ctx.systems.heat.clear('test'); await A.frames(20); } }, [id, at]);
    const log = (await game.cmd('activities.log')).slice(from); const seen = log.filter((l) => l.seen); console.log(`${id}: ${got} (${Math.round((Date.now() - t) / 1000)} s of the clock), ${log.length} came and went${seen.length ? ', IN VIEW ' + JSON.stringify(seen) : ''}`);
    if (!(good.length ? good : ['done']).includes(got) && !again.has(id)) { again.add(id); wanted.splice(wanted.indexOf(id) + 1, 0, id); if (seen.length) bad.push(id + ' in view'); continue; }
    if (!(good.length ? good : ['done']).includes(got)) bad.push(`${id}: ${got} ${JSON.stringify(await game.cmd('activities.state'))}`); if (seen.length) bad.push(id + ' in view');
  }
  const heard = await game.eval(() => window.__act.heard.filter((e) => e[0].startsWith('a'))); console.log(JSON.stringify(heard)); assert.deepEqual(bad, []);
};
if (profile === 'desktop') await run({ ...options, viewport: { width: 960, height: 540 } }, play); else await runPhone(PHONES.pro[profile === 'tall' ? 'tall' : 'wide'], options, play);
