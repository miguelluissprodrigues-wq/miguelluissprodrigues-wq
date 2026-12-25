/**
 * Layout on phone profiles, on the real map when it is there (docs/PHONE.md §2): title, play on foot and at the wheel, pause menu and
 * every page in both orientations with safe areas; nothing overlaps or is cut off, targets and texts are large enough, words fit their
 * buttons; turning the phone while a car is driven; a change of quality on an open page. Pictures: tests/out/phone/.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { PHONES, runPhone } from './lib/phone.mjs';

const world = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => 'data', () => 'fixture');
const options = { task: 'phone.layout', page: 'index', world };

/**
 * What is on screen, tested in the page. `text`: under 11 px or cut off; `targets`: too small, over the safe area, or on top of
 * one another. @returns {string[]} complaints
 */
const inspect = (game, insets) => game.eval((inset) => {
  const bad = [];
  const app = document.getElementById('app').getBoundingClientRect();
  const safe = { left: (inset.left || 0), top: (inset.top || 0), right: app.width - (inset.right || 0), bottom: app.height - (inset.bottom || 0) };
  /** Is a part of this text hidden by a box around it? By how many px, at most. */
  const clipped = (e, r) => {
    let most = 0;
    for (let box = e; box && box.id !== 'app'; box = box.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(box);
      const b = box.getBoundingClientRect();
      if (overflowX !== 'visible') most = Math.max(most, b.left - r.left, r.right - b.right);
      if (overflowY !== 'visible') most = Math.max(most, b.top - r.top, r.bottom - b.bottom);
    }
    return most;
  };
  /** The part of an element that its scrolling box lets through, or null. */
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(e).visibility === 'hidden') return null;
    const box = e.closest('.scroll,.device-report');
    if (box && box !== e) {
      const b = box.getBoundingClientRect();
      if (r.top < b.top - 1 || r.bottom > b.bottom + 1) return null;      // scrolled away: tested when it is there
    }
    if (e.closest('#card') && document.getElementById('card').classList.contains('gone')) return null;
    return r;
  };
  const name = (e) => e.dataset.touch || e.dataset.id || e.dataset.value || e.textContent.slice(0, 24) || e.className;
  const veil = document.querySelector('#shell .veil');
  const menu = veil && getComputedStyle(veil).display !== 'none';
  const report = document.querySelector('.device-report');                // covers the menu
  const other = (e) => (report ? !report.contains(e) : menu && !e.closest('#shell'));
  const targets = [];
  for (const e of document.querySelectorAll('#app button, #menu .track, #shell .track, #touch .slider')) {
    if (other(e)) continue;
    const r = seen(e);
    if (!r) continue;
    const drive = /^(throttle|brake|handbrake|steerL|steerR|slider)$/.test(e.dataset.touch || '');
    const min = (drive ? 56 : 48) - 0.5;
    if (e.scrollWidth > e.clientWidth + 1) bad.push(`${name(e)}: its words need ${e.scrollWidth} px of ${e.clientWidth}`);
    if (r.width < min || r.height < min) bad.push(`${name(e)}: ${r.width.toFixed(0)} × ${r.height.toFixed(0)}`);
    if (!e.classList.contains('resume') && (r.left < safe.left - 0.5 || r.right > safe.right + 0.5 || r.top < safe.top - 0.5 || r.bottom > safe.bottom + 0.5)) {
      bad.push(`${name(e)} leaves the safe area: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
    }
    for (const [first, o] of targets) {
      if (r.left < o.right - 0.5 && o.left < r.right - 0.5 && r.top < o.bottom - 0.5 && o.top < r.bottom - 0.5) bad.push(`${name(e)} overlaps ${name(first)}`);
    }
    targets.push([e, r]);
  }
  const walker = document.createTreeWalker(document.getElementById('app'), NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const e = walker.currentNode.parentElement;
    if (!walker.currentNode.textContent.trim() || /^(STYLE|SCRIPT)$/.test(e.tagName) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (other(e)) continue;
    if (!seen(e)) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    const r = range.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(e).fontSize);
    if (size < 10.95) bad.push(`text of ${size.toFixed(1)} px: ${e.textContent.slice(0, 30)}`);
    if (r.left < safe.left - 1 || r.right > safe.right + 1 || r.top < safe.top - 1 || r.bottom > safe.bottom + 1) {
      bad.push(`text cut off: ${e.textContent.slice(0, 30)} ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
    }
    if (clipped(e, r) > 1) bad.push(`text cut off by its box, ${clipped(e, r).toFixed(0)} px: ${e.textContent.slice(0, 30)}`);
    for (const [button, o] of targets) {
      if (!button.contains(e) && !e.contains(button) && r.left < o.right - 1 && o.left < r.right - 1 && r.top < o.bottom - 1 && o.top < r.bottom - 1) {
        bad.push(`text under ${name(button)}: ${e.textContent.slice(0, 30)}`);
      }
    }
  }
  return bad;
}, insets);

/** Where the car is in the picture, and the horizon: fractions of the view. */
const framing = (game) => game.eval(() => {
  const { ctx } = window.__game;
  const { car } = ctx.systems.freedrive;
  const p = ctx.camera.position.clone();
  const { dims } = car.spec;
  const corners = [];
  for (const x of [-1, 1]) for (const y of [0, 1]) for (const z of [-1, 1]) {
    const v = p.clone().set((x * dims.width) / 2, y * dims.height, (z * dims.length) / 2);
    car.object3D.localToWorld(v).project(ctx.camera);
    corners.push([v.x / 2 + 0.5, 0.5 - v.y / 2]);
  }
  const far = p.clone();
  ctx.camera.getWorldDirection(far).setY(0).normalize().multiplyScalar(4000).add(ctx.camera.position).project(ctx.camera);
  const box = {
    left: Math.min(...corners.map((c) => c[0])), right: Math.max(...corners.map((c) => c[0])),
    top: Math.min(...corners.map((c) => c[1])), bottom: Math.max(...corners.map((c) => c[1])),
  };
  const view = document.getElementById('game').getBoundingClientRect();
  const over = [...document.querySelectorAll('#touch button:not([hidden])')].filter((b) => {
    const r = b.getBoundingClientRect();
    return r.left < view.left + box.right * view.width && r.right > view.left + box.left * view.width
      && r.top < view.top + box.bottom * view.height && r.bottom > view.top + box.top * view.height;
  }).map((b) => b.dataset.touch);
  return { box, horizon: 0.5 - far.y / 2, over, view: [view.width, view.height], canvas: [ctx.gfx.width, ctx.gfx.height], fov: ctx.camera.fov, aspect: ctx.camera.aspect };
});

const checked = async (session, phone, what) => {
  const bad = await inspect(session.game, phone.insets);
  assert.deepEqual(bad, [], `${phone.name}, ${what}`);
};
const drivable = async ({ game }, phone) => {
  const f = await framing(game);
  const [w, h] = [phone.viewport.width, phone.viewport.height];
  const tall = h > w;
  const deck = tall ? Math.round(Math.min(Math.max(h * 0.38, 248), 348)) + (phone.insets.bottom || 0) : 0;
  assert.deepEqual(f.canvas.map(Math.round), [w, h - deck], phone.name + ': the renderer has the size of the view');
  assert.ok(Math.abs(f.aspect - f.canvas[0] / f.canvas[1]) < 0.01);
  assert.deepEqual(f.over, [], phone.name + ': controls over the car');
  assert.ok(f.box.left > 0.05 && f.box.right < 0.95 && f.box.top > 0.2 && f.box.bottom < 0.97, `${phone.name}: the car is in the picture ${JSON.stringify(f)}`);
  assert.ok(f.horizon > 0.15 && f.horizon < 0.5, `${phone.name}: horizon at ${f.horizon.toFixed(2)}`);
};

for (const [phone, other, quality, lang] of [
  [PHONES.iphone.tall, PHONES.iphone.wide, 'low', 'en'], [PHONES.iphone.wide, PHONES.iphone.tall, 'low', 'pt'],
  [PHONES.android.tall, PHONES.android.wide, 'low', 'pt'], [PHONES.android.wide, PHONES.android.tall, 'low', 'en'],
  [PHONES.browser.tall, PHONES.browser.wide, 'low', 'pt'], [PHONES.pro.tall, PHONES.pro.wide, 'high', 'en'],
]) {
  const keep = phone.name.startsWith('iphone');
  await runPhone(phone, { ...options, quality, lang }, async (session) => {
    const { page, game, touch, shot } = session;
    const picture = async (name) => { if (keep) await shot(`${phone.name}-${name}`); };
    await checked(session, phone, 'title');
    await picture('title');
    await touch.tap('#card-menu li:first-child button');
    await page.waitForSelector('#card', { state: 'hidden' });
    // The hint about the wider view: once, four seconds, in the deck.
    await game.step(2);
    const hint = () => game.eval(() => getComputedStyle(document.querySelector('#touch .hint')).display !== 'none');
    const tall = phone.viewport.height > phone.viewport.width;
    assert.equal(await hint(), tall);
    const strip = () => game.eval(() => {
      const r = document.querySelector('#touch .hint').getBoundingClientRect();
      const over = [...document.querySelectorAll('#touch button:not([hidden])')].map((b) => [b.dataset.touch, b.getBoundingClientRect()])
        .filter(([, b]) => r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom).map(([id]) => id);
      return { over, top: r.top, bottom: r.bottom, view: document.getElementById('game').getBoundingClientRect().bottom };
    });
    if (tall) {
      await checked(session, phone, 'play with the hint');
      const s = await strip();
      assert.deepEqual(s.over, [], 'the hint covers a control');
      assert.ok(s.top > s.view * 0.75 && s.bottom <= s.view + 0.5, `the hint is at the bottom of the view: ${JSON.stringify(s)}`);
      await game.render();
      await picture('hint');
    }
    await game.step(60 * 4);
    assert.equal(await hint(), false);
    await game.render();
    await checked(session, phone, 'on foot');
    await picture('foot');
    const layout = () => game.eval(() => { const { dataset } = document.getElementById('app'); return [dataset.layout, dataset.touch]; });
    assert.deepEqual(await layout(), [tall ? 'tall' : 'wide', '']);
    // The game begins on foot; from here on at the wheel, on the nearest street.
    await game.cmd('freedrive.reset');
    await game.step(60);
    await game.settle();
    await game.step(30);
    await game.render();
    await checked(session, phone, 'play');
    await drivable(session, phone);
    await picture('play');
    assert.deepEqual(await layout(), [tall ? 'tall' : 'wide', '']);

    // Turn the phone while a thumb holds the accelerator: the thumb holds nothing any more, and everything works again.
    const gas = await touch.down('[data-touch=throttle]');
    await game.step(40);
    await session.rotate(other);
    await game.step(2);
    assert.equal(await game.eval(() => window.__game.ctx.input.axis('throttle')), 0);
    await gas.up();
    await game.step(60);
    await game.render();
    // Started on its side, the first tall view is this one.
    assert.equal(await hint(), !tall);
    await checked(session, other, 'turned');
    if (!tall) {
      assert.deepEqual((await strip()).over, []);
      await game.step(60 * 4);
      assert.equal(await hint(), false);
    }
    await drivable(session, other);
    const speed = () => game.eval(() => window.__game.ctx.systems.freedrive.car.state.speed);
    const again = await touch.down('[data-touch=throttle]');
    const right = await touch.down('[data-touch=steerR]');
    await game.step(30);
    assert.ok(await speed() > 0.5 && await game.eval(() => window.__game.ctx.input.axis('steer')) > 0.9, 'both thumbs work after the turn');
    await right.up();
    await again.up();
    await session.rotate(phone);
    await game.step(60 * 3);

    // The menu and its pages.
    await touch.tap('[data-touch=pause]');
    await game.step(2);
    await game.render();
    await checked(session, phone, 'pause');
    await picture('pause');
    for (const id of ['freedrive', 'player', 'audio', 'radio', 'core.controls', 'core.picture']) {
      await touch.tap(`#shell .core-menu [data-id="${id}"]`);
      await checked(session, phone, id);
      if (id === 'freedrive') await picture('freedrive');
      const last = await game.eval(() => [...document.querySelectorAll('#shell .row')].pop().dataset.id);
      await touch.reach(`#shell .row[data-id=${last}]`);
      await checked(session, phone, id + ', the end of it');
      for (const list of id === 'freedrive' ? ['place', 'vehicle', 'weather'] : []) {
        await touch.tap(`#shell .row[data-id=${list}] .go`);
        await checked(session, phone, `${id}, ${list}`);
        await touch.tap('#shell .bar');
      }
      await touch.tap('#shell .bar');
    }
    await touch.tap('#shell .core-menu [data-id=report]');
    await checked(session, phone, 'report');
    await touch.tap('.device-report button');
    await touch.tap('#shell .core-menu [data-id=resume]');
    await game.step(2);

    // The largest and the smallest controls, the slider, the other hand.
    for (const [size, scheme, left] of [[2, 'buttons', false], [0, 'stick', true], [2, 'stick', false]]) {
      await game.eval((v) => {
        const { config } = window.__game.ctx;
        ['touch.size', 'touch.scheme', 'touch.left'].forEach((key, i) => config.set(key, v[i]));
      }, [size, scheme, left]);
      await game.step(2);
      await checked(session, phone, `size ${size}, ${scheme}, left-handed ${left}`);
      if (size === 2) await drivable(session, phone);
    }
    assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
    // The page itself never zooms or scrolls.
    assert.deepEqual(await page.evaluate(() => [scrollX, scrollY, visualViewport.scale]), [0, 0, 1]);
  });
  console.log(phone.name + ' ok');
}

// Another quality, across the Low boundary: every system is built again under the open page. By thumb on the page that has the row; then
// under "Free roam", whose rows belong to a system, as when the game itself changes the tier. The rows stay, and are those of the new systems.
await runPhone(PHONES.pro.wide, { ...options, quality: 'medium', lang: 'pt' }, async (session) => {
  const { page, game, touch, shot } = session;
  await touch.tap('#card-menu li:first-child button');
  await page.waitForSelector('#card', { state: 'hidden' });
  await game.step(2);
  await touch.tap('[data-touch=pause]');
  await game.step(2);
  const rows = () => game.eval(() => [...document.querySelectorAll('#shell .row')].map((r) => r.dataset.id));
  const open = (id) => touch.tap(`#shell .core-menu [data-id="${id}"]`);
  const back = () => touch.tap('#shell .bar');
  /** `change` makes the tier `t`; resolves when all systems are up again. */
  const rebuilt = async (t, change) => {
    assert.ok(await game.eval(() => { window.__old = window.__game.ctx.systems.environment; return !!window.__old; }));
    await change(t);
    await page.waitForFunction((tier) => {
      const { ctx } = window.__game;
      return ctx.config.quality === tier && ctx.systems.environment && ctx.systems.environment !== window.__old && !ctx.game.isPausedFor('loading');
    }, t);
  };
  const close = '#shell .row[data-id=cameraVehicle] button[data-value=close]';
  await open('player');
  await touch.tap(close);
  await back();
  for (const tier of ['low', 'high']) {
    await open('core.picture');
    const picture = await rows();
    await rebuilt(tier, (t) => touch.tap(`#shell .row[data-id=quality] button[data-value=${t}]`));
    assert.deepEqual(await rows(), picture, 'on ' + tier);
    assert.equal(await page.getAttribute(`#shell .row[data-id=quality] button[data-value=${tier}]`, 'aria-pressed'), 'true');
    await checked(session, PHONES.pro.wide, 'after ' + tier);
    await back();
    await open('player');
    assert.equal(await page.getAttribute(close, 'aria-pressed'), 'true', 'the chosen camera stays');
    await back();
  }
  const roam = ['place', 'vehicle', 'time', 'weather'];
  await open('freedrive');
  assert.deepEqual(await rows(), roam);
  for (const tier of ['low', 'high']) {
    await rebuilt(tier, (t) => game.setQuality(t));
    assert.deepEqual(await rows(), roam, 'on ' + tier);
    await checked(session, PHONES.pro.wide, 'free roam after ' + tier);
    for (const kind of ['fog', 'clear']) {
      await touch.tap('#shell .row[data-id=weather] .go');
      await touch.tap(`#shell .row[data-id=${kind}] .go`);
      assert.equal(await game.eval(() => window.__game.ctx.env.weather.kind), kind);
      await back();
    }
  }
  await shot('pro-wide-requality');
});
console.log('quality on an open page ok');
