/** Weapons, rounds and vests that lie about: those of the list at public places, and what people let fall. */
import { Group, Mesh, Quaternion } from 'three';
import { PICKUP, PICKUPS, WEAPONS } from '../../content/weapons.js';
import { caseGeometry } from './models.js';

const NEAR = 95;

export class Pickups {
  /** @param {object} sys `{ ctx, physics, geometry(id), material, root, take(item, rounds) → boolean, owns(id), gun() → has he any firearm, note(text) }` */
  constructor(sys) { this.sys = sys; this.list = []; this.taken = {}; this.wait = 0; this.cases = new Map(); this.told = false; this.marked = null; }

  /**
   * @param {{ item: string, rounds?: number, x: number, y?: number, z: number, heading?: number, id?: string|null, seconds?: number, dropped?: boolean, from?: object }} o `item`: a weapon, or 'armour'; `seconds`: how long it lies; `dropped`: by the fallen, only so many at once; `from`: out of a hand, `{ x, y, z, q }`, from which it falls
   * @returns {{ item: string, x: number, y: number, z: number, remove(): void }}
   */
  add({ item, rounds, x, y, z, heading = 0, id = null, seconds = Infinity, dropped = false, from = null }) {
    if (item !== 'armour' && !WEAPONS[item]) throw new RangeError('no such thing to pick up: ' + item);
    if (!Number.isFinite(x + z)) throw new TypeError('pickups.add: a place');
    const { ctx, physics } = this.sys; const { t } = ctx; const floor = Number.isFinite(y) ? y : physics.groundAt(x, z);
    if (dropped) this._room(); const p = { item, rounds, id, dropped, x, y: floor, z, left: seconds, t: 0, object: null, use: null };
    if (this.sys.root) {
      p.object = new Group(); p.object.position.set(x, floor, z); p.object.rotation.y = -heading;
      if (seconds === Infinity || item === 'armour') {
        const kind = item === 'armour' ? 'armour' : 'case'; if (!this.cases.has(kind)) this.cases.set(kind, caseGeometry(kind));
        p.object.add(new Mesh(this.cases.get(kind), this.sys.material));
      }
      if (item !== 'armour') { const g = new Mesh(this.sys.geometry(item), this.sys.material); g.rotation.set(0, 0.5 * Math.PI, Math.PI / 2, 'YXZ'); g.position.y = seconds === Infinity ? 0.135 : 0.03; p.object.add(g); if (from && from.y > floor) this._let(p, g, from); }
      this.sys.root.add(p.object);
    }
    const vars = { get name() { return t('combat.name.' + item); } };
    p.use = ctx.systems.player?.interactables?.add({ position: { x, y: floor, z }, radius: PICKUP.radius, prompt: { key: 'combat.take', vars }, onUse: () => this._take(p) });
    p.remove = () => this._remove(p); this.list.push(p);
    return p;
  }

  /** It falls from where the hand let go of it, and turns onto its side. */
  _let(p, g, from) {
    p.fall = { g, t: 0, h: from.y - p.y - g.position.y, y: g.position.y, to: g.quaternion.clone(), q: p.object.quaternion.clone().invert().multiply(new Quaternion().fromArray(from.q)) };
    this._sink(p, 0);
  }

  _sink(p, dt) {
    const f = p.fall; f.t += dt; const down = Math.min(1, (4.9 * f.t * f.t) / Math.max(f.h, 0.01)); f.g.position.y = f.y + f.h * (1 - down); f.g.quaternion.slerpQuaternions(f.q, f.to, down);
    if (down === 1) { p.fall = null; this.sys.landed?.(p); }
  }

  /** Room for one more dropped one: the list is in the order in which they came. */
  _room() {
    const most = PICKUP.most[this.sys.ctx.config.quality] ?? PICKUP.most.medium; let n = 0; for (const p of this.list) if (p.dropped) n++;
    for (let i = 0; i < this.list.length && n >= most;) if (this.list[i].dropped) { this._remove(this.list[i]); n--; } else i++;
  }

  _take(p) { if (!this.list.includes(p) || !this.sys.take(p.item, p.rounds)) return false; if (p.id) this.taken[p.id] = this.sys.ctx.time.day ?? 0; this._remove(p); return true; }

  _remove(p) { const i = this.list.indexOf(p); if (i < 0) return; this.list.splice(i, 1); p.use?.remove(); p.object?.removeFromParent(); }

  update(dt, him) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]; if (!p) continue;
      if (p.fall) this._sink(p, dt); p.left -= dt; p.t += dt; if (p.left <= 0) { this._remove(p); continue; }
      if (p.t > 0.6 && Math.hypot(p.x - him.x, p.z - him.z) < PICKUP.auto && Math.abs(p.y - him.y) < 1.4 && this.sys.owns(p.item)) this._take(p);
    }
    if ((this.wait -= dt) > 0) return;
    this.wait = 1; const { ctx } = this.sys; const { vehicles } = ctx.systems;
    const done = ctx.systems.missions && !ctx.game?.roaming ? ctx.systems.missions.done ?? [] : null;          // null: no story here
    for (const def of PICKUPS) {
      const here = this.list.find((p) => p.id === def.id); const a = this._anchor(def.anchor); if (!a) continue;
      const early = Boolean(done && def.after && !done.includes(def.after)); const back = (ctx.time.day ?? 0) - (this.taken[def.id] ?? -99) >= def.days;
      if (def.first) this._first(done && !early && back && !this.sys.gun() ? here ?? a : null, Boolean(here));
      if (early) { if (here) this._remove(here); continue; }
      const near = Math.hypot(a.x - him.x, a.z - him.z) < NEAR;
      if (here) { if (!near) this._remove(here); continue; }
      if (!near || (vehicles && !vehicles.solidAt(a.x, a.z)) || !back) continue;
      const spot = this.spot(a, def); if (spot) this.add({ item: def.item, id: def.id, ...spot });
    }
  }

  /** His first firearm in the story: a mark on the map, and one line when he comes by. @param {{ x: number, z: number }|null} at */
  _first(at, lies) {
    const { ui } = this.sys.ctx.systems; const key = at ? `${at.x.toFixed(1)},${at.z.toFixed(1)}` : null;
    if (key !== this.marked) { this.marked = key; ui?.setMarker?.('combat.first', at ? { kind: 'activity', x: at.x, z: at.z } : null); }
    if (at && lies && !this.told) { this.told = true; this.sys.note('combat.lies'); }
  }

  _anchor(id) { try { return this.sys.ctx.world.anchor(id); } catch { return null; } }

  /** Free, level ground near the wanted place: nothing solid within half a metre, no roof over it, no lane under it. */
  spot(a, { side, ahead }) {
    const { ctx, physics } = this.sys; const { world } = ctx; const h = a.heading ?? 0; const { STATIC, VEHICLE } = physics.GROUPS;
    const x0 = a.x + Math.cos(h) * side + Math.sin(h) * ahead; const z0 = a.z + Math.sin(h) * side - Math.cos(h) * ahead;
    for (let i = 0; i < 40; i++) {
      const r = 0.7 * Math.sqrt(i); const x = x0 + Math.sin(i * 2.4) * r; const z = z0 - Math.cos(i * 2.4) * r; const y = physics.groundAt(x, z, (a.y ?? world.heightAt(x, z)) + 1.6);
      if (y < 0.3 || Math.abs(y - (a.y ?? y)) > 1.6) continue;
      const lane = world.roads?.nearestEdge?.(x, z, { connected: true, maxDist: 4 }); if (lane && Math.hypot(lane.x - x, lane.z - z) < 4) continue;
      let free = true;
      for (let k = 0; k < 8 && free; k++) { const s = Math.sin(k * 0.785); const c = -Math.cos(k * 0.785); if (physics.raycast({ x, y: y + 0.35, z }, { x: s, y: 0, z: c }, 0.7, STATIC | VEHICLE) || Math.abs(physics.groundAt(x + s * 0.5, z + c * 0.5, y + 1) - y) > 0.12) free = false; }
      if (free && !physics.raycast({ x, y: y + 0.3, z }, { x: 0, y: 1, z: 0 }, 8, STATIC)) return { x, y, z, heading: h };
    }
    return null;
  }

  clear() { for (const p of [...this.list]) this._remove(p); this.wait = 0; }

  dispose() { this.clear(); for (const g of this.cases.values()) g.dispose(); this.cases.clear(); }
}
