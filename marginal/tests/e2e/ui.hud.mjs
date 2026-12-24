/**
 * Every part of the display, shown through its debug feed: against the rectangles of GAME_DESIGN 7.2 at 1280 × 720 and 1920 × 1080, both
 * languages, the cost of a frame, and the tile map while driving. Parts: `node tests/e2e/ui.hud.mjs [rects|papers|drive]`.
 * Pictures: tests/out/ui/.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';
import { rectOf } from '../../src/ui/layout.js';

const only = process.argv.slice(2);
const wanted = (part) => !only.length || only.includes(part);
const SYS = 'physics,environment,terrain,ocean,buildings,flora,vehicles,characters,streets,player,ui';

const boxes = (game) => game.eval(() => Object.fromEntries([...document.querySelectorAll('#hud [data-hud]')].map((e) => {
  const r = e.getBoundingClientRect();
  return [e.dataset.hud, { x: r.x, y: r.y, w: r.width, h: r.height }];
})));
const enter = (game, type = 'hatch_a') => game.eval((id) => {
  const { ctx } = window.__game;
  const s = ctx.game.subject();
  const v = ctx.systems.vehicles.spawn(id, { x: s.x, z: s.z, heading: s.heading || 0, color: 0x27456E });
  window.car = v;
  return ctx.systems.player.enter(v, { now: true });
}, type);

if (wanted('rects')) {
  await run({ task: 'ui.hud', sys: SYS, at: 'spawn.default', world: 'data', quality: 'low', lang: 'en', time: 13, viewport: { width: 1280, height: 720 } }, async ({ page, game, shot }) => {
    const snap = async (name) => {
      await game.settle();
      await game.step(2);
      await game.render();
      await page.waitForTimeout(450);                // CSS transitions, not game time
      await shot(name);
    };
    await game.step(20);
    await game.settle();
    // Nothing to say, nothing shown.
    const seen = await game.eval(() => Object.fromEntries(['objective', 'cluster', 'station', 'subtitles', 'prompt', 'armour', 'heat'].map((id) => {
      const s = getComputedStyle(document.querySelector(`#hud [data-hud=${id}]`));
      return [id, s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0'];
    })));
    assert.deepEqual(seen, { objective: false, cluster: false, station: false, subtitles: false, prompt: false, armour: false, heat: false });
    assert.equal(await page.textContent('#hud [data-hud=purse] .money'), '€0');
    assert.match(await page.textContent('#hud [data-hud=purse] .clock'), /^13:0\d$/);
    assert.match(await page.textContent('#hud [data-hud=zone]'), /Cascais/);

    await game.cmd('ui.all');
    await enter(game);
    await game.step(60);
    await game.cmd('ui.station');
    await game.cmd('ui.weapon', 'pistol', 12, 48);
    await game.cmd('ui.notify', 'warning');
    await game.step(4);
    for (const [w, h] of [[1280, 720], [1920, 1080]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      await game.step(2);
      await page.waitForTimeout(450);
      const b = await boxes(game);
      const k = h / 720;
      for (const id of ['objective', 'tape', 'heat', 'chart', 'zone', 'street', 'purse', 'armour', 'health', 'cluster']) {
        const want = rectOf(id, w, h);
        for (const side of ['x', 'y', 'w']) assert.ok(Math.abs(b[id][side] - want[side]) <= 2 * k, `${id}.${side} at ${w}: ${b[id][side]} is not ${want[side]}`);
        if (!['objective', 'heat'].includes(id)) assert.ok(Math.abs(b[id].h - want.h) <= 2 * k, `${id}.h at ${w}: ${b[id].h} is not ${want.h}`);
      }
      const near = (id, side, value, eps = 2) => assert.ok(Math.abs(b[id][side] - value * k) <= eps * k, `${id}.${side} at ${w}: ${b[id][side] / k} is not ${value}`);
      near('objective', 'h', 88, 8);                                    // one line with the timer row
      near('notes', 'x', 1040);
      near('notes', 'y', 324);
      near('weapon', 'x', 242);
      assert.ok(Math.abs(b.weapon.y + b.weapon.h - 696 * k) <= 2 * k, 'the weapon chip stands on the margin');
      assert.ok(Math.abs(b.subtitles.y + b.subtitles.h - 664 * k) <= 2 * k, 'subtitles end at 664');
      assert.ok(b.subtitles.w <= 720 * k + 1);
      assert.ok(Math.abs(b.subtitles.x + b.subtitles.w / 2 - w / 2) < 2);
      assert.ok(Math.abs(b.prompt.y - 568 * k) <= 2 * k || b.subtitles.h > 40 * k, 'the prompt at 568: ' + b.prompt.y / k);
      assert.ok(Math.abs(b.station.x + b.station.w - 1256 * k) <= 2 * k);
      assert.ok(Math.abs(b.station.y + b.station.h - 588 * k) <= 2 * k, 'the station ends above the cluster');
      const text = await game.eval(() => [...document.querySelectorAll('#hud *')].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.offsetParent)
        .map((e) => [e.className || e.tagName, parseFloat(getComputedStyle(e).fontSize)]).filter(([, s]) => s < 11));
      assert.deepEqual(text, [], 'text under 11 px');
      await snap(`hud-${w}-en`);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(100);

    // Portuguese, live: compass, money, words.
    await game.eval(() => window.__game.ctx.i18n.setLanguage('pt'));
    await game.setTime(23.5);
    await game.cmd('ui.heat', 4, false, 0.55);
    await game.cmd('ui.police');
    await game.cmd('ui.vitals', 18, 0);
    await game.cmd('ui.objective', true, true);
    await game.step(5);
    assert.match(await page.textContent('#hud [data-hud=objective]'), /Volta ao cais/);
    assert.equal(await page.isVisible('.objective s'), true, 'the old line is struck through');
    await game.step(80);
    assert.equal(await page.isVisible('.objective s'), false);
    assert.equal(await page.textContent('#hud [data-hud=purse] .money'), '1\u00a0250\u00a0€');
    assert.ok((await page.textContent('#hud .tape .strip')).includes('NO'));
    assert.equal(await page.isVisible('#hud [data-hud=armour]'), false, 'no armour, no bar');
    assert.equal(await page.locator('#hud .pip:visible').count(), 4);
    await game.cmd('ui.strip', 'shotgun');
    await snap('hud-night-pt');
    assert.equal(await page.locator('#hud .arms .strip .arm').count(), 4);
    await game.step(95);
    assert.equal(await page.isVisible('#hud .arms .strip'), false, 'the strip goes after 1.5 s');

    // The paper.
    await game.cmd('ui.off');
    await game.step(60);
    await game.cmd('ui.postal', false, 'tico');
    await game.step(2);
    await page.waitForTimeout(350);
    const post = (await boxes(game)).postal;
    for (const side of ['x', 'y', 'w', 'h']) assert.ok(Math.abs(post[side] - rectOf('postal', 1280, 720)[side]) <= 2, 'postal.' + side + ' ' + post[side]);
    assert.equal(await game.eval(() => window.__game.ctx.input.context), 'vehicle', 'a success does not stop the game');
    await snap('postal-pt');
    await game.step(6 * 60);
    assert.deepEqual(await game.cmd('ui.answers'), ['done']);
    await game.cmd('ui.postal', true);
    await game.step(3);
    assert.equal(await game.eval(() => window.__game.ctx.input.context), 'dialog');
    await snap('postal-failed-pt');
    await page.keyboard.press('Enter');
    await game.step(2);
    await game.cmd('ui.slip', 'arrest');
    await game.step(40);
    await page.waitForTimeout(400);
    const slip = await page.$eval('#hud .slip', (e) => ({ x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight }));
    for (const side of ['x', 'y', 'w', 'h']) assert.ok(Math.abs(slip[side] - rectOf('slip', 1280, 720)[side]) <= 2, 'slip.' + side + ' ' + slip[side]);
    assert.equal(await game.eval(() => window.__game.ctx.time.scale), 0.25);
    await snap('slip-pt');
    await page.keyboard.press('Enter');
    await game.step(60);
    assert.deepEqual(await game.cmd('ui.answers'), ['done', 'retry', 'arrest']);
    assert.deepEqual(await game.eval(() => { const { ctx } = window.__game; return [ctx.time.scale, ctx.canvas.style.filter, ctx.input.context]; }), [1, '', 'vehicle']);
    await game.cmd('ui.slip', 'hospital');
    await game.step(40);
    assert.match(await page.textContent('#hud .slip'), /Alta hospitalar/);
    await page.click('#hud .slip .ask');
    await game.step(60);
    assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
  });
}

if (wanted('papers')) {
  await run({ task: 'ui.hud', sys: 'physics,terrain,vehicles,characters,player,ui', at: 'spawn.default', world: 'data', quality: 'low', lang: 'en', time: 13, viewport: { width: 1280, height: 720 } }, async ({ page, game, shot }) => {
    await game.step(20);
    await game.settle();
    await enter(game);
    await game.step(10);
    const state = () => game.eval(() => { const { ctx } = window.__game; return { scale: ctx.time.scale, slips: document.querySelectorAll('#hud .slip').length, cards: document.querySelectorAll('#hud .postal:not(.out)').length, context: ctx.input.context, told: window.told, grey: ctx.canvas.style.filter }; });
    /** `ui.slip` or `ui.postcard`, its answer kept with its name. */
    const give = (name, what, o) => game.eval(([n, w, opt]) => { window.told ||= []; window.__game.ctx.systems.ui[w](opt).then((a) => { window.told.push([n, typeof a === 'function' ? 'lift' : a]); if (typeof a === 'function') a(); }); }, [name, what, o]);
    // `step` runs its frames in one go; who waits for a promise acts between two of them.
    const enterKey = async (n = 60) => { await page.keyboard.press('Enter'); await game.step(n); await game.step(40); };
    const fresh = async () => { await game.eval(() => { window.told = []; }); await game.step(30); };
    const arrest = { kind: 'arrest', heat: 3, fine: 150, weapons: true, number: 417 };
    const failed = { title: 'ui.demo.title', failed: true, reason: 'ui.demo.reason' };
    const good = { title: 'ui.demo.title', picture: 'tico', money: 400, lines: ['ui.demo.unlock'] };

    // Arrested and knocked out at once: one after the other, and time goes on afterwards.
    await fresh();
    await give('arrest', 'slip', arrest); await give('hospital', 'slip', { kind: 'hospital', bill: 200 });
    await game.step(40);
    assert.deepEqual(await state(), { scale: 0.25, slips: 1, cards: 0, context: 'dialog', told: [], grey: 'grayscale(1)' });
    await enterKey();
    assert.match(await page.textContent('#hud .slip'), /Hospital discharge/);
    assert.deepEqual((await state()).told, [['arrest', 'lift']]);
    await enterKey();
    assert.deepEqual(await state(), { scale: 1, slips: 0, cards: 0, context: 'vehicle', told: [['arrest', 'lift'], ['hospital', 'lift']], grey: '' });

    // A mission lost by an arrest, told in either order: first the slip, then the card.
    for (const order of [['slip', 'post'], ['post', 'slip']]) {
      await fresh();
      for (const w of order) await (w === 'slip' ? give('slip', 'slip', arrest) : give('post', 'postcard', failed));
      await game.step(40);
      assert.deepEqual([(await state()).slips, (await state()).cards], [1, 0], order.join());
      await enterKey();
      const s = await state();
      assert.deepEqual([s.slips, s.cards, s.told, s.scale], [0, 1, [['slip', 'lift']], 1], order.join());
      await enterKey(5);
      const e = await state();
      assert.deepEqual([e.slips, e.cards, e.told, e.context, e.scale], [0, 0, [['slip', 'lift'], ['post', 'retry']], 'vehicle', 1], order.join());
    }

    // The menu over a card: its six seconds wait, and the key that closes the menu does not answer the card.
    await fresh();
    await give('good', 'postcard', good);
    await game.step(5);
    await game.cmd('ui.open'); await game.step(400);
    assert.deepEqual((await state()).told, []);
    await game.eval(() => window.__game.ctx.systems.ui.closePause()); await game.step(60);
    assert.deepEqual([(await state()).told, (await state()).cards], [[], 1]);
    await game.step(6 * 60);
    assert.deepEqual((await state()).told, [['good', 'done']]);
    await give('lost', 'postcard', failed);
    await game.step(5);
    await game.cmd('ui.open'); await game.step(5);
    await enterKey(5);                                                     // Resume
    assert.equal((await game.cmd('ui.state')).open, false);
    assert.deepEqual([(await state()).told.length, (await state()).cards], [1, 1], 'the card still asks');
    await page.keyboard.press('Escape'); await game.step(5);
    assert.deepEqual((await state()).told[1], ['lost', 'leave']);

    // The station closes for a paper.
    await fresh();
    await game.cmd('ui.station'); await game.step(5);
    assert.equal(await page.isVisible('#hud .station.on'), true);
    await give('good', 'postcard', good); await game.step(2);
    assert.equal(await page.locator('#hud .station.on').count(), 0);
    await enterKey(5);

    // Notes: they follow the language; a loss is not green; none is refused at the call.
    await game.cmd('ui.notify', 'info');
    await game.eval(() => window.__game.ctx.systems.ui.notify({ text: 'ui.demo.repair', kind: 'money', amount: -1234567 }));
    await game.step(5);
    await game.eval(() => window.__game.ctx.i18n.setLanguage('pt'));
    const notes = await page.locator('#hud .note').allTextContents();
    assert.deepEqual(notes.map((t) => t.replace(/\u00a0/g, ' ')), ['\u22121 234 567 € gastos na oficina', 'Corridas de rua desbloqueadas']);
    assert.equal(await page.$eval('#hud .note b', (e) => getComputedStyle(e).color), 'rgb(162, 67, 31)');
    assert.equal(await game.eval(() => { try { window.__game.ctx.systems.ui.notify(null); return ''; } catch (e) { return e.name; } }), 'TypeError');
    await game.cmd('ui.off');

    // Everything at both sizes in both languages.
    const snap = async (name) => { await game.settle(); await game.step(2); await game.render(); await page.waitForTimeout(450); await shot(name); };
    for (const [w, h] of [[1280, 720], [1920, 1080]]) for (const lang of ['en', 'pt']) {
      await page.setViewportSize({ width: w, height: h });
      await game.eval((l) => window.__game.ctx.i18n.setLanguage(l), lang);
      await page.waitForTimeout(100); await game.step(30);
      const id = `${w}-${lang}`;
      await game.cmd('ui.all'); await game.cmd('ui.weapon'); await game.step(60);
      await snap('all-' + id);
      await game.cmd('ui.off'); await game.step(20);
      for (const [name, what, o] of [['arrest', 'slip', arrest], ['hospital', 'slip', { kind: 'hospital', bill: 200, number: 417 }], ['postal', 'postcard', good], ['failed', 'postcard', failed]]) {
        await give(name, what, o); await game.step(40);
        if (what === 'slip') assert.ok(await page.$eval('#hud .slip header', (e) => e.scrollWidth <= e.clientWidth), 'the head of the slip fits: ' + name + id);
        await snap(`${name}-${id}`);
        await enterKey();
        assert.deepEqual([(await state()).slips, (await state()).cards, (await state()).scale], [0, 0, 1]);
      }
      await game.cmd('ui.open'); await game.step(5); await snap('pause-' + id);
      await game.cmd('ui.open', 'settings'); await game.step(5); await snap('settings-' + id);
      await game.eval(() => window.__game.ctx.systems.ui.closePause()); await game.step(5);
    }
  });
}

if (wanted('drive')) {
  await run({ task: 'ui.hud', sys: 'physics,terrain,vehicles,characters,player,ui', at: 'activity.taxi_estoril', world: 'data', quality: 'low', viewport: { width: 1280, height: 720 } }, async ({ page, game, shot }) => {
    await game.step(10);
    await game.settle();
    // Along the Marginal for a minute: the map follows, sheets are painted ahead of need, and a frame stays cheap.
    const r = await game.eval(async () => {
      const { ctx } = window.__game;
      const { roads } = ctx.world;
      const s = ctx.game.subject();
      const line = roads.routeLine(roads.route({ x: s.x, z: s.z }, { x: ctx.world.anchor('spawn.default').x, z: ctx.world.anchor('spawn.default').z }));
      ctx.systems.ui.setRoute(line);
      const me = ctx.systems.player;
      const v = ctx.systems.vehicles.spawn('hatch_a', { x: s.x, z: s.z, heading: 0 });
      me.enter(v, { now: true });
      window.__game.step(3);
      const cost = []; const ui = ctx.systems.ui; const frame = ui.frame.bind(ui);
      const spare = { off: 0, sheets: ui.stats().sheets };
      // The vehicle is moved by hand: the picture of a drive at 30 m/s, without the driving.
      let i = 0; let along = 0;
      for (let n = 0; n < 1500; n++) {
        along += 0.5;
        while (i + 3 < line.length && along > Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1])) { along -= Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]); i += 2; }
        if (i + 3 >= line.length) break;
        const a = Math.atan2(line[i + 2] - line[i], line[i + 1] - line[i + 3]);
        const at = { x: line[i] + Math.sin(a) * along, y: 0, z: line[i + 1] - Math.cos(a) * along };
        Object.defineProperty(me, 'position', { value: at, configurable: true });
        Object.defineProperty(me, 'heading', { value: a, configurable: true });
        v.state.speed = 30; v.state.rpm = 2500 + (n % 90) * 30;
        const t0 = performance.now();
        frame(1 / 60);
        cost.push(performance.now() - t0);
        await ctx.scheduler.flush?.();
        await Promise.resolve();
      }
      const m = [...cost].sort((x, y) => x - y);
      return { frames: cost.length, mean: cost.reduce((x, y) => x + y, 0) / cost.length, p95: m[Math.floor(m.length * 0.95)], worst: m[m.length - 1], sheets: ui.stats().sheets - spare.sheets, stats: ui.stats() };
    });
    console.log('ui.hud drive:', JSON.stringify(r));
    assert.ok(r.frames > 900 && r.sheets >= 2 && r.sheets <= 6, 'sheets: ' + r.sheets);
    assert.ok(r.mean <= 0.8, `mean ${r.mean} ms of 0.8`);
    await game.render();
    await page.waitForTimeout(300);
    await shot('map-drive');
  });
}
console.log('ui.hud: done');
