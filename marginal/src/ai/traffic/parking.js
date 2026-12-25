/**
 * Parked vehicles from the `parking` slots of the tiles: which slot is taken follows from the slot, the day and the hour.
 * All are drawn by the shared batch; the nearest have a sleeping body; one that is about to be hit, or that somebody on
 * foot stands beside, becomes a real vehicle of the same type, paint and plate before anything touches it.
 */
import { Quaternion, Vector3 } from 'three';
import { hash32 } from '../../core/hash.js';
import { look, pickParked, specOf, taken } from './fleet.js';
import { hyp } from './track.js';

const EVERY = 0.35;                    // s between two looks round
const BODY_REACH = 75;                 // m
const HAND = 5;                        // m: somebody on foot can get in, or climb on; a second before he is there. To make one costs a phone several ms
const CALM = 26;                       // m from everybody, after which an untouched one goes back to the batch
const LAG = 10;                        // more than the tier draws may stay for a while, until nobody looks
const up = new Vector3();
const ahead = new Vector3();
const side = new Vector3();
const q = new Quaternion();
const P = { x: 0, y: 0, z: 0 };

export class Parking {
  /**
   * @param {object} o `{ ctx, batch, physics, vehicles, knobs(), hidden(x, y, z, far?), closed(x, z) }`
   */
  constructor(o) {
    Object.assign(this, o);
    this.tiles = new Map();                             // tile key → slots
    this.records = new Map();                           // slot key → record
    this.gone = new Set();                              // slots whose vehicle was driven away or cleared
    this.order = [];
    this.since = 0;
    this.moved = { x: Infinity, z: Infinity };
    this.count = 0;
    this.bodies = 0;
    /** m within which parked vehicles are solid; a benchmark may raise it. */
    this.bodyReach = BODY_REACH;
    /** Vehicles that were ours once: removed when nobody owns or drives them, they are far away and nobody looks. */
    this.loose = [];
  }

  _slots(ix, iz) {
    const { world } = this.ctx;
    const key = world.tileKey(ix, iz);
    let list = this.tiles.get(key);
    if (list) return list;
    const tile = world.getTile(ix, iz);
    if (!tile) return null;
    const { parking, bld } = tile;
    const kinds = world.classes.parkingKind;
    const sand = world.ids.surface.sand;
    const c = world.ids.roadClass;
    const near = { maxDist: 5, classMask: (1 << c.primary) | (1 << c.secondary) | (1 << c.tertiary) | (1 << c.residential) | (1 << c.unclassified) | (1 << c.livingStreet) };
    const hit = {};
    list = [];
    const shops = 1 << world.ids.bldFlag.shop;
    let shop = 0;
    for (let i = 0; i < bld.count; i++) if (bld.flags[i] & shops) shop++;
    for (let i = 0; i < parking.count; i++) {
      const x = parking.xz[2 * i]; const z = parking.xz[2 * i + 1];
      const kind = kinds[parking.kind[i]];
      if (kind.name === 'private' && world.roads.nearestEdge(x, z, near, hit) && Math.abs(hit.offset) < world.roads.edges.width[hit.edge] / 2 + 0.6) continue;      // in the middle of a street
      let beach = false;
      if (kind.name === 'bay') for (let a = 0; a < 8 && !beach; a++) beach = world.coverAt(x + 90 * Math.cos(a * 0.785), z + 90 * Math.sin(a * 0.785)) === sand;
      list.push({ id: hash32(Math.round(x * 10), Math.round(z * 10), 5), x, z, y: parking.y[i], heading: parking.heading[i], kind, beach, town: shop > 4, edge: null });
    }
    this.tiles.set(key, list);
    return list;
  }

  dropTile(ix, iz) { this.tiles.delete(this.ctx.world.tileKey(ix, iz)); }

  /** Everything new, now: after a start or a teleport. */
  reset() {
    for (const r of this.records.values()) this._clear(r);
    this.records.clear();
    this.since = EVERY;
    this.moved.x = Infinity;
  }

  /** Once a frame. `focus` {x, z}; `now`: true to place all at once. */
  update(dt, focus, now = false) {
    this.since += dt;
    const step = hyp(focus.x - this.moved.x, focus.z - this.moved.z);
    if (now || (this.since >= EVERY && step > 3) || this.since > 1.2) {
      this.since = 0;
      this.moved.x = focus.x; this.moved.z = focus.z;
      this._look(focus);
    }
    this._place(focus, now ? Infinity : 6);
    this._loose(focus);
  }

  _look(focus) {
    const { ctx, records } = this;
    const { world } = ctx;
    const k = this.knobs();
    const a = world.tileAt(focus.x - k.reach, focus.z - k.reach); const b = world.tileAt(focus.x + k.reach, focus.z + k.reach);
    const state = { day: ctx.time.day ?? 1, hour: ctx.time.clock ?? 12, fair: ctx.env.weather.kind === 'clear' || ctx.env.weather.cloud < 0.5, town: false, beach: false };
    for (let iz = a.iz; iz <= b.iz; iz++) {
      for (let ix = a.ix; ix <= b.ix; ix++) {
        for (const s of this._slots(ix, iz) ?? []) {
          const d = hyp(s.x - focus.x, s.z - focus.z);
          if (d > k.reach || records.has(s)) continue;
          state.town = s.town; state.beach = s.beach;
          const full = !this.gone.has(s) && !this.closed(s.x, s.z) && taken(s.id, s.kind.fill, s.kind.name, state);
          const type = full ? pickParked(s.id, s.kind.name, k.variety) : '';
          records.set(s, { slot: s, full, type, look: full ? look(type, s.id) : null, item: 0, body: null, vehicle: null, pose: null, d: 0, asked: -Infinity });
        }
      }
    }
    const { order } = this;
    order.length = 0;
    for (const r of records.values()) {
      r.d = hyp(r.slot.x - focus.x, r.slot.z - focus.z);
      if (r.d > k.reach + 20 && !r.vehicle) { this._clear(r); records.delete(r.slot); if (r.d > k.reach + 20) this.gone.delete(r.slot); } else if (r.full) order.push(r);
    }
    order.sort((x, y) => x.d - y.d);
  }

  /** Bring as many into the world as the tier draws, a few a frame. */
  _place(focus, most) {
    const k = this.knobs();
    const { order } = this;
    let left = most;
    this.count = 0; this.bodies = 0;
    for (let i = 0; i < order.length; i++) {
      const r = order[i];
      if (!r.full) continue;
      const show = i < k.parked && r.d <= k.reach + 20;
      if (r.vehicle) { this.count++; continue; }
      if (show && !r.item && left > 0 && this._foreign(r.slot)) { r.full = false; this.gone.add(r.slot); continue; }
      if (show && !r.item && left > 0 && this._unseen(r, most === Infinity)) { this._pose(r); r.item = this.batch.add({ type: r.type, ...r.pose, ...r.look }); left--; }
      if (!show && r.item && (i >= k.parked + LAG || r.d > k.reach + 20 || this._unseen(r, false))) { this.batch.remove(r.item); r.item = 0; }
      const solid = r.item && i < k.bodies && r.d < this.bodyReach && this.physics;
      if (solid && !r.body && left > 0) { this._solid(r); left--; } else if (!solid && r.body) this._soft(r);
      if (r.item) this.count++;
      if (r.body) this.bodies++;
    }
  }

  /**
   * May it come or go now: at the edge of what is drawn, or where nobody looks? Where more slots are taken than the tier draws, those
   * in view stay as they are until the player has looked elsewhere. Asked again after a while, not every frame.
   */
  _unseen(r, now) {
    if (now || r.d > this.knobs().reach * 0.8) return true;
    const { time } = this.ctx;
    if (r.asked > time.now) return false;
    r.asked = time.now + 0.6;
    return this.hidden(r.slot.x, r.slot.y + 1, r.slot.z, this.knobs().reach * 0.8);
  }

  /** Does a vehicle of somebody else stand in this slot: the player's, a mission's? */
  _foreign(slot) {
    for (const v of this.vehicles?.list ?? []) {
      if (v.slot || v.agent || !v.alive) continue;
      v.body.translation(P);
      if (Math.abs(P.x - slot.x) < 4 && Math.abs(P.z - slot.z) < 4 && hyp(P.x - slot.x, P.z - slot.z) < 3) return true;
    }
    return false;
  }

  /** On the ground under its wheels, leaning with it. */
  _pose(r) {
    if (r.pose) return;
    const { world } = this.ctx;
    const { slot } = r;
    const { dims } = specOf(r.type);
    const s = Math.sin(slot.heading); const c = Math.cos(slot.heading);
    const l = dims.wheelbase / 2; const w = Math.max(dims.trackF, dims.trackR, 0.3) / 2;
    const flat = Math.abs(slot.y - world.heightAt(slot.x, slot.z)) > 0.4;
    const raise = flat ? 0 : world.classes.surface[world.surfaceAt(slot.x, slot.z)].raise || 0;
    // the slot is the middle of the body, the frame lies between the axles
    const shift = dims.wheelbase / 2 + dims.overhangF - dims.length / 2;
    const x = slot.x - s * shift; const z = slot.z + c * shift;
    const h = (a, b) => (flat ? slot.y : world.heightAt(x + s * a + c * b, z - c * a + s * b) + raise);
    const f = h(l, 0); const b = h(-l, 0); const rt = h(0, w); const lt = h(0, -w);
    ahead.set(s * 2 * l, f - b, -c * 2 * l).normalize();
    side.set(c * 2 * w, rt - lt, s * 2 * w).normalize();
    up.crossVectors(side, ahead).normalize();
    side.crossVectors(ahead, up);
    basis(side, up, ahead, q);
    if (dims.trackF === 0 && dims.trackR === 0) q.multiply(LEAN);              // two-wheelers on the stand
    r.pose = { x, y: (f + b) / 2, z, quaternion: q.clone() };
  }

  _solid(r) {
    const { physics } = this;
    const { RAPIER } = physics;
    const { dims, mass } = specOf(r.type);
    const hy = Math.max(0.12, (dims.height - 0.34) / 2);
    const mid = dims.length / 2 - dims.wheelbase / 2 - dims.overhangF;
    const shape = RAPIER.ColliderDesc.cuboid((dims.width / 2) * 0.94, hy * 0.92, dims.length / 2).setTranslation(0, 0.34 + hy, mid).setMass(mass).setFriction(0.5);
    r.body = physics.createBody({ kind: 'vehicle', x: r.pose.x, y: r.pose.y, z: r.pose.z, rotation: r.pose.quaternion, colliders: shape, entity: r, sleeping: true });
    r.woke = 0;
  }

  _soft(r) {
    if (r.body) this.physics.removeBody(r.body);
    r.body = null;
  }

  _clear(r) {
    if (r.item) this.batch.remove(r.item);
    r.item = 0;
    this._soft(r);
    if (r.vehicle) { r.vehicle.despawn(); r.vehicle = null; }
  }

  /** Make a real vehicle of a parked one. @returns {object} the vehicle, still parked and asleep */
  wake(r) {
    if (r.vehicle || !r.full) return r.vehicle;
    this._pose(r);
    const { x, y, z } = r.pose;
    let v = null; let w = null;
    if (r.body) {
      if (!r.body.isSleeping()) { v = { ...r.body.linvel() }; w = { ...r.body.angvel() }; }
      this._soft(r);
    }
    r.vehicle = this.vehicles.spawn(r.type, { x, y, z, heading: r.slot.heading, ...r.look, parked: true });
    if (r.item) { this.batch.remove(r.item); r.item = 0; }
    r.vehicle.slot = r;
    r.at = { x, z };
    if (v && hyp(v.x, v.y, v.z) > 0.2) { r.vehicle.body.setLinvel(v, true); r.vehicle.body.setAngvel(w, true); }
    return r.vehicle;
  }

  /**
   * Once a tick. `people`: positions on foot `{ x, z }`; `movers`: vehicles that may hit one: `{ x, z, vx, vz, hl, hw }`.
   */
  tick(people, movers) {
    if (!this.vehicles) return;
    const { order } = this;
    for (let i = 0; i < order.length; i++) {
      const r = order[i];
      if (r.d > this.bodyReach + 30) break;
      if (r.vehicle || !r.item) { if (r.vehicle) this._watch(r, people, movers); continue; }
      let need = false;
      if (r.body && !r.body.isSleeping()) need = true;                         // touched by something nobody saw coming
      const { x, z } = r.slot;
      for (const p of people) if (Math.abs(p.x - x) < HAND && hyp(p.x - x, p.z - z) < HAND) need = true;
      for (const m of movers) {
        const speed = hyp(m.vx, m.vz);
        const dx = x - m.x; const dz = z - m.z;
        const near = 5.2 + speed * 0.4;
        if (Math.abs(dx) > near || Math.abs(dz) > near) continue;
        const t = speed > 0.5 ? Math.min(0.45, Math.max(0, (dx * m.vx + dz * m.vz) / (speed * speed))) : 0;
        if (hyp(dx - m.vx * t, dz - m.vz * t) < m.hl + 2.6) need = true;
      }
      if (need && this.vehicles.solidAt(x, z)) this.wake(r);
    }
  }

  /** A real one that nobody touched goes back; one that was touched is no longer the slot's. */
  _watch(r, people, movers) {
    const v = r.vehicle;
    if (!v.alive) { r.vehicle = null; r.full = false; this.gone.add(r.slot); return; }
    v.body.translation(P);
    if (!v.parked || v.driver || hyp(P.x - r.at.x, P.z - r.at.z) > 0.4 || v.state.health < 1) {
      r.vehicle = null; r.full = false;
      v.slot = null;
      this.gone.add(r.slot);
      this.leave(v);
      return;
    }
    for (const p of people) if (hyp(p.x - P.x, p.z - P.z) < HAND + 3) return;
    for (const m of movers) if (hyp(m.x - P.x, m.z - P.z) < CALM) return;
    if (!v.body.isSleeping()) return;
    r.vehicle = null;
    v.despawn();
    r.item = this.batch.add({ type: r.type, ...r.pose, ...r.look });
  }

  /** From now on nobody's: goes when it can, but never while it has an owner or a driver. */
  leave(v) { if (!this.loose.includes(v)) this.loose.push(v); }

  /** Vehicles left lying about. */
  _loose(focus) {
    const { loose } = this;
    let free = 0;
    for (const v of loose) if (v.alive && !v.owner && !v.driver) free++;
    for (let i = loose.length - 1; i >= 0; i--) {
      const v = loose[i];
      if (!v.alive) { loose.splice(i, 1); continue; }
      if (v.owner || v.driver) continue;                 // somebody uses it: perhaps later
      v.body.translation(P);
      const d = hyp(P.x - focus.x, P.z - focus.z);
      if (d > 260 || (d > 90 && free > 10) || (d > 130 && this.hidden(P.x, P.y + 1, P.z))) { v.despawn(); loose.splice(i, 1); free--; }
    }
  }

  /** Boxes of the parked vehicles there are within r metres, into `out` from entry `n` on. @returns {number} how many are in there now */
  boxes(x, z, r, out, n) {
    for (const p of this.order) {
      if (!p.full || !(p.item || p.vehicle)) continue;
      const { slot } = p;
      if (Math.abs(slot.x - x) > r || Math.abs(slot.z - z) > r || hyp(slot.x - x, slot.z - z) > r) continue;
      const { dims } = specOf(p.type);
      fill(out, n++, slot.x, slot.z, slot.heading, 0, 0, dims.length / 2, dims.width / 2, null, false);
    }
    return n;
  }

  /** Empty the slots inside a circle. @returns {number} */
  clear(x, z, radius) {
    let n = 0;
    for (const r of this.records.values()) {
      if (hyp(r.slot.x - x, r.slot.z - z) > radius) continue;
      if (r.full) { this._clear(r); r.full = false; n++; }
      this.gone.add(r.slot);
    }
    const { loose } = this;
    for (let i = loose.length - 1; i >= 0; i--) {
      const v = loose[i];
      if (!v.alive || !v.body) { loose.splice(i, 1); continue; }
      if (v.owner || v.driver) continue;
      v.body.translation(P);
      if (hyp(P.x - x, P.z - z) <= radius) { v.despawn(); loose.splice(i, 1); n++; }
    }
    return n;
  }

  dispose() {
    for (const r of this.records.values()) this._clear(r);
    this.records.clear();
    this.order.length = 0;
  }
}

const LEAN = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.17);

/** Entry `i` of a list of boxes, made when it is not there yet. */
export function fill(out, i, x, z, heading, vx, vz, hl, hw, agent, person, vehicle = null) {
  const o = out[i] ??= { x: -0, z: -0, heading: -0, vx: -0, vz: -0, hl: -0, hw: -0, agent: null, person: false, vehicle: null };
  o.x = x; o.z = z; o.heading = heading; o.vx = vx; o.vz = vz; o.hl = hl; o.hw = hw; o.agent = agent; o.person = person; o.vehicle = vehicle;
}

/** Rotation whose −Z is `a`, +X is `s`, +Y is `u`. */
export function basis(s, u, a, out) {
  const m00 = s.x; const m10 = s.y; const m20 = s.z;
  const m01 = u.x; const m11 = u.y; const m21 = u.z;
  const m02 = -a.x; const m12 = -a.y; const m22 = -a.z;
  const t = m00 + m11 + m22;
  if (t > 0) { const k = 0.5 / Math.sqrt(t + 1); out.set((m21 - m12) * k, (m02 - m20) * k, (m10 - m01) * k, 0.25 / k); } else if (m00 > m11 && m00 > m22) {
    const k = 2 * Math.sqrt(1 + m00 - m11 - m22); out.set(0.25 * k, (m01 + m10) / k, (m02 + m20) / k, (m21 - m12) / k);
  } else if (m11 > m22) {
    const k = 2 * Math.sqrt(1 + m11 - m00 - m22); out.set((m01 + m10) / k, 0.25 * k, (m12 + m21) / k, (m02 - m20) / k);
  } else { const k = 2 * Math.sqrt(1 + m22 - m00 - m11); out.set((m02 + m20) / k, (m12 + m21) / k, 0.25 * k, (m10 - m01) / k); }
  return out;
}
