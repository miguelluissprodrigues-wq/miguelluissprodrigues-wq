/**
 * Phone profiles and touch helpers (docs/PHONE.md §7).
 *
 *   import { PHONES, runPhone } from './lib/phone.mjs';
 *   await runPhone(PHONES.iphone.tall, { task: 'traffic.phone', page: 'index', world: 'data' }, async ({ game, touch, shot }) => {
 *     await touch.tap('#card-menu li:first-child button');
 *     const gas = await touch.down('[data-touch=throttle]');
 *     await game.step(60);
 *     await gas.up();
 *   });
 *
 * Fingers are real touches of the browser (DevTools protocol), so hit testing, `touch-action`, pointer capture and
 * cancellation behave as on a phone. Any number of them at once.
 */
import { launch } from './browser.mjs';

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

const both = (name, [w, h], userAgent, deviceScaleFactor, tall, wide, [ww, wh] = [h, w]) => ({
  tall: { name: name + '-tall', viewport: { width: w, height: h }, userAgent, deviceScaleFactor, insets: tall },
  wide: { name: name + '-wide', viewport: { width: ww, height: wh }, userAgent, deviceScaleFactor, insets: wide },
});

/**
 * `insets`: safe areas in CSS px. `iphone`, `android`: full screen. `pro`: the reference phone, notch on the left.
 * `browser`: an iPhone with the bars of the browser showing.
 */
export const PHONES = {
  iphone: both('iphone', [390, 844], IOS, 3, { top: 47, bottom: 34 }, { left: 47, right: 47, bottom: 21 }),
  android: both('android', [412, 915], ANDROID, 2.625, { top: 24 }, { left: 24 }),
  pro: both('pro', [430, 932], IOS, 3, { top: 59, bottom: 34 }, { left: 59, bottom: 21 }),
  browser: both('browser', [390, 664], IOS, 3, {}, {}, [750, 342]),
};

/**
 * `launch` on a phone profile. The safe areas are set as the CSS variables `--safe-*` of `#app`.
 * @param {object} phone one of PHONES, `.tall` or `.wide`
 * @param {object} options of `launch`
 * @returns the session, with `touch` (see `touches`) and `rotate(phone)`
 */
export async function launchPhone(phone, options) {
  const session = await launch({
    touch: true, viewport: phone.viewport, ...options,
    context: { userAgent: phone.userAgent, deviceScaleFactor: phone.deviceScaleFactor, ...options.context },
  });
  try {
    await setInsets(session, phone.insets);
    session.touch = await touches(session);
    /** Turn the phone, or change its size; resolves when the renderer has the new size. */
    session.rotate = async (to) => {
      await session.page.setViewportSize(to.viewport);
      await setInsets(session, to.insets);
    };
    return session;
  } catch (error) {
    await session.abort();
    throw error;
  }
}

/** `launchPhone`, run `fn(session)`, check for problems, always close: as `run`. */
export async function runPhone(phone, options, fn) {
  const session = await launchPhone(phone, options);
  try {
    await fn(session);
    await session.close();
  } catch (error) {
    if (session.problems.length && !error.message.includes(session.problems[0])) {
      error.message += '\n  ' + session.problems.join('\n  ');
    }
    throw error;
  } finally {
    await session.abort();
  }
}

async function setInsets({ page, frame }, insets) {
  await frame.evaluate((v) => {
    const app = document.getElementById('app');
    for (const side of ['top', 'right', 'bottom', 'left']) app.style.setProperty('--safe-' + side, (v[side] || 0) + 'px');
  }, insets);
  const { width, height } = page.viewportSize();
  await frame.waitForFunction(([w, h, bottom, left]) => {
    if (!window.__game) return false;                          // `wait: false`: core is not there yet
    const { canvas, input, gfx } = window.__game.ctx;
    const { view } = input;
    return view.w === w && view.h === h && view.inset.bottom === bottom && view.inset.left === left
      && (!gfx || (gfx.width === canvas.clientWidth && gfx.height === canvas.clientHeight));
  }, [width, height, insets.bottom || 0, insets.left || 0]);
}

/**
 * Fingers. A place is `[x, y]` in CSS px or a selector, which means the centre of that element.
 * `down(place) → { move(place, steps = 1), by(dx, dy, steps = 1), up() }`, `tap(place)`, `drag(from, to, steps = 8)`,
 * `reach(selector)`: drags the list the element is in until it can be tapped (`tap` does it by itself),
 * `cancel()`: the system takes all touches away.
 */
async function touches({ page }) {
  const cdp = await page.context().newCDPSession(page);
  const fingers = new Map();
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const point = ({ x, y, id }) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 });
  const all = () => [...fingers.values()].map(point);
  const at = async (place) => {
    if (typeof place !== 'string') return place;
    const box = await page.locator(place).first().boundingBox();
    if (!box) throw new Error('no such element on screen: ' + place);
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const down = async (place) => {
    const [x, y] = await at(place);
    let id = 0;
    while (fingers.has(id)) id++;
    const finger = { id, x, y };
    fingers.set(finger.id, finger);
    await send('touchStart', all());
    const move = async (to, steps = 1) => {
      const [x1, y1] = await at(to);
      const { x: x0, y: y0 } = finger;
      for (let i = 1; i <= steps; i++) {
        finger.x = x0 + ((x1 - x0) * i) / steps;
        finger.y = y0 + ((y1 - y0) * i) / steps;
        await send('touchMove', all());
      }
      // The browser hands moves to the page with its next frame.
      await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
    };
    return {
      move,
      by: (dx, dy, steps) => move([finger.x + dx, finger.y + dy], steps),
      // `touchEnd` takes the fingers that leave, not those that stay.
      up: async () => { if (fingers.get(finger.id) === finger && fingers.delete(finger.id)) await send('touchEnd', [point(finger)]); },
    };
  };
  const drag = async (from, to, steps = 8) => {
    const f = await down(from);
    await f.move(to, steps);
    await f.up();
  };
  /** Drag the list an element stands in until the element can be tapped, as a finger does. */
  const reach = async (selector) => {
    for (let i = 0; i < 40; i++) {
      const at = await page.locator(selector).first().evaluate((e) => {
        let box = e.parentElement;
        while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
        if (!box) return null;
        const r = e.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        const y = r.top + r.height / 2;
        return { x: b.left + b.width / 2, top: b.top, bottom: Math.min(b.bottom, window.innerHeight), off: y < b.top + 8 ? -1 : y > Math.min(b.bottom, window.innerHeight) - 8 ? 1 : 0 };
      });
      if (!at || !at.off) return;
      const high = at.top + 0.25 * (at.bottom - at.top);
      const low = at.top + 0.75 * (at.bottom - at.top);
      await drag([at.x, at.off > 0 ? low : high], [at.x, at.off > 0 ? high : low], 10);
      // It rolls on for a while, and a finger put down then only stops it.
      await page.locator(selector).first().evaluate((e) => new Promise((done) => {
        let last = NaN;
        let still = 0;
        const look = () => {
          const { top } = e.getBoundingClientRect();
          still = top === last ? still + 1 : 0;
          last = top;
          if (still < 8) requestAnimationFrame(look);
          else done();
        };
        look();
      }));
    }
    throw new Error('cannot scroll to ' + selector);
  };
  return {
    down,
    drag,
    reach,
    tap: async (place) => {
      if (typeof place === 'string') await reach(place);
      await (await down(place)).up();
    },
    cancel: async () => {
      fingers.clear();
      await send('touchCancel', []);
    },
  };
}
