/**
 * Browser helpers for the e2e tests (DESIGN 9). Test scripts import from here, never
 * Playwright itself.
 *
 *   import { run } from './lib/browser.mjs';
 *   await run({ task: 'terrain.look', sys: 'terrain', at: 'spawn.default' }, async ({ game, shot }) => {
 *     await game.step(2);
 *     await game.render();
 *     await shot('spawn');
 *   });
 */
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { serve, ROOT } from '../../../tools/serve.mjs';
import { acquire } from './semaphore.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const TIMEOUT = 180000;

/**
 * Open the harness (or `index.html`) in a browser of its own and wait until it is ready.
 * @param {object} o
 * @param {string} o.task `'<system-id>.<topic>'`; the id is the output folder of `shot`
 * @param {string|string[]} [o.sys] system ids (harness)
 * @param {string} [o.at] `x,z`, `x,z,heading`, an anchor or a landmark id (harness)
 * @param {number} [o.time] hours (harness)
 * @param {string} [o.weather] (harness)
 * @param {string} [o.quality] default 'low'
 * @param {{ width: number, height: number }} [o.viewport] default 640 × 360
 * @param {'harness'|'index'} [o.page]
 * @param {'fixture'|'data'} [o.world] default 'fixture'
 * @param {'en'|'pt'} [o.lang] default 'en'
 * @param {boolean} [o.test] default true: no animation loop, drive frames with `game.step`
 * @param {boolean} [o.touch] emulate a touch phone
 * @param {object} [o.context] more options of Playwright's `newContext`; phones: see `phone.mjs`
 * @param {boolean} [o.hosted] serve as the host does; `page: 'index'` inside the sandboxed frame
 * @param {Record<string, string>} [o.params] more query parameters. `index.html` with its own manifest on the real map begins as free roam (`roam=1`): no story, nothing
 *   saved; `{ roam: '0' }` for the game as the player has it
 * @param {string[]|null} [o.manifest] the systems `index.html` starts, instead of those of
 *   `src/systems.manifest.js` (the default, null); `[]`: none, to test core by itself
 * @param {Function|string} [o.init] runs in the page before any script
 * @param {Record<string, string>} [o.files] path → JavaScript served instead of the file on disk
 * @param {boolean} [o.wait] default true: await `__game.ready`
 * @returns {Promise<{ page, frame, game, shot, close, problems: string[], origin: string }>}
 */
export async function launch(o) {
  const {
    task, sys = '', at, time, weather, quality = 'low', viewport = { width: 640, height: 360 }, page: which = 'harness',
    world = 'fixture', lang = 'en', test = true, touch = false, hosted = false, params = {}, init, files: given = {}, wait = true,
    manifest = null, context: more = {},
  } = o;
  const files = manifest ? { 'src/systems.manifest.js': `export const MANIFEST = ${JSON.stringify(manifest)};`, ...given } : given;
  if (!/^[\w-]+\.[\w.-]+$/.test(task || '')) throw new Error("launch needs task: '<system-id>.<topic>'");
  const undo = [];
  const problems = [];
  let closed = false;
  const cleanup = async () => {
    if (closed) return;
    closed = true;
    for (const f of undo.reverse()) await f().catch((e) => console.error('cleanup:', e.message));
  };
  try {
    undo.push(await acquire(task));
    const server = await serve({ hosted });
    undo.push(server.close);
    const browser = await chromium.launch();
    undo.push(() => browser.close());
    const context = await browser.newContext({
      viewport, locale: lang === 'pt' ? 'pt-PT' : 'en-GB',
      ...(touch ? { hasTouch: true, isMobile: true } : {}),
      ...more,
    });
    context.setDefaultTimeout(TIMEOUT);
    context.setDefaultNavigationTimeout(TIMEOUT);
    // Aborting would log a console error.
    await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.fulfill({
      status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '',
    }));
    for (const [path, body] of Object.entries(files)) {
      await context.route((url) => url.pathname === '/' + path, (route) => route.fulfill({
        status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body,
      }));
    }
    if (init) await context.addInitScript(init);
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push('pageerror: ' + (e.stack || e.message)));
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(`console.error: ${m.text()} (${m.location().url})`);
    });

    const query = new URLSearchParams({ world, quality, lang, ...(test ? { test: '1' } : {}) });
    if (which === 'harness') {
      query.set('sys', Array.isArray(sys) ? sys.join(',') : sys);
      if (at !== undefined) query.set('at', at);
      if (time !== undefined) query.set('time', String(time));
      if (weather !== undefined) query.set('weather', weather);
    }
    if (which === 'index' && world === 'data' && !manifest) query.set('roam', '1');
    for (const [k, v] of Object.entries(params)) query.set(k, v);
    const path = hosted ? '/' : which === 'harness' ? '/tests/harness/index.html' : '/index.html';
    await page.goto(`${server.origin}${path}?${query}`, { waitUntil: 'load' });
    let frame = page.mainFrame();
    if (hosted) frame = await (await page.waitForSelector('#game-frame')).contentFrame();

    const game = gameHandle(frame);
    const failure = () => (problems.length ? '\n  ' + problems.join('\n  ') : '');
    if (wait) {
      // A failed boot never becomes ready: stop as soon as the page says so.
      await frame.waitForFunction(() => window.__game && window.__game.ctx.game.phase !== 'loading', null, { timeout: TIMEOUT }).catch((e) => {
        throw new Error('the page did not become ready: ' + e.message + failure());
      });
      if (await frame.evaluate(() => window.__game.ctx.game.phase) === 'failed') throw new Error('boot failed' + failure());
      await frame.evaluate(() => window.__game.ready.then(() => null));
    }
    const out = join(ROOT, 'tests/out', task.split('.')[0]);
    return {
      page, frame, game, problems, origin: server.origin,
      /** Save a screenshot as `tests/out/<system-id>/<name>.png`. @returns {Promise<string>} its path */
      async shot(name) {
        await mkdir(out, { recursive: true });
        const file = join(out, name + '.png');
        await page.screenshot({ path: file });
        return file;
      },
      /** Close everything; throws when the page reported a problem or `__game.errors` is not empty. */
      async close() {
        if (closed) return;
        let errors = [];
        try {
          errors = await frame.evaluate(() => (window.__game ? window.__game.errors.map((e) => `[${e.id} ${e.where}] ${e.message}`) : []));
        } catch (e) {
          problems.push('page gone: ' + e.message);
        }
        await cleanup();
        const all = [...problems, ...errors.map((e) => '__game.errors: ' + e)];
        if (all.length) throw new Error(`${task}: the page reported problems\n  ${all.join('\n  ')}`);
      },
      /** Close without checking, after a failure. */
      abort: cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

/** `launch`, run `fn(session)`, check for problems, always close. */
export async function run(options, fn) {
  const session = await launch(options);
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

/** The page's `window.__game` as async functions. */
function gameHandle(frame) {
  const call = (name) => (...args) => frame.evaluate(
    ([n, a]) => Promise.resolve(window.__game[n](...a)).then((r) => (r === undefined ? null : r)), [name, args]);
  return {
    step: call('step'), render: call('render'), settle: call('settle'), teleport: call('teleport'), view: call('view'),
    setTime: call('setTime'), setWeather: call('setWeather'), setQuality: call('setQuality'), stats: call('stats'),
    errors: () => frame.evaluate(() => window.__game.errors.map((e) => ({ ...e }))),
    host: () => frame.evaluate(() => ({ ...window.__game.host })),
    /** Run `__game.cmd[name](...args)`. */
    cmd: (name, ...args) => frame.evaluate(([n, a]) => {
      const fn = window.__game.cmd[n];
      if (!fn) throw new Error('no such command: ' + n);
      return Promise.resolve(fn(...a)).then((r) => (r === undefined ? null : r));
    }, [name, args]),
    /** Run a self-contained function in the page: `eval((arg) => …, arg)`; use `window.__game.ctx` inside. */
    eval: (fn, arg) => frame.evaluate(fn, arg),
  };
}
