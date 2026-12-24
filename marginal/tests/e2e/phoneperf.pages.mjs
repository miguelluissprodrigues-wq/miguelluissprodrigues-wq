/**
 * The player's side of the pace keeper by touch, upright and wide, in both languages (docs/systems/core.md, "Pace"): Picture page with
 * Smooth or Sharp and the frame-rate counter, Advanced page with every knob, and the device report full of steps and hitches on one
 * screenshot. Nothing is cut off, targets are 48 px. Pictures: tests/out/phoneperf/pages-*.png.
 */
import assert from 'node:assert/strict';
import { PHONES, runPhone } from './lib/phone.mjs';

const inspect = (game, insets) => game.eval((inset) => {
  const bad = [];
  const { width, height } = document.getElementById('app').getBoundingClientRect();
  const report = document.querySelector('.device-report');
  const root = report || document.querySelector('#shell .panel');
  const box = root.querySelector('.scroll')?.getBoundingClientRect();
  const shown = (r) => r.width > 0 && r.height > 0 && (!box || (r.top >= box.top - 1 && r.bottom <= box.bottom + 1));
  const targets = [];
  for (const e of root.querySelectorAll('button')) {
    const r = e.getBoundingClientRect();
    if (!shown(r)) continue;
    if (r.width < 47.5 || r.height < 47.5) bad.push(`${e.textContent}: ${r.width.toFixed(0)} × ${r.height.toFixed(0)}`);
    if (r.left < (inset.left || 0) - 0.5 || r.right > width - (inset.right || 0) + 0.5 || r.bottom > height - (inset.bottom || 0) + 0.5) bad.push(`${e.textContent} leaves the safe area`);
    if (e.scrollWidth > e.clientWidth + 1) bad.push(`${e.textContent}: words wider than the button, ${e.scrollWidth} of ${e.clientWidth}`);
    for (const o of targets) if (r.left < o.right - 0.5 && o.left < r.right - 0.5 && r.top < o.bottom - 0.5 && o.top < r.bottom - 0.5) bad.push(`${e.textContent} overlaps`);
    targets.push(r);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const e = walker.currentNode.parentElement;
    if (!walker.currentNode.textContent.trim() || e.tagName === 'STYLE' || !e.checkVisibility()) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    const r = range.getBoundingClientRect();
    if (box && !shown(r)) continue;
    if (parseFloat(getComputedStyle(e).fontSize) < 10.95) bad.push('small text: ' + e.textContent);
    if (r.left < (inset.left || 0) - 1 || r.right > width - (inset.right || 0) + 1 || r.bottom > height - (inset.bottom || 0) + 1) bad.push('cut off: ' + e.textContent.slice(0, 40));
    if (/(core|knobs|report|gfx)\.\w/.test(walker.currentNode.textContent)) bad.push('no words for ' + walker.currentNode.textContent);
  }
  return bad;
}, insets);

for (const [phone, other, lang] of [[PHONES.pro.tall, PHONES.pro.wide, 'en'], [PHONES.pro.wide, PHONES.pro.tall, 'pt'], [PHONES.browser.tall, PHONES.browser.wide, 'pt']]) {
  await runPhone(phone, { task: 'phoneperf.pages', page: 'index', world: 'fixture', quality: 'high', lang }, async (session) => {
    const { page, game, touch, shot } = session;
    const fine = async (p, what) => assert.deepEqual(await inspect(game, p.insets), [], `${p.name}, ${what}`);
    // `test=1` alone does not count as a phone.
    await game.eval(() => { window.__game.ctx.config.phone = true; });
    await touch.tap('#card-menu li:first-child button');
    await page.waitForSelector('#card', { state: 'hidden' });
    await game.step(5);
    await game.eval(() => new Promise((r) => { setTimeout(r, 300); }));
    await touch.tap('[data-touch=pause]');
    await game.step(2);
    assert.equal(await page.$('#shell .core-menu [data-id=advanced]'), null, 'Advanced is found on the Picture page');
    await touch.tap('#shell .core-menu [data-id="core.picture"]');
    await fine(phone, 'picture');
    await shot(`pages-picture-${phone.name}`);
    const pressed = (row, value) => page.getAttribute(`#shell .row[data-id="${row}"] button[data-value="${value}"]`, 'aria-pressed');
    assert.equal(await pressed('goal', 'smooth'), 'true', 'Smooth is the default on a phone');
    await touch.tap('#shell .row[data-id=goal] button[data-value=sharp]');
    assert.deepEqual([await pressed('goal', 'sharp'), await game.eval(() => window.__game.ctx.gfx.pace.pacer.goal)], ['true', 'sharp']);
    await touch.tap('#shell .row[data-id=goal] button[data-value=smooth]');
    await touch.tap('#shell .row[data-id=counter] button[data-value=true]');

    await touch.tap('#shell .row[data-id=advanced] .go');
    await fine(phone, 'advanced');
    await shot(`pages-advanced-${phone.name}`);
    const ids = await game.eval(() => [...document.querySelectorAll('#shell .row')].map((r) => r.dataset.id));
    const known = await game.eval(() => window.__game.ctx.gfx.knobs.list().map((d) => d.id));
    assert.deepEqual(ids, known);
    assert.ok(ids.length >= 15, String(ids));
    for (const id of ids) {
      await touch.reach(`#shell .row[data-id="${id}"]`);
      if (ids.indexOf(id) % 4 === 3) await fine(phone, 'advanced at ' + id);
    }
    await touch.tap('#shell .row[data-id="post.ao"] button[data-value="1"]');
    assert.equal(await pressed('post.ao', 1), 'true');
    assert.equal(await game.eval(() => window.__game.cmd['post.info']().passes.ao), false, 'at once');
    // Back to Picture and in again: it can all be made automatic at once.
    await touch.tap('#shell .bar');
    assert.ok(await page.$('#shell .row[data-id=goal]'), 'back on the Picture page');
    await touch.tap('#shell .row[data-id=advanced] .go');
    await touch.tap('#shell .row[data-id=allAuto] .go');
    assert.deepEqual([await pressed('post.ao', 'auto'), await game.eval(() => window.__game.cmd['post.info']().passes.ao)], ['true', true]);
    await session.rotate(other);
    await fine(other, 'advanced, turned');
    await session.rotate(phone);
    await touch.tap('#shell .bar');
    await touch.tap('#shell .bar');

    // The counter, over the game.
    await touch.tap('#shell .core-menu [data-id=resume]');
    await game.eval(() => { const { counter } = window.__game.ctx.gfx; for (let i = 0; i < 70; i++) counter.frame(1 / 57); });
    await game.step(2);
    await game.render();
    assert.equal(await page.textContent('#fps'), '57');
    const over = await game.eval(() => {
      const r = document.getElementById('fps').getBoundingClientRect();
      return [...document.querySelectorAll('#touch button:not([hidden])')].filter((b) => { const o = b.getBoundingClientRect(); return r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom; }).map((b) => b.dataset.touch);
    });
    assert.deepEqual(over, []);
    await shot(`pages-counter-${phone.name}`);

    // A long session with all a report can say, then the report on one screen, both ways round.
    await game.eval(async () => {
      const { ctx } = window.__game;
      const { pace } = ctx.gfx;
      ctx.config.fixedPixelRatio = false;
      ctx.config.autoTier = true;
      const n = { shaders: 'programs', uploads: 'textures' };
      const work = { script: 6, programs: 50, textures: 90, geometries: 100 };
      const real = ctx.gfx.work;
      ctx.gfx.work = () => ({ ...work });
      pace.pacer.start();
      let i = 0;
      const play = async (seconds, ms) => { for (let t = 0; t < seconds; t += ms / 1000, i++) { if (i % 400 === 200) work[n[i % 800 < 400 ? 'shaders' : 'uploads']]++; pace.frame((i % 400 === 201 ? 90 : ms) / 1000, false); if (ctx.game._changing) await ctx.game._changing; } };
      await play(5, 50);
      window.__sized = [ctx.config.quality, pace.pacer.scale, ctx.config.renderScale, pace.pacer.scale < 1];
      await play(60, 17.5);
      await play(60, 16.6);
      await play(20, 19);
      ctx.gfx.work = real;
    });
    const [tier, wanted, drawn, smaller] = await game.eval(() => window.__sized);
    assert.deepEqual([tier, drawn, smaller], ['medium', wanted, true], 'after a drop of the tier the size is the one the keeper asks for');
    await game.step(2);
    await touch.tap('[data-touch=pause]');
    await game.step(2);
    await touch.tap('#shell .core-menu [data-id=report]');
    await page.waitForFunction(() => { const { report } = window.__game.ctx.gfx; return report._rate > 0 && typeof report._webgpu === 'boolean'; });
    const lines = await game.eval(() => window.__game.ctx.game.deviceReport());
    console.log(lines.join('\n'));
    const said = lines.join('\n');
    assert.match(said, lang === 'en' ? /Frame rate: \d+\/s, worst 1 %: \d+\/s/ : /Fluidez: \d+\/s, pior 1 %: \d+\/s/);
    assert.match(said, lang === 'en' ? /shaders × \d+/ : /programas de cor × \d+/);
    assert.match(said, lang === 'en' ? /Steps: 0:0\d .+at the start, too slow, 50\.0 ms; 0:0\d Medium.+too slow, 50\.0 ms; / : /Passos: 0:0\d .+lento no arranque, 50\.0 ms; 0:0\d Média.+lento, 50\.0 ms; /);
    for (const p of [phone, other]) {
      if (p !== phone) await session.rotate(p);
      await game.eval(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
      await fine(p, 'report');
      const size = await page.evaluate(() => { const e = document.querySelector('.device-report'); return [e.scrollHeight, e.clientHeight, e.scrollWidth, e.clientWidth]; });
      await shot(`pages-report-${phone.name}-${p === phone ? 'as-held' : 'turned'}`);
      console.log(`${phone.name} ${p.name}: ${size}`);
      if (phone.name.startsWith('pro')) assert.equal(await page.evaluate(() => document.querySelectorAll('.device-report dt').length), lines.length, 'the reference phone shows every line');
      assert.ok(size[0] <= size[1] && size[2] <= size[3], `${p.name}: the report fits one screenshot: ${size}`);
    }
    await touch.tap('.device-report button');
    assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
  });
  console.log(phone.name + ' ok');
}
