/**
 * Static colliders of the LOD0 quadrants within `REACH` of the focus (DESIGN 6.3 R5): built from tile records in
 * scheduler jobs of priority 0, one `createCollider` per slice, removed when the quadrant
 * leaves LOD0 or lies `SLACK` beyond that reach. Also answers "are the colliders around this point there yet?".
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { buildDeckMesh, buildKerbMesh, standingRaise } from '../world/data/index.js';
import { columnsOf } from '../world/data/deckcolumns.js';
import { MAST_HEIGHT, MAST_RADIUS, mastsOf } from '../world/data/masts.js';
import { buildIsland, isPlatform } from '../world/data/platforms.js';
import { quadRect, rectDistance, tilesWithin } from '../world/stream.js';
import { MAX_TRIANGLES, barrierMesh, buildingGroups, buildingPrisms, headingQuat, splitMesh } from './shapes.js';

const FOOT = 0.3;                      // poles, trunks and boxes reach this far into the ground
const TRUNK_SHARE = 0.6;               // height of the trunk collider / height of the tree
/** m from the focus: farther off nothing is solid but the ground. Vehicles there are on rails; what one sees needs no collider. */
export const REACH = 200;
const SLACK = 60;
const RIBBON = 40;                     // points of pavement lines that go into one mesh
const LOOK = 10;                       // frames between two looks at who has come into reach
const RECT = { x0: 0, z0: 0, x1: 0, z1: 0 };

export class StaticColliders {
  /**
   * @param {object} ctx
   * @param {object} o
   * @param {(desc: object, kind: string, tag: object) => object} o.create collider with groups and tag
   * @param {(collider: object) => void} o.remove
   * @param {() => void} o.sync refresh query state
   * @param {() => number} o.seen how often query state was refreshed so far
   * @param {number} [o.reach] m
   */
  constructor(ctx, { create, remove, sync, seen, reach = REACH }) {
    this.ctx = ctx;
    this.reach = reach;
    this.create = create;
    this.remove = remove;
    this.sync = sync;
    this.seen = seen;
    /** '<tile key>.<q>' → { tile, q, colliders, built, at } for every LOD0 quadrant. */
    this.quads = new Map();
    /** tile → its quadrants at LOD0, four places: the same records, for `isBuilt`, which is asked many times a tick. */
    this.byTile = new Map();
    this.count = 0;
    this._frame = 0;
    this._waiters = [];
    this._tags = new Map();
  }

  /** `quad:lod` handler. */
  onLod({ tile, q, lod }) {
    const key = tile.key + '.' + q;
    const old = this.quads.get(key);
    if (old) {
      this.quads.delete(key);
      const four = this.byTile.get(old.tile);
      if (four) {
        four[old.q] = null;
        if (!four.some(Boolean)) this.byTile.delete(old.tile);
      }
      this._drop(old);
    }
    if (lod !== 0) {
      this.check();
      return;
    }
    const quad = { tile, q, colliders: [], built: false, at: 0, wanted: false, turn: 0 };
    this.quads.set(key, quad);
    if (!this.byTile.has(tile)) this.byTile.set(tile, [null, null, null, null]);
    this.byTile.get(tile)[q] = quad;
    this._consider(quad);
    this.check();                      // out of reach it gets no colliders: who waited for it need not wait for a frame to be told
  }

  /** Metres from the focus to a quadrant. */
  _far(tile, q) {
    const { focus } = this.ctx.stream;
    quadRect(tile, q, RECT);
    return rectDistance(focus.x, focus.z, RECT.x0, RECT.z0, RECT.x1, RECT.z1);
  }

  /** Build a quadrant that has come into reach, take one down that has left it. */
  _consider(quad) {
    const d = this._far(quad.tile, quad.q);
    if (!quad.wanted && d <= this.reach) {
      quad.wanted = true;
      const turn = ++quad.turn;
      const key = quad.tile.key + '.' + quad.q;
      const current = () => quad.turn === turn && this.quads.get(key) === quad;
      this.ctx.scheduler.add(() => this._build(quad, current), { priority: 0, tile: quad.tile, q: quad.q, label: 'physics.quad' });
    } else if (quad.wanted && d > this.reach + SLACK) {
      quad.wanted = quad.built = false;
      quad.turn++;
      this._drop(quad);
    }
  }

  /** Once a frame. */
  look() {
    if (++this._frame % LOOK === 0) for (const quad of this.quads.values()) this._consider(quad);
    this.check();
  }

  /**
   * Resolves when the LOD0 quadrants within `r` of the point have their colliders and
   * queries see them.
   * @returns {Promise<boolean>} true when every quadrant within r was at LOD0
   */
  ensureAround(x, z, r) {
    for (const quad of this.quads.values()) this._consider(quad);
    return new Promise((resolve) => {
      this._waiters.push({ x, z, r, resolve });
      this.check();
    });
  }

  /** Colliders of a quadrant exist and a step or a sync has run since, so that queries see them. */
  isBuilt(tile, q) {
    const four = this.byTile.get(tile);
    const quad = four && four[q];
    return Boolean(quad) && quad.built && this.seen() > quad.at;
  }

  /** Resolve the waiters whose condition holds. */
  check() {
    if (!this._waiters.length) return;
    const ready = [];
    this._waiters = this._waiters.filter((w) => {
      const state = this._state(w.x, w.z, w.r);
      if (state === 'pending') return true;
      ready.push([w, state === 'complete']);
      return false;
    });
    if (!ready.length) return;
    this.sync();                       // also for bodies the caller has just created or moved
    for (const [w, complete] of ready) w.resolve(complete);
  }

  /** Remove everything and release all waiters. */
  clear() {
    for (const quad of this.quads.values()) this._drop(quad);
    this.quads.clear();
    this.byTile.clear();
    for (const w of this._waiters.splice(0)) w.resolve(false);
  }

  /**
   * 'pending' while a quadrant in range is, or is about to be, at LOD0 without colliders;
   * 'partial' when some of them are beyond the reach of colliders, or of the ring; else 'complete'.
   */
  _state(x, z, r) {
    const { world, stream, config } = this.ctx;
    const { focus } = stream;
    const near = Math.min(config.knobs.lod0Radius, stream.reach?.near ?? Infinity, this.reach);
    const ts = world.tileSize;
    let state = 'complete';
    for (const { ix, iz } of tilesWithin(world, x, z, r)) {
      const key = world.tileKey(ix, iz);
      const x0 = world.bounds.xMin + ix * ts;
      const z0 = world.bounds.zMin + iz * ts;
      for (let q = 0; q < 4; q++) {
        const rect = quadRect({ x0, z0, x1: x0 + ts, z1: z0 + ts }, q);
        if (rectDistance(x, z, rect.x0, rect.z0, rect.x1, rect.z1) > r) continue;
        const quad = this.quads.get(key + '.' + q);
        const d = rectDistance(focus.x, focus.z, rect.x0, rect.z0, rect.x1, rect.z1);
        if (quad ? !quad.built && (quad.wanted || d <= this.reach) : d <= near) {
          state = 'pending';
        } else if (state === 'complete' && (!quad || !quad.built)) state = 'partial';
      }
    }
    return state;
  }

  _drop(quad) {
    for (const c of quad.colliders) this.remove(c);
    this.count -= quad.colliders.length;
    quad.colliders.length = 0;
  }

  /** One shared tag object per source and type. */
  _tag(source, type) {
    const key = source + type;
    let tag = this._tags.get(key);
    if (!tag) {
      tag = { kind: 'static', source, type };
      if (source === 'deck') tag.deck = type;
      this._tags.set(key, Object.freeze(tag));
    }
    return tag;
  }

  * _build(quad, current) {
    try {
      for (const make of this._parts(quad)) {
        if (!current()) return;
        if (make) {
          quad.colliders.push(this.create(make.desc, make.group, make.tag));
          this.count++;
        }
        yield;
        if (!current()) return;
      }
    } finally {
      // After an error too: nobody may wait for this quadrant for ever.
      if (current()) {
        quad.built = true;
        quad.at = this.seen();
      }
      this.check();
    }
  }

  /** Yields `{ desc, group, tag }` per collider, or null where a pause is welcome. */
  * _parts({ tile, q }) {
    const { world } = this.ctx;
    const { data } = tile;
    const { classes } = world;
    if (data.empty) return;

    const { decks, barriers, props, trees } = data;
    for (let i = decks.qStart[q]; i < decks.qStart[q + 1]; i++) {
      const tag = this._tag('deck', decks.kind[i]);
      for (const part of splitMesh(buildDeckMesh(data, i, world))) yield { desc: trimesh(part), group: 'static', tag };
      for (const { x, z, foot, top, r } of columnsOf(world, decks, i)) {
        yield { desc: RAPIER.ColliderDesc.cylinder((top - foot) / 2, r).setTranslation(x, (foot + top) / 2, z), group: 'static', tag: this._tag('column', -1) };
      }
    }

    const groups = buildingGroups(data, q, world);
    yield null;
    for (const ids of groups) {
      const mesh = buildingPrisms(data, ids);
      yield null;
      yield { desc: trimesh(mesh), group: 'static', tag: this._tag('building', -1) };      // whole, however large: see `buildingGroups`
    }

    // Pavements, a few ribbons at a time, each with the floor of its island: no mesh ends in the middle of one.
    const { kerbs } = data;
    const tag = this._tag('kerb', -1);
    for (let i = kerbs.qStart[q]; i < kerbs.qStart[q + 1];) {
      const first = i;
      const floor = new Floor();
      for (let points = 0; i < kerbs.qStart[q + 1] && (i === first || points + kerbs.vertStart[i + 1] - kerbs.vertStart[i] <= RIBBON); i++) {
        points += kerbs.vertStart[i + 1] - kerbs.vertStart[i];
        if (isPlatform(world, kerbs, i)) for (const _ of buildIsland(floor, world, kerbs, i)) yield null; // eslint-disable-line no-unused-vars
      }
      const ribbon = buildKerbMesh({ ...data, kerbs: { ...kerbs, qStart: [first, i] } }, 0, world);
      yield null;
      for (const part of splitMesh(floor.joined(ribbon), 3 * MAX_TRIANGLES)) yield { desc: trimesh(part), group: 'kerb', tag };
    }

    for (let i = barriers.qStart[q]; i < barriers.qStart[q + 1]; i++) {
      if (!classes.barrierType[barriers.type[i]].solid) continue;
      const tag = this._tag('barrier', barriers.type[i]);
      for (const part of splitMesh(barrierMesh(data, i, world))) yield { desc: trimesh(part), group: 'static', tag };
    }

    for (let i = props.qStart[q]; i < props.qStart[q + 1]; i++) {
      const type = classes.propType[props.type[i]];
      if (!type.solid || type.shape === 'none') continue;
      const x = props.xz[2 * i];
      const z = props.xz[2 * i + 1];
      const foot = props.y[i] + this._raise(x, z, props.y[i]);
      yield { desc: propDesc(type, x, foot, z, props.heading[i]), group: 'static', tag: this._tag('prop', props.type[i]) };
    }

    const rect = quadRect(tile, q);
    for (const m of mastsOf(world)) {
      if (m.x < rect.x0 || m.x >= rect.x1 || m.z < rect.z0 || m.z >= rect.z1) continue;
      yield { desc: standing('cylinder', MAST_RADIUS, MAST_HEIGHT)(m.x, m.y, m.z), group: 'static', tag: this._tag('prop', -1) };
    }

    for (let i = trees.qStart[q]; i < trees.qStart[q + 1]; i++) {
      const s = classes.treeSpecies[trees.species[i]];
      if (!s.solid) continue;
      const scale = trees.scale[i];
      const desc = standing('cylinder', s.trunkR * scale, s.height * scale * TRUNK_SHARE)(trees.xz[2 * i], trees.y[i], trees.xz[2 * i + 1]);
      yield { desc, group: 'static', tag: this._tag('tree', trees.species[i]) };
    }
  }

  /** Props on a raised pavement stand on it; an explicit `y` (deck, afloat) is taken as it is. */
  _raise(x, z, y) {
    const { world } = this.ctx;
    if (Math.abs(y - world.heightAt(x, z)) > 0.05) return 0;
    return standingRaise(world, x, z);
  }
}

/** Takes the paving of island platforms as the street renderer's writers do, and joins it to the ribbons of the kerbs. */
class Floor {
  constructor() { this.positions = []; this.indices = []; this.n = 0; }

  vertex(x, y, z) { this.positions.push(x, y, z); return this.n++; }

  /** One mesh, so that no inner edge stands between ribbon and floor. */
  joined({ positions, indices }) {
    if (!this.n) return { positions, indices };
    const p = new Float32Array(positions.length + this.positions.length);
    p.set(positions);
    p.set(this.positions, positions.length);
    const first = positions.length / 3;
    const t = new Uint32Array(indices.length + this.indices.length);
    t.set(indices);
    for (let k = 0; k < this.indices.length; k++) t[indices.length + k] = first + this.indices[k];
    return { positions: p, indices: t };
  }
}

function trimesh({ positions, indices }) {
  return RAPIER.ColliderDesc.trimesh(positions, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
}

/** Vertical cylinder or capsule whose top is `h` above the foot point. */
function standing(shape, r, h) {
  const total = h + FOOT;
  const half = shape === 'capsule' ? Math.max(total / 2 - r, 0.01) : total / 2;
  return (x, y, z) => RAPIER.ColliderDesc[shape](half, r).setTranslation(x, y + h - total / 2, z);
}

function propDesc(type, x, y, z, heading) {
  if (type.shape !== 'box') return standing(type.shape, type.r, type.h)(x, y, z);
  return RAPIER.ColliderDesc.cuboid(type.hx, type.hy + FOOT / 2, type.hz)
    .setTranslation(x, y + type.hy - FOOT / 2, z)
    .setRotation(headingQuat(heading));
}
