/**
 * The published package (`npm run dist`) as its host serves it: boot, Play, on foot to the car that waits and into it, then 300 m by
 * keyboard and 300 m by touch (steer buttons and pedal, real touches), every system present, and the same picture and counts as the plain modules.
 * Then the reference phone as most owners hold it, upright and on `high`, the package alone: New game, the opening of the story, and between missions into the car and the pedal.
 * Prints SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { stage } from '../../tools/publish/stage.mjs';
import { MAX_FILES } from '../../tools/publish/audit.mjs';
import { MANIFEST } from '../../src/systems.manifest.js';
import { survey } from './game.tools.mjs';

const hasData = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false);
if (!hasData) {
  console.log('SKIPPED: data/manifest.json does not exist');
  process.exit(0);
}

/** A straight of the Marginal and the lane ahead of it: `[x, z]` every 5 m for 400 m, straight on at every junction. */
const START = [1059, -365, -2.67];
const laneAhead = (game) => game.eval(() => {
  const { roads } = window.__game.ctx.world;
  const s = window.__game.cmd['freedrive.state']();
  const hit = roads.nearestEdge(s.x, s.z, { heading: s.heading, maxDist: 15 });
  const { length } = roads.edges;
  let de = 2 * hit.edge + hit.dir;
  let along = hit.dir ? length[hit.edge] - hit.s : hit.s;     // in the direction of travel
  const at = (d, m) => roads.lanePoint(d, 0, d & 1 ? length[d >> 1] - m : m);
  const points = [];
  while (points.length < 80) {
    along += 5;
    while (along > length[de >> 1]) {
      along -= length[de >> 1];
      const node = roads.endNode(de);
      const h = at(de, length[de >> 1])[2];
      let best = -1;
      let most = -2;
      for (let i = roads.nodes.adjStart[node]; i < roads.nodes.adjStart[node + 1]; i++) {
        const to = roads.nodes.adj[i];
        const c = Math.cos(at(to, 0)[2] - h);
        if (roads.turnAllowed(de, to) && c > most) { most = c; best = to; }
      }
      if (best < 0) return points;
      de = best;
    }
    points.push(at(de, along).slice(0, 2));
  }
  return points;
});

/** Drive along the lane with the controls `hold({ gas, steer })` works. Returns metres driven and the worst distance from the lane. */
async function drive(game, hold) {
  await game.teleport(...START);
  await game.cmd('freedrive.reset');
  await game.step(30);
  await game.settle();
  const lane = await laneAhead(game);
  const state = () => game.cmd('freedrive.state');
  let last = await state();
  let metres = 0;
  let off = 0;
  for (let i = 0; i < 600 && metres < 300; i++) {
    const near = lane.reduce((best, p, k) => (Math.hypot(p[0] - last.x, p[1] - last.z) < Math.hypot(lane[best][0] - last.x, lane[best][1] - last.z) ? k : best), 0);
    off = Math.max(off, Math.hypot(lane[near][0] - last.x, lane[near][1] - last.z));
    const [tx, tz] = lane[Math.min(near + 3, lane.length - 1)];
    const turn = Math.atan2(tx - last.x, -(tz - last.z)) - last.heading;
    await hold({ gas: last.speed < 11, steer: Math.max(-1, Math.min(1, 3 * Math.atan2(Math.sin(turn), Math.cos(turn)))) });
    await game.step(6);
    if (i % 5 === 0) await game.settle();
    const s = await state();
    metres += Math.hypot(s.x - last.x, s.z - last.z);
    last = s;
  }
  await hold({ gas: false, steer: 0 });
  assert.ok(metres >= 300 && off < 6 && last.upright > 0.9 && last.health > 0.95, JSON.stringify({ metres, off, last }));
  return { metres, off };
}

/**
 * The opening of the game: on foot at the start, the car waits within 15 m; the stick to it, the button, at the wheel.
 * @param {{ walk(on: boolean): Promise<void>, enter(): Promise<void> }} hands
 */
async function board(game, hands) {
  const s = await game.cmd('player.state');
  assert.deepEqual([s.state, s.vehicle], ['foot', null]);
  const far = await game.eval(() => { const { freedrive, player } = window.__game.ctx.systems; const c = freedrive.waiting.body.translation(); const p = player.position; return Math.hypot(c.x - p.x, c.z - p.z); });
  assert.ok(far <= 15, `the car waits ${far} m away`);
  await hands.walk(true);
  for (let i = 0; i < 60; i++) {
    // The view is turned to the driver's door; the stick or the key only goes ahead.
    const left = await game.eval(() => {
      const { ctx, cmd, step } = window.__game; const { freedrive, player } = ctx.systems;
      const v = freedrive.waiting; const c = v.body.translation(); const f = v.forward; const w = v.spec.dims.width / 2 + 0.8; const p = player.position;
      const x = c.x + f.z * w - p.x; const z = c.z - f.x * w - p.z;
      cmd['player.look'](Math.atan2(x, -z), -0.12); step(6);
      return Math.hypot(x, z);
    });
    if (left < 0.9) break;
  }
  await hands.walk(false);
  await game.step(10);
  const t = await game.cmd('player.state');
  assert.equal(t.prompt?.action, 'enterExit', JSON.stringify(t));
  await hands.enter();
  let ticks = 0;
  while ((await game.cmd('player.state')).state !== 'vehicle') { assert.ok((ticks += 4) < 260, 'he does not get in'); await game.step(4); }
}

/** The display of `ui`: what a player reads is there, and nothing lies on it. @param {string[]} ids of `data-hud` */
async function display(game, ids) {
  const s = await survey(game);
  assert.deepEqual(s.bad, []);
  for (const id of ids) assert.ok(s.hud.includes(id), `${id} is not on the display: ${s.hud}`);
}

/** Centre of an element, in the coordinates of the page: the game's frame fills it. */
const centre = (frame, selector) => frame.evaluate((q) => {
  const b = document.querySelector(q).getBoundingClientRect();
  return [b.left + b.width / 2, b.top + b.height / 2];
}, selector);

/** Everything of the manifest is there, initialised, and works. */
async function complete(game) {
  const got = await game.eval((ids) => {
    const { ctx } = window.__game;
    return { missing: ids.filter((id) => ctx.systems[id]?.id !== id), ms: Object.keys(window.__game.stats().ms), rapier: ctx.debug.host.rapier };
  }, MANIFEST);
  assert.deepEqual([got.missing, got.rapier], [[], true]);
  assert.deepEqual(MANIFEST.filter((id) => !got.ms.includes(id)), [], 'driven by the host');
}

const PROFILES = {
  desktop: { quality: 'high', viewport: { width: 1280, height: 720 } },
  phone: { quality: 'low', phone: 'pro', hold: 'wide' },   // the reference phone
  upright: { quality: 'high', phone: 'pro', hold: 'tall', alone: true, params: { roam: '0' } },      // the game as the player has it: the others are free roam
};

/** What Chromium itself logs when a sandboxed frame asks for something it may not have; the game goes on without. `run` fails on anything else. */
const REFUSALS = [
  "Blocked pointer lock on an element because the element's frame is sandboxed",
];

/**
 * Runs in every frame before its scripts, in both forms alike.
 * One transfer at a time: the order in which files arrive decides how the world is put together, and with it a few
 * triangles of the houses, from one run of the same form to the next. In a fixed order both forms must draw the same.
 */
const prepare = () => {
  const get = window.fetch.bind(window);
  let last = Promise.resolve();
  window.fetch = (...request) => {
    const answer = last.then(async () => {
      const { status, headers, body } = await get(...request);
      return new Response(body && await new Response(body).arrayBuffer(), { status, headers });
    });
    last = answer.catch(() => {});
    return answer;
  };
};

/** Other runs of this test may write the same pictures: what is compared is what the browser returned, never a file. */
const OUT = fileURLToPath(new URL('../out/dist/', import.meta.url));
async function keep(name, picture) {
  await mkdir(OUT, { recursive: true });
  await writeFile(OUT + name + '.png', picture);
}

/** New game: out of the black, into the first mission. */
async function story({ game, page }) {
  const now = () => game.eval(() => window.__game.ctx.systems.missions.current);
  assert.equal((await now())?.id, 'regresso', 'New game begins the story');
  for (let i = 0; i < 400 && (await now()).state !== 'play'; i++) { await game.step(4); await page.waitForTimeout(15); }
  assert.equal((await now()).state, 'play'); await game.step(150);
}

/** Boot, Play, picture and counts at the spawn; then `after(session)`. */
async function session(launcher, form, profile, after = async () => {}) {
  const { run, runPhone, PHONES } = launcher;
  const { phone, hold, alone, ...options } = PROFILES[profile];
  const all = { task: 'dist.smoke', page: 'index', hosted: true, world: 'data', init: prepare, ...options };
  let out;
  const body = async (s) => {
    const { page, frame, game } = s;
    if (phone) assert.equal(await game.eval(() => window.__game.ctx.input.device), 'touch');
    const scripts = await frame.evaluate(() => performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).filter((p) => p.startsWith('/src/')));
    const button = '#card-menu li:first-child button';
    if (phone) await s.touch.tap(await centre(frame, button));
    else await frame.click(button);
    await frame.waitForSelector('#card', { state: 'hidden' });
    if (options.params) await story(s);
    await game.step(30);
    await game.settle();
    await game.render();
    const picture = await page.screenshot();
    await keep(`${profile}-${form}`, picture);
    const { calls, triangles } = await game.stats();
    await display(game, ['chart', 'zone', 'street', 'purse']);
    out = { scripts, picture, calls, triangles };
    if (options.params) { await display(game, ['objective']); await game.cmd('missions.leave'); await game.step(240); }       // between missions a car waits
    await after(s);
    const others = s.problems.filter((p) => !REFUSALS.some((r) => p.includes(r)));
    s.problems.splice(0, Infinity, ...others);
  };
  if (phone) await runPhone(PHONES[phone][hold], all, body);
  else await run(all, body);
  return out;
}

/** `board` by touch: the floating stick and the button with the car. */
const thumbs = ({ frame, touch, page }) => {
  let stick = null;
  return {
    async walk(on) {
      if (!on) { await stick.up(); return; }
      const { width, height } = page.viewportSize();
      stick = await touch.down(width > height ? [width * 0.2, height * 0.62] : [width * 0.22, height * 0.82]);
      await stick.by(0, -40, 3);
    },
    enter: async () => touch.tap(await centre(frame, '[data-touch=enterExit]')),
  };
};

const { repo, dist, built, launcher, close } = await stage();
try {
  assert.ok(built.files.length + 1 <= MAX_FILES, built.files.length + ' files');
  const plain = await launcher(repo);
  const packed = await launcher(dist);
  const drives = {
    async desktop({ page, game, shot }) {
      await board(game, { walk: (on) => page.keyboard[on ? 'down' : 'up']('KeyW'), enter: () => page.keyboard.press('KeyF') });
      const keys = { KeyW: false, KeyA: false, KeyD: false };
      const set = async (key, on) => {
        if (keys[key] !== on) await page.keyboard[on ? 'down' : 'up'](key);
        keys[key] = on;
      };
      const r = await drive(game, async ({ gas, steer }) => {
        await set('KeyW', gas);
        await set('KeyA', steer < -0.15);
        await set('KeyD', steer > 0.15);
      });
      await game.render();
      await shot('desktop-drive');
      return r;
    },
    async phone(s) {
      const { frame, touch, game, shot } = s;
      await board(game, thumbs(s));
      const fingers = {};
      const set = async (id, on) => {
        if (on && !fingers[id]) fingers[id] = await touch.down(await centre(frame, `[data-touch=${id}]`));
        else if (!on && fingers[id]) {
          await fingers[id].up();
          delete fingers[id];
        }
      };
      let pressed = 0;
      const r = await drive(game, async ({ gas, steer }) => {
        await set('throttle', gas);
        await set('steerL', steer < -0.15);
        await set('steerR', steer > 0.15);
        if (fingers.steerL || fingers.steerR) pressed++;
      });
      assert.ok(pressed > 0, 'steered');
      await game.render();
      await shot('phone-drive');
      return r;
    },
    async upright(s) {
      const { frame, touch, game } = s;
      const size = await game.eval(() => { const { view } = window.__game.ctx.input; return [innerWidth, innerHeight, view.layout]; });
      assert.deepEqual(size, [430, 932, 'tall'], 'the frame has the size of the phone');
      await board(game, thumbs(s));
      const from = await game.cmd('freedrive.state');
      const gas = await touch.down(await centre(frame, '[data-touch=throttle]'));
      await game.step(120);
      await gas.up();
      const to = await game.cmd('freedrive.state');
      const metres = Math.hypot(to.x - from.x, to.z - from.z);
      assert.ok(metres > 3, `${metres} m`);
      return { metres };
    },
  };
  for (const profile of Object.keys(PROFILES)) {
    const a = PROFILES[profile].alone ? null : await session(plain, 'modules', profile);
    const b = await session(packed, 'package', profile, async (s) => {
      await complete(s.game);
      console.log(`${profile}: drove ${JSON.stringify(await drives[profile](s))}`);
      await complete(s.game);
      await s.game.step(2);
      await display(s.game, ['chart', 'purse', 'cluster']);
    });
    console.log(`${profile}: ${JSON.stringify({ calls: b.calls, triangles: b.triangles })}, ${a ? a.scripts.length : 'not counted:'} own scripts as modules, ${b.scripts.length} in the package`);
    assert.deepEqual(b.scripts.sort(), ['/src/app.js', '/src/boot/importmap.js', '/src/boot/start.js']);
    if (!a) continue;
    assert.deepEqual([b.calls, b.triangles], [a.calls, a.triangles]);
    assert.ok(a.picture.equals(b.picture), 'the same picture');
  }
} finally {
  await close();
}
