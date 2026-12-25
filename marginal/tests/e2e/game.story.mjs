/**
 * The first ten minutes of a new player, through `index.html` with the game's own manifest on the real map; a pilot (missions.pilot.mjs) turns the player's own sticks and buttons.
 *   opening   title, New game, the black, the objective on the display and the map, mission 1 to its end among the traffic, the wallet, the word that opens mission 2, the save
 *   again     a car, an hour, rain, a gun, money; the page is loaded again; Continue brings it all back
 *   fail      mission 2 failed by death, by arrest and by losing the van, each taken up again from its checkpoint
 *   free      between missions: the hospital and the police station take their fee from the wallet, his car waits there; a tile is found and read
 *   title     free roam leaves the save alone and has no story; New game over a save asks, and begins without loading the page again
 *   GAME_STORY=desktop,tall,wide   some profiles only   GAME_STORY_PART=opening,again,…   some parts only (what they need is set up)   GAME_CARS=0.5   share of the traffic
 * Pictures: tests/out/game/story-<profile>-<beat>.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { PLAY, beats, light, survey } from './game.tools.mjs';
import { pilot } from './missions.pilot.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.GAME_STORY?.split(','); const parts = process.env.GAME_STORY_PART?.split(','); const part = (n) => !parts || parts.includes(n);
const PROFILES = { desktop: ['high', null, 'en'], tall: ['low', PHONES.pro.tall, 'pt'], wide: ['low', PHONES.pro.wide, 'en'] };
const { beat, end } = beats();

/** Runs in the page. */
function book() {
  const g = window.__game; const { ctx } = g; const S = ctx.systems; const B = window.__b = { notes: [], money: [], missions: [], saves: 0 };
  ctx.events.on('ui:notify', (n) => B.notes.push(n.text)); const { notify } = S.ui; S.ui.notify = (n) => { B.notes.push(n.text); return notify.call(S.ui, n); }; ctx.events.on('money:change', (m) => B.money.push([m.delta, m.reason]));
  for (const t of ['start', 'step', 'checkpoint', 'fail', 'pass', 'leave']) ctx.events.on('mission:' + t, (e) => B.missions.push([t, e.id, e.step ?? e.reason ?? null]));
  ctx.events.on('save:done', () => { B.saves++; });
  /** What a save has to bring back. */
  B.look = () => { const p = S.player.position; return { x: p.x, z: p.z, vehicle: S.player.vehicle?.type ?? null, color: S.player.vehicle?.color ?? null, clock: ctx.time.clock, day: ctx.time.day, weather: ctx.env.weather.kind, money: S.economy.money, done: S.missions.done, flags: S.missions.flags, health: Math.round(S.player.health), weapons: S.combat.serialize().weapons, station: S.radio.station }; };
  B.marks = () => S.ui.markers().map((m) => m.kind);
}

for (const [name, [quality, phone, lang]] of Object.entries(PROFILES)) {
  if (only && !only.includes(name)) continue;
  const options = { task: 'game.story', page: 'index', world: 'data', quality, lang, init: pilot, params: { roam: '0' } };
  const go = async (session) => {
    const { page, frame, game, touch } = session; const { shot } = session; await light(session);
    const tap = (sel) => (phone ? touch.tap(sel) : page.click(sel));
    const state = () => game.cmd('missions.state'); const entries = () => page.$$eval('#card-menu button', (l) => l.map((b) => b.dataset.id));
    /** A picture; what the display says of itself; nothing over anything else. */
    const look = async (what, { has = [], not = [], loose = false } = {}) => {
      await game.settle(); await game.step(14); await game.settle(); await game.render(); await shot(`story-${name}-${what}`);
      const s = await survey(game); if (!loose) assert.deepEqual(s.bad, [], what + ': layout');
      for (const id of has) assert.ok(s.hud.includes(id), `${what}: ${id} is not to be seen: ${s.hud}`); for (const id of not) assert.ok(!s.hud.includes(id), `${what}: ${id} is there: ${s.hud}`); return s;
    };
    const into = async () => { await game.eval(book); await game.eval((k) => { window.__pilot.take(); window.__game.ctx.systems.traffic.density(k); }, Number(process.env.GAME_CARS ?? 0.5)); };
    const until = (test, seconds = 20) => game.eval(([src, t]) => window.__pilot.until(new Function('g', 'S', 'return ' + src).bind(null, window.__game, window.__game.ctx.systems), t), [test, seconds]);
    const playing = "S.missions.current?.state === 'play'";
    /** The black is over, the mission can be played. */
    const on = async () => { for (let i = 0; i < 900; i++) { if (await game.eval(() => window.__game.ctx.systems.missions.current?.state === 'play')) return; await game.step(2); await page.waitForTimeout(25); if (i % 20 === 19) await game.settle(); } await shot(`story-${name}-stuck`); throw new Error('the mission does not begin: ' + JSON.stringify([await state(), await game.eval(() => { const { ctx } = window.__game; const S = ctx.systems; return { paused: ctx.time.paused, locked: S.player.locked, state: S.player.state, context: ctx.input.context, vehicle: S.player.vehicle?.type ?? null, errors: window.__game.errors.map(String) }; })])); };
    const pass = async (seconds) => { for (let t = 0; t < seconds; t++) { await game.step(60); await game.eval(() => { window.__game.ctx.scheduler.flush(); }); } };
    const again = async () => { await page.reload({ waitUntil: 'load' }); await frame.waitForFunction(() => window.__game && window.__game.ctx.game.phase === 'title', null, { timeout: 240000 }); await frame.evaluate(() => window.__game.ready.then(() => null)); };
    const enter = async (sel = PLAY) => { await tap(sel); await page.waitForSelector('#card', { state: 'hidden' }); await into(); };
    /** Whatever the part before has left behind: no mission, no paper, on foot, mission 1 done. */
    const calm = async () => {
      if (!(await state()).done.includes('regresso')) await game.cmd('missions.pass', 'regresso');
      for (let i = 0; i < 40; i++) { const busy = await game.eval(() => { const S = window.__game.ctx.systems; if (S.missions.current && !document.querySelector('[data-hud=postal]')) S.missions.leave(); return S.missions.current || window.__game.ctx.input.context === 'dialog' || S.player.locked; }); if (!busy) break; const leave = page.locator('[data-hud=postal] button:visible').last(); if (await leave.count()) await leave.click().catch(() => {}); await game.step(20); await page.waitForTimeout(40); await game.settle(); }
      await game.eval(() => { const S = window.__game.ctx.systems; if (S.player.vehicle) { S.player.vehicle.setSpeed(0); S.player.leave(); } S.heat.clear('test'); window.__game.step(90); }); await until("S.player.state === 'foot'", 8); assert.equal((await state()).current, null);
    };
    const confirm = async () => { if (phone) { const at = await game.eval(() => { const there = (q) => [...document.querySelectorAll(q)].find((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })); const b = there('[data-hud=slip] button, [data-hud=postal] button') ?? there('[data-hud=postal]'); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); if (at) await touch.tap(at); } else await page.keyboard.press('Enter'); await page.waitForTimeout(400); await game.step(10); };       // a tap becomes a click a picture later
    /** Papers one after the other until he can walk again; each once in a picture. */
    const papers = async (what) => {
      const seen = [];
      for (let i = 0; i < 240; i++) {
        const open = await game.eval(() => { const seen = (id) => { const e = document.querySelector(`[data-hud=${id}]`); return e?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? e.textContent.replace(/\s+/g, ' ') : null; }; return { slip: seen('slip'), postal: seen('postal'), context: window.__game.ctx.input.context, locked: window.__game.ctx.systems.player.locked, state: window.__game.ctx.systems.player.state }; });
        const kind = open.slip ? 'slip' : open.postal ? 'postal' : null;
        if (kind) { await game.step(80); await page.waitForTimeout(500); if (!seen.some((s) => s[0] === kind)) await look(`${what}-${kind}`); seen.push([kind, open[kind]]); await confirm(); await page.waitForTimeout(60); } else if (seen.length && open.context !== 'dialog' && !open.locked && open.state !== 'down') break;
        await game.step(6); await page.waitForTimeout(15); await game.settle();
      }
      return seen;
    };

    // ---- title and mission 1 ------------------------------------------------------------------------
    assert.deepEqual(await entries(), ['play', 'roam', 'settings', 'credits', 'language'], 'nothing to continue'); await shot(`story-${name}-title`);
    await page.evaluate(() => { window.stillHere = true; });
    if (part('opening')) await beat(name + ' opening', async () => {
      await enter(); await game.step(20); assert.equal((await state()).current?.id, 'regresso', 'New game begins the story'); await look('black', { loose: true });
      await on(); await game.step(170);
      const first = await look('walk', { has: ['objective', 'chart', 'purse'] }); if (phone) for (const id of ['attack', 'jump', 'pause', 'map']) assert.ok(first.touch.includes(id), `${id}: ${first.touch}`);
      assert.equal(await game.eval(() => window.__game.ctx.systems.freedrive.waiting), null, 'no car waits for one who is to walk');
      assert.ok((await game.cmd('missions.way'))?.length > 2, 'the way is on the map');
      for (let i = 0; i < 20; i++) {
        const s = await state(); if (s.current?.id !== 'regresso') break; const { step } = s.current;
        const r = await game.eval(() => window.__pilot.go({ seconds: 420 })); console.log(`  ${name} ${step}: ${JSON.stringify(r)}`);
        const t = await state(); assert.ok(!t.current || t.current.step !== step, `${step} does not end: ${JSON.stringify(t)}`); assert.notEqual(t.current?.state, 'failed', JSON.stringify(t));
        if (t.current) { await game.step(40); await look(t.current.step, { loose: true }); }
      }
      assert.deepEqual((await state()).done, ['regresso']); await game.step(100); await page.waitForTimeout(900); await look('passed', { has: ['postal'] });
      const words = await page.textContent('[data-hud=postal]'); assert.match(words, /150|200/); for (let i = 0; i < 12 && await game.eval(() => Boolean(document.querySelector('[data-hud=postal]')?.checkVisibility({ opacityProperty: true }))); i++) await confirm(); await game.step(60); await until("g.ctx.input.context === 'foot'", 10);
      const b = await game.eval(() => { const { ctx } = window.__game; return { money: ctx.systems.economy.money, told: window.__b.notes, marks: window.__b.marks(), kept: ctx.storage.get('save.auto')?.systems }; });
      assert.ok(b.money >= 150 && b.money <= 200, 'the reward: ' + b.money); await pass(3); await look('after', { has: ['purse', 'chart'] });
      const c = await game.eval(() => ({ told: window.__b.notes, marks: window.__b.marks(), waiting: window.__game.cmd['missions.state']().waiting, kept: window.__game.ctx.storage.get('save.auto')?.systems })); assert.deepEqual(c.waiting, ['carga']);
      assert.ok(c.told.includes('missions.offer'), 'he is told of the next: ' + c.told); assert.ok(c.marks.includes('mission') && c.marks.includes('home'), c.marks.join()); assert.deepEqual(Object.keys(c.kept.missions.done), ['regresso']); assert.equal(c.kept.economy.money, b.money, 'and it is saved');
    }); else { await game.cmd('missions.pass', 'regresso'); await enter(); await pass(3); }

    // ---- loaded again ------------------------------------------------------------------------------------
    if (part('again')) await beat(name + ' again', async () => {
      await calm();
      await game.eval(async () => {
        const g = window.__game; const { ctx } = g; const S = ctx.systems; if (S.player.vehicle) S.player.leave(); g.step(60); const a = ctx.world.anchor('meet.estoril_gardens'); await g.teleport(a.x, a.z, a.heading, a.y);
        S.freedrive.drive('coupe_a'); g.step(20); S.environment.setTime(21.5); S.environment.setWeather('rain', { instant: true, hold: 5 }); S.combat.give(S.player, 'pistol'); S.economy.add(700, 'test'); S.player.hurt(20); S.radio.tune(S.radio.stations()[2].id); g.step(30);
      });
      const saves = await game.eval(() => window.__b.saves); await pass(63); assert.ok(await game.eval((k) => window.__b.saves > k, saves), 'saved by itself within the minute');
      const before = await game.eval(() => window.__b.look()); await look('before-reload', { has: ['cluster'] }); assert.equal(before.vehicle, 'coupe_a');
      await again(); assert.deepEqual(await entries(), ['continue', 'newGame', 'roam', 'settings', 'credits', 'language']); await shot(`story-${name}-title-continue`);
      await enter(); await game.step(5); const after = await game.eval(() => window.__b.look()); await look('continued', { has: ['cluster', 'purse'] });
      assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 3, 'the place: ' + JSON.stringify([before, after])); assert.ok(Math.abs(after.clock - before.clock) < 0.15, 'the clock');
      for (const k of ['vehicle', 'color', 'day', 'weather', 'money', 'done', 'flags', 'health', 'weapons', 'station']) assert.deepEqual(after[k], before[k], k);
      assert.equal((await state()).current, null, 'no mission begins by itself'); await page.evaluate(() => { window.stillHere = true; });
    });

    // ---- three ways to fail -------------------------------------------------------------------------------
    if (part('fail')) await beat(name + ' fail', async () => {
      await calm();
      await game.eval(() => { const S = window.__game.ctx.systems; if (S.player.vehicle) S.player.leave(); window.__game.step(60); S.economy.add(1000, 'test'); void window.__game.cmd['missions.start']('carga', 'beach'); }); await on(); await game.step(60); await look('second', { has: ['objective', 'cluster'] });
      const ways = [
        ['death', () => { const S = window.__game.ctx.systems; if (S.player.vehicle) { S.player.leave(); window.__game.step(90); } S.player.hurt(500, { cause: 'fall' }); }, 'missions.fail.down', 'hospital', -200],
        ['arrest', () => { void window.__game.ctx.systems.police.arrest('patrol'); }, 'missions.fail.arrested', 'fine', null],
        ['lost', () => { const { player } = window.__game.ctx.systems; const v = player.vehicle; player.leave(); window.__game.step(90); v.despawn(); }, null, null, 0],
      ];
      for (const [what, does, reason, fee, sum] of ways) {
        const was = await game.eval(() => { window.__b.money.length = 0; window.__b.missions.length = 0; return window.__game.ctx.systems.economy.money; });
        await game.eval(does); await until("S.missions.current?.state === 'failed'", 25); const s = await state(); assert.equal(s.current?.state, 'failed', `${what}: ${JSON.stringify(s)}`); if (reason) assert.equal(s.reason, reason);
        const seen = await papers('fail-' + what); console.log(`  ${name} ${what}:`, s.reason, JSON.stringify(seen.map((q) => q[0] + ': ' + q[1].slice(0, 110)))); assert.ok(seen.some((q) => q[0] === 'postal'), what + ': the postcard');
        if (fee) assert.equal(seen[0][0], 'slip', what + ': the slip comes first');
        await on(); await game.step(30); const t = await state(); assert.equal(t.current.step, 'beach', what);
        const m = await game.eval(() => ({ money: window.__game.ctx.systems.economy.money, moved: window.__b.money, at: window.__game.ctx.systems.player.vehicle?.type ?? null, health: window.__game.ctx.systems.player.health })); assert.equal(m.at, 'van_a', what + ': in the van');
        if (fee) { assert.ok(m.moved.some((q) => q[1] === fee), what + JSON.stringify(m.moved)); if (sum) assert.equal(m.money - was, sum); else assert.ok(m.money < was); } else assert.equal(m.money, was);
        assert.ok(m.health > 50, what);
      }
      await look('restarted', { has: ['objective', 'cluster'] }); await game.cmd('missions.leave'); await game.step(10); assert.equal((await state()).current, null);
    });

    // ---- between missions ------------------------------------------------------------------------------------
    if (part('free')) await beat(name + ' free', async () => {
      await calm();
      await game.eval(() => { const S = window.__game.ctx.systems; if (S.player.vehicle) S.player.leave(); window.__game.step(90); S.economy.add(1000, 'test'); });
      for (const [what, does, anchor] of [['hospital', () => window.__game.ctx.systems.player.hurt(500, { cause: 'fall' }), 'respawn.hospital'], ['police', () => { void window.__game.ctx.systems.police.arrest('patrol'); }, 'respawn.police']]) {
        const was = await game.eval(() => window.__game.ctx.systems.economy.money); await game.eval(does); const seen = await papers('free-' + what); assert.equal(seen[0]?.[0], 'slip');
        await pass(5); const now = await game.eval((id) => { const { ctx } = window.__game; const a = ctx.world.anchor(id); const p = ctx.systems.player.position; const w = ctx.systems.freedrive.waiting; const t = w?.body.translation(); return { away: Math.hypot(p.x - a.x, p.z - a.z), money: ctx.systems.economy.money, car: t ? Math.hypot(t.x - p.x, t.z - p.z) : null, state: ctx.systems.player.state, health: ctx.systems.player.health }; }, anchor);
        console.log(`  ${name} ${what}: ${JSON.stringify([was, now])}`); assert.ok(now.away < 8 && now.money < was && now.state === 'foot' && now.health >= 60, JSON.stringify(now)); assert.ok(now.car !== null && now.car < 40, 'a car of his is there: ' + JSON.stringify(now)); await look('free-' + what, { has: ['purse', 'chart'] });
      }
      const tile = await game.eval(async () => { const g = window.__game; const spots = g.cmd['missions.spots'](); const [id, s] = Object.entries(spots)[0]; await g.teleport(s.x + 6, s.z + 6, 0); g.step(10); return { id, ...s }; });
      const near = await game.eval(async (t) => { const S = window.__game.ctx.systems; for (let i = 0; i < 900 && !/^missions\..*(tile|read|archive)/i.test(S.player.prompt?.key ?? ''); i++) { window.__pilot.walk({ x: t.x, z: t.z }); await window.__pilot.frames(2); } window.__pilot.free(); return S.player.prompt?.key ?? null; }, tile); assert.ok(near, 'the tile can be read: ' + JSON.stringify(tile)); await look('tile-near');
      if (phone) await touch.tap('[data-hud=prompt] button, [data-touch=interact], [data-hud=prompt]'); else await page.keyboard.press('KeyE'); await game.step(12); await look('tile', { loose: true }); assert.ok((await page.locator('#missions .sheet').first().textContent()).length > 60); if (phone) await touch.tap('#missions .sheet button'); else await page.keyboard.press('Enter'); await game.step(10); assert.deepEqual((await state()).tiles, [tile.id]);
    });

    // ---- the title again ----------------------------------------------------------------------------------------
    if (part('title')) await beat(name + ' title', async () => {
      await calm();
      const quit = async () => { await game.eval(() => { window.__game.ctx.systems.ui.openPause(); }); await game.step(2); await tap('#menu [data-id=quit]'); await game.step(2); if (await page.locator('#menu [data-id=quitYes], #menu [data-id=yes]').count()) await tap('#menu [data-id=quitYes] .go, #menu [data-id=yes] .go'); await page.waitForSelector('#card-menu button', { state: 'visible' }); await game.step(2); };
      await page.evaluate(() => { window.stillHere = true; }); await pass(3); await quit(); const kept = await game.eval(() => JSON.stringify(window.__game.ctx.storage.get('save.auto'))); assert.ok(kept.length > 100);
      await enter('#card-menu [data-id=roam]'); await pass(3); const r = await game.eval(() => ({ look: window.__b.look(), now: window.__game.ctx.systems.missions.current, marks: window.__b.marks(), car: Boolean(window.__game.ctx.systems.freedrive.waiting), saved: window.__game.cmd['save.now']() })); await look('roam', { has: ['purse'], not: ['objective'] });
      assert.ok(!r.now && !r.marks.includes('mission') && !r.marks.includes('home') && r.car && !r.saved && r.look.money === 0 && !Object.keys(r.look.weapons).length && Math.abs(r.look.clock - 18.5) < 0.5, JSON.stringify(r)); assert.equal(await game.eval(() => JSON.stringify(window.__game.ctx.storage.get('save.auto'))), kept, 'the save is as it was');
      await game.eval(() => { window.__game.ctx.systems.ui.openPause(); }); await game.step(2); assert.equal(await page.locator('#menu [data-id=freedrive]').count(), 1, 'its page is in the menu'); await game.eval(() => window.__game.ctx.systems.ui.closePause()); await game.step(2);
      await quit(); await tap(PLAY); await frame.waitForFunction(() => window.__game.ctx.game.phase === 'play' && !window.__game.ctx.systems.save.asking); await game.step(5); const story = JSON.parse(kept).systems; assert.equal(await game.eval(() => window.__game.ctx.systems.economy.money), story.economy.money, 'back in the story'); assert.deepEqual((await state()).done, Object.keys(story.missions.done));
      await game.eval(() => { window.__game.ctx.systems.ui.openPause(); }); await game.step(2); assert.equal(await page.locator('#menu [data-id=freedrive]').count(), 0, 'no page of free roam in the story'); await game.eval(() => window.__game.ctx.systems.ui.closePause()); await game.step(2);
      await quit(); await tap('#card-menu [data-id=newGame]'); await game.step(1); await shot(`story-${name}-new-asks`); assert.equal(await game.eval(() => window.__game.ctx.game.phase), 'title', 'it asks first'); await tap('#card [data-id=newYes]');
      await frame.waitForFunction(() => window.__game?.ctx.game.phase === 'play', null, { timeout: 240000 }); assert.equal(await page.evaluate(() => window.stillHere), true, 'the same page'); await into(); await on(); await game.step(30);
      const f = await game.eval(() => ({ ...window.__b.look(), marks: window.__b.marks() })); assert.equal((await state()).current.id, 'regresso'); assert.deepEqual([f.money, f.done, f.weapons, f.vehicle], [0, [], {}, null]); assert.ok(!f.marks.includes('home'), f.marks.join()); await look('new', { has: ['objective'] });
    });
    assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), [], 'every word in both languages');
  };
  await beat(name, () => (phone ? runPhone(phone, options, go) : run({ ...options, viewport: { width: 1280, height: 720 } }, go)));
}
end();
