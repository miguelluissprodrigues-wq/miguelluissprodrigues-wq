/**
 * Part I of the saga, the street, in the game itself on the real map: Zé in 1987, missions `vespera latas nevoeiro` one after the other, played by the pilot of `missions.pilot.mjs`, the first begun by command from today.
 *   SAGA=vespera,latas,…  some only (each is then begun by itself)      SAGA_ANSWERS=1  the other answer of each choice      SAGA_LAMP=run  he does not stop for the lamp
 *   SAGA_FAILS=1  each is failed at every checkpoint in the ways it can fail and taken up again      SAGA_LANG=en|pt      SAGA_TIER      SAGA_CARS density      SAGA_SMALL=1  no pictures
 *   SAGA_PHONE=tall|wide  on the reference phone in free roam, by thumb: the page of the pause menu, every talk, the choice, the card of a failure; at the wheel the pilot (tall: Portuguese, wide: English)
 * Prints the seconds of play of every step and mission; none may take longer than eight minutes. One failure a mission that nobody planned is a MISHAP, the second an error. Pictures: tests/out/missions/saga-<mission>-*.png.
 */
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { SAGA } from '../../src/content/missions/index.js';
import { MANIFEST } from '../../src/systems.manifest.js';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { pilot } from './missions.pilot.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const E = process.env; const wanted = E.SAGA?.split(',') ?? SAGA.map((m) => m.id); const other = E.SAGA_ANSWERS === '1'; const drivesOn = E.SAGA_LAMP === 'run'; const phone = E.SAGA_PHONE ?? null; const tag = `${phone ?? ''}${phone ? '-' : ''}${other ? 'b' : 'a'}${drivesOn ? 'r' : ''}`;
/** In each: the step at which it is broken off, how, and the words that he has to be told. */
const WAYS = {
  vespera: [['front', (g) => g.drain(), 'missions.vespera.fail.bottles'], ['front', (g) => g.struck(), 'missions.vespera.fail.struck'], ['jeep', (g) => g.boxed(), 'missions.vespera.fail.caught'], ['jeep', (g) => g.stray(), 'missions.fail.behind'], ['jeep', (g) => g.wreck(), 'missions.fail.finished']],
  latas: [['rank', (g) => g.drain(), 'missions.latas.fail.tins'], ['rank', (g) => g.struck(), 'missions.latas.fail.struck'], ['wrong', (g) => g.boxed(), 'missions.latas.fail.caught'], ['wrong', (g) => g.stray(), 'missions.fail.behind'], ['wrong', (g) => g.wreck(), 'missions.fail.finished']],
  nevoeiro: [['lando', (g) => g.drain(), 'missions.nevoeiro.fail.gent'], ['lando', (g) => g.struck(), 'missions.nevoeiro.fail.struck'], ['lando', (g) => g.boxed(), 'missions.nevoeiro.fail.caught'], ['lando', (g) => g.late(), 'missions.nevoeiro.fail.fog'], ['lando', (g) => g.stray(), 'missions.fail.behind'], ['lando', (g) => g.wreck(), 'missions.fail.finished']],
};

/** `voice`: a line gone on to by hand while nobody can speak it is launched without an engine and reports an error (asked for in docs/systems/missions.md, "Needs from others"). Mended here until it is there; nothing when it is. */
const VOICE = 'src/audio/voice/index.js'; const spoken = await readFile(new URL('../../' + VOICE, import.meta.url), 'utf8'); const mended = spoken.replace('if (!engine) { write(line); return; }', 'if (!engine) { line.soon = 0; write(line); return; }');
const o = { ...(mended === spoken ? {} : { files: { [VOICE]: mended } }), task: 'missions.saga', page: 'index', world: 'data', quality: E.SAGA_TIER ?? 'low', lang: E.SAGA_LANG ?? (phone === 'wide' ? 'en' : 'pt'), manifest: MANIFEST, init: pilot };
await (phone ? (fn) => runPhone(PHONES.pro[phone], { ...o, params: { roam: '1' }, context: { deviceScaleFactor: 1.5 } }, fn) : (fn) => run({ ...o, viewport: { width: 960, height: 540 } }, fn))(async ({ page, game, shot, touch }) => {
  page.on('console', (m) => { if (/^missions:/.test(m.text())) console.log(m.text()); });
  const state = () => game.cmd('missions.state');
  const picture = async (name) => { if (E.SAGA_SMALL) return; await game.eval(async () => { await window.__game.settle(); }); await game.render(); await shot('saga-' + name); };
  const until = (test, seconds) => game.eval(([t, s]) => { const f = new Function("s", "g", "return " + t); return window.__pilot.until(() => f(window.__game.cmd["missions.state"](), window.__game), s); }, [test, seconds]);
  const PLAY = '#card-menu li:first-child button'; if (phone) await touch.tap(PLAY); else await page.click(PLAY); await page.waitForSelector('#card', { state: 'hidden' });
  await game.eval(() => { window.__pilot.take(); window.__pilot.haste = 1.6; });
  // He leaves the present: the story begins of itself behind the card, at the first mission or at the one that is asked for.
  const begin = async (id) => {
    if (phone) {
      await game.step(20); await touch.tap('[data-touch=pause]'); await game.step(20); await touch.tap('#menu [data-id="freedrive"]'); await game.step(6); const row = `#menu [data-id="saga-${id === 'vespera' ? 'begin' : id}"]`; await page.locator(row).scrollIntoViewIfNeeded(); await game.step(2); await picture(`page-${phone}`); await touch.tap(row);
      for (let i = 0; i < 900 && (await state().catch(() => null))?.current?.id !== id; i++) { await game.step(1); await game.settle().catch(() => {}); }
      await game.eval((k) => { window.__pilot.take(); window.__game.ctx.systems.traffic?.density(k); }, Number(E.SAGA_CARS ?? 0.5)); return;
    }
    await game.eval((m) => { window.__on = null; const go = m === 'vespera' ? window.__game.cmd['missions.begin']('street', 1) : window.__game.cmd['missions.start'](m); go.then(() => { window.__on = true; }, (e) => { window.__on = String(e); }); }, id);
    for (let i = 0; i < 900 && !(await game.eval(() => window.__on)); i++) { await game.step(1); await game.settle().catch(() => {}); }
    assert.equal(await game.eval(() => window.__on), true, id); await game.eval((k) => { window.__pilot.take(); window.__game.ctx.systems.traffic?.density(k); }, Number(E.SAGA_CARS ?? 0.5));
  };
  for (const mission of SAGA.filter((m) => wanted.includes(m.id))) {
    const { id } = mission; let n = 0;
    const before = await state(); if (before.waiting.includes(id)) { if (before.current?.id !== id) await game.eval((m) => window.__pilot.begin(m), id); } else if (before.current?.id !== id) await begin(id);
    await until('s.current && s.current.state === "play"', 20); assert.equal((await state()).current?.id, id);
    const era = await game.cmd('era.state'); assert.equal(era.date, mission.date); assert.equal(era.currency, 'PTE');
    await game.eval(([goals, past]) => { Object.assign(window.__pilot, { goals, past }); }, [{ vespera: ['meet.drop_square', 'meet.monte_view', 'venue.nortada'], latas: ['venue.nortada', 'meet.boca', 'meet.station'], nevoeiro: ['venue.nortada', 'meet.station', 'meet.monte_view'] }[id], drivesOn ? 'lamp' : null]);
    const ways = E.SAGA_FAILS ? [...WAYS[id]] : []; let guard = 0; let mishap = null; const spent = {}; let money = await game.eval(() => window.__game.ctx.systems.economy.money);
    for (;;) {
      const s = await state(); if (!s.current || s.current.id !== id) break; assert.ok(++guard < 80, 'no end of steps'); const { step } = s.current; const def = mission.steps.find((q) => q.id === step);
      if (ways[0]?.[0] === step) { await breakOff(id, ways.shift()); continue; }
      if (def.do === 'talk') { const r = await game.eval(() => window.__pilot.go({ seconds: 200, talk: true })); spent[step] = r.seconds; if (r.talks) { await game.step(50); await picture(`${id}-${tag}-${n++}-${step}`); if (phone) { const v = page.viewportSize(); let taps = 0; const from = step; while (taps < 24 && (await state()).current?.step === from && await game.eval(() => window.__game.ctx.input.context === 'dialog')) { await touch.tap([v.width * 0.5, v.height * 0.32]); await game.step(12); taps++; } assert.ok(taps <= def.lines.length + 1, `${step}: ${taps} taps for ${def.lines.length} lines`); const now = await state(); if (now.current?.step !== from) continue; } } }
      if (def.do === 'choice') { await until('g.ctx.input.context === "dialog"', 5); await game.step(8); await picture(`${id}-${tag}-${n++}-${step}`); if (phone) { const boxes = page.locator('#missions .sheet.on button'); const b = boxes.nth(other ? 1 : 0); const q = await b.boundingBox(); assert.ok(q.height >= 47.5, JSON.stringify(q)); await touch.tap([q.x + q.width / 2, q.y + q.height / 2]); } else { if (other) await game.eval(() => window.__pilot.press('menuRight')); await game.eval(() => window.__pilot.press('confirm')); } await game.step(4); continue; }
      const r = await game.eval(() => window.__pilot.go({ seconds: 420 })); spent[step] = (spent[step] ?? 0) + r.seconds; console.log(`${id}.${step}: ${JSON.stringify(r)}`);
      const after = await state();
      if (after.current?.id === id && after.current.state === 'failed') { console.log(`MISHAP ${id}.${step}: ${after.reason}`); await game.step(40); await picture(`${id}-${tag}-mishap-${step}`); if (mishap) throw new Error(`${id}.${step} failed: ${after.reason}, after ${mishap}`); mishap = `${step} ${after.reason}`; await again(); continue; }
      if (after.current?.id === id && after.current.step === step) { await picture(`${id}-${tag}-stuck`); throw new Error(`${id}.${step} does not end: ${JSON.stringify(after)}`); }
      if (def.do !== 'talk') { await game.step(30); await picture(`${id}-${tag}-${n++}-${step}-then`); }
    }
    const end = await state(); assert.ok(end.done.includes(id), id + ' is done'); await game.step(50); await picture(`${id}-${tag}-${n++}-passed`);
    const all = Object.values(spent).reduce((a, b) => a + b, 0); const play = await game.eval((m) => window.__game.ctx.systems.missions.log().find((q) => q.id === m).seconds, id); const saga = await game.cmd('missions.saga'); money = await game.eval(() => window.__game.ctx.systems.economy.money) - money;
    console.log(`${id}: passed, ${Math.floor(play / 60)}:${String(play % 60).padStart(2, '0')} on the card (${all} s with what was played twice), paid ${money}, flags ${JSON.stringify(saga.flags)}, debt ${saga.leads.street.debt}, marbles ${saga.marbles}`); assert.ok(play < 480, 'no longer than eight minutes'); assert.ok(money >= mission.pay, 'paid in escudos');
    await game.eval(() => window.__pilot.until(() => false, 9)); await picture(`${id}-${tag}-${n++}-radio`);
  }
  if (!E.SAGA) { const saga = await game.cmd('missions.saga'); assert.deepEqual(saga.leads.street.finished, [1]); assert.equal(saga.leads.street.debt, other ? 1500 : 300); assert.equal((await state()).waiting.length, 0); }
  const missing = await game.eval(() => window.__game.ctx.i18n.missing().filter((k) => /missions|dialogue/.test(k))); assert.deepEqual(missing, [], 'every word in both languages');

  async function again() { if (phone) { const b = await page.locator('button:visible, [role=button]:visible').filter({ hasText: /Retry|Repetir/ }).first().boundingBox(); assert.ok(b.height >= 44 && b.width >= 44, JSON.stringify(b)); await touch.tap([b.x + b.width / 2, b.y + b.height / 2]); } else await game.eval(() => window.__pilot.press('confirm')); assert.ok(await until('s.current && s.current.state === "play"', 20), 'taken up again'); await game.step(10); }
  /** Fail it for real, not by command, read the reason, and go on at the checkpoint. */
  async function breakOff(id, [step, how, reason]) {
    await how({
      drain: () => game.eval(() => { const g = window.__game; const v = g.ctx.systems.player.vehicle; for (let i = 0; i < 9; i++) { g.ctx.events.emit('vehicle:impact', { vehicle: v, impulse: v.mass * 9, other: { kind: 'static' } }); g.step(40); if (g.cmd['missions.state']().current?.state === 'failed') return; } }),
      struck: () => game.eval(() => { const { ctx } = window.__game; const p = ctx.systems.player.position; ctx.events.emit('crime', { kind: 'hitAndRun', x: p.x, z: p.z, severity: 2, witnessed: false, vehicle: ctx.systems.player.vehicle }); }),
      boxed: () => game.eval(() => { const p = window.__pilot; return p.until(() => { const v = window.__game.ctx.systems.player.vehicle; if (v) v.setInput({ throttle: 0, brake: 1, steer: 0 }); return window.__game.cmd['missions.state']().current?.state === 'failed'; }, 60); }),
      late: () => game.eval(() => window.__pilot.until(() => { const g = window.__game; for (let i = 0; i < 20; i++) g.ctx.systems.missions.update(1); return g.cmd['missions.state']().current?.state === 'failed'; }, 60)),
      stray: () => game.eval(async () => { const g = window.__game; g.ctx.systems.player.leave(); g.step(4); const p = g.ctx.systems.player.position; await g.teleport(p.x + 160, p.z - 180, 0); g.step(20); }),
      wreck: () => game.eval(() => { const g = window.__game; g.ctx.systems.player.vehicle.state.wrecked = true; g.step(4); }),
    });
    const s = await state(); assert.equal(s.current?.state, 'failed', `${id}.${step}: ${reason}`); assert.equal(s.reason, reason, `${id}.${step}`); console.log(`${id}.${step} fails: ${reason}`); await game.step(40); await picture(`${id}-fail-${reason.split('.').at(-1)}`); await again(); const at = (await state()).current.step; assert.equal(at, step, 'goes on at the checkpoint'); 
  }
});
console.log('missions.saga: ok');
