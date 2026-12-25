/**
 * Each happening as it stands there when the player comes: begun near him by the system itself, then looked at from nearby, with nothing pressed. Real map, the game's own page.
 *   ACT=snatch,bump   some only      ACT_TIER=low|high      ACT_AT=anchor   where he is
 * Pictures: tests/out/activities/look-<id>.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { HAPPENINGS } from '../../src/content/happenings.js';
import { MANIFEST } from '../../src/systems.manifest.js';
import { REGISTRY } from '../../src/systems.registry.js';
import { run } from './lib/browser.mjs';
import { player } from './activities.player.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const all = new Set([...MANIFEST, 'activities']); const manifest = REGISTRY.map((r) => r.id).filter((id) => all.has(id)); const wanted = process.env.ACT?.split(',') ?? HAPPENINGS.map((d) => d.id);
const HOUR = { visitor: 18.4, fireworks: 22.3, market: 9.5, busker: 17 }; const AT = { market: 'meet.vans_1', slip: 'meet.view_marina', fireworks: 'meet.view_bay', film: 'meet.monte_view' };

await run({ task: 'activities.look', page: 'index', world: 'data', quality: process.env.ACT_TIER ?? 'medium', manifest, viewport: { width: 960, height: 540 }, init: player }, async ({ page, game, shot }) => {
  page.on('console', (m) => { if (m.type() !== 'log') console.log('PAGE', m.text().slice(0, 300)); });
  await page.click('#card-menu li:first-child button'); await page.waitForSelector('#card', { state: 'hidden' }); await game.eval(() => window.__act.take());
  const bad = [];
  for (const id of wanted) {
    const at = process.env.ACT_AT ?? AT[id] ?? 'meet.station'; await game.setTime(HOUR[id] ?? 12); const r = await game.eval(([a, b]) => window.__act.look(a, b), [id, at]); console.log(id, JSON.stringify(r)); const seen = r.log.filter((l) => l.seen); if (!r.ok) bad.push(id + ' finds no place'); if (seen.length) bad.push(id + ': in view ' + JSON.stringify(seen)); await game.render(); await shot('look-' + id);
    await game.eval(async () => { window.__game.cmd['activities.end'](); window.__game.view(null); await window.__act.frames(60); });
  }
  const errors = await game.errors(); assert.deepEqual(errors, []); assert.deepEqual(bad, []);
});
