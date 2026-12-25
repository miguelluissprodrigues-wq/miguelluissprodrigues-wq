/**
 * What the tests of the game share; run by itself it does nothing. `survey` looks at everything that lies on the picture (display of `ui`, touch buttons
 * of core and `combat`, papers and menu), `stage` puts `window.__t` into the page: a scene on the Marginal, a clock and a book of what was told.
 */
import assert from 'node:assert/strict';

export const PLAY = '#card-menu li:first-child button';
/** The Marginal, 400 m without a bend, and a place on it far off. */
export const STRAIGHT = { x: 1660, z: -394, heading: 1.55 };
export const FAR = [2560, -185];

/**
 * Words too small or cut off, targets too small, what lies on what or beyond the safe area.
 * @returns {Promise<{ bad: string[], touch: string[], hud: string[], heat: number }>} `touch`, `hud`: the buttons and the parts of the display that are to be seen
 */
export const survey = (game) => game.eval(() => {
  const app = document.getElementById('app'); const box = app.getBoundingClientRect(); const style = getComputedStyle(app); const bad = [];
  const safe = Object.fromEntries(['top', 'right', 'bottom', 'left'].map((k) => [k, parseFloat(style.getPropertyValue('--safe-' + k)) || 0]));
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('.off'); };
  const name = (e) => e.dataset.touch || e.dataset.arm || e.dataset.hud || e.dataset.id || e.getAttribute('aria-label') || e.className || e.tagName;
  /** Scrolled out of its list. */
  const away = (e) => { const list = e.closest('.scroll')?.getBoundingClientRect(); if (!list) return false; const r = e.getBoundingClientRect(); return r.top < list.top - 1 || r.bottom > list.bottom + 1; };
  const list = [...document.querySelectorAll('#hud [data-hud], #hud .radio-key, #touch button, #touch .slider, #menu button, #menu .track')].filter((e) => seen(e) && !away(e));
  // The scrim of a paper dims all: what lies under it is not in the way.
  const paper = list.some((e) => ['slip', 'postal'].includes(e.dataset.hud)); const menu = list.some((e) => e.closest('#menu'));
  const parts = list.filter((e) => (!paper || ['slip', 'postal', 'subtitles'].includes(e.dataset.hud)) && (!menu || e.closest('#menu')));
  const finger = app.dataset.touch !== undefined;
  for (const e of parts) {
    const r = e.getBoundingClientRect(); const target = e.matches('button, .slider, .track') && getComputedStyle(e).pointerEvents !== 'none' && !e.closest('.prompt');
    if (finger && target && (r.width < 47.5 || r.height < 47.5)) bad.push(`${name(e)}: ${r.width.toFixed(0)} × ${r.height.toFixed(0)}`);
    if (e.matches('button') && e.scrollWidth > e.clientWidth + 1) bad.push(`${name(e)}: its words need ${e.scrollWidth} px of ${e.clientWidth}`);
    if (e.matches('.bar')) continue;                          // the whole line is the way back; its words are at the left
    if (r.left < safe.left - 1.5 || r.right > box.width - safe.right + 1.5 || r.top < safe.top - 1.5 || r.bottom > box.height - safe.bottom + 1.5) bad.push(`${name(e)} beyond the edge ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
    for (const o of parts) {
      if (o === e) break;
      if (o.contains(e) || e.contains(o)) continue;
      const q = o.getBoundingClientRect(); if (r.left + 1 < q.right && q.left + 1 < r.right && r.top + 1 < q.bottom && q.top + 1 < r.bottom) bad.push(`${name(e)} over ${name(o)}`);
    }
  }
  for (const e of document.querySelectorAll('#hud *, #menu *')) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !seen(e) || away(e) || e.closest('.seal') || e.tagName === 'STYLE') continue;
    const px = parseFloat(getComputedStyle(e).fontSize); if (px < 10.95) bad.push(`words of ${px.toFixed(1)} px: ${e.textContent.slice(0, 24)}`);
  }
  // The old readout of the shell must not stand beside the display.
  for (const e of document.querySelectorAll('#shell .lines div')) if (e.textContent && seen(e)) bad.push('a line of the shell: ' + e.textContent);
  return { bad, touch: parts.filter((e) => e.dataset.touch || e.dataset.arm).map((e) => e.dataset.touch || e.dataset.arm).sort(), hud: parts.filter((e) => e.dataset.hud).map((e) => e.dataset.hud).sort(), heat: window.__game.cmd['ui.state']().heat?.level ?? 0 };
});

/**
 * Keys and buttons of the mouse as events made in the page. The browser itself waits for a picture of the page before it delivers one, and on a busy machine without a GPU that takes ten seconds
 * and more with the game under the display: a drive of a hundred keys never ends. What the game does with them is the same. @param {object} s session
 */
export async function light(s) {
  if (s.light) return s;
  s.light = true;
  const { keyboard } = s.page; const send = (type, code) => s.game.eval(([t, c]) => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(t, { code: c, key: c.replace(/^Key/, '').toLowerCase(), bubbles: true, cancelable: true })); }, [type, code]);
  keyboard.down = (code) => send('keydown', code); keyboard.up = (code) => send('keyup', code); keyboard.press = async (code) => { await send('keydown', code); await send('keyup', code); };
  const { mouse } = s.page; const click = (type, o) => s.game.eval(([t, right]) => { document.getElementById('game').dispatchEvent(new MouseEvent(t, { button: right ? 2 : 0, buttons: t === 'mousedown' ? (right ? 2 : 1) : 0, clientX: innerWidth / 2, clientY: innerHeight / 2, bubbles: true, cancelable: true })); }, [type, o?.button === 'right']);
  mouse.down = (o) => click('mousedown', o); mouse.up = (o) => click('mouseup', o);
  return s;
}

/** From the title into the game, by click or thumb, with `window.__t`. */
export async function begin(s) {
  await light(s); const { page, game, touch } = s;
  if (touch) await touch.tap(PLAY); else await page.click(PLAY);
  await page.waitForSelector('#card', { state: 'hidden' });
  await game.step(20); await game.settle(); await game.eval(stage);
}

/** Parts that fail do not keep the others from being tried. */
export function beats() {
  const failed = [];
  return {
    failed,
    async beat(name, fn) { const t = Date.now(); try { await fn(); console.log(`${name}: ok (${Math.round((Date.now() - t) / 1000)} s)`); } catch (error) { failed.push(name); console.log(`${name}: FAILED`, String(error.stack ?? error).slice(0, 5000)); } },
    end() { assert.deepEqual(failed, [], 'parts that failed'); },
  };
}

/** Runs in the page. */
function stage() {
  const g = window.__game; const { ctx } = g; const S = ctx.systems; const { roads } = ctx.world;
  const T = window.__t = { told: [], jumps: [], popped: [], h: 0 };
  const who = (o) => (o === S.player ? 'player' : S.police?.isOfficer?.(o) ? 'officer' : o ? 'other' : null);
  for (const type of ['heat:change', 'heat:crime', 'heat:report', 'police:order', 'police:arrest', 'police:block', 'player:hurt', 'player:down', 'player:respawn', 'combat:shot', 'combat:hit', 'combat:down', 'crime']) {
    ctx.events.on(type, (e) => T.told.push({ type, kind: e.kind ?? e.cause ?? null, level: e.level ?? null, reason: e.reason ?? null, by: who(e.by), target: who(e.target), weapon: e.weapon ?? null, stay: e.stay ?? null, fine: e.fine ?? null }));
  }
  T.heard = (type, f = () => true) => T.told.filter((e) => e.type === type && f(e));
  /** Could somebody see a car appear here? */
  const seen = (x, y, z) => {
    const c = ctx.camera; c.updateMatrixWorld(true); const v = c.position.clone().set(x, y + 0.9, z); const d = v.distanceTo(c.position); const f = c.position; const { physics } = S;
    if (d > 175 || v.clone().applyMatrix4(c.matrixWorldInverse).z > 0) return false;
    v.project(c); if (Math.abs(v.x) > 0.98 || Math.abs(v.y) > 0.98) return false;
    return !physics.raycast({ x: f.x, y: f.y, z: f.z }, { x: x - f.x, y: y + 0.9 - f.y, z: z - f.z }, d - 3, physics.GROUPS.STATIC | physics.GROUPS.TERRAIN);
  };
  ctx.events.on('police:spawn', ({ unit }) => { if (!T.quiet && seen(unit.x, unit.y, unit.z)) T.popped.push([unit.kind, Math.round(unit.x), Math.round(unit.z), Math.round(unit.d)]); });
  const was = new Map();
  /** So many seconds of the game, or until something is so. No unit may move faster than it can drive. */
  T.go = async (seconds, until = () => false, every = 6, each = null) => {
    was.clear();
    for (let i = 0; i < seconds * 60; i += every) {
      each?.(); g.step(every);
      for (const u of S.police.units) { const l = was.get(u); const d = l ? Math.hypot(u.x - l[0], u.z - l[1]) : 0; if (d > every * 1.08) T.jumps.push([u.kind, +d.toFixed(1), u.mode, u.how, l[2], u.vehicle.mode, Math.round(u.d), ...[l[0], l[1], u.x, u.z].map(Math.round)]); was.set(u, [u.x, u.z, u.vehicle.mode]); }
      if (i % (every * 8) === 0) await g.settle();
      if (until()) return true;
    }
    return false;
  };
  /** € that fines and bills have taken from his wallet, which begins full enough. */
  S.economy?.add(5000, 'test'); const purse = S.economy?.money ?? 0; T.paid = () => (S.economy ? purse - S.economy.money : S.heat.owed);
  T.state = () => ({ ...g.cmd['heat.state'](), player: g.cmd['player.state'](), police: g.cmd['police.stats'](), arm: g.cmd['combat.state']().arm ?? null, told: T.told.map((e) => [e.type, e.kind ?? e.level, e.reason].filter((v) => v !== null).join(' ')) });
  /** Nobody of the police comes until `T.come()`. */
  T.hold = () => { T.come(); T.release = S.police.suspend('test'); };
  T.come = () => { T.release?.(); T.release = null; };
  T.at = (ahead, side = 0) => { const p = S.player.position; return { x: p.x + Math.sin(T.h) * ahead + Math.cos(T.h) * side, z: p.z - Math.cos(T.h) * ahead + Math.sin(T.h) * side }; };
  /** Him in a lane, at the wheel or (`type: null`) on foot, nobody else about but `units`: `[kind, metres behind, metres to the right]`. */
  T.stage = async ({ x, z, heading, speed = 0, type = 'hatch_a', units = [], cars = 0, seed = 1 }) => {
    if (document.querySelector('[data-hud=slip]')) { g.step(60); document.querySelector('[data-hud=slip] button')?.click(); await T.free(); }
    T.quiet = true; T.come(); g.cmd['heat.set'](0); g.cmd['police.clear'](); g.cmd['combat.clear'](); S.combat.disarm(S.player, { all: true });
    if (S.player.vehicle) { S.player.vehicle.setSpeed(0); S.player.leave(); g.step(90); }
    await g.teleport(x, z, heading); await g.settle();
    g.cmd['traffic.force'](cars); if (!cars) S.traffic.clearArea(x, z, 400);
    for (const v of [...S.vehicles.list]) if (!v.agent && !v.slot && v !== S.player.vehicle && !v.police) v.despawn();
    const e = roads.nearestEdge(x, z, { connected: true, heading, headingTol: 1.2 }); const de = 2 * e.edge + e.dir; const p = roads.lanePoint(de, roads.laneCount(de) - 1, e.s);
    S.player.heal(100); g.step(3);
    if (type) { S.freedrive.drive(type, { x: p[0], z: p[1], heading: p[2] }); g.step(5); if (speed) S.player.vehicle.setSpeed(speed); } else { g.cmd['player.place'](p[0], p[1], p[2]); g.cmd['player.look'](p[2], -0.1); g.step(20); }
    T.h = p[2];
    for (const [kind, back, side = 0] of units) {
      const u = S.police.spawnUnit(kind, { x: p[0] - Math.sin(p[2]) * back + Math.cos(p[2]) * side, z: p[1] + Math.cos(p[2]) * back + Math.sin(p[2]) * side, heading: p[2] });
      if (speed) u.vehicle.setSpeed(speed);
    }
    g.cmd['combat.seed'](seed); T.told.length = 0; T.quiet = false;
    return S.player.vehicle?.id ?? null;
  };
  /** The street ahead of him as a lane to keep to: `[steer −1…1]` for one who holds the wheel. */
  T.wheel = () => {
    const p = S.player.position; const v = S.player.vehicle; const speed = Math.max(v.state.speed, 0); const reach = 9 + speed * 0.7; const h = S.player.heading;
    const e = roads.nearestEdge(p.x + Math.sin(h) * reach, p.z - Math.cos(h) * reach, { heading: h, headingTol: 1, maxDist: 25 }); if (!e) return 0;
    const de = 2 * e.edge + e.dir; const [x, z] = roads.lanePoint(de, roads.laneCount(de) - 1, e.s); const err = Math.atan2(x - p.x, p.z - z) - h; const off = Math.atan2(Math.sin(err), Math.cos(err)); return off > 0.03 ? 1 : off < -0.03 ? -1 : 0;
  };
  /** Until an arrest or the hospital has let him go. */
  T.free = async () => { for (let i = 0; i < 260 && (S.police.arresting || S.player.locked || document.querySelector('[data-hud=slip]')); i++) { await new Promise((r) => { setTimeout(r, 30); }); g.step(3); await g.settle(); } };
  /** Turn the view to a point at a height. */
  T.sight = (x, y, z) => { for (let i = 0; i < 3; i++) { const a = S.player.aim(); const dx = x - a.origin.x; const dz = z - a.origin.z; g.cmd['player.look'](Math.atan2(dx, -dz), Math.atan2(y - a.origin.y, Math.hypot(dx, dz))); g.step(1); } };
  /** Where a voice of the sound comes from, by the beginning of its name. */
  T.voices = (start) => g.cmd['audio.voices']().filter((v) => v.name.startsWith(start)).length;
}
