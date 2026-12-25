/**
 * streets: what stands on the ground along the streets or is painted on it (DESIGN 6, 5.4): kerbs, markings, signs,
 * lamps, signals, furniture, walls and fences, bridges and piers, the railway; and the light of the lamps at night.
 * Documentation: docs/systems/streets.md.
 *
 * Public API: `lightsNear(x, z, r, out)`, `lightsVersion`, `lampsNear(x, z, r, out)`, `signalState(signal, group)`, `check()`,
 * `count()`.
 * Events consumed: tile:enter, quad:lod, tile:exit, quality:change. Emits none.
 * Asks `ctx.systems.traffic?.signalState(signal, group)` and `ctx.systems.ocean?.drawnHeightAt(x, z)`.
 * Debug commands: streets.count, streets.check, streets.show, streets.gain, streets.signal, streets.lamps.
 * Tier knobs: `KNOBS` below, plus core's ring radii, `shadowDistance` and `pointLights`.
 */
import { Group } from 'three';
import { hash32 } from '../data/hashes.js';
import { Batch } from '../buildings/batch.js';
import { onlyShadow, stay } from '../buildings/culling.js';
import { quadRect, rectDistance } from '../stream.js';
import { buildBarrier, buildBarrierFar } from './barriers.js';
import { buildDeck } from './decks.js';
import { FarLamps, Glow, farLamps } from './glow.js';
import { FarRoads } from './farroads.js';
import { buildIsland, buildKerbs, buildTactile, isPlatform } from './kerbs.js';
import { LampGrid, buildPool, headsOf, lampModel, lampTint } from './lamps.js';
import { lampLight, propLights, refresh } from './lights.js';
import { buildBays, markSteps } from './marks.js';
import {
  farLampMaterial, farPoolMaterial, glowMaterial, markMaterial, panelMaterial, poolMaterial, propMaterial, roadMaterial, sharedUniforms, solidMaterial, wireMaterial,
} from './materials.js';
import { MODELS } from './models.js';
import { BlockBuilder, FIELD, PropMeshes, STRIDE, capacities, castProp, footOf, modelOf } from './props.js';
import { buildCatenary, buildTrack, mastsOf } from './rail.js';
import { RealLights } from './reallights.js';
import { SignalStates } from './signals.js';
import { stand, still } from './stands.js';
import { DETAIL_SIZE, detailData, detailTexture, signTexture } from './textures.js';
import { REACH, USUAL, armHeadings, clearSpan, hang, linkPoles, sagOf, wire } from './wires.js';
import { Writer, pacer } from './writer.js';

/**
 * detail: shader level of near things. rich: copings, posts, sleeper sides. stone: kerb stones on the pavement tops.
 * pool: cells across a pool of light. near, far: factors on the reach of prop meshes. atlas: pixels of the sign atlas.
 * farRank: worst road rank with lamps beyond the ring. glow: lamps in the ring that have a slot.
 * room: first size of the batches in vertices, 4 % above what the rings hold at the fullest place of the real world
 * (docs/systems/streets.md).
 */
const KNOBS = {
  low: {
    detail: 1, rich: false, stone: false, pool: 3, near: 0.45, far: 0.42, atlas: 256, anisotropy: 1, farRank: 4, glow: 2400,
    room: { paved: 26e3, solid: 88e3, panel: 4e3, gutter: 0, mark: 36e3, wire: 7e3, pool: 7e3, stand: 105e3, shadow: 0, mid: 53e3 },
  },
  medium: {
    detail: 2, rich: true, stone: true, pool: 6, near: 0.8, far: 0.85, atlas: 512, anisotropy: 4, farRank: 6, glow: 4500,
    room: { paved: 37e3, solid: 390e3, panel: 15e3, gutter: 36e3, mark: 92e3, wire: 13e3, pool: 40e3, stand: 185e3, shadow: 45e3, mid: 77e3 },
  },
  high: {
    detail: 2, rich: true, stone: true, pool: 6, near: 1, far: 1, atlas: 512, anisotropy: 4, farRank: 6, glow: 5500,
    room: { paved: 37e3, solid: 390e3, panel: 15e3, gutter: 36e3, mark: 92e3, wire: 13e3, pool: 43e3, stand: 260e3, shadow: 45e3, mid: 97e3 },
  },
  ultra: {
    detail: 2, rich: true, stone: true, pool: 7, near: 1.5, far: 1.4, atlas: 512, anisotropy: 8, farRank: 6, glow: 8000,
    room: { paved: 63e3, solid: 620e3, panel: 19e3, gutter: 64e3, mark: 130e3, wire: 19e3, pool: 71e3, stand: 342e3, shadow: 70e3, mid: 155e3 },
  },
};
const LAYERS = ['paved', 'solid', 'panel', 'gutter', 'mark', 'wire', 'pool', 'stand', 'shadow'];
const LAYOUT = { paved: 'paved', solid: 'solid', panel: 'panel', gutter: 'mark', mark: 'mark', wire: 'wire', pool: 'pool', stand: 'stand', shadow: 'shadow', mid: 'solid' };
const INDICES = { stand: 1.6, paved: 2.1, solid: 1.5, mark: 1.35, gutter: 2.1, pool: 3, mid: 1.05, shadow: 1.7 };       // per vertex
/** Seen in the paint of the car too (vehicles/visual/street.js). */
const MIRRORED = new Set(['paved', 'mark', 'mid']);
const PIECE = 5000;                                 // vertices after which a new piece of a batch begins
const CAST_BEYOND = 100;                            // casters stand within the shadow distance plus this (4.4)
const SHELTER = [0, 0.6];
const ARM = 8.82;                                   // height of the wires on a power pole

/** Records first…last − 1 whose point `xz(i)` lies in cell c (0…3) of the quadrant. */
function inCell(rect, c, first, last, xz) {
  const xm = (rect.x0 + rect.x1) / 2;
  const zm = (rect.z0 + rect.z1) / 2;
  const out = [];
  for (let i = first; i < last; i++) {
    const [x, z] = xz(i);
    if ((x >= xm ? 1 : 0) + (z >= zm ? 2 : 0) === c) out.push(i);
  }
  return out;
}

export default function create(ctx) {
  const root = new Group();
  root.name = 'streets';
  const records = new Map();                        // tile key → record
  const building = new Set();                       // pieces of jobs under way, for `check`
  const layerOff = new Set();
  let knobs = null;
  let batches = null;
  let materials = null;
  let shared = null;
  let props = null;
  let glow = null;
  let far = null;
  let real = null;
  let roads = null;                                 // ribbons of the main roads where no quadrant shows its own
  let signals = null;
  let masts = null;                                 // masts of the world, and by quadrant
  let mastsAt = null;
  let detail = null;
  let unregister = null;
  let atlas = null;
  let disposed = false;
  let trimmed = 1;                                  // share of the reach of the furniture that the pace keeper leaves
  let version = 0;                                  // of the set of lights
  let lines = { wire: [] };                         // the power lines of all streamed tiles
  let linesAsked = false;
  const live = { bits: (ref) => signals.bits(ref), water: null };

  // --- what a tile holds ------------------------------------------------------------------

  /** Lamps, lights and power poles of a tile: worked out once per activation, by whichever job comes first. */
  function* survey(rec, due) {
    if (rec.lamps) return;
    const { world } = ctx;
    const { ix, iz } = rec.tile;
    // `surfaceAt` would work out the classes of the whole tile in one go.
    yield* world.surfaceGridJob(ix, iz);
    const { props: p } = rec.tile.data;
    const { propType } = world.classes;
    const lights = [];
    const grid = new LampGrid();
    const models = new Map();                       // record → { model, foot, deck, tint, seed }
    const poles = [];
    for (let i = 0; i < p.count; i++) {
      const type = propType[p.type[i]].name;
      if (type === 'powerPole') poles.push(i);
      const [x, z] = [p.xz[2 * i], p.xz[2 * i + 1]];
      if (type !== 'lamp' && type !== 'lampDouble') {
        propLights(lights, type, x, footOf(world, x, z, p.y[i]), z, p.heading[i], p.ref[i]);
        continue;
      }
      const model = lampModel(world, type, x, z);
      const foot = footOf(world, x, z, p.y[i]);
      const deck = Math.abs(p.y[i] - world.heightAt(x, z)) > 0.3;
      const lamp = { model, foot, tint: lampTint(world, x, z), seed: (hash32(Math.round(x * 10), Math.round(z * 10)) & 255) / 255 };
      models.set(i, lamp);
      for (const head of headsOf(model, x, foot, z, p.heading[i], deck, lamp.tint, lamp.seed)) {
        grid.add(head);
        lights.push(lampLight(head));
      }
      if (due()) yield;
    }
    if (rec.lamps) return;                          // another job was faster
    rec.poles = {
      list: poles, xz: poles.map((i) => [p.xz[2 * i], p.xz[2 * i + 1]]), heading: poles.map((i) => p.heading[i]),
      y: poles.map((i) => footOf(world, p.xz[2 * i], p.xz[2 * i + 1], p.y[i]) + ARM),
    };
    rec.models = models;
    rec.lights = lights;
    rec.lamps = grid;
    version++;
    real.touch();
  }

  /** The furniture of a tile (`tile` models) or a quadrant into a block, as it looks from afar into a `stand` writer, and its shadows. */
  function* furnish(rec, first, last, wholeTile, b, afar, shadow, due) {
    const { world } = ctx;
    const { props: p } = rec.tile.data;
    for (let i = first; i < last; i++) {
      const [x, z] = [p.xz[2 * i], p.xz[2 * i + 1]];
      const lamp = rec.models.get(i);
      const model = lamp ? lamp.model : modelOf(world, world.classes.propType[p.type[i]].name, x, z, p.ref[i]);
      if (!model) continue;
      const pole = model === 'powerPole' ? rec.poles.list.indexOf(i) : -1;
      const heading = pole >= 0 ? rec.poles.heading[pole] : p.heading[i];
      const foot = lamp ? lamp.foot : footOf(world, x, z, p.y[i]);
      if (shadow) castProp(shadow, model, x, foot, z, heading);
      if (!!MODELS[model].tile === wholeTile) {
        const light = MODELS[model].float ? 0 : rec.lamps.at(x, foot + 1.2, z, 0, 1, 0) / 255;
        const o = {
          seed: lamp ? lamp.seed : (hash32(Math.round(x * 10), Math.round(z * 10), 9) & 1023) / 1024,
          tint: lamp ? lamp.tint : SHELTER[0], light, ref: p.ref[i], hue: null,
        };
        o.hue = b.add(model, x, foot, z, heading, o);
        if (still(model)) stand(afar, model, x, foot, z, heading, o);
      }
      if (due()) yield;
    }
  }

  // --- jobs -------------------------------------------------------------------------------

  const nothing = () => ({ paved: [], solid: [], panel: [], gutter: [], mark: [], wire: [], pool: [], stand: [], shadow: [], mid: [], writers: {} });

  // Writers are kept: growing their buffers anew in every job would allocate megabytes a second at speed.
  const spare = [];
  function borrow(layout) {
    const i = spare.findIndex((w) => w.name === layout);
    return i < 0 ? new Writer(layout) : spare.splice(i, 1)[0];
  }
  function giveBack(ids) {
    for (const w of Object.values(ids.writers)) spare.push(w.reset());
    ids.writers = {};
  }

  function release(ids) {
    if (!ids) return;
    for (const [name, list] of Object.entries(ids)) if (Array.isArray(list)) for (const id of list) batches[name].remove(id);
    if (ids.block) props.remove(ids.block);
  }

  /** Hand the full writers over to the batches. */
  function* flush(out, into, least) {
    for (const [name, w] of Object.entries(out)) {
      if (!w || w.n <= least) continue;
      yield;
      const piece = yield* w.takeSteps(true);
      yield;
      const id = yield* batches[name].addSteps(piece);
      if (id !== null) into[name].push(id);
      yield;
    }
  }

  /** LOD0 of a quadrant. */
  function* buildQuadrant(rec, q, ids) {
    const { world } = ctx;
    const { tile } = rec;
    const { data } = tile;
    const rect = rec.rects[q];
    const due = pacer();
    yield* survey(rec, due);
    // Ribbons along the border reach into the neighbours.
    for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (world.getTile(tile.ix + a, tile.iz + b)) yield* world.surfaceGridJob(tile.ix + a, tile.iz + b);
    const out = {};
    for (const name of LAYERS) out[name] = batches[name] ? ids.writers[name] || (ids.writers[name] = borrow(LAYOUT[name])) : null;
    const lit = (x, y, z, nx, ny, nz) => rec.lamps.at(x, y, z, nx, ny, nz);
    out.solid.lamps = lit;
    out.panel.lamps = lit;
    const { kerbs, marks, barriers, decks, rail, parking, props: p } = data;
    const line = (s) => (i) => [s.xz[2 * s.vertStart[i]], s.xz[2 * s.vertStart[i] + 1]];
    const spot = [0, 0, 0];
    for (let c = 0; c < 4; c++) {
      for (const i of inCell(rect, c, kerbs.qStart[q], kerbs.qStart[q + 1], line(kerbs))) {
        for (const step = buildKerbs(out, world, data, i, i + 1, knobs.stone); !step.next().done;) if (due()) yield;
        if (rail.count && isPlatform(world, kerbs, i)) {
          for (const step = buildTactile(out.mark, world, kerbs, i); !step.next().done;) if (due()) yield;
          for (const step = buildIsland(out.paved, world, kerbs, i); !step.next().done;) if (due()) yield;
        }
        if (due()) yield;
      }
      yield* flush(out, ids, PIECE);
      for (const i of inCell(rect, c, marks.qStart[q], marks.qStart[q + 1], (k) => world.roads.pointAlong(marks.edge[k], marks.s0[k], spot))) {
        for (const step = markSteps(out.mark, world, marks, i, !knobs.rich); !step.next().done;) if (due()) yield;
        if (due()) yield;
      }
      yield* flush(out, ids, PIECE);
      for (const i of inCell(rect, c, barriers.qStart[q], barriers.qStart[q + 1], line(barriers))) {
        buildBarrier(out, world, data, i, knobs);
        if (due()) yield;
        if (out.solid.n > PIECE) yield* flush(out, ids, PIECE);
      }
      for (const i of inCell(rect, c, rail.qStart[q], rail.qStart[q + 1], line(rail))) {
        for (const step = buildTrack(out, world, data, i, knobs); !step.next().done;) if (due()) yield;
      }
      yield* flush(out, ids, PIECE / 5);
    }
    for (let i = decks.qStart[q]; i < decks.qStart[q + 1]; i++) {
      for (const step = buildDeck(out, world, data, i, knobs); !step.next().done;) yield;
    }
    // Parking bays, the overhead line, pools of light.
    for (const step = buildBays(out.mark, world, parking, q, !knobs.rich); !step.next().done;) if (due()) yield;
    yield* flush(out, ids, PIECE);
    for (const k of mastsAt.get(`${tile.key}.${q}`) || []) {
      buildCatenary(out.wire, world, masts, k);
      if (due()) yield;
    }
    for (const lamp of rec.lamps.list) {
      if (lamp.x < rect.x0 || lamp.x >= rect.x1 || lamp.z < rect.z0 || lamp.z >= rect.z1) continue;
      buildPool(out.pool, world, lamp, knobs.pool);
      if (due()) yield;
    }
    const block = new BlockBuilder();
    yield* furnish(rec, p.qStart[q], p.qStart[q + 1], false, block, out.stand, out.shadow, due);
    if (out.shadow) for (const k of mastsAt.get(`${tile.key}.${q}`) || []) castProp(out.shadow, 'mast', masts[k].x, masts[k].y, masts[k].z, masts[k].heading);
    yield* flush(out, ids, 0);
    return block.finish(rect);
  }

  /** LOD1 of a whole tile in four parts, its large furniture and its lamps. */
  function* tileJob(rec) {
    const { world } = ctx;
    const { tile } = rec;
    const { data } = tile;
    const parts = [0, 1, 2, 3].map(nothing);
    let kept = false;
    for (const ids of parts) building.add(ids);
    try {
      const due = pacer();
      yield* survey(rec, due);
      const { barriers, decks, props: p } = data;
      const block = new BlockBuilder();
      for (let q = 0; q < 4; q++) {
        const out = { mid: parts[q].writers.mid = borrow('solid'), stand: parts[q].writers.stand = borrow('stand') };
        for (let i = barriers.qStart[q]; i < barriers.qStart[q + 1]; i++) {
          buildBarrierFar(out.mid, world, data, i);
          if (due()) yield;
        }
        const all = { solid: out.mid, paved: null, panel: null, shadow: null };
        for (let i = decks.qStart[q]; i < decks.qStart[q + 1]; i++) {
          for (const step = buildDeck(all, world, data, i, { rich: false, tops: false }); !step.next().done;) yield;
        }
        yield* furnish(rec, p.qStart[q], p.qStart[q + 1], true, block, out.stand, null, due);
        for (const k of mastsAt.get(`${tile.key}.${q}`) || []) {
          block.add('mast', masts[k].x, masts[k].y, masts[k].z, masts[k].heading, { light: 0 });
          stand(out.stand, 'mast', masts[k].x, masts[k].y, masts[k].z, masts[k].heading);
        }
        yield* flush(out, parts[q], 0);
      }
      yield;
      // Nothing yields from here on.
      rec.lod1 = parts;
      kept = true;
      rec.block = props.add(block.finish(tile));
      rec.glow = glow.add(world, rec.lamps.list);
      far.set(tile.ix, tile.iz, true);
      swap(rec);
      if (rec.poles.list.length) askLines();
    } finally {
      for (const ids of parts) {
        giveBack(ids);
        building.delete(ids);
      }
      if (!kept) for (const ids of parts) release(ids);
    }
  }

  function* quadJob(rec, q) {
    const ids = nothing();
    let kept = false;
    building.add(ids);
    try {
      const block = yield* buildQuadrant(rec, q, ids);
      if (rec.tile.qlod[q] !== 0) return;
      ids.pending = block;
      rec.quads[q] = ids;
      kept = true;
      swap(rec);
    } finally {
      giveBack(ids);
      building.delete(ids);
      if (!kept) release(ids);
    }
  }

  function askLines() {
    if (linesAsked || disposed) return;
    linesAsked = true;
    ctx.scheduler.add(linesJob, { priority: 2, label: 'streets.lines' });
  }

  /** The power lines between the poles of all streamed tiles, in one piece; the cross-arms turn across them. */
  function* linesJob() {
    linesAsked = false;                             // what changes from here on asks for the next job
    const poles = [];
    for (const rec of records.values()) {
      if (rec.lod1) rec.poles.xz.forEach(([x, z], k) => poles.push({ rec, k, x, z, y: rec.poles.y[k] }));
    }
    const xz = poles.flatMap((p) => [p.x, p.z]);
    const due = pacer();
    const blocked = new Set();
    for (let i = 0; i < poles.length; i++) {
      for (let j = i + 1; j < poles.length; j++) {
        const length = Math.hypot(poles[i].x - poles[j].x, poles[i].z - poles[j].z);
        if (length > USUAL && length <= REACH && !clearSpan(ctx.world, poles[i], poles[j])) blocked.add(i * 65536 + j);
        if (due()) yield;
      }
    }
    if (disposed) return;
    const spans = linkPoles(xz, (i, j) => !blocked.has(Math.min(i, j) * 65536 + Math.max(i, j)));
    const heading = armHeadings(xz, spans).map((h, i) => h ?? poles[i].rec.poles.heading[poles[i].k]);
    const w = new Writer('wire');
    for (const [a, b] of spans) {
      const at = (n, side) => [poles[n].x + Math.cos(heading[n]) * 0.85 * side, poles[n].y, poles[n].z + Math.sin(heading[n]) * 0.85 * side];
      const same = Math.cos(heading[a] - heading[b]) > 0 ? 1 : -1;
      const length = Math.hypot(poles[a].x - poles[b].x, poles[a].z - poles[b].z);
      for (const side of [-1, 0, 1]) wire(w, hang(at(a, side), at(b, side * same), sagOf(length), length > 80 ? 14 : 8), 0.007);
      if (due()) yield;
    }
    if (disposed) return;
    for (const step = batches.wire.addSteps(w.take()); ;) {
      const r = step.next();
      if (r.done) {
        const old = lines.wire;
        lines = { wire: r.value === null ? [] : [r.value] };
        for (const id of old) batches.wire.remove(id);
        for (const id of lines.wire) batches.wire.show(id, true);
        break;
      }
      yield;
      if (disposed) return;
    }
    poles.forEach(({ rec, k }, n) => {
      if (rec.poles.heading[k] === heading[n]) return;
      rec.poles.heading[k] = heading[n];
      const list = rec.block && rec.block.lists.find((l) => l.model === 'powerPole');
      if (!list) return;
      list.data[k * STRIDE + FIELD.SIN] = Math.sin(heading[n]);
      list.data[k * STRIDE + FIELD.COS] = Math.cos(heading[n]);
      props.dirty = true;
    });
  }

  // --- swaps ------------------------------------------------------------------------------

  const show = (ids, on) => {
    for (const name of LAYERS) if (name !== 'shadow') for (const id of ids[name]) batches[name].show(id, on);
  };

  /** A quadrant shows its LOD0 once that and the LOD1 of its tile are in (S5). */
  function swap(rec) {
    if (!rec.lod1) return;
    for (let q = 0; q < 4; q++) {
      const quad = rec.quads[q];
      for (const id of rec.lod1[q].mid) batches.mid.show(id, !quad);
      if (!quad || !quad.pending) continue;
      show(quad, true);
      roads.cover(`${rec.tile.key}.${q}`, true);
      quad.block = props.add(quad.pending);
      quad.pending = null;
    }
    casters(rec);
    standing(rec);
  }

  /** Of the furniture of whole tiles, lamps above all, only what lies within the reach of its models goes to the GPU: the ring is larger. */
  function standing(rec) {
    if (!rec.lod1) return;
    const { elements: e } = ctx.camera.matrixWorld;
    for (let q = 0; q < 4; q++) {
      const part = rec.lod1[q];
      const r = rec.rects[q];
      const on = rectDistance(e[12], e[14], r.x0, r.z0, r.x1, r.z1) <= (rec.rails[q] ? MODELS.mast.farTo : MODELS.lamp.farTo) * knobs.far * trimmed;
      if (part.standing === on) continue;
      part.standing = on;
      for (const id of part.stand) batches.stand.show(id, on);
    }
  }

  function casters(rec) {
    if (!batches.shadow) return;
    const reach = ctx.config.knobs.shadowDistance + CAST_BEYOND;
    const { x, z } = ctx.stream.focus;
    for (let q = 0; q < 4; q++) {
      const quad = rec.quads[q];
      if (!quad) continue;
      const r = rec.rects[q];
      const on = !!rec.lod1 && rectDistance(x, z, r.x0, r.z0, r.x1, r.z1) <= reach;
      if (quad.casting === on) continue;
      quad.casting = on;
      for (const id of quad.shadow) batches.shadow.show(id, on);
    }
  }

  // --- events -----------------------------------------------------------------------------

  function onEnter({ tile }) {
    const rec = { tile, lod1: null, quads: [null, null, null, null], rects: [0, 1, 2, 3].map((q) => quadRect(tile, q)), rails: [0, 1, 2, 3].map((q) => mastsAt.has(`${tile.key}.${q}`)), lamps: null, block: null, glow: null };
    records.set(tile.key, rec);
    const { focus } = ctx.stream;
    const close = rectDistance(focus.x, focus.z, tile.x0, tile.z0, tile.x1, tile.z1) <= ctx.config.knobs.lod0Radius;
    ctx.scheduler.add(() => tileJob(rec), { priority: close ? 1 : 2, tile, label: 'streets.tile' });
  }

  function onLod({ tile, q, lod }) {
    const rec = records.get(tile.key);
    if (lod === 0) {
      ctx.scheduler.add(() => quadJob(rec, q), { priority: 1, tile, q, label: 'streets.quad' });
      return;
    }
    release(rec.quads[q]);
    rec.quads[q] = null;
    roads.cover(`${tile.key}.${q}`, false);
    swap(rec);
  }

  function onExit({ tile }) {
    const rec = records.get(tile.key);
    if (!rec) return;
    records.delete(tile.key);
    for (const ids of rec.quads) release(ids);
    for (let q = 0; q < 4; q++) roads.cover(`${tile.key}.${q}`, false);
    if (rec.lod1) for (const ids of rec.lod1) release(ids);
    if (rec.block) props.remove(rec.block);
    if (rec.lod1 && rec.poles.list.length) askLines();
    if (rec.lamps) version++;
    glow.remove(rec.glow);
    far.set(tile.ix, tile.iz, false);
    real.touch();
  }

  // --- set-up -----------------------------------------------------------------------------

  function reach() {
    const { lod0Radius, lod1Radius } = ctx.config.knobs;
    shared.uStrStand.value.set(knobs.near * trimmed, knobs.far * trimmed);
    if (props) props.reach(knobs.near * trimmed, knobs.far * trimmed);
    shared.uStrReach.value.set(lod0Radius * 0.72, lod0Radius * 0.95, lod1Radius * 0.75, lod1Radius);
  }

  function build() {
    const { gfx, world, systems, config } = ctx;
    const low = config.quality === 'low';
    const solid = solidMaterial(ctx, shared, knobs.detail);
    materials = {
      paved: systems.terrain ? systems.terrain.surfaceMaterial(null) : gfx.registerMaterial(gfx.litMaterial({ color: 0xb9b3a4, roughness: 0.9 })),
      solid,
      panel: panelMaterial(ctx, shared, knobs.detail),
      mark: markMaterial(ctx, shared, knobs.detail),
      wire: wireMaterial(ctx, shared),
      pool: poolMaterial(ctx, shared, low),
      shadow: solidMaterial(ctx, shared, 0, true),
      mid: solidMaterial(ctx, shared, 0, true),
      prop: propMaterial(ctx, shared, knobs.detail),
      glass: propMaterial(ctx, shared, knobs.detail, true),
      stand: propMaterial(ctx, shared, knobs.detail, false, true),
      road: roadMaterial(ctx, systems.terrain ? systems.terrain.surfaceMaterial('asphalt') : gfx.litMaterial({ color: 0x55565a, roughness: 0.9 })),
      glow: glowMaterial(ctx, shared, low),
      farPool: farPoolMaterial(ctx, shared, low),
    };
    materials.shadow.name = 'streets.shadow';
    materials.gutter = materials.mark;
    batches = {};
    const orders = { panel: 25, gutter: gfx.layers.DECAL - 1, mark: gfx.layers.DECAL, wire: 27, pool: 13 };
    for (const [name, n] of Object.entries(knobs.room)) {
      if (!n) continue;
      const vertices = Math.ceil(n / 256) * 256;
      const b = new Batch(`streets.${name}`, materials[name], { pieces: 64, vertices, indices: Math.ceil((vertices * (INDICES[name] || 1.5)) / 512) * 512, casts: name === 'shadow' });
      b.mesh.renderOrder = orders[name] || 0;
      batches[name] = b;
      root.add(b.mesh);
      if (name === 'shadow') onlyShadow(b.mesh, gfx.lights.sun.shadow);
    }
    props = new PropMeshes(root, materials, knobs, capacities(world, knobs, config.knobs));
    glow = new Glow(root, materials, knobs.glow, shared.uStrReach);
    far = new FarLamps(world);
    materials.farLamps = farLampMaterial(ctx, shared, far.mask, low);
    roads = new FarRoads(ctx, root, materials.road);
    real = new RealLights(ctx, shared.uStrReal, config.knobs.pointLights);
  }

  // --- answers ----------------------------------------------------------------------------

  /** Lamp heads within r metres of a point among the streamed tiles. */
  function lampsNear(x, z, r, out = []) {
    out.length = 0;
    for (const { lamps, tile } of records.values()) {
      if (!lamps || rectDistance(x, z, tile.x0, tile.z0, tile.x1, tile.z1) > r + 2) continue;
      for (const l of lamps.list) if (Math.hypot(l.x - x, l.z - z) <= r) out.push(l);
    }
    return out;
  }

  /**
   * All that gives light within r metres of a point among the streamed tiles: lamp heads, every lens of the signals, the lit
   * panels of shelters. `on` of each is brought up to date.
   */
  function lightsNear(x, z, r, out = []) {
    out.length = 0;
    const { night } = ctx.env;
    const bits = (ref) => signals.bits(ref);
    for (const { lights, tile } of records.values()) {
      if (!lights || rectDistance(x, z, tile.x0, tile.z0, tile.x1, tile.z1) > r + 3) continue;
      for (const l of lights) if (Math.hypot(l.x - x, l.z - z) <= r) out.push(refresh(l, night, bits));
    }
    return out;
  }

  /** Breaches of the hand-over in what is drawn now; empty when all is well. */
  function check() {
    const bad = [];
    for (const key of ctx.stream.active.keys()) if (!records.has(key)) bad.push(`${key}: no record`);
    const used = {};
    const own = (ids) => {
      for (const name of [...LAYERS, 'mid']) if (ids[name]) used[name] = (used[name] || 0) + ids[name].length;
    };
    for (const ids of building) own(ids);
    own(lines);
    for (const rec of records.values()) {
      const { key } = rec.tile;
      if (!ctx.stream.active.has(key)) bad.push(`${key}: left behind`);
      if ((far.data[rec.tile.iz * ctx.world.tilesX + rec.tile.ix] > 0) !== !!rec.lod1) bad.push(`${key}: mask of the far lamps`);
      if (rec.lod1) rec.lod1.forEach(own);
      for (let q = 0; q < 4; q++) {
        const quad = rec.quads[q];
        if (quad) own(quad);
        if (quad && rec.tile.qlod[q] !== 0) bad.push(`${key}.${q}: stale LOD0`);
        const states = quad ? LAYERS.filter((n) => n !== 'shadow').flatMap((n) => quad[n].map((id) => batches[n].live.get(id).visible)) : [];
        if (states.some((v) => v !== !!rec.lod1)) bad.push(`${key}.${q}: LOD0 ${rec.lod1 ? 'hidden' : 'without its LOD1'}`);
        if (rec.lod1 && rec.lod1[q].mid.some((id) => batches.mid.live.get(id).visible === !!quad)) bad.push(`${key}.${q}: LOD1 with LOD0 ${!!quad}`);
      }
    }
    for (const [name, b] of Object.entries(batches)) if ((used[name] || 0) !== b.live.size) bad.push(`${name}: ${b.live.size} pieces, ${used[name] || 0} owned`);
    return bad;
  }

  function count() {
    const out = { tiles: 0, quads: 0, lamps: 0, props: props.count(), glow: { used: glow.slots.used, dropped: glow.slots.dropped }, far: far.points ? far.points.geometry.attributes.position.count : 0 };
    for (const rec of records.values()) {
      if (rec.lod1) out.tiles++;
      if (rec.lamps) out.lamps += rec.lamps.list.length;
      out.quads += rec.quads.filter(Boolean).length;
    }
    for (const [name, b] of Object.entries(batches)) out[name] = b.count();
    return out;
  }

  return {
    id: 'streets',

    async init() {
      const { world, events, debug, config, gfx } = ctx;
      knobs = KNOBS[config.quality];
      const data = await ctx.scheduler.add(() => detailData(), { priority: 1, label: 'streets.detail' });
      if (disposed) return;
      detail = detailTexture(data, knobs.anisotropy);
      atlas = signTexture(knobs.atlas, knobs.anisotropy);
      gfx.track('streets.detail', (DETAIL_SIZE * DETAIL_SIZE * 4 * 4) / 3);
      gfx.track('streets.atlas', (knobs.atlas * knobs.atlas * 4 * 4) / 3);
      shared = sharedUniforms(ctx, detail, atlas);
      reach();
      signals = new SignalStates(ctx);
      masts = mastsOf(world);
      mastsAt = new Map();
      masts.forEach((m, k) => {
        const t = world.tileAt(m.x, m.z);
        const x0 = world.bounds.xMin + t.ix * world.tileSize;
        const z0 = world.bounds.zMin + t.iz * world.tileSize;
        const key = `${t.ix}_${t.iz}.${(m.x >= x0 + world.tileSize / 2 ? 1 : 0) + (m.z >= z0 + world.tileSize / 2 ? 2 : 0)}`;
        if (!mastsAt.has(key)) mastsAt.set(key, []);
        mastsAt.get(key).push(k);
      });
      build();
      ctx.scene.add(root);
      stay(root);

      events.on('tile:enter', onEnter);
      events.on('quad:lod', onLod);
      events.on('tile:exit', onExit);
      const { farRank } = knobs;
      ctx.scheduler.add(() => roads.build(), { priority: 2, label: 'streets.roads' }).catch(() => {});
      ctx.scheduler.add(() => farLamps(world, farRank), { priority: 3, label: 'streets.farLamps' }).then((found) => {
        if (found && !disposed) far.fill(root, materials.farLamps, found);
      }, () => {});
      events.on('quality:change', ({ quality, prev }) => {
        if ((quality === 'low') !== (prev === 'low')) return;                      // core re-creates us then
        knobs = KNOBS[quality];
        reach();
        // The old variant of the paving goes on working; the new tier has one of its own.
        if (ctx.systems.terrain) {
          const next = ctx.systems.terrain.surfaceMaterial(null);
          materials.paved.dispose();
          materials.paved = next;
          batches.paved.mesh.material = next;
        }
      });

      ctx.i18n?.register('knobs', { en: { name: { 'streets-reach': 'Reach of street furniture' } }, pt: { name: { 'streets-reach': 'Alcance do mobiliário urbano' } } });
      unregister = gfx.knobs?.register({
        id: 'streets.reach', system: 'streets', label: 'knobs.name.streets-reach', levels: ['full', 'less', 'least'].map((w) => 'knobs.level.' + w),
        start: { medium: 0, high: 0, ultra: 0 }, saves: [null, { triangles: 12000, calls: 3, share: 0.015 }, { triangles: 8000, calls: 3, share: 0.01 }],
        apply(level) {
          trimmed = [1, 0.7, 0.45][level];
          reach();
        },
      });
      debug.register('streets.count', count);
      debug.register('streets.check', check);
      debug.register('streets.show', (name, on = true) => {
        if (name === undefined) return (root.visible = true);
        if (typeof name === 'boolean') return (root.visible = name);
        if (name === 'roads') return (roads.batch ? (roads.batch.mesh.layers.set(on ? 0 : 31), !!on) : false);
        if (name === 'props') {
          root.children.filter((o) => o.isInstancedMesh).forEach((o) => o.layers.set(on ? 0 : 31));
          return on;
        }
        if (!batches[name]) throw new RangeError(`streets.show: true, false, 'props' or one of ${Object.keys(batches).join(', ')}`);
        if (on) layerOff.delete(name);
        else layerOff.add(name);
        batches[name].mesh.visible = !!on;
        return !!on;
      });
      debug.register('streets.gain', (pool = 1, halo = 1, walls = 1, heads = 1, lights = 1) => {
        shared.uStrGain.value.set(pool, halo, walls, heads);
        real.gain = lights;
      });
      debug.register('streets.signal', (signal, group = 0) => signals.state(signal, group));
      debug.register('streets.lamps', (x, z, r = 40) => lampsNear(x, z, r).map((l) => ({ ...l })));
    },

    preRender() {
      if (!props) return;
      const { camera, renderer, env, systems, time, config } = ctx;
      for (const rec of records.values()) {
        casters(rec);
        standing(rec);
      }
      const height = Math.max(2, renderer.domElement.height);
      shared.uStrPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
      live.water = systems.ocean || null;
      props.update(camera, live);
      roads.update(camera, config.knobs.lod1Radius);
      glow.update(env.night, camera);
      far.update(env.night);
      if (ctx.game?.phase === 'play') for (const name in batches) if (name !== 'shadow' && !layerOff.has(name)) batches[name].settle(camera, MIRRORED.has(name));
      if (!(env.night > 0.05)) batches.pool.mesh.visible = false;
      else if (ctx.game?.phase !== 'play') batches.pool.mesh.visible = !layerOff.has('pool');
      real.update(records.values(), env.night, time.realDt);
    },

    lightsNear,
    /** Grows whenever lights have come or gone (their `on` changes all the time). */
    get lightsVersion() { return version; },
    lampsNear,
    /** State name of a phase group, from `traffic` or the built-in cycle. */
    signalState: (signal, group) => signals.state(signal, group),
    check,
    count,

    dispose() {
      disposed = true;
      unregister?.();
      if (props) {
        for (const rec of [...records.values()]) onExit(rec);
        release(lines);
        real.release();
        props.dispose();
        glow.dispose();
        far.dispose();
        roads.dispose();
        for (const b of Object.values(batches)) b.dispose();
        for (const m of Object.values(materials)) m.dispose();
      }
      for (const [name, t] of [['detail', detail], ['atlas', atlas]]) {
        if (!t) continue;
        t.dispose();
        ctx.gfx.untrack(`streets.${name}`);
      }
      ctx.scene.remove(root);
      root.clear();
    },
  };
}
