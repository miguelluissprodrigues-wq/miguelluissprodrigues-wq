/**
 * combat — fists and firearms (DESIGN 6, id `combat`; API, numbers and limits: docs/systems/combat.md).
 *
 * Public: `give`, `disarm`, `select`, `armed`, `owned`, `reload`, `fire`, `strike`, `damage`, `flatten`, `ignite`, `drop`, `enemies`, `gunner`, `targets`, `pickups`, `stats`.
 * Emits `combat:shot { x, y, z, loudness, by, weapon }`, `combat:hit { target, amount, by, kind, zone, limb, weapon, point, normal, dir, energy, x, y, z }`, `combat:down { target, by, kind, stay, limb, x, y, z }`, `crime`, `ui:notify`.
 * Consumes `game:ready`, `game:teleport`, `player:attack`, `player:hurt`, `player:down`, `heat:change`, `vehicle:despawn`.
 * Needs `physics player`; null-checked: `vehicles characters traffic peds police heat ui audio environment fx`. Tier knobs: `TIERS` in fx.js.
 */
import { Group, Mesh, Quaternion, Vector3 } from 'three';
import { AIM, CAR, ENEMY, HARM, HITS, PEOPLE, PICKUP, SLOTS, WEAPONS, WOUND, ZONES } from '../../content/weapons.js';
import { HEAT } from '../../content/police.js';
import { bodyOf, isLeg, isRight, limbAt, limbOf } from './anatomy.js';
import { BLOOD_TIERS, Blood } from './blood.js';
import { Cars, toLocal, toWorld, windowOf, paneOf } from './cars.js';
import { Effects } from './fx.js';
import { Fighter } from './fighter.js';
import { Hero } from './hero.js';
import { CombatHud } from './hud.js';
import { due } from './lesson.js';
import { CARRIED, GRIP } from '../../characters/hold.js';
import { handGone } from '../../characters/injury.js';
import { Action, TOLD } from './action.js';
import { gunMaterial } from './forge.js';
import { anatomy, gripOf, partsOf, roundGeometry, weaponGeometry } from './models.js';
import { Pickups } from './pickups.js';
import { Arm, RAD, bearing, clamp, crimeOf, damageAt, energyOf, inArc, meet, missOf, partOf, reactionTo, scatter, severs, tyreOn, wrap } from './rules.js';
import { Report } from './report.js';
import { Rider } from './rider.js';
import { SOUNDS } from '../../audio/bank/index.js';
import { lend } from './sounds.js';
import { STRINGS } from './strings.js';

const LOW = 0.72;                               // share of his height that is left of one who crouches
const v0 = new Vector3(); const v1 = new Vector3(); const q0 = new Quaternion();
const at = { x: 0, y: 0, z: 0 }; const rot = { x: 0, y: 0, z: 0, w: 1 }; const vel = { x: 0, y: 0, z: 0 };
const NOBODY = [];
const isVehicle = (o) => Boolean(o?.spec && o.state && typeof o.damage === 'function');

export default function create(ctx) {
  const { events, world, systems } = ctx;
  let physics = null; let started = false; let hud = null; let fx = null; let root = null; let material = null; let hero = null; let pickups = null; let page = null; let cars = null; let blood = null; let report = null;
  let saved = null; let ticks = 0; let clock = 0; let was = 0; let lastCrime = -9; let busy = false; let said = -99; let noneAt = -99;
  let draw = ctx.rng?.stream?.('combat') ?? null; const random = () => (draw ? draw.next() : Math.random());
  const holders = new Map();                     // actor → { arms: Map, now, group, aimT, dir, back }
  const geometries = new Map(); const fighters = []; const gunners = []; const custom = []; const fallen = [];
  const riders = new WeakMap(); const crippled = new WeakMap(); const charged = new WeakMap();      // vehicle → who sits where, once hit; officer → { right }: an arm that hangs; victim → the last crime told of him
  const life = new WeakMap(); const warned = new WeakMap(); const offs = [];
  const player = () => systems.player;
  const isOfficer = (o) => Boolean(o && systems.police?.isOfficer?.(o));
  const isPlayer = (o) => Boolean(o) && o === systems.player;
  const sound = (name, p, o) => systems.audio?.play?.(name, { x: p.x, y: p.y, z: p.z, ...o });

  // ---- who holds what ---------------------------------------------------------------------------

  function holder(actor) {
    if (!actor || typeof actor !== 'object') throw new TypeError('combat: an actor');
    let h = holders.get(actor);
    if (!h) holders.set(actor, h = { arms: new Map(), now: null, group: null, mesh: null, round: null, grip: null, who: null, act: null, loose: false, parts: null, heat: 0, breath: 0, up: 0, out: false, aimT: 0, dir: null, back: 0, again: 0, draw: 0 });
    return h;
  }
  const armOf = (actor) => { const h = holders.get(actor); return h?.now ? h.arms.get(h.now) ?? null : null; };
  const sorted = (actor) => { const h = holders.get(actor); return h ? SLOTS.filter((id) => h.arms.has(id)).map((id) => h.arms.get(id)) : []; };

  /** @param {''|'folded'|'round'|'body'|'mag'|'stock'|'mover'|'spent'} [how] whole, without its stock, what the left hand brings to it, or one part. `fine`: the player's, and on all tiers but Low everybody's */
  function geometry(id, how = '', fine = ctx.config.quality !== 'low') {
    const key = id + '|' + how + (fine ? '|fine' : ''); let g = geometries.get(key);
    if (g === undefined) geometries.set(key, g = how === 'round' ? roundGeometry(id, fine) : weaponGeometry(id, how === '' || how === 'folded' ? { stock: how === '', fine } : { part: how, fine })); return g;
  }

  /** The model in the hand, and what the person knows of it. `id`: the one that is seen, or null. */
  function dress(actor, h, id = isPlayer(actor) && actor.vehicle ? null : h.now, wheel = false) {
    const who = actor.character ?? null;
    if (h.mesh && (h.mesh.userData.id !== id || h.who !== who || h.wheel !== wheel)) strip(h);
    if (!id || h.mesh || !who?.attach || !material || !geometry(id)) return;
    h.group = new Group(); h.fine = isPlayer(actor) || ctx.config.quality !== 'low'; h.mesh = new Mesh(geometry(id, wheel ? 'folded' : '', h.fine), material); h.mesh.userData.id = id; h.mesh.castShadow = ctx.config.quality !== 'low'; h.group.add(h.mesh); h.who = who; h.wheel = wheel; h.hand = 'handR'; h.shown = true;
    h.grip = gripOf(id, wheel); if (h.act?.id !== id) h.act = new Action(id); if (h.act.def?.pump) h.grip = { ...h.grip, fore: [...h.grip.fore] }; h.loose = false; h.parts = null; h.group.quaternion.fromArray(GRIP[h.grip?.long ? 'long' : 'short']); who.attach(h.group, 'handR'); who.setHold?.(h.grip);
  }
  function strip(h) { h.group?.removeFromParent(); h.round?.removeFromParent(); h.who?.setHold?.(null); h.mesh = h.group = h.round = h.parts = null; h.loose = false; h.act?.rest(); }

  /** What the hands do while he loads: his left one brings the rounds. `share` of the time, −1: he does not. */
  function loading(h, id, share) {
    h.who.loadAt?.(share); const c = share >= 0 && h.grip ? CARRIED[h.grip.load] : null; const old = Boolean(c) && share > c[0] && share < c[1]; const fresh2 = Boolean(c) && share > c[2] && share < c[3];
    if ((old || fresh2) && !h.round) { const g = geometry(id, 'round', h.fine); if (g) { h.round = new Mesh(g, material); h.round.quaternion.fromArray(GRIP.rounds); h.who.attach(h.round, 'handL'); } }
    if (h.round) h.round.visible = old || fresh2;
    return h.grip?.load === 'magazine' && Boolean(c) && share > c[0] && share < c[3];
  }

  /** The parts apart while one of them moves; at rest the weapon is one piece and one draw call. */
  function works(h, id, out) {
    const { act } = h;
    if (!act.moving) { if (h.loose) { h.loose = false; h.mesh.geometry = geometry(id, h.wheel ? 'folded' : '', h.fine); for (const n in h.parts) h.parts[n].visible = false; if (h.grip?.fore && act.def.pump) h.grip.fore[2] = gripOf(id).fore[2]; } return; }
    if (!h.parts) { h.parts = {}; for (const n of partsOf(id)) if (n !== 'body') { const m = h.parts[n] = new Mesh(geometry(id, n, h.fine), material); m.castShadow = h.mesh.castShadow; h.group.add(m); } }
    const { mag, stock, mover } = h.parts; if (!h.loose) { h.loose = true; h.mesh.geometry = geometry(id, 'body', h.fine); if (stock) stock.visible = !h.wheel; }
    if (mag) mag.visible = !out; if (!mover) return; mover.visible = true;
    if (act.def.drum) { const [ax, ay] = anatomy(id).axis; const a = act.swing * 1.5; mover.position.set(ax - 0.028 * Math.sin(a) - 0.01 * act.swing, ay - 0.028 + 0.028 * Math.cos(a), 0); mover.rotation.z = act.turn + a; mover.geometry = geometry(id, act.spent ? 'spent' : 'mover', h.fine); } else mover.position.z = act.slide;
    if (act.def.pump && h.grip?.fore) h.grip.fore[2] = gripOf(id).fore[2] + act.slide;                // his left hand goes with it
  }

  /** Where the cases leave the weapon, and what flies out: one of a shot, or all that a drum held. `d`: the way it points */
  const port = new Vector3(); const beside = { x: 0, y: 0, z: 0 };
  function cases(h, id, d, n = 1, down = false) {
    if (!fx || !h.group) return; const a = anatomy(id); const e = a.eject ?? [-0.03, 0.04, 0.0]; h.group.updateWorldMatrix(true, false); port.set(e[0], e[1], e[2]).applyMatrix4(h.group.matrixWorld);
    const l = Math.hypot(d.x, d.z) || 1; beside.x = -d.z / l; beside.z = d.x / l; for (let i = 0; i < n; i++) if (down) fx.casing(port, beside, d, WEAPONS[id].case, -0.3 + random() * 0.5, -0.2, 0.2 + 0.4 * random()); else fx.casing(port, beside, d, WEAPONS[id].case, id === 'rifle' ? 2.5 : id === 'shotgun' ? 1.6 : 1.9);
  }

  function choose(actor, id) {
    const h = holder(actor); if (id !== null && !h.arms.has(id)) return false;
    const changed = h.now !== id; if (changed && h.arms.has(h.now)) h.arms.get(h.now).loading = 0;
    h.now = id; if (id && WEAPONS[id].kind === 'gun') h.last = id;
    if (changed && id) { const a = h.arms.get(id); a.cool = Math.max(a.cool, AIM.draw); }
    dress(actor, h);
    if (isPlayer(actor)) { player().setArmed(id ? h.arms.get(id) : null); tell(changed); if (changed) sound('cloth', player().position); if (id && WEAPONS[id].kind === 'gun') report?.draw(id); }
    return true;
  }

  /** What `ui` shows. `row`: the row of weapons, too. */
  function tell(row = false) {
    const { ui } = systems; const p = player(); if (!ui || !p) return;
    ui.setWeapon?.(p.vehicle ? hero?.driveArm() ?? undefined : undefined);
    ui.setWeapons?.([{ id: 'fists' }, ...sorted(p).map((a) => ({ id: a.id }))], row ? (p.vehicle ? hero?.driveArm()?.id : armOf(p)?.id) ?? 'fists' : undefined);
  }

  function reload(actor) { const a = armOf(actor); const arm = isPlayer(actor) && actor.vehicle ? hero.driveArm() : a; if (!arm?.reload()) return false; const h = holder(actor); h.wasDry = arm.dry; if (!actor.character?.setHold) sound('reload', where(actor), { gain: arm.def.single ? 0.6 : 1 }); return true; }

  // ---- places -------------------------------------------------------------------------------------

  /** Bent low: the player, or a fighter behind what covers him. */
  const crouches = (actor) => (isPlayer(actor) ? Boolean(actor.crouching) && !actor.vehicle : actor.low === true);
  /** The window he fires from: −1 left, 1 right. His own one also for what lies ahead. `x`: + to the right */
  const sideOf = (seat, x) => (x < (seat.x < 0 ? 0.2 : seat.x > 0 ? -0.2 : 0) ? -1 : 1);

  /** The vehicle somebody fires from, or null. */
  const rideOf = (actor) => (isVehicle(actor) ? actor : isPlayer(actor) ? actor.vehicle : null);

  /** @param {object} [out] to reuse, by whoever asks every frame */
  function where(actor, out = {}) {
    const v = isVehicle(actor) ? actor : null; if (v) { if (v.body && physics.isAlive(v.body)) { const p = v.body.translation(at); out.x = p.x; out.y = p.y; out.z = p.z; } else out.x = out.y = out.z = 0; return out; }
    const p = actor.position ?? actor.object3D?.position ?? actor; out.x = p.x; out.y = p.y; out.z = p.z; return out;
  }

  /** Where the round of somebody leaves from. `yaw`: the way he fires, for the window of a vehicle. */
  function eyes(actor, yaw = 0, out = {}) {
    const v = rideOf(actor);
    if (!v) { where(actor, out); out.y += ((1.42 * (actor.character?.height ?? actor.height ?? 1.75)) / 1.75) * (crouches(actor) ? LOW : 1); return out; }
    v.body.translation(at); v.body.rotation(rot); const { dims } = v.spec; const h = Math.atan2(-2 * (rot.x * rot.z + rot.w * rot.y), 1 - 2 * (rot.x * rot.x + rot.y * rot.y));
    const seat = v.seats?.[0] ?? { x: 0, z: 0 }; const side = sideOf(seat, Math.sin(wrap(yaw - h)));
    return v.spec.wheels < 4 ? toWorld(at, rot, side * 0.3, 1.32, (seat.z ?? 0) - 0.3, out) : toWorld(at, rot, side * (dims.width / 2 + 0.14), dims.height * 0.74, (seat.z ?? 0) - 0.25, out);
  }

  // ---- whom a round can meet ---------------------------------------------------------------------

  const marks = []; let marksAt = -1; const own = new Set(); const kept = new WeakMap();
  /** One object for each, kept as long as he is: whoever holds one always reads where he is now. */
  function mark(entity, kind, x, y, z, height, threat) {
    let m = kept.get(entity); if (!m) kept.set(entity, m = { entity, kind, x, y, z, height, threat, heavy: false });
    m.kind = kind; m.x = x; m.y = y; m.z = z; m.height = height; m.threat = threat; return m;
  }

  /** Everybody on his feet: `{ entity, kind, x, y, z, height, threat }`. Made at most once a tick, and only when somebody asks. */
  function people() {
    if (marksAt === ticks) return marks;
    marksAt = ticks; marks.length = 0; own.clear(); const level = systems.heat?.level ?? 0; const p = player();
    if (p?.character) own.add(p.character);
    if (p && !p.vehicle && p.health > 0 && p.state !== 'down') { const q = p.position; marks.push(mark(p, 'player', q.x, q.y, q.z, (p.character?.height ?? 1.75) * (p.crouching ? LOW : 1), false)); }
    if (p?.vehicle && p.vehicle.spec.wheels < 4 && p.health > 0) { const q = p.position; marks.push(mark(p, 'player', q.x, q.y + 0.3, q.z, 1.4, false)); }
    for (const o of systems.police?.officers ?? NOBODY) { if (o.who) own.add(o.who); if (o.alive && !o.down) marks.push(mark(o, 'officer', o.x, o.y, o.z, o.who?.height ?? 1.78, level >= 2)); }
    for (const f of fighters) { if (f.who) own.add(f.who); if (f.alive && !f.down) marks.push(mark(f, 'fighter', f.x, f.y, f.z, f.height * (f.low ? LOW : 1), f.threat)); }
    for (const o of systems.peds?.list ?? NOBODY) { if (o.character) own.add(o.character); if (o.alive !== false && o.state !== 'down' && o.state !== 'ride') marks.push(mark(o, 'ped', o.x, o.y, o.z, o.height ?? 1.7, false)); }
    for (const o of custom) { if (o.character) own.add(o.character); if (o.enabled === false || o.down) continue; const q = o.position; marks.push(mark(o, 'target', q.x, q.y, q.z, o.height ?? 1.75, o.threat !== false)); }
    for (const f of fallen) own.add(f.who);
    const { characters } = systems;                                              // people of systems that know nothing of this one: at the start, pulled out of a car
    for (const c of characters?.list ?? NOBODY) if (c.alive && !own.has(c) && c.object3D.parent === characters.root && c.object3D.visible && c.alpha > 0.5) { const q = c.object3D.position; marks.push(mark(c, 'person', q.x, q.y, q.z, c.height, false)); }
    return marks;
  }

  /** Those who want to hurt the player; vehicles of the police and of gunmen count as `heavy`. */
  const hostile = []; const spot0 = { x: 0, y: 0, z: 0 };
  function threats() {
    hostile.length = 0; for (const m of people()) if (m.threat) hostile.push(m);
    if ((systems.heat?.level ?? 0) >= 2) for (const u of systems.police?.units ?? NOBODY) if (u.vehicle && u.mode !== 'patrol' && u.mode !== 'leave') heavy(u.vehicle);
    for (const g of gunners) heavy(g.vehicle);
    return hostile;
  }
  function heavy(v) {
    if (!v?.alive || v === player()?.vehicle || v.state.wrecked) return;
    for (const m of hostile) if (m.entity === v) return;
    where(v, spot0); const m = mark(v, 'vehicle', spot0.x, spot0.y, spot0.z, v.spec.dims.height, true); m.heavy = true; hostile.push(m);
  }

  /** The same one as he stands now; null when he is no threat any more. */
  function fresh(m) { for (const o of threats()) if (o.entity === m.entity) return o; return null; }

  const sightOpts = { out: {}, exclude: null, filter: null };
  /** Free line from the player to a mark? */
  function clear(m) {
    const o = eyes(player(), bearing(m.x - player().position.x, m.z - player().position.z)); const { STATIC, TERRAIN } = physics.GROUPS; const dx = m.x - o.x; const dy = m.y + m.height * 0.75 - o.y; const dz = m.z - o.z; const l = Math.hypot(dx, dy, dz);
    return l < 1 || !physics.raycast(o, { x: dx, y: dy, z: dz }, l - 0.5, STATIC | TERRAIN, sightOpts);
  }

  const rayOut = {}; const rayOpts = { exclude: null, out: rayOut }; const met = { distance: 0, zone: '' }; const lo = {}; const ld = {}; const NONE = { x: 0, y: 0, z: 0 };
  /**
   * The first thing on a line. @param {{ x, y, z }} o @param {{ x, y, z }} d unit @param {number} reach m
   * @param {object} [by] who fires @param {object|null} [only] of people he meets nobody but this one (and the player) @param {object} [out] to reuse, by whoever asks every frame
   */
  function trace(o, d, reach, by = null, only = null, out = { normal: { x: 0, y: 0, z: 0 } }) {
    const { TERRAIN, STATIC, KERB, VEHICLE, PROP } = physics.GROUPS; const ride = by && rideOf(by);
    const hit = physics.raycast(o, d, reach, TERRAIN | STATIC | KERB | VEHICLE | PROP, (rayOpts.exclude = ride?.body ?? null, rayOpts));
    const best = out; const n = best.normal; best.distance = hit ? hit.distance : reach; best.what = hit ? (hit.tag.kind === 'vehicle' ? 'vehicle' : 'solid') : null; best.entity = hit?.tag.entity ?? null; best.tag = hit?.tag ?? null; best.wheel = -1; best.mark = null; best.zone = null;
    if (hit) { n.x = hit.normal.x; n.y = hit.normal.y; n.z = hit.normal.z; }
    if (d.y < -1e-4 && o.y > 0) { const t = -o.y / d.y; if (t < best.distance && world.heightAt(o.x + d.x * t, o.z + d.z * t) < -0.05) { best.distance = t; best.what = 'water'; best.entity = best.tag = null; n.x = n.z = 0; n.y = 1; } }
    for (const v of systems.vehicles?.list ?? []) {                              // tyres stand below the hull that physics knows
      if (v === ride || !v.body || !v.wheels || !physics.isAlive(v.body)) continue;
      v.body.translation(at); const t = (at.x - o.x) * d.x + (at.y - o.y) * d.y + (at.z - o.z) * d.z; if (t < -4 || t > best.distance + 5) continue;
      if (Math.hypot(o.x + d.x * t - at.x, o.z + d.z * t - at.z) > v.spec.dims.length) continue;
      v.body.rotation(rot); toLocal(at, rot, o.x, o.y, o.z, lo); toLocal(NONE, rot, d.x, d.y, d.z, ld);
      const w = tyreOn(v.spec.dims, v.wheels, lo, ld); if (!w || w.distance > best.distance + (best.entity === v ? 0.28 : 0)) continue;
      best.distance = w.distance; best.what = 'tyre'; best.entity = v; best.wheel = w.wheel; best.tag = null; n.x = -d.x; n.y = 0.2; n.z = -d.z;
    }
    for (const m of people()) {
      if (m.entity === by || (only && m.entity !== only && m.kind !== 'player') || (ride && m.kind === 'player' && isPlayer(by))) continue;
      if (!meet(o, d, m, best.distance, met)) continue;
      best.distance = met.distance; best.what = 'person'; best.entity = m.entity; best.mark = m; best.zone = met.zone; best.tag = null; n.x = -d.x; n.y = 0; n.z = -d.z;
    }
    best.x = o.x + d.x * best.distance; best.y = o.y + d.y * best.distance; best.z = o.z + d.z * best.distance;
    return best;
  }

  /** What the middle of the picture lies on, beyond the player. */
  const sight = {}; const aimed = { x: 0, y: 0, z: 0, mark: null }; const aimHit = { normal: { x: 0, y: 0, z: 0 } }; const from = { x: 0, y: 0, z: 0 };
  function aimPoint() {
    const p = player(); const { origin: o, dir: d } = p.aim(sight); const skip = Math.max(0, (p.position.x - o.x) * d.x + (p.position.y + 1.4 - o.y) * d.y + (p.position.z - o.z) * d.z) + 0.3;
    from.x = o.x + d.x * skip; from.y = o.y + d.y * skip; from.z = o.z + d.z * skip; const t = trace(from, d, 140, p, null, aimHit);
    const far = t.what ? 0 : 1; aimed.x = t.x + d.x * far; aimed.y = t.y + d.y * far; aimed.z = t.z + d.z * far; aimed.mark = t.mark; return aimed;
  }

  // ---- a shot --------------------------------------------------------------------------------------

  /** Where the model's muzzle is now, or a hand's length before `o`. */
  function muzzle(actor, h, o, d) {
    if (h.mesh && h.group.visible && h.up > 0.6 && h.who?.object3D.visible) { const m = anatomy(h.mesh.userData.id).muzzle; h.group.updateWorldMatrix(true, false); v0.set(...m).applyMatrix4(h.group.matrixWorld); if (Math.hypot(v0.x - o.x, v0.y - o.y, v0.z - o.z) < 1.6) return { x: v0.x, y: v0.y, z: v0.z }; }
    const k = rideOf(actor) ? 0.25 : 0.7; return { x: o.x + d.x * k, y: o.y + d.y * k, z: o.z + d.z * k };
  }

  /**
   * One pull of the trigger. @returns {object|null} `{ target, zone, distance, what, fell }` of the best round; null: it did not go off
   */
  function loose(actor, arm, dir, spread, { only = null } = {}) {
    if (!arm.fire()) return null;
    const { def } = arm; const h = holder(actor); const p = where(actor); const o = eyes(actor, bearing(dir.x, dir.z)); h.dir ??= { x: 0, y: 0, z: 0 }; h.dir.x = dir.x; h.dir.y = dir.y; h.dir.z = dir.z; h.aimT = 1.3; h.fired = clock;
    const m = muzzle(actor, h, o, dir); const mine = isPlayer(actor); const harm = new Map(); let best = null; const n = def.pellets ?? 1;
    if (def.every >= 0.2 && actor.character && !rideOf(actor) && !h.grip?.long) { actor.character.play('shoot', { layer: 'upper', fade: 0.02 }); h.again = 0.3; }
    if (h.act && h.act.id === arm.id) h.act.fired(random() * 2 - 1); h.heat = Math.min(1.6, h.heat + (def.flash?.heat ?? 0)); fx?.flash(m, dir, def.flash);
    if (fx && h.act?.def?.cycle && h.group?.visible) cases(h, arm.id, dir); else if (fx && !h.group && def.case) { const l = Math.hypot(dir.x, dir.z) || 1; beside.x = -dir.z / l; beside.z = dir.x / l; fx.casing(m, beside, dir, def.case); }
    if (report) report.shot(arm.id, def.sound, m, ctx.camera?.position);
    for (let i = 0; i < n; i++) {
      const d = scatter(dir, spread, random(), random(), {}); const t = trace(o, d, def.reach, actor, only); const amount = damageAt(def, t.distance);
      if (n === 1 || i % 3 === 0) fx?.tracer(m, t, mine ? 0 : 0.35);
      if (t.what === 'person') {
        const e = harm.get(t.entity) ?? { amount: 0, zone: t.zone, in: { head: 0, torso: 0, arm: 0, leg: 0 }, t, d }; const k = amount * ZONES[t.zone]; e.amount += k; e.in[t.zone] += k; if (t.zone === 'head' ? e.in.head === k : e.zone !== 'head' && e.in[t.zone] > e.in[e.zone]) { e.zone = t.zone; e.t = t; e.d = d; } harm.set(t.entity, e); if (i < 2 && (!blood || blood.level === 'off')) fx?.impact(t, t.normal, 'cloth');
      } else if (t.what === 'vehicle' || t.what === 'tyre') car(t, d, def, actor, harm, amount, i);
      else if (t.what === 'solid') { const what = matter(t); if (n === 1 || i % 2 === 0) fx?.impact(t, t.normal, what); if (t.tag.kind === 'static') fx?.hole(t, t.normal, what); if (i === 0 && !HITS[what].soft && random() < (what === 'metal' ? 0.6 : what === 'stone' ? 0.35 : 0.12)) sound('ricochet', t, { gain: what === 'metal' ? 1 : 0.7 }); if (i === 0 && (what === 'plaster' || what === 'stone')) sound('gun.plaster', t); else if (i === 0 && what === 'wood') sound('gun.splinter', t); } else if (t.what === 'water' && i < 3) { fx?.impact(t, t.normal, 'water'); if (i === 0) sound('step.water', t, { gain: 1.2, pitch: 1.25 }); }
      if (!best || t.what === 'person') best = t;
    }
    let fell = false; let met = null;
    for (const [target, e] of harm) { const f = hurtNow(target, isPlayer(target) ? e.amount * HARM.npc : e.amount, { source: actor, kind: 'shot', zone: e.zone, dir: e.d, push: def.shove, weapon: arm.id, x: e.t.x, y: e.t.y, z: e.t.z, normal: e.t.normal, part: e.in?.[e.zone] ?? e.amount, distance: e.t.distance, pellets: n }); if (f) fell = true; met ??= target; }
    events.emit('combat:shot', { x: p.x, y: p.y, z: p.z, loudness: def.loud, by: actor, weapon: arm.id });
    if (clock - (mine ? lastCrime : h.told ?? -9) >= 0.25) {
      if (mine) { lastCrime = clock; crime('gunfire', p, 3); } else { h.told = clock; events.emit('crime', { kind: 'gunfire', x: p.x, z: p.z, severity: 3, witnessed: false, by: actor, npc: true }); }
    }
    if (mine) { if (met) hud?.mark(fell); for (const f of fighters) if (f.alive && f.state === 'guard' && Math.hypot(f.x - p.x, f.z - p.z) < (f.hostile ? ENEMY.hear : 10)) f.provoke(p); }
    if (arm.dry && !mine && arm.reload()) h.wasDry = true;
    return { target: met && !met.seated ? met : best.entity, zone: harm.get(met)?.zone ?? null, distance: best.distance, what: best.what, wheel: best.wheel, fell };
  }

  /** What somebody has hit, as `HITS` knows it. */
  let grounds = null; let kinds = null; const WALLS = { fence: 'metal', guardRail: 'metal', hedge: 'leaf' };
  function groundAt(x, z) {
    if (!grounds) { grounds = []; const S = world.ids?.surface ?? {}; for (const [name, id] of Object.entries(S)) grounds[id] = /^(sea|water|pool)$/.test(name) ? 'water' : /^(sand|dune)$/.test(name) ? 'sand' : /^(ground|lawn|meadow|scrub|forest|farmland|dirt|garden|golf|bare)$/.test(name) ? 'earth' : 'stone'; }
    return grounds[world.surfaceAt?.(x, z)] ?? 'earth';
  }
  function matter({ tag, x, z }) {
    if (tag.kind !== 'static') return 'metal'; if (tag.source === 'terrain') { const g = groundAt(x, z); return g === 'water' ? 'earth' : g; }
    if (tag.source === 'tree') return 'wood'; if (tag.source === 'prop') return 'metal'; if (tag.source === 'deck' || tag.source === 'kerb' || tag.source === 'column') return 'stone';
    if (tag.source === 'barrier') { if (!kinds) { kinds = []; for (const [name, id] of Object.entries(world.ids?.barrierType ?? {})) kinds[id] = WALLS[name] ?? 'plaster'; } return kinds[tag.type] ?? 'stone'; } return 'plaster';
  }

  /** A round in a vehicle. */
  function car(t, d, def, by, harm, amount, i) {
    let v = t.entity; if (!v) return;
    if (!v.state && v.slot) { v = systems.vehicles?.nearest?.(t.x, t.z, 4) ?? null; }           // a parked one that `traffic` draws in its batch
    if (!isVehicle(v)) { fx?.impact(t, t.normal, 'metal'); sound('ricochet', t, { gain: 0.6 }); return; }
    if (isPlayer(by)) v.lastHitByPlayer = ctx.time.now;
    if (t.what === 'tyre') { if (cars.flatten(v, t.wheel)) { sound('puff', t, { gain: 1.4 }); fx?.impact(t, t.normal, 'tyre'); events.emit('combat:hit', { target: v, amount: 0, by, kind: 'shot', zone: 'tyre', limb: null, point: { x: t.x, y: t.y, z: t.z }, normal: t.normal, dir: d, energy: 0.3, x: t.x, y: t.y, z: t.z }); } return; }
    v.body.translation(at); v.body.rotation(rot); const p = toLocal(at, rot, t.x, t.y, t.z, {}); const n = toLocal(NONE, rot, t.normal.x, t.normal.y, t.normal.z, {}); const part = partOf(v.spec.dims, p, v.spec.wheels);
    fx?.impact(t, t.normal, part === 'glass' ? 'glass' : 'metal');
    if (fx) cars.scar(v);
    if (part === 'glass') {
      const was = fx && i < 3 ? fx.marks.glass(v, p, n, def.damage > 30 || def.pellets ? 2 : 1, Math.abs(n.x) > 0.6 ? paneOf(v.type, v.spec.dims, p.z) : null) : null; if (was === 'falls') { fx.shards(t, t.normal); sound('glassbreak', t); } else if ((v.glassAt ?? -9) < clock - 0.25) { v.glassAt = clock; sound('glassbreak', t, { gain: 0.35, pitch: 1.5 }); }
    } else if (i < 4) fx?.marks.body(v, p, n);
    if (part !== 'glass' && i < 2) sound(random() < 0.4 ? 'ricochet' : 'impact.light', t, { gain: 0.5 });
    const share = def.car * (amount / def.damage) * (part === 'engine' ? CAR.engineTimes : 1);
    if (part !== 'glass' && v.visual?.deform && (v.dentAt ?? -9) < clock - 0.25) { v.dentAt = clock; v.visual.deform(p, { x: -n.x, y: -n.y, z: -n.z }, 0.018); }
    v.damage(share); if (v.state.health < CAR.burn && part === 'engine') cars.ignite(v, by);
    if (v === player()?.vehicle && !isPlayer(by) && v.spec.wheels > 3 && random() < (part === 'glass' ? HARM.throughGlass : part === 'body' && p.y > 0.55 ? HARM.cabin : 0)) { const e = harm.get(player()) ?? { amount: 0, zone: 'torso', t, d }; e.amount += amount * 0.8; harm.set(player(), e); }
    const who = v === player()?.vehicle || (part !== 'glass' && !(part === 'body' && p.y > 0.55)) ? null : riderOf(v, p, toLocal(NONE, rot, d.x, d.y, d.z, {}));
    if (who && random() < (part === 'glass' ? HARM.throughGlass : HARM.cabin) * (who.foe ? HARM.gunman : 1)) { const e = harm.get(who) ?? { amount: 0, zone: 'torso', t, d }; e.amount += amount * 0.8; harm.set(who, e); if (blood && blood.level !== 'off' && part === 'glass') blood.stain(v, t, 0.3, t.normal); }
    if (i === 0) events.emit('combat:hit', { target: v, amount: share * 100, by, kind: 'shot', zone: part, limb: null, point: { x: t.x, y: t.y, z: t.z }, normal: t.normal, dir: d, energy: energyOf(amount), x: t.x, y: t.y, z: t.z });
    if (isPlayer(by) && v.spec.service === 'police' && i === 0 && clock - (v.toldAt ?? -9) > 1.5) { v.toldAt = clock; crime('policeHit', t, 2, { vehicle: v }); }
  }

  /** Whoever of those inside sits nearest to a line, both in the frame of the vehicle: a gunman, a driver of the traffic, his passengers. Null: nobody, or a vehicle that others look after. */
  function riderOf(v, p, d) {
    const gunman = gunners.find((g) => g.vehicle === v) ?? null; const ours = !v.police && Boolean(systems.traffic?.agentOf?.(v)); if ((!gunman && !ours) || v.spec.wheels < 4) return null;
    let seat = -1; let least = 0.9; const l = Math.hypot(d.x, d.z) || 1;
    for (let i = 0; i < v.seats.length; i++) { const s = v.seats[i]; if (s.occupant !== 'dummy' && !(gunman && i === 0)) continue; const k = Math.abs((s.x - p.x) * d.z - (s.z - p.z) * d.x) / l; if (k < least) { least = k; seat = i; } }
    if (seat < 0 || (!ours && seat > 0)) return null;
    let list = riders.get(v); if (!list) riders.set(v, list = []);
    const now = list[seat]; if (now && !(now.state === 'down' && v.seats[seat].occupant === 'dummy')) { now.foe = Boolean(gunman) && seat === 0; return now; }
    return list[seat] = new Rider(v, seat, () => {                                // he slumps out of sight; without its driver the car rolls out
      if (seat === 0) for (let i = gunners.length - 1; i >= 0; i--) if (gunners[i].vehicle === v) gunners[i].stop();
      if (!systems.traffic?.agentOf?.(v)) return;
      if (seat === 0) { systems.traffic.release(v); v.setInput({ throttle: 0, brake: 0.12, steer: v.input?.steer ?? 0, handbrake: 0, horn: false }); }
      v.setOccupant(seat, null);
    }, Boolean(gunman) && seat === 0);
  }

  /** One line of the law, about the player. */
  function crime(kind, p, severity, more = {}) { events.emit('crime', { kind, x: p.x, z: p.z, severity, witnessed: false, by: player(), ...more }); }

  // ---- harm ------------------------------------------------------------------------------------------

  /** Health away from whoever or whatever it is. `amount` as it counts, zone and all. @returns {boolean} whether he fell */
  function hurtNow(target, amount, { source = null, kind = 'other', zone = null, dir = null, push = 2, weapon = null, x, y, z, normal = null, part = amount, distance = 0, pellets = 1 } = {}) {
    if (!target || !(amount >= 0) || (!isVehicle(target) && !isPlayer(target) && (target.alive === false || goneFor(target)))) return false;           // the dead have had it
    const lay = lies(target);
    const p = where(target); const spot = { x: x ?? p.x, y: y ?? p.y + 1, z: z ?? p.z }; let fell = false; let felled = false; let told = false; const mine = isPlayer(source); const gun = kind === 'shot';
    const points = amount; let limb = null; const flat = () => { const l = Math.hypot(way.x, way.z) || 1; return { x: -way.x / l, y: 0, z: -way.z / l }; };
    const say = () => { told = true; events.emit('combat:hit', { target, amount, by: source, kind, zone, limb, weapon, point: spot, normal: normal ?? flat(), dir: dir ? { x: dir.x, y: dir.y ?? 0, z: dir.z } : { x: way.x, y: 0, z: way.z }, energy: energyOf(points), ...spot }); };
    const way = dir ? { x: dir.x, z: dir.z } : source ? (() => { const s = where(source); const l = Math.hypot(p.x - s.x, p.z - s.z) || 1; return { x: (p.x - s.x) / l, z: (p.z - s.z) / l }; })() : { x: 0, z: 0 };
    const foe = (target instanceof Fighter && (target.threat || (lay && target.hostile))) || Boolean(target.foe); const officer = isOfficer(target); let react = null; let body = null;
    if (!isVehicle(target) && !isPlayer(target)) {
      react = reactionTo(zone, part, gun); body = bodyOf(target); if (react === 'dead') amount = Math.max(amount, WOUND.head.amount);
      if (body && (gun || amount >= 20)) {                                        // `characters` draws the wound, where it is to be seen at all; a limb that takes much fails
        limb = blood?.level === 'full' ? limbOf(body.hurt?.({ ...spot, amount: part, zone })) : limbAt(body, spot, zone);
        if (limb && (react === 'arm' || react === 'leg')) body.setInjury?.({ [(isLeg(limb) ? 'leg' : 'arm') + limb.at(-1)]: 1 });
      }
    } else if (isPlayer(target) && !target.vehicle && blood?.level === 'full' && (gun || amount >= 12)) target.character?.hurt?.({ ...spot, amount: Math.min(amount, 13), zone });
    if (isVehicle(target)) { if (mine) target.lastHitByPlayer = ctx.time.now; target.damage(amount / 100); say(); return target.state.wrecked; }
    if (isPlayer(target)) {
      if (target.health <= 0) return false;
      target.hurt(amount, { cause: kind, by: source }); fell = target.health <= 0;
      if (!fell && !target.vehicle && target.state === 'foot') { if (push >= 5 || (!gun && push >= 3.6)) target.knockDown(way, { speed: Math.min(push, 4.5), cause: kind, by: source }); else if (!target.aiming) target.character?.play('hit', { layer: 'upper', fade: 0.06 }); }
    } else if (officer) {
      say(); fell = target.down && !lay;                                          // `police` takes the health away when it hears of the hit
      if (!target.down && !isOfficer(source)) {
        if (react === 'arm') { const right = onRight(target, limb, spot, p); crippled.set(target, { right: right || Boolean(crippled.get(target)?.right) }); if (right) drop(target); } else if (react === 'leg') {
          if (typeof target.buckle === 'function') target.buckle(limb); else if (target.hurt(0, way, 3.6)) fell = felled = true;       // until `police` lets a leg give way he goes down and gets up again
        }
      }
    } else if (target instanceof Fighter) {
      fell = target.hurt(amount, way, push, source, react === 'dead'); if (!fell && react === 'leg') target.buckle(limb); else if (!fell && react === 'arm') target.maim(onRight(target, limb, spot, p));
      if (source) for (const f of fighters) if (f !== target && f.alive && Math.hypot(f.x - target.x, f.z - target.z) < 32) f.provoke(source.position ?? null);
      if (fell) drop(target);
    } else if (custom.includes(target)) fell = Boolean(target.hurt(amount, way, push, source));
    else {
      const left = (life.get(target) ?? PEOPLE.health) - amount; life.set(target, left); const stay = left <= 0; const over = stay || (!lay && (push >= 3.6 || react === 'leg')); const who = target.character ?? target;
      if (typeof target.knock === 'function') { if (over) { target.knock({ dx: way.x, dz: way.z, speed: push, by: source, stay }); fell = true; } else if (!lay) { who.play?.('hit', { layer: 'upper', fade: 0.06 }); if (source) target.startFlee?.(where(source)); } } else if (who.play) {
        const old = fallen.find((f) => f.who === who);
        if (over && old) { fell = true; old.stay = true; old.t = 0; if (old.rising > 0) { old.rising = 0; who.play('knockdown', { fade: 0.15 }); } } else if (over) { fell = true; const n = world.normalAt(p.x, p.z); who.stop?.({ layer: 'upper', fade: 0.1 }); who.play(react === 'dead' && systems.characters?.clips?.includes('collapse') ? 'collapse' : 'knockdown', { dir: way, ground: { x: n[0], y: n[1], z: n[2] }, fade: 0.08 }); const o = who.object3D; fallen.push({ who, t: 0, stay, x: o.position.x, y: o.position.y, z: o.position.z, h: o.rotation.y, rising: 0, vx: way.x * push * 0.5, vz: way.z * push * 0.5 }); } else if (!lay) who.play('hit', { fade: 0.06 });
      }
    }
    marksAt = -1;
    if (!told) say();
    const stay = isPlayer(target) || goneFor(target);
    if (fell) { if (body && stay) limb = maimed(body, { zone, amount: part, distance, pellets, kind }, limb, way, energyOf(points)); events.emit('combat:down', { target, by: source, kind, stay, limb, ...where(target) }); if (!isPlayer(target)) sound('thump', p, { delay: 0.35 }); }
    if (!isPlayer(target) || amount > 4) sound('hurt', spot, { gain: 0.6, pitch: 0.92 + 0.2 * random() });
    if (mine && !isPlayer(target) && !(target.threat && custom.includes(target)) && kind !== 'debug') { const c = lay && !fell ? null : crimeOf({ gun: kind !== 'blow', down: fell, stay: fell && stay, officer, felled, foe, def: weapon ? WEAPONS[weapon] : null }); if (c && news(target, c, kind)) crime(c, p, c === 'killing' || c === 'officerDown' ? 3 : c === 'assault' ? 2 : 1, { victim: target }); }
    return fell;
  }

  /** Fire and the like harm somebody many times a second: one line of the law about it every two seconds, or when it gets worse. */
  function news(victim, what, kind) {
    const old = charged.get(victim); if (kind !== 'shot' && kind !== 'blow' && old?.what === what && clock - old.t < 2) return false;
    if (old) { old.what = what; old.t = clock; } else charged.set(victim, { what, t: clock }); return true;
  }

  /** Is it his right arm? By the limb of his body, or without one by the side on which he was met. */
  const onRight = (o, limb, spot, p) => (limb ? !isLeg(limb) && isRight(limb) : (spot.x - p.x) * Math.cos(o.heading ?? 0) + (spot.z - p.z) * Math.sin(o.heading ?? 0) > 0.03);

  /** Does he lie there already? */
  const lies = (o) => (isVehicle(o) || isPlayer(o) ? false : o.down !== undefined ? Boolean(o.down) : o.state === 'down' || fallen.some((f) => f.who === o));

  /** Does he stay where he fell? */
  const goneFor = (o) => (o instanceof Fighter ? o.dead : isOfficer(o) ? o.health <= 0 : custom.includes(o) ? Boolean(o.dead ?? o.health <= 0) : (o.stays === true && o.state === 'down') || (life.get(o) ?? 1) <= 0);

  /** Of one who dies: whether a limb goes with it. @returns {string|null} the limb that is off, or that was hit */
  function maimed(body, blow, limb, way, energy) {
    if (!blood || blood.level !== 'full' || !severs({ ...blow, kills: true }, random())) return limb;
    const off = limb ?? ['armL', 'armR', 'thighL', 'thighR'][Math.floor(random() * (blow.zone === 'torso' ? 2 : 4))]; const list = systems.characters?.limbs; if (!body.sever || !list?.includes(off)) return limb;
    const piece = body.sever(off); blood.lose(body, off, piece, { x: way.x, y: 0.2, z: way.z }, energy);
    return off;
  }

  // ---- blows -----------------------------------------------------------------------------------------

  /** Whom the player's fist or stick meets: the nearest before him within reach. */
  function blow(def, n, shove) {
    const p = player(); const q = p.position; let best = null; let least = Infinity; const arc = def.arc * (ctx.input.device === 'kbm' ? 1 : 1.25);
    for (const m of people()) {
      if (m.entity === p) continue; const d = Math.hypot(m.x - q.x, m.z - q.z); const a = Math.abs(wrap(bearing(m.x - q.x, m.z - q.z) - p.heading));
      if (d > def.reach + 0.3 || (a > arc && d > 0.45) || Math.abs(m.y - q.y) > 1.1) continue;
      const k = d + a * 0.6; if (k < least) { least = k; best = m; }
    }
    if (!best) return null;
    const dir = { x: Math.sin(bearing(best.x - q.x, best.z - q.z)), z: -Math.cos(bearing(best.x - q.x, best.z - q.z)) }; const bare = def === WEAPONS.fists;
    sound('punch', { x: best.x, y: best.y + 1.3, z: best.z }, { gain: shove ? 0.6 : 1 }); fx?.impact({ x: best.x - dir.x * 0.25, y: best.y + 1.3, z: best.z - dir.z * 0.25 }, { x: -dir.x, y: 0.2, z: -dir.z }, 'cloth');
    if (best.kind === 'officer' && bare && !shove) { hud?.mark(best.entity.down); return best.entity; }      // `police` hears `player:attack` and sees to its own
    p.shake?.(0.12);
    const fell = hurtNow(best.entity, shove ? 4 : def.hits[n], { source: p, kind: 'blow', zone: 'torso', dir, push: shove || n === 2 ? def.shove : 1.5, weapon: bare ? 'fists' : armOf(p)?.id });
    hud?.mark(fell); return best.entity;
  }

  /** Somebody else strikes. @returns {boolean} whether he had him in reach */
  function strike(actor, target) {
    const a = where(actor); const b = where(target); const d = Math.hypot(b.x - a.x, b.z - a.z); const def = armOf(actor)?.def.kind === 'melee' ? armOf(actor).def : WEAPONS.fists; const h = holder(actor);
    if (isVehicle(target) || d > def.reach + 0.45 || Math.abs(a.y - b.y) > 1.2 || clock - (h.struck ?? -9) < def.every) return false;
    h.string = clock - (h.struck ?? -9) < 2.2 ? ((h.string ?? 0) + 1) % 3 : 0; h.struck = clock;
    actor.character?.play('punch', { layer: 'upper', fade: 0.06, side: h.string === 1 ? 'L' : 'R' }); sound('swing', a);
    h.blow = { t: def.contact, target, amount: def.hits[h.string] * (isPlayer(target) ? HARM.fists : 1), push: h.string === 2 ? def.shove : 1.5, reach: def.reach + 0.6, weapon: armOf(actor)?.id ?? 'fists' };
    return true;
  }

  function land(actor, h, dt) {
    const b = h.blow; if ((b.t -= dt) > 0) return; h.blow = null;
    const p = where(actor); const q = where(b.target); if (actor.down || actor.alive === false || Math.hypot(p.x - q.x, p.z - q.z) > b.reach) return;        // he has stepped back in time
    sound('punch', { x: q.x, y: q.y + 1.3, z: q.z }); hurtNow(b.target, b.amount, { source: actor, kind: 'blow', zone: 'torso', push: b.push, weapon: b.weapon });
  }

  // ---- things fall ---------------------------------------------------------------------------------------

  /** Let the weapon in the hand fall; it can be taken for a while. */
  function drop(actor) {
    const a = armOf(actor); if (!a) return null;
    const p = where(actor); const h = holders.get(actor); let from = null;
    if (h.mesh?.userData.id === a.id && h.who.object3D.parent) { h.group.updateWorldMatrix(true, false); h.group.matrixWorld.decompose(v0, q0, v1); if (Math.hypot(v0.x - p.x, v0.z - p.z) < 1.5) from = { x: v0.x, y: v0.y, z: v0.z, q: q0.toArray() }; }
    h.arms.delete(a.id); choose(actor, null);
    if (a.def.kind !== 'gun' || !pickups) return null;
    const x = from?.x ?? p.x + 0.3; const z = from?.z ?? p.z + 0.3;                  // out of his hand to the ground
    return pickups.add({ item: a.id, rounds: Math.max(a.def.clip, Math.round(a.def.give * PICKUP.ammo)), x, z, y: physics.groundAt(x, z, p.y + 1), heading: random() * 6, seconds: PICKUP.dropped, dropped: true, from });
  }

  function take(item, rounds) {
    const p = player(); const { t } = ctx; const name = t('combat.name.' + item); const at2 = p.position;
    if (item === 'armour') { if (p.armour >= 100) { note('combat.full', {}, 'info'); return false; } p.addArmour(100); note('combat.took', { name }); sound('cloth', at2); return true; }
    const had = holders.get(p)?.arms.has(item); const def = WEAPONS[item]; const n = rounds ?? def.give ?? 0;
    if (had && def.kind === 'gun') { const got = holder(p).arms.get(item).add(n); if (!got) { if (clock - noneAt > 4) { noneAt = clock; note('combat.full', {}, 'info'); } return false; } note('combat.rounds', { name, n: got }); } else if (had) return false; else { combat.give(p, item, n); if (!p.vehicle) choose(p, item); note('combat.took', { name }); }
    sound('reload', at2, { gain: 0.5 }); tell(); return true;
  }
  const note = (text, vars, kind = 'info') => events.emit('ui:notify', { text, vars, kind });

  // ---- knocked out -----------------------------------------------------------------------------------------

  async function knockedOut() {
    const p = player(); const level = was; was = 0; hero?.rest();
    if (systems.police?.arresting || !p.autoRespawn || busy || !world.anchor('respawn.hospital')) return;
    busy = true; const { heat } = systems;
    try {
      if (heat?.paper) {
        if (level) heat.charge(HEAT.fines[1], 'fine');
        heat.charge(HEAT.hospital, 'hospital');
        await heat.paper({ kind: 'hospital', zone: world.zoneAt(p.position.x, p.position.z), amount: HEAT.hospital }, () => p.respawn('respawn.hospital'));
      } else { waking = 4.5; }
    } catch (error) { ctx.debug.error('combat', error, 'hospital'); } finally { busy = false; }
  }
  let waking = 0;

  // ---- enemies and gunmen ------------------------------------------------------------------------------------

  const quarry = { x: 0, y: 0, z: 0, vehicle: null, entity: null, gone: false };
  function target() { const p = player(); const q = p.position; quarry.x = q.x; quarry.y = q.y; quarry.z = q.z; quarry.vehicle = p.vehicle; quarry.entity = p.vehicle ?? p; quarry.gone = p.health <= 0 || Boolean(systems.police?.arresting) || p.state === 'swim'; return quarry; }
  const allies = (f) => { let now = 0; let were = 1; for (const o of fighters) if (o !== f && Math.hypot(o.x - f.x, o.z - f.z) < 45) { were++; if (o.alive && !o.down && o.state !== 'yield' && o.state !== 'leave') now++; } return { now, were }; };
  function speak(f, what) { if (clock - said < 3.5) return; said = clock; const text = ctx.t('combat.say.' + what); if (systems.ui?.subtitle) systems.ui.subtitle(f.name ?? 'combat.guard', text, 2.6); else systems.heat?.say?.(null, 'combat.say.' + what, 2.6); ctx.events.emit('speech', { kind: 'street', speaker: f.name ?? 'combat.guard', key: 'combat.say.' + what, seconds: 2.6, body: f }); sound('shout', f.position); }

  function gunmen(h) {
    for (let i = gunners.length - 1; i >= 0; i--) {
      const g = gunners[i]; const v = g.vehicle; const arm = armOf(v);
      if (!v.alive || v.state.wrecked || g.left <= 0 || !arm || arm.empty) { g.stop(); continue; }
      g.left -= h; g.rest -= h; if (g.rest > 0) continue;
      const him = target(); const p = where(v); const d = Math.hypot(him.x - p.x, him.z - p.z); if (him.gone || d > AIM.driveRange || d < 1) { g.rest = 0.3; continue; }
      const h0 = Math.atan2(v.forward?.x ?? 0, -(v.forward?.z ?? -1)); if (!inArc(h0, bearing(him.x - p.x, him.z - p.z))) { g.rest = 0.2; continue; }
      const o = eyes(v, bearing(him.x - p.x, him.z - p.z)); const dy = him.y + 1 - o.y; const l = Math.hypot(him.x - o.x, dy, him.z - o.z); const { STATIC, TERRAIN } = physics.GROUPS;
      if (physics.raycast(o, { x: him.x - o.x, y: dy, z: him.z - o.z }, Math.max(l - 1, 0.1), STATIC | TERRAIN)) { g.rest = 0.25; continue; }
      if (g.burst <= 0) g.burst = arm.def.auto ? 5 : 2;
      if (combat.fire(v, him.entity, { skill: g.skill })) { if (--g.burst <= 0) g.rest = 1.2 + random(); }
    }
  }

  /** Aiming at somebody who has done nothing: his hands go up, and it is a crime. */
  let menace = 0;
  function threaten(dt, p, m) {
    menace -= dt; if (!m || m.threat || menace > 0 || (m.kind !== 'ped' && m.kind !== 'person') || Math.hypot(m.x - p.position.x, m.z - p.position.z) > 11) return;
    menace = 0.5; const o = m.entity; systems.peds?.threaten && m.kind === 'ped' ? systems.peds.threaten(o, { x: p.position.x, z: p.position.z }) : m.kind === 'person' && !warned.has(o) && o.play?.('handsUp', { layer: 'upper', fade: 0.2 });
    if (!warned.has(o)) { warned.set(o, clock); crime('threat', m, 1, { victim: o }); }
  }

  const onView = { x: 0, y: 0, gap: 0, threat: false, held: false };
  function onScreen(x, y, z, lock, spread) {
    const c = ctx.camera; const { gfx } = ctx; const w = gfx?.width ?? 1280; const h = gfx?.height ?? 720; v0.set(x, y, z);
    if (lock) v0.set(lock.x, lock.y + lock.height * 0.6, lock.z);
    v0.project(c); if (v0.z > 1 || Math.abs(v0.x) > 1 || Math.abs(v0.y) > 1 || v0.z < -1) return null;
    onView.x = ((v0.x + 1) / 2) * w; onView.y = ((1 - v0.y) / 2) * h; onView.gap = clamp((Math.tan(spread * RAD) / Math.tan((c.fov * RAD) / 2)) * (h / 2), 5, 60); onView.threat = onView.held = Boolean(lock); return onView;
  }

  // ---- pictures ------------------------------------------------------------------------------------------------

  /** How far the weapon is up, where it points, how far loading has come: the person of `characters` holds it so (docs/systems/characters.md, `setHold`). */
  function point(actor, h, dt) {
    const mine = isPlayer(actor); const p = mine ? actor : null; const ride = p?.vehicle ?? null; const { who } = h; if (h.heat > 0) h.heat = Math.max(0, h.heat - dt * 0.22);
    if (h.group && !mine && who?.anim && handGone(who.anim.cuts, 1)) { drop(actor); return; }
    let arm = h.arms.get(h.now) ?? null;
    if (ride) { arm = hero.driveArm(); if (!arm || !(hero.keep > 0 || h.up > 0 || arm.loading > 0)) { if (h.mesh) { h.up = 0; strip(h); } if (h.out) p.leanOut?.(h.out = false); return; } if (!h.out) p.leanOut?.(h.out = true); }
    if (h.mesh ? h.mesh.userData.id !== arm?.id || h.wheel !== Boolean(ride) : arm) { h.up = 0; dress(actor, h, arm?.id ?? null, Boolean(ride)); }
    if (!h.group) return;
    h.group.visible = !(mine && !ride && (p.phase === 'swim' || p.state === 'busy' || p.state === 'down')) && !(p?.character && !p.character.object3D.visible);
    if (h.group.visible !== h.shown) { h.shown = h.group.visible; h.who.setHold?.(h.shown ? h.grip : null); }     // put away in a scene: the arms are his own
    const loads = arm.loading > 0; const gun = arm.def.kind === 'gun';
    const up = gun && !loads && (ride ? hero.keep > 0 : mine ? p.aiming || h.aimT > 0.95 : h.aimT > 0 || actor.aiming > 0.05);
    h.up = clamp((h.up ?? 0) + (up ? dt : -dt) * 6.5, 0, 1);
    if (!gun || !h.who.aimAt) return;
    const share = loads && (!ride || h.up < 0.1) ? clamp(1 - arm.loading / arm.def.reload, 0, 1) : -1; const out = loading(h, arm.id, share); const { act } = h; act.frame(dt, arm.clip, share); works(h, arm.id, out);
    if (act.told) { const q = where(actor, spot0); q.y += 1.2; report.hands(act.told, q, Boolean(h.grip?.long)); }
    let d = h.dir; let pane = 0; let opening = null; let side = 'R';
    if (ride) {
      d = hero.way; ride.body.rotation(rot); const x = d.x * (1 - 2 * (rot.y * rot.y + rot.z * rot.z)) + d.z * 2 * (rot.x * rot.z - rot.w * rot.y); const seat = ride.seats[0]; const left = sideOf(seat, x + (h.hand === 'handL' ? -0.1 : 0.1)) < 0; side = left && !loads ? 'L' : 'R';
      if (loads && h.up > 0) side = h.hand === 'handL' ? 'L' : 'R';                  // first back in, then it changes hands
      const hand = 'hand' + side; if (h.hand !== hand) { h.hand = hand; h.who.attach(h.group, hand); }
      if (ride.spec.wheels > 3) { pane = ride.spec.dims.width * 0.46 + (left ? seat.x : -seat.x); opening = windowOf(ride.type, ride.spec.dims, seat); }     // the far one is out of reach: he leans over to it
    } else if (mine && hero.point) { const o = eyes(p, 0, spot0); d = line; d.x = hero.point.x - o.x; d.y = hero.point.y - o.y; d.z = hero.point.z - o.z; if (Math.hypot(d.x, d.y, d.z) < 1) d = p.aim(sight).dir; } else if (!mine && actor.sees && actor.last) { const o = eyes(actor, 0, spot0); d = line; d.x = actor.last.x - o.x; d.y = target().y + 1.1 - o.y; d.z = actor.last.z - o.z; }
    if (!d) { d = line; d.x = Math.sin(actor.heading ?? 0); d.y = 0; d.z = -Math.cos(actor.heading ?? 0); }
    if (act.told & (TOLD.back | TOLD.empty)) { if (act.told & TOLD.empty) cases(h, arm.id, d, Math.min(6, arm.def.clip - arm.clip), true); else if (clock - (h.fired ?? -9) < 1) cases(h, arm.id, d); }
    if (h.heat > 0.4 && act.t > 0.12 && h.group.visible && fx && (h.breath -= dt) <= 0) { h.breath = 0.09; const m = anatomy(arm.id).muzzle; h.group.updateWorldMatrix(true, false); fx.wisp(port.set(m[0], m[1], m[2]).applyMatrix4(h.group.matrixWorld), Math.min(1, h.heat), mine); }
    if (act.x !== 0) { const rise = act.def.blow[1] * act.x; const climb = rise * Math.hypot(d.x, d.y, d.z); const sway = 0.3 * act.side * rise; blown.x = d.x - d.z * sway; blown.y = d.y + climb; blown.z = d.z + d.x * sway; d = blown; }        // the muzzle climbs, and comes back
    h.who.aimAt(h.up, d.x, d.y, d.z, clamp(act.x, -0.3, 1.2), side, pane, opening?.sill, opening?.front, opening?.rear);
  }
  const line = { x: 0, y: 0, z: 0 }; const blown = { x: 0, y: 0, z: 0 };

  /** Far from him, where nobody will miss it. */
  const away = (o) => { const p = player().position; return Math.hypot(o.x - p.x, o.z - p.z) > PEOPLE.far; };

  /** No more bodies than the tier bears: the oldest go. Once a second. */
  function tidy() {
    const most = (BLOOD_TIERS[ctx.config.quality] ?? BLOOD_TIERS.medium).bodies; let n = 0; let old = null; let since = -1;
    for (const f of fighters) if (f.alive && f.dead) { n++; if (f.t > since) { since = f.t; old = f; } }
    for (const f of fallen) if (f.stay && !f.fading) { n++; if (f.t > since) { since = f.t; old = f; } }
    if (n > most && old) { if (old instanceof Fighter) old.leave(1.6); else old.out = true; }
  }

  /** People of others who lie there: they stay where they fell, whatever their owner does with them. */
  function lying(dt) {
    for (let i = fallen.length - 1; i >= 0; i--) {
      const f = fallen[i]; const { who } = f; f.t += dt; if (!who.alive) { fallen.splice(i, 1); continue; }
      const k = Math.exp(-4 * dt); f.x += f.vx * dt; f.z += f.vz * dt; f.vx *= k; f.vz *= k;
      who.object3D.position.set(f.x, physics.groundAt(f.x, f.z, f.y + 1), f.z); who.object3D.rotation.y = f.h;
      if (f.stay) { if ((f.t > PEOPLE.gone || f.out || (f.t > 6 && away(f))) && !f.fading) { f.fading = true; who.fadeOut(1.6).then(() => { if (who.alive) who.dispose(); }); } } else if (f.rising > 0) { if ((f.rising -= dt) <= 0) { who.stop({ fade: 0.3 }); who.setLocomotion(0, 0); fallen.splice(i, 1); } } else if (f.t > PEOPLE.lie) { f.rising = 1.9; who.play('getUp', { fade: 0.1 }); }
    }
  }

  // ---- the system ------------------------------------------------------------------------------------------------

  const combat = {
    id: 'combat',
    /** What the numbers are: `WEAPONS`. */
    weapons: WEAPONS,

    /**
     * A weapon and rounds. Who has it already gets the rounds. For anybody but the player it goes into the hand.
     * @param {object} actor the player system, an officer, a fighter, a vehicle (its gunman), anybody with `position` or `x y z`
     * @param {string} id @param {number} [ammo] rounds, the first ones in the clip; default: what a found one holds
     * @returns {boolean} whether anything was new to him
     */
    give(actor, id, ammo) {
      const def = WEAPONS[id]; if (!def) throw new RangeError('no such weapon: ' + id);
      if (ammo !== undefined && !(ammo >= 0)) throw new TypeError('combat.give: ammo is ' + ammo);
      const h = holder(actor); if (id === 'fists' || (def.kind === 'gun' && crippled.get(actor)?.right)) return false;            // an officer whose right arm hangs holds none
      const n = ammo ?? def.give ?? 0; const has = h.arms.get(id); if (has) { const got = has.add(n); if (isPlayer(actor)) tell(); return got > 0; }
      const arm = new Arm(id); arm.add(n); h.arms.set(id, arm);
      if (!isPlayer(actor)) { choose(actor, id); arm.cool = 0; } else tell();
      return true;
    },
    /** Every firearm for the player, with all the rounds he can carry; his hands stay as they are. What free roam begins with. */
    arsenal() { const p = player(); for (const id of SLOTS) if (WEAPONS[id].kind === 'gun') combat.give(p, id, WEAPONS[id].clip + WEAPONS[id].reserve); tell(); },
    /** Take weapons away: `{ id }` one, `{ all: true }` all, else the one in the hand. @returns {boolean} whether there was any */
    disarm(actor, { id = null, all = false } = {}) {
      const h = holders.get(actor); const had = Boolean(h?.arms.size);
      if (isPlayer(actor)) hero?.rest();
      if (h && had) { if (all) h.arms.clear(); else { const what = id ?? h.now; if (!what || !h.arms.delete(what)) return false; } if (!h.arms.has(h.now)) choose(actor, null); }
      if (isPlayer(actor)) { if (all) actor.setArmed(null); tell(); } else if (h && all) { strip(h); holders.delete(actor); }
      return had;
    },
    /** Into the hand; `'fists'` or null puts it away. @returns {boolean} */
    select: (actor, id) => choose(actor, id === 'fists' ? null : id),
    /** @returns {{ id, clip?, reserve? } | null} the live weapon in the hand; null: fists */
    armed: (actor) => armOf(actor),
    /** Anything but his fists? */
    carries: (actor) => Boolean(holders.get(actor)?.arms.size),
    /** @returns {string[]} ids of what he carries, in the order of the row */
    owned: (actor) => sorted(actor).map((a) => a.id),
    reload,
    drop,

    /**
     * Somebody fires what he holds. @param {object} actor @param {object} goal a target (the player system, an officer, a person, a vehicle, anything with a place), or a
     * direction `{ x, y, z }` @param {{ skill?: number, spread?: number }} [o] `skill` 0…1; `spread` in degrees instead of what skill, distance and movement give
     * @returns {{ target, zone, distance, what, fell } | null} null: nothing went off (between two shots, empty, loading, outside the window of a vehicle)
     */
    fire(actor, goal, { skill = ENEMY.skill, spread } = {}) {
      const arm = isPlayer(actor) && actor.vehicle ? hero.driveArm() : armOf(actor); if (!arm || !goal) return null;
      const direct = !goal.position && !goal.body && !goal.spec && !goal.object3D && goal.health === undefined;
      if (arm.def.kind !== 'gun') return direct ? null : strike(actor, goal) ? { target: goal, zone: 'torso', distance: 0, what: 'person', fell: false } : null;
      if (!arm.ready) { if (arm.dry) reload(actor); return null; }
      let d; let fast = 0;
      if (direct) { const l = Math.hypot(goal.x, goal.y, goal.z); if (!(l > 0)) throw new TypeError('combat.fire: a target or a direction'); d = { x: goal.x / l, y: goal.y / l, z: goal.z / l }; } else {
        const p = where(goal); const vehicle = isVehicle(goal) ? goal : null; const yaw = bearing(p.x - where(actor).x, p.z - where(actor).z); const o = eyes(actor, yaw); let { x, y, z } = p;
        if (vehicle) { fast = Math.abs(vehicle.state.speed); y += random() < 0.25 ? vehicle.spec.dims.wheelRadius : vehicle.spec.dims.height * 0.68; vehicle.body.linvel(vel); x += vel.x * 0.02; z += vel.z * 0.02; } else { fast = Math.abs(goal.speed ?? 0); y += (goal.character?.height ?? goal.height ?? 1.75) * 0.66; }
        const dx = x - o.x; const dy = y - o.y; const dz = z - o.z; const l = Math.hypot(dx, dy, dz) || 1; d = { x: dx / l, y: dy / l, z: dz / l };
      }
      if (crippled.has(actor)) skill *= WOUND.arm.skill;
      const ride = rideOf(actor); if (ride) { const f = ride.forward; if (!inArc(Math.atan2(f.x, -f.z), bearing(d.x, d.z))) return null; }
      const h = holder(actor); if (!ride && !isPlayer(actor) && !(h.aimT > 0)) actor.character?.play('aim', { layer: 'upper', fade: 0.1 });
      return loose(actor, arm, d, spread ?? (isPlayer(actor) ? arm.def.spread : missOf(arm.def, { skill, targetSpeed: fast, speed: ride ? Math.abs(ride.state.speed) * 0.2 : actor.speed ?? 0 })), { only: isPlayer(actor) || direct ? null : goal });
    },
    strike,

    /**
     * Harm from anywhere. @param {object} target as for `fire`; a vehicle loses `amount` hundredths of its health
     * @param {number} amount health points before the factor of the zone @param {{ source?, kind?: string, zone?: 'head'|'torso'|'arm'|'leg', dir?: { x, z }, push?: number }} [o] `push` m/s; from 3.6 on he falls
     * @returns {boolean} whether he fell
     */
    damage(target, amount, o = {}) { if (!Number.isFinite(amount)) throw new TypeError('combat.damage: amount is ' + amount); if (o.zone && !(o.zone in ZONES)) throw new RangeError('combat.damage: zone ' + o.zone); return hurtNow(target, Math.max(0, amount) * (ZONES[o.zone] ?? 1), o); },
    /** The air out of tyre `i` (wheel order of the vehicle). @returns {boolean} */
    flatten: (vehicle, i) => cars.flatten(vehicle, i),
    ignite: (vehicle, by) => cars.ignite(vehicle, by),

    /** 'full' | 'reduced' | 'off' as it is drawn now. */
    get gore() { return blood?.level ?? ctx.config.get('combat.gore', 'full'); },
    /** The setting "Blood and gore". Stored. @param {'full'|'reduced'|'off'} level */
    setGore(level) { if (!['full', 'reduced', 'off'].includes(level)) throw new RangeError('combat.setGore: ' + level); ctx.config.set('combat.gore', level); if (level !== 'full') blood?.bare(); },

    enemies: {
      list: fighters,
      /** @param {object} o see `Fighter`: `{ x, z, y?, heading?, preset?, outfit?, seed?, weapon?, ammo?, health?, skill?, hostile?, post?, name? }` @returns {Fighter|null} null: there are eight already */
      spawn(o) {
        if (!Number.isFinite(o?.x + o?.z)) throw new TypeError('enemies.spawn: a place'); if (o.weapon && !WEAPONS[o.weapon]) throw new RangeError('no such weapon: ' + o.weapon);
        let n = 0; for (const f of fighters) if (f.alive && !f.dead) n++; if (n >= ENEMY.most) return null;
        const f = new Fighter({ ctx, physics, combat, random, target, allies, said: speak, away }, o); fighters.push(f); marksAt = -1; return f;
      },
      clear() { for (const f of fighters.splice(0)) f.leave(0); },
    },
    /** Somebody in a vehicle fires at the player out of its window. @returns {{ stop(): void, vehicle }} */
    gunner(vehicle, { weapon = 'smg', ammo = 120, seconds = 60, skill = ENEMY.skill } = {}) {
      if (!isVehicle(vehicle)) throw new TypeError('combat.gunner: a vehicle'); if (!WEAPONS[weapon]?.drive) throw new RangeError('not from a vehicle: ' + weapon);
      combat.give(vehicle, weapon, ammo); const g = { vehicle, left: seconds, rest: 0.6, burst: 0, skill, stop() { const i = gunners.indexOf(g); if (i >= 0) gunners.splice(i, 1); combat.disarm(vehicle, { all: true }); } }; gunners.push(g); return g;
    },
    /** Things of others that can be hit: `{ position, height?, threat?, enabled?, character?, down?, hurt(amount, dir, push, by) → fell }`. */
    targets: { list: custom, add(o) { if (!o?.position || typeof o.hurt !== 'function') throw new TypeError('targets.add: position and hurt()'); custom.push(o); marksAt = -1; return { remove() { const i = custom.indexOf(o); if (i >= 0) custom.splice(i, 1); marksAt = -1; } }; } },
    pickups: { get list() { return pickups?.list ?? []; }, add: (o) => pickups.add(o) },
    stats: () => ({ holders: holders.size, fighters: fighters.map((f) => ({ id: f.id, state: f.state, health: f.health, x: f.x, z: f.z, sees: f.sees, weapon: armOf(f)?.id ?? null })), gunners: gunners.length, pickups: pickups?.list.map((p) => ({ item: p.item, x: p.x, y: p.y, z: p.z })) ?? [], bits: fx?.count ?? 0, blood: blood ? { level: blood.level, marks: blood.marks.mesh.count, walls: blood.walls, pools: blood.pools.map((o) => ({ x: o.x, y: o.y, z: o.z, r: o.r })), limbs: blood.parts.length, stains: blood.stains.length } : null, flats: cars.flats.size, fires: cars.fires.size, lock: hero?.lock ? { kind: hero.lock.kind, x: hero.lock.x, z: hero.lock.z } : null, raise: hero?.raise ?? 0 }),

    init() {
      ({ physics } = systems); if (!physics || !systems.player) throw new Error('combat needs physics and player');
      ctx.i18n?.register('combat', STRINGS); lend();
      cars = new Cars({ physics, others: () => Boolean(systems.fx), mended: (v) => { fx?.mend(v); blood?.clean(v); }, burning(v, h, by) { const p = player(); if (p.vehicle === v && !v.state.wrecked) p.hurt(CAR.heat * h, { cause: 'fire', by }); } });
      if (ctx.gfx) { root = new Group(); root.name = 'combat'; ctx.scene.add(root); material = gunMaterial(ctx.gfx); fx = new Effects(ctx, root); fx.ground = groundAt; fx.rings = (c, hard, fast) => report.ring(c, hard, fast); warm(); blood = new Blood({ ctx, physics, root, fx, random, fighters }); knob(); }
      report = new Report({ ctx, physics, sound, has: (name) => name in SOUNDS, here: () => player().position });
      pickups = new Pickups({ ctx, physics, geometry, material, root, take, landed: (o) => sound('impact.light', o, { gain: 0.25, pitch: 1.4 }), owns: (id) => WEAPONS[id]?.kind === 'gun' && Boolean(holders.get(player())?.arms.has(id)), gun: () => sorted(player()).some((a) => a.def.kind === 'gun'), note });
      const shared = { ctx, combat, player, arms: sorted, threats, fresh, clear, aimPoint, eyes, random, reload, sound, dry: (p) => report.dry(p), blow, tell, threaten, onScreen, hud: null, loose, last: (p) => { const h = holders.get(p); const id = h?.arms.has(h.last) ? h.last : sorted(p).find((a) => a.def.kind === 'gun')?.id; if (id) choose(p, id); }, none() { if (clock - noneAt > 3) { noneAt = clock; note('combat.dry', {}, 'warning'); } } };
      hero = new Hero(shared);
      if (ctx.uiRoot && typeof document !== 'undefined') hud = shared.hud = new CombatHud(ctx, {
        aim: () => { hero.aimOn = !hero.aimOn; if (!hero.aimOn) hero.keep = 0; }, row: rowOf, pick: (id) => combat.select(player(), id), reload: () => reload(player()),
        fire: (on) => { if (on) ctx.input.press('Touch:attack'); else ctx.input.release('Touch:attack'); }, drag: (dx, dy, t) => hero.drag(dx, dy, t), lift: () => hero.lift(),
      });
      const on = (type, fn) => offs.push(events.on(type, fn));
      on('game:ready', () => { started = true; if (saved) apply(); marksAt = -1; });
      on('game:teleport', ({ x, z }) => { fx?.clear(); blood?.clear(); pickups.clear(); for (const f of [...fighters]) if (Math.hypot(f.x - x, f.z - z) > 160) { f.leave(0); fighters.splice(fighters.indexOf(f), 1); } });
      on('player:attack', () => hero.strike());
      const whole = () => { if (blood) player().character?.heal?.(); };
      on('player:respawn', whole); on('player:heal', ({ health }) => { if (health >= 95) whole(); });
      on('player:down', () => { if (started) void knockedOut(); });
      on('player:hurt', ({ amount, by }) => { let angle = null; const p = player(); if (by && by !== p) { const s = where(by); if (Number.isFinite(s.x)) angle = wrap(bearing(s.x - p.position.x, s.z - p.position.z) - p.aim().yaw); } hud?.wound(amount, angle); });
      on('heat:change', ({ level, prev, reason }) => { was = reason === 'down' ? prev : level; });
      on('vehicle:despawn', ({ vehicle }) => { if (holders.has(vehicle)) combat.disarm(vehicle, { all: true }); fx?.mend(vehicle); blood?.clean(vehicle); });
      const { shell } = ctx.game ?? {}; if (shell?.page) page = shell.page('combat', { title: 'combat.title', rows });
      commands();
    },

    fixedUpdate(h) {
      if (!started) return;
      ticks++; clock += h;
      for (const [actor, o] of holders) {
        if (actor.alive === false) { strip(o); holders.delete(actor); continue; }
        for (const a of o.arms.values()) if (a === o.arms.get(o.now) || isPlayer(actor)) { const done = a.tick(h); if (done === 'round' && !o.act) sound('empty', where(actor), { gain: 0.7, pitch: 0.8 }); if (done === 'done' && o.wasDry && a.def.single) o.act?.work(); if (done === 'done') o.wasDry = false; }
        if (o.blow) land(actor, o, h);
        if (o.again > 0 && (o.again -= h) <= 0 && (isPlayer(actor) ? actor.aiming : o.aimT > 0) && !actor.down) actor.character?.play('aim', { layer: 'upper', fade: 0.06 });
        if (o.aimT > 0 && (o.aimT -= h) <= 0 && !isPlayer(actor) && actor.character?.alive && !actor.down && actor.state !== 'yield') actor.character.stop({ layer: 'upper', fade: 0.25 });
      }
      for (let i = fighters.length - 1; i >= 0; i--) { const f = fighters[i]; if (f.alive) f.tick(h); else if (f.t !== Infinity) { f.t = Infinity; f.goneAt = clock; } else if (clock - f.goneAt > 20) fighters.splice(i, 1); }
      gunmen(h); cars.tick(h); if (ticks % 60 === 0) tidy();
      if (waking > 0 && (waking -= h) <= 0 && player().health <= 0 && player().autoRespawn) player().respawn('respawn.hospital').catch((error) => ctx.debug.error('combat', error, 'respawn'));
    },

    update(dt) {
      if (!started) return;
      report.tick(dt); hero.update(dt); teach(dt); lying(dt);
      pickups.update(dt, player().position); hud?.frame(dt, player().health);
      if (fx) { cars.update(dt, systems.vehicles?.list ?? [], ctx.camera.position, fx); blood.update(dt); fx.update(dt); }
    },

    lateUpdate(dt) { if (started) for (const [actor, h] of holders) if (h.group || (isPlayer(actor) && actor.vehicle)) point(actor, h, dt); },

    serialize() {
      if (!started) return saved ?? undefined;
      const p = player(); return { v: 1, weapons: Object.fromEntries(sorted(p).map((a) => [a.id, a.def.kind === 'gun' ? [a.clip, a.reserve] : [0, 0]])), now: armOf(p)?.id ?? null, taken: { ...pickups.taken } };
    },
    deserialize(data) { if (data.v !== 1) throw new Error('combat: unknown save version ' + data.v); saved = data; if (started) apply(); },

    dispose() {
      started = false; for (const off of offs.splice(0)) off();
      hero?.rest(); combat.enemies.clear(); for (const g of [...gunners]) g.stop(); cars?.clear();
      for (const h of holders.values()) strip(h); holders.clear();
      pickups?.dispose(); blood?.dispose(); unknob?.(); fx?.dispose(); hud?.dispose(); page?.remove(); root?.removeFromParent(); material?.dispose(); material = null; for (const g of geometries.values()) g?.dispose(); geometries.clear();
      systems.ui?.setWeapon?.(undefined);
    },
  };

  /** What was saved, as far as it still makes sense. */
  function apply() {
    const data = saved; saved = null; const p = player(); const h = holder(p); h.arms.clear();
    const whole = (n, most) => (Number.isFinite(n) ? clamp(Math.floor(n), 0, most) : 0);
    for (const [id, n] of Object.entries(data.weapons ?? {})) { if (!Object.hasOwn(WEAPONS, id) || id === 'fists' || !Array.isArray(n)) continue; const { def } = new Arm(id); h.arms.set(id, new Arm(id, whole(n[0], def.clip ?? 0), whole(n[1], def.reserve ?? 0))); }
    pickups.taken = {}; for (const [id, day] of Object.entries(data.taken ?? {})) if (Number.isFinite(day)) pickups.taken[id] = day;
    choose(p, h.arms.has(data.now) ? data.now : null); tell();
  }

  /** The player's weapons are made and their program compiled before he draws one: a background job, a part at a time. */
  function warm() {
    const m = new Mesh(geometry('pistol'), material); m.visible = false; m.name = 'combat.warm'; root.add(m);
    ctx.scheduler?.add?.(function* () { for (const id of SLOTS) if (WEAPONS[id].kind === 'gun') for (const how of ['', 'round', ...partsOf(id), ...(id === 'revolver' ? ['spent'] : [])]) { yield; if (material) geometry(id, how, true); } }, { priority: 3, label: 'combat.models' })?.catch?.(() => {});
  }

  /** What the pace keeper may thin, never take away (`BLOOD.thin`): drops, marks, pools at once, and how long they stay wet. */
  let unknob = null;
  function knob() {
    unknob = ctx.gfx.knobs?.register?.({
      id: 'combat.blood', system: 'combat', label: 'combat.gore', levels: ['knobs.level.full', 'knobs.level.less'], start: { low: 0, medium: 0, high: 0, ultra: 0 },
      saves: [null, { reads: 0, triangles: 2000, calls: 3, share: 0.005 }], apply: (level) => { blood?.thin(level > 0); fx?.thin(level > 0); },
    }) ?? null;
  }

  // ---- pause menu and commands -----------------------------------------------------------------------------------------

  /** What the row on a touch screen offers: his fists, too, on foot; at the wheel what can be fired from there. */
  function rowOf() {
    const p = player(); const list = sorted(p).filter((a) => !p.vehicle || a.def.drive).map((a) => (a.def.kind === 'gun' ? { id: a.id, clip: a.clip, reserve: a.reserve } : { id: a.id }));
    return p.vehicle ? { list, now: hero.driveArm()?.id } : { list: [{ id: 'fists' }, ...list], now: armOf(p)?.id ?? 'fists' };
  }

  /** The card that says how, the first time he has a firearm, by mode and place; and what of it he has done. */
  let taughtAt = 0; let first = null;
  function teach(dt) {
    if (!hud) return; const p = player(); const { lesson } = hud; const { context } = ctx.input; const ride = Boolean(p.vehicle);
    const where = p.locked || p.health <= 0 || (context !== 'foot' && context !== 'vehicle') ? null : ride ? 'ride' : 'foot';
    if (where && !lesson.open && (taughtAt -= dt) <= 0) {                        // twice a second
      taughtAt = 0.5; const old = ctx.config.get('combat.taught', []); const taught = Array.isArray(old) ? old : []; const id = due(taught, Boolean(ctx.game?.roaming), ride);
      if (id && sorted(p).some((a) => a.def.kind === 'gun' && (!ride || a.def.drive))) { ctx.config.set('combat.taught', [...taught, id]); lesson.show(where); first = ride ? hero.driveArm()?.id : null; }
    }
    if (!lesson.open) return;
    const a = ride ? hero.driveArm() : armOf(p); if (a?.def.kind === 'gun' && a.id !== first) lesson.tick('draw');
    if (p.aiming) lesson.tick('aim'); if (clock - (holders.get(p)?.fired ?? -9) < 0.5) lesson.tick('fire'); if (a?.loading > 0) lesson.tick('reload');
    lesson.frame(dt, where);
  }

  const kit = () => { for (const id of SLOTS) if (id !== 'fists') combat.give(player(), id, WEAPONS[id].give ? WEAPONS[id].give * 2 : 0); if (!player().vehicle) choose(player(), 'pistol'); tell(true); };
  function spar(n = 2, o = {}) {
    const p = player(); const list = [];
    for (let i = 0; i < n; i++) { const spot = pickups.spot({ x: p.position.x, y: p.position.y, z: p.position.z, heading: p.aim().yaw }, { side: (i - (n - 1) / 2) * 5, ahead: 17 }); if (spot) list.push(combat.enemies.spawn({ ...spot, heading: spot.heading + Math.PI, weapon: i % 2 ? 'smg' : 'pistol', ...o })); }
    return list.filter(Boolean);
  }
  function rows() {
    const free = Boolean(ctx.game?.roaming) || (systems.freedrive && !systems.missions);
    return [
      { type: 'toggle', key: 'combat.assist', note: 'combat.assistNote', get: () => ctx.config.get('combat.assist', true) !== false, set: (v) => ctx.config.set('combat.assist', v) },
      { type: 'choice', id: 'gore', key: 'combat.gore', note: 'combat.goreNote', options: () => ['full', 'reduced', 'off'].map((value) => ({ value, key: 'combat.goreLevel.' + value })), get: () => ctx.config.get('combat.gore', 'full'), set: (v) => combat.setGore(v) },
      ...(player() && sorted(player()).some((a) => a.def.kind === 'gun') ? [{ type: 'action', key: 'combat.how', note: 'combat.howNote', close: true, run() { const ride = Boolean(player().vehicle); first = ride ? hero.driveArm()?.id : null; hud?.lesson.show(ride ? 'ride' : 'foot'); } }] : []),
      ...(free ? [{ type: 'action', key: 'combat.kit', note: 'combat.kitNote', close: true, run: () => combat.arsenal() }, { type: 'action', key: 'combat.spar', note: 'combat.kitNote', close: true, run: () => { spar(); } }] : []),
    ];
  }
  function commands() {
    const { debug } = ctx; if (!debug?.register) return;
    debug.register('combat.give', (id, ammo) => combat.give(player(), id, ammo)); debug.register('combat.kit', () => { kit(); return combat.owned(player()); }); debug.register('combat.select', (id) => combat.select(player(), id));
    debug.register('combat.seed', (n = 0) => { draw = ctx.rng?.stream?.('combat', n) ?? draw; hero.rest(); hero.t = 0; }); debug.register('combat.disarm', () => combat.disarm(player(), { all: true })); debug.register('combat.spar', (n, o) => spar(n, o).map((f) => f.id)); debug.register('combat.clear', () => { combat.enemies.clear(); for (const g of [...gunners]) g.stop(); custom.length = 0; });
    debug.register('combat.state', () => { const a = armOf(player()); return { ...combat.stats(), owned: combat.owned(player()), arm: a ? { id: a.id, clip: a.clip, reserve: a.reserve, loading: a.loading, bloom: a.bloom } : null }; });
    debug.register('combat.enemy', (o) => combat.enemies.spawn(o)?.id ?? null); debug.register('combat.gunner', (id, o) => { combat.gunner(systems.vehicles.list.find((v) => v.id === id), o); return true; });
    debug.register('combat.flatten', (id, i) => cars.flatten(systems.vehicles.list.find((v) => v.id === id), i)); debug.register('combat.ignite', (id) => cars.ignite(systems.vehicles.list.find((v) => v.id === id)));
  }

  return combat;
}
