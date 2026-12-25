/** What knowing somebody gives (GAME_DESIGN C9). `PERKS[id](o)` → `[key of what is said, ok, vars?]`; once a game day where `daily`. `o`: `{ town, actor, id, garage: Map, news(), race() }`. */
import { VEHICLES } from '../../content/vehicles.js';
import { standings } from '../missions/spots.js';
import { hyp } from './places.js';

const REACH = 18;                        // m from him to the vehicle one talks about
const HIDDEN = 45;                       // s for which one is hidden
const SHOWN = 180;                       // s for which patrols stay on the map
export const DAILY = new Set(['patch', 'vest', 'hide']);

const near = ({ town, actor }) => { const { player } = town.s; const p = actor.position; const v = player.lastVehicle?.alive ? player.lastVehicle : null; const at = v && town.pose(v); if (at && hyp(at.x - p.x, at.z - p.z) < REACH) return v; return null; };
const what = (v) => ({ type: v.type, color: v.color, plate: v.plate, health: Math.round(v.state.health * 100) / 100 });
/** A free place at the street near him, best one that the player does not see. */
function kerb(town, p, type) { const { world } = town.ctx; const list = standings(world, p.x, p.z, VEHICLES[type]?.dims ?? VEHICLES.hatch_a.dims, 60); let first = null; for (const q of list.slice(0, 40)) { if (hyp(q.x - town.me().x, q.z - town.me().z) < 5 || town.taken(q.x, q.z, 4) || !town.s.vehicles.solidAt(q.x, q.z) || !q.fits()) continue; if (!town.eye.sees(q.x, q.y, q.z, 2.4)) return q; first ??= q; } return first; }
function bringOut(town, p, o) { const at = kerb(town, p, o.type); if (!at) return null; const v = town.s.vehicles.spawn(o.type, { x: at.x, y: town.ground(at.x, at.z, at.y) + 0.02, z: at.z, heading: at.heading, color: o.color, plate: o.plate, parked: true }); if (o.health < 1) v.damage(1 - o.health); v.owner = 'player'; v.free = true; v.locked = false; town.s.physics.sync?.(); mark(town, v); return v; }
/** On the map until he is there. */
function mark(town, v) { let left = 90; town.s.ui?.setMarker('activity.car', { kind: 'activity', x: town.pose(v).x, z: town.pose(v).z }); town.leaving.push({ tick: (h) => { left -= h; if (left > 0 && v.alive && town.me().vehicle !== v) return false; town.s.ui?.setMarker('activity.car', null); return true; } }); }

export const PERKS = {
  news: (o) => { o.news(); return ['news', true]; },
  race: (o) => { o.race(); return ['race', true]; },
  meal: ({ town }) => { town.s.player.heal(60); return ['meal', true]; },
  patch: ({ town }) => { town.s.player.heal(100); return ['patch', true]; },
  vest: ({ town }) => { town.s.player.addArmour(60); return ['vest', true]; },
  /** `activities.perk('casino')` is what the Casino asks. */
  casino: () => ['casino', true],
  boat({ town }) { const a = town.ctx.world.anchor('meet.beach_tamariz'); if (!a) return ['newsNone', false]; void town.ctx.game.teleport(a.x, a.z, a.heading, a.y); return ['boat', true]; },
  patrols({ town }) {
    const units = (town.s.police?.units ?? []).filter((u) => u.vehicle?.alive !== false && Number.isFinite(u.x)).slice(0, 6); const n = units.length; if (!n) return ['patrolsNone', true]; let left = SHOWN; const { ui } = town.s;
    town.leaving.push({ tick: (h) => { left -= h; units.forEach((u, i) => ui?.setMarker(`activity.patrol.${i}`, left > 0 && u.vehicle?.alive !== false ? { kind: 'activity', x: u.x, z: u.z } : null)); return left <= 0; } }); return ['patrols', true, { n }];
  },
  spray(o) {
    const { town } = o; const v = near(o); if (!v) return ['sprayNone', false]; if (!town.spend(40, 'respray')) return ['money', false]; const p = town.pose(v); const now = what(v); const colours = VEHICLES[now.type].colors.filter((c) => c !== now.color); const { vehicles, heat, police, physics } = town.s;
    v.despawn(); const w = vehicles.spawn(now.type, { ...p, color: colours[Math.floor(town.ctx.rng.value('activities', 'spray', Math.round(town.ctx.time.now)) * colours.length)] ?? now.color, plate: undefined, parked: true }); if (now.health < 1) w.damage(1 - now.health); w.owner = 'player'; w.free = true; physics.sync?.(); heat?.respray?.(); police?.forget?.(); town.sound('puff', p); return ['spray', true];
  },
  garage(o) {
    const { town, garage, id, actor } = o; const kept = garage.get(id); if (kept) { const v = bringOut(town, actor.position, kept); if (!v) return ['wait', false]; garage.delete(id); return ['back', true]; }
    const v = near(o); if (!v || v.state.wrecked) return ['garageNone', false]; garage.set(id, what(v)); v.owner = 'activities'; v.locked = true; town.off(v); return ['garage', true];
  },
  tow({ town, actor }) { const { player } = town.s; const v = player.lastVehicle; if (!v?.alive || v === player.vehicle) return ['towNone', false]; const o = what(v); const fresh = bringOut(town, actor.position, o); if (!fresh) return ['wait', false]; v.owner = 'activities'; town.off(v); return ['tow', true]; },
  hide({ town }) { const { heat } = town.s; if (!heat || !(heat.level > 0)) return ['hideNone', false]; heat.hide(true); let left = HIDDEN; town.leaving.push({ tick: (h) => { left -= h; if (left > 0 && heat.level > 0) return false; heat.hide(false); return true; } }); return ['hide', true]; },
};
