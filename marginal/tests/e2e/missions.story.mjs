/**
 * Chapter 1 in the game itself (`index.html`, the real map, the real manifest with whatever of the story's peers it lacks): missions 1 to 3 from "New game" to the third postcard, played by a pilot
 * that turns the player's own sticks and buttons and follows the way on the map, among the traffic. Seeded and stepped; each mission is also failed once and taken up again from its checkpoint.
 *   MISSIONS=regresso,carga,ingles   some missions only      MISSIONS_TIER=low|high      MISSIONS_LANG=en|pt      MISSIONS_SMALL=1   no pictures
 *   MISSIONS_CARS=0.5   share of the usual traffic (half: the pilot is no patient driver, and the machine is slow)
 *   MISSIONS_WITH=peds,save   more systems than the manifest has
 * One failure a mission that nobody planned (a crash in the traffic) is printed as MISHAP and taken up again from the checkpoint; the second ends the test.
 * Pictures: tests/out/missions/<mission>-<n>-<step>.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MISSIONS } from '../../src/content/missions/index.js';
import { MANIFEST } from '../../src/systems.manifest.js';
import { REGISTRY } from '../../src/systems.registry.js';
import { run } from './lib/browser.mjs';
import { pilot } from './missions.pilot.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const wanted = process.env.MISSIONS?.split(',') ?? MISSIONS.map((m) => m.id);
const all = new Set([...MANIFEST, 'ui', 'landmarks', 'heat', 'police', 'combat', 'missions', 'economy', ...(process.env.MISSIONS_WITH?.split(',') ?? [])]);
const manifest = REGISTRY.map((r) => r.id).filter((id) => all.has(id));
const quality = process.env.MISSIONS_TIER ?? 'low'; const lang = process.env.MISSIONS_LANG ?? 'en'; const pictures = !process.env.MISSIONS_SMALL;
/** Where each is broken off on purpose, and how. */
const BREAK = { regresso: ['home', 'missions.fail.cargo'], carga: ['beach', 'missions.fail.spoiled'], ingles: ['lose', 'missions.fail.caught'] };

await run({ task: 'missions.story', page: 'index', world: 'data', quality, lang, manifest, viewport: { width: 960, height: 540 }, init: pilot }, async ({ page, game, shot }) => {
  page.on('console', (m) => { if (/^missions:/.test(m.text())) console.log(m.text()); });
  const state = () => game.cmd('missions.state');
  const picture = async (name) => { if (!pictures) return; await game.eval(async () => { await window.__game.settle(); }); await game.render(); await shot(name); };
  await game.eval((id) => { for (const m of id) window.__game.cmd['missions.pass'](m); }, MISSIONS.slice(0, MISSIONS.findIndex((m) => m.id === wanted[0])).map((m) => m.id));
  await page.click('#card-menu li:first-child button');
  await page.waitForSelector('#card', { state: 'hidden' });
  await game.eval((k) => { window.__pilot.take(); window.__game.ctx.systems.traffic?.density(k); }, Number(process.env.MISSIONS_CARS ?? 0.5));
  for (const mission of MISSIONS.filter((m) => wanted.includes(m.id))) {
    const { id } = mission; const began = Date.now(); let n = 0;
    if (id !== 'regresso' || (await state()).current === null) {
      await game.eval((m) => window.__pilot.begin(m), id);
    }
    await game.eval(() => window.__pilot.until(() => window.__game.cmd['missions.state']().hud !== null, 12));
    await picture(`${id}-${n++}-start`);
    let failed = false; let guard = 0; let mishap = null;
    for (;;) {
      const s = await state();
      if (!s.current || s.current.id !== id) break;
      assert.ok(++guard < 40, 'no end of steps');
      const { step } = s.current;
      const [where, why] = BREAK[id];
      if (step === where && !failed) {
        failed = true;
        await game.eval(() => window.__pilot.go({ seconds: 5 }));
        await game.cmd('missions.fail', why); await game.step(40); await picture(`${id}-${n++}-returned`);
        assert.equal((await state()).current.state, 'failed');
        await game.eval(() => window.__pilot.press('confirm'));
        await game.eval(() => window.__pilot.until(() => window.__game.cmd['missions.state']().current?.state === 'play', 15));
        const again = await state(); assert.equal(again.current.step, where, 'goes on where the checkpoint was');
        continue;
      }
      const r = await game.eval((q) => window.__pilot.go({ seconds: q }), 420);
      console.log(`${id}.${step}: ${JSON.stringify(r)}`);
      const after = await state();
      if (after.current?.id === id && after.current.state === 'failed') {
        // Once a mission the traffic may spoil it for the pilot, as for anybody: again from the checkpoint. It is printed, and twice is an error.
        console.log(`MISHAP ${id}.${step}: ${after.reason}`); if (mishap) throw new Error(`${id}.${step} failed: ${after.reason}, after ${mishap}. ${JSON.stringify(after)}`);
        mishap = `${step} ${after.reason}`; await game.step(40); await picture(`${id}-mishap`); await game.eval(() => window.__pilot.press('confirm'));
        await game.eval(() => window.__pilot.until(() => window.__game.cmd['missions.state']().current?.state === 'play', 15)); assert.equal((await state()).current.state, 'play', 'taken up again'); continue;
      }
      if (after.current?.id === id && after.current.step === step) { await picture(`${id}-stuck`); throw new Error(`${id}.${step} does not end: ${JSON.stringify(after)}`); }
      await game.step(25); await picture(`${id}-${n++}-${after.current?.step ?? 'passed'}`);
    }
    const end = await state();
    assert.ok(end.done.includes(id), id + ' is done');
    console.log(`${id}: passed, ${((Date.now() - began) / 1000).toFixed(0)} s of clock time, money ${await game.eval(() => window.__game.ctx.systems.economy.money)}`);
    await game.eval(() => window.__pilot.until(() => false, 8));
  }
  const missing = await game.eval(() => window.__game.ctx.i18n.missing().filter((k) => /missions|dialogue/.test(k)));
  assert.deepEqual(missing, [], 'every word in both languages');
});
