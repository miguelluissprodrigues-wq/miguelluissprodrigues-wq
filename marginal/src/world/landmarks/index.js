/**
 * landmarks: hand-made models of the coast's landmarks and of the invented venues (DESIGN 5.7, 6; GAME_DESIGN 9).
 * Documentation: docs/systems/landmarks.md.
 *
 * Draws the `bld` records that `buildings` skips (flags landmark and venue), the venue props (terrace tables, Nigel's boat),
 * the far silhouettes and beams of the lighthouses and the light of the breakwater. Walls are solid through the prisms of `physics`; for the heavy
 * things in the yards of the venues it asks `physics` for one fixed body a venue (`solids`).
 *
 * Public API: `get(id)`, `venue(anchorId)`, `solids(anchorId)`, `label(id)`, `list()`, `ownsProp(type, ref, x, z, heading)`, `count()`, `check()`.
 * Events consumed: tile:enter, quad:lod, tile:exit, quality:change. Emits none. Tier knobs: `KNOBS`, plus core's rings and
 * `shadowDistance`.
 */
import { CanvasTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, SRGBColorSpace } from 'three';
import { rectDistance } from '../stream.js';
import { Batch } from '../buildings/batch.js';
import { onlyShadow } from '../buildings/culling.js';
import { geometryOf, shadowPiece } from './pieces.js';
import { LAMP, LIGHTS, farLight } from './forts.js';
import { Kit } from './kit.js';
import { Shine } from './lights.js';
import { surfaceMaterial } from './material.js';
import { rehearse } from './registry.js';
import { ATLAS, drawSigns } from './signs.js';
import { boundsOf, crossesBerth, itemsOf, recordBox, siteOf, siteSteps, solidsOf, venueOf } from './site.js';

/** near: detail of LOD0 models (LOD1 is always 0); room: buffers for the fullest place of the real world; glows shown at once. */
const KNOBS = {
  low: { near: 1, fine: false, glows: 60, room: { vertices: 56e3, indices: 96e3 }, shade: null },
  medium: { near: 1, fine: true, glows: 120, room: { vertices: 62e3, indices: 106e3 }, shade: { vertices: 26e3, indices: 44e3 } },
  high: { near: 2, fine: true, glows: 160, room: { vertices: 74e3, indices: 126e3 }, shade: { vertices: 30e3, indices: 50e3 } },
  ultra: { near: 2, fine: true, glows: 200, room: { vertices: 82e3, indices: 138e3 }, shade: { vertices: 32e3, indices: 54e3 } },
};
const PIECES = 96;
const ROUND = 128;                                  // ranges of the buffers are multiples of so many vertices
const CAST_BEYOND = 100;                            // metres past the shadow distance (DESIGN 4.4)
const TRIMMED = [Infinity, 110, 45];                // knob `landmarks.detail`: metres to a quadrant within which its LOD0 models are shown
const LAMP_REACH = 80;                              // metres within which the nearest lamp gets a real light

const STRINGS = {
  en: { knob: 'Detail of landmarks', kind: { cape: 'Cape', beach: 'Beach', fort: 'Fort', lighthouse: 'Lighthouse', park: 'Park', station: 'Station', viewpoint: 'Viewpoint', harbour: 'Harbour', casino: 'Casino', hotel: 'Hotel', hospital: 'Hospital', shopping: 'Shopping centre', circuit: 'Autódromo', church: 'Church', market: 'Market', stadium: 'Stadium' } },
  pt: { knob: 'Pormenor dos monumentos', kind: { cape: 'Cabo', beach: 'Praia', fort: 'Forte', lighthouse: 'Farol', park: 'Parque', station: 'Estação', viewpoint: 'Miradouro', harbour: 'Porto', casino: 'Casino', hotel: 'Hotel', hospital: 'Hospital', shopping: 'Centro comercial', circuit: 'Autódromo', church: 'Igreja', market: 'Mercado', stadium: 'Estádio' } },
};

/** @param {object} ctx */
export default function create(ctx) {
  const root = new Group();
  root.name = 'landmarks';
  const records = new Map();                        // tile key → { tile, items, lod1, quads }
  const boxes = new Map();                          // landmark id → { [record key]: recordBox }
  const boats = new Map();                          // '<tile>.<item>' → { mesh, pose, lamps }
  const yards = new Map();                          // '<tile>.<q>' → fixed bodies of the yards in it
  let main = null;
  let shade = null;
  let shadowMaterial = null;
  let shine = null;
  let material = null;
  let atlas = null;
  let knobs = null;
  let lighthouses = [];                             // far silhouettes: { id, x, y, z, piece, …LIGHTS row }
  let lamp = null;                                  // handle of the core light pool
  let lampTimer = 0;
  let stale = true;                                 // the glows need collecting again
  let trim = 0;                                     // level of the knob
  let unregister = null;
  let worst = { ms: 0, slice: 0, key: '' };
  let disposed = false;

  // --- resources -------------------------------------------------------------------------

  function signs() {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS.w;
    canvas.height = ATLAS.h;
    drawSigns(canvas.getContext('2d'));
    const t = new CanvasTexture(canvas);
    t.flipY = false;
    t.colorSpace = SRGBColorSpace;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.anisotropy = knobs.fine ? 4 : 1;
    ctx.gfx.track('landmarks.signs', Math.round(ATLAS.w * ATLAS.h * 4 * 1.333));
    return t;
  }

  /** The page's own lettering arrives late or never: paint again when it has, once, then let the canvas go. */
  function letter() {
    const { fonts } = document;
    const free = () => {
      if (disposed || !atlas) return;
      atlas.onUpdate = () => {
        atlas.onUpdate = null;
        const c = atlas.image;
        atlas.source.data = null;
        c.width = 0;
        c.height = 0;
      };
      atlas.needsUpdate = true;
    };
    const again = () => {
      if (disposed || !atlas || !atlas.image) return;
      drawSigns(atlas.image.getContext('2d'));
      free();
    };
    if (!fonts || !fonts.load) { free(); return; }
    let timer = 0;
    const late = new Promise((done) => { timer = setTimeout(done, 1500); });
    Promise.race([fonts.load('700 40px "Barlow Condensed"'), late]).then(again, again).finally(() => clearTimeout(timer));
  }

  function resources() {
    knobs = KNOBS[ctx.config.quality] || KNOBS.high;
    main = new Batch('landmarks.main', material, { pieces: PIECES, round: ROUND, ...knobs.room });
    root.add(main.mesh);
    if (knobs.shade && ctx.config.knobs.shadowDistance > 0) {
      shade = new Batch('landmarks.shadow', shadowMaterial, { pieces: PIECES, round: ROUND, ...knobs.shade, casts: true });
      onlyShadow(shade.mesh, ctx.gfx.lights.sun.shadow);
      root.add(shade.mesh);
    }
    shine = new Shine(ctx, knobs.glows);
    root.add(shine.mesh);
    lighthouses = [];
    const { landmarks } = ctx.world.places;
    for (const [id, row] of Object.entries(LIGHTS)) {
      const i = landmarks.index.get(id);
      if (i === undefined) continue;
      const [x, z] = [landmarks.xz[2 * i], landmarks.xz[2 * i + 1]];
      const kit = new Kit({ x, y: row.foot, z, heading: 0 }, { detail: 0 });
      for (const _ of farLight(kit, id, row.foot)) { /* one small model */ }
      lighthouses.push({ id, ...row, x, y: row.top + LAMP, z, piece: put(main, kit.take()) });
    }
    lighthouses.forEach((l) => main.show(l.piece, !standing(l)));
    stale = true;
  }

  /** At once, for the few pieces that are there before the first tile. */
  function put(batch, piece) {
    const steps = batch.addSteps(piece);
    for (;;) {
      const { value, done } = steps.next();
      if (done) return value;
    }
  }

  function dropResources() {
    if (main) main.dispose();
    if (shade) shade.dispose();
    if (shine) shine.dispose();
    main = null;
    shade = null;
    shine = null;
  }

  // --- building --------------------------------------------------------------------------

  /** One item at a level of detail → `{ main, shade, lamps, lights }`; yields between the parts of the model. */
  function* build(rec, item, detail, into) {
    const { build: make, site } = yield* siteSteps(ctx.world, rec.tile.data, item);
    yield;
    site.furnish = !ctx.systems.streets;             // `streets` draws every table of the data; without it they are ours
    const kit = new Kit(site.frame, { detail });
    for (const _ of make(kit, site)) yield;
    const piece = kit.take();
    if (item.kind === 'landmark') {
      if (!boxes.has(item.id)) boxes.set(item.id, {});
      boxes.get(item.id)[rec.tile.key + '.' + item.key] = recordBox(site);
    }
    yield;
    if (!piece) return;
    const [seen, dark] = [main, shade];             // a change of tier puts others in their place
    const out = { batch: seen, main: null, shade: null, lamps: piece.lamps, lights: detail ? site.lights : [] };
    into.push(out);
    out.main = yield* seen.addSteps(piece);
    if (!dark || !detail) return;
    yield;
    const proxy = shadowPiece(piece);
    yield;
    out.shade = yield* dark.addSteps(proxy);
  }

  function release(pieces) {
    if (!pieces) return;
    for (const p of pieces) {
      if (p.batch !== main) continue;               // of a tier that is gone, with its buffers
      main.remove(p.main);
      if (shade) shade.remove(p.shade);
    }
    stale = true;
  }

  function* timed(gen, key) {
    let total = 0;
    let slice = 0;
    try {
      for (;;) {
        const t = performance.now();
        const { done } = gen.next();
        const d = performance.now() - t;
        total += d;
        slice = Math.max(slice, d);
        if (done) break;
        yield;
      }
    } finally {
      gen.return();
    }
    if (slice > worst.slice) worst = { ms: Math.round(total * 10) / 10, slice: Math.round(slice * 10) / 10, key };
  }

  function* tileJob(rec, turn) {
    const parts = [[], [], [], []];
    let kept = false;
    try {
      for (const item of rec.items) {
        if (item.kind === 'boat') {
          yield* boatJob(rec, item);
          continue;
        }
        yield* build(rec, item, 0, parts[item.q]);
        yield;
      }
      if (turn !== rec.turn1) return;
      const old = rec.lod1;
      rec.lod1 = parts;                             // nothing yields from here on
      kept = true;
      if (old) old.forEach(release);
      swap(rec);
    } finally {
      if (!kept) parts.forEach(release);
    }
  }

  function* quadJob(rec, q, turn) {
    const pieces = [];
    let kept = false;
    try {
      for (const item of rec.items) {
        if (item.q !== q || item.kind === 'boat') continue;
        yield* build(rec, item, knobs.near, pieces);
        yield;
      }
      if (turn !== rec.turn[q] || rec.tile.qlod[q] !== 0) return;
      release(rec.quads[q]);
      rec.quads[q] = pieces;
      kept = true;
      swap(rec);
    } finally {
      if (!kept) release(pieces);
    }
  }

  /** The boat moves, so it is a mesh of its own; the same model at every distance. */
  function* boatJob(rec, item) {
    const key = rec.tile.key + '.' + item.key;
    if (boats.has(key)) return;
    const { build: make, site, pose } = siteOf(ctx.world, rec.tile.data, item);
    const kit = new Kit(site.frame, { detail: knobs.near });
    for (const _ of make(kit, site)) yield;
    const piece = kit.take();
    const mesh = new Mesh(geometryOf(piece), material);
    mesh.name = 'landmarks.boat';
    mesh.position.set(pose.x, pose.y, pose.z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = -pose.heading;
    mesh.castShadow = !!shade;
    mesh.receiveShadow = true;
    root.add(mesh);
    boats.set(key, { mesh, pose, local: piece.lamps, tile: rec.tile.key });
    stale = true;
  }

  // --- what is solid in the yards ----------------------------------------------------------

  /** While a quadrant is near, its venues have a body: one a venue, made by `physics`. */
  function fence(rec, q) {
    const key = rec.tile.key + '.' + q;
    const { physics } = ctx.systems;
    if (yards.has(key) || !physics?.createBody) return;
    const bodies = [];
    for (const id of new Set(rec.items.filter((i) => i.kind === 'venue' && i.q === q).map((i) => i.id))) {
      const boxes = solidsOf(ctx.world, id);
      if (!boxes.length) continue;
      const { x, y, z } = ctx.world.anchor(id);
      const { ColliderDesc } = physics.RAPIER;
      const colliders = boxes.map((b) => ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2).setTranslation(b.x - x, b.y - y, b.z - z)
        .setRotation({ x: 0, y: Math.sin(-b.heading / 2), z: 0, w: Math.cos(b.heading / 2) }));
      bodies.push(physics.createBody({ kind: 'prop', type: 'fixed', x, y, z, colliders, tag: { kind: 'static', source: 'venue', type: -1 } }));
    }
    yards.set(key, bodies);
  }

  function unfence(key) {
    for (const body of yards.get(key) || []) ctx.systems.physics?.removeBody(body);
    yards.delete(key);
  }

  function dropBoats(tileKey) {
    for (const [key, b] of boats) {
      if (tileKey && b.tile !== tileKey) continue;
      b.mesh.geometry.dispose();
      root.remove(b.mesh);
      boats.delete(key);
      stale = true;
    }
  }

  // --- swaps -----------------------------------------------------------------------------

  /** Is the near or LOD1 model of a lighthouse in the scene? */
  const standing = (l) => {
    const at = ctx.world.tileAt(l.x, l.z);
    const rec = records.get(ctx.world.tileKey(at.ix, at.iz));
    return !!(rec && rec.lod1);
  };

  /** Does the knob let the finer models of a quadrant show? With 10 m of play, so that nothing flickers at the border. */
  function close(rec, q) {
    if (!trim) return true;
    const r = ctx.stream.quadRect(rec.tile, q);
    const { x, z } = ctx.stream.focus;
    return rectDistance(x, z, r.x0, r.z0, r.x1, r.z1) <= TRIMMED[trim] + (rec.fine[q] ? 10 : 0);
  }

  /** The player has moved, or the knob: swap where it matters. */
  function retrim(rec) {
    if (!rec.lod1) return;
    for (let q = 0; q < 4; q++) {
      if (rec.quads[q] && rec.fine[q] !== close(rec, q)) {
        swap(rec);
        return;
      }
    }
  }

  function swap(rec) {
    if (!rec.lod1) return;
    for (let q = 0; q < 4; q++) {
      if (rec.quads[q] && rec.tile.qlod[q] !== 0) {
        release(rec.quads[q]);
        rec.quads[q] = null;
      }
      const quad = rec.quads[q];
      rec.fine[q] = !!quad && close(rec, q);
      for (const p of rec.lod1[q]) main.show(p.main, !rec.fine[q]);
      if (quad) for (const p of quad) main.show(p.main, rec.fine[q]);
    }
    for (const l of lighthouses) main.show(l.piece, !standing(l));
    casters(rec);
    stale = true;
  }

  function casters(rec) {
    if (!shade) return;
    const reach = ctx.config.knobs.shadowDistance + CAST_BEYOND;
    const { x, z } = ctx.stream.focus;
    for (let q = 0; q < 4; q++) {
      const quad = rec.quads[q];
      if (!quad || !quad.length) continue;
      const r = ctx.stream.quadRect(rec.tile, q);
      const on = !!rec.lod1 && rec.fine[q] && rectDistance(x, z, r.x0, r.z0, r.x1, r.z1) <= reach;
      for (const p of quad) if (p.shade !== null) shade.show(p.shade, on);
    }
  }

  function queueTile(rec) {
    const { tile } = rec;
    const { focus } = ctx.stream;
    const close = rectDistance(focus.x, focus.z, tile.x0, tile.z0, tile.x1, tile.z1) <= ctx.config.knobs.lod0Radius;
    const turn = ++rec.turn1;
    ctx.scheduler.add(() => timed(tileJob(rec, turn), tile.key + ' lod1'), { priority: close ? 1 : 2, tile, label: 'landmarks.tile' });
  }

  function queueQuad(rec, q) {
    const turn = ++rec.turn[q];
    ctx.scheduler.add(() => timed(quadJob(rec, q, turn), `${rec.tile.key}.${q} lod0`), { priority: 1, tile: rec.tile, q, label: 'landmarks.quad' });
  }

  // --- events ----------------------------------------------------------------------------

  function onEnter({ tile }) {
    const items = itemsOf(ctx.world, tile.data);
    if (!items.length) return;
    const rec = { tile, items, lod1: null, quads: [null, null, null, null], fine: [false, false, false, false], turn: [0, 0, 0, 0], turn1: 0 };
    records.set(tile.key, rec);
    queueTile(rec);
  }

  function onLod({ tile, q, lod }) {
    const rec = records.get(tile.key);
    if (!rec || !rec.items.some((i) => i.q === q && i.kind !== 'boat')) return;
    if (lod === 0) {
      fence(rec, q);
      queueQuad(rec, q);
      return;
    }
    unfence(tile.key + '.' + q);
    rec.turn[q]++;
    if (rec.lod1) swap(rec);
    else {
      release(rec.quads[q]);
      rec.quads[q] = null;
    }
  }

  function onExit({ tile }) {
    const rec = records.get(tile.key);
    if (!rec) return;
    records.delete(tile.key);
    rec.quads.forEach(release);
    if (rec.lod1) rec.lod1.forEach(release);
    dropBoats(tile.key);
    for (let q = 0; q < 4; q++) unfence(tile.key + '.' + q);
    for (const l of lighthouses) main.show(l.piece, !standing(l));
    stale = true;
  }

  /** A change between medium, high and ultra: new buffers, everything built again. */
  function onQuality() {
    dropBoats();
    dropResources();
    const live = [...records.values()];
    for (const rec of live) {
      rec.lod1 = null;
      rec.quads = [null, null, null, null];
    }
    resources();
    for (const rec of live) {
      queueTile(rec);
      for (let q = 0; q < 4; q++) if (rec.tile.qlod[q] === 0) queueQuad(rec, q);
    }
  }

  // --- every frame -----------------------------------------------------------------------

  /** Glows of what is shown, nearest first. */
  function collect() {
    stale = false;
    const { x, z } = ctx.stream.focus;
    const lamps = [];
    const lights = [];
    for (const rec of records.values()) {
      if (!rec.lod1) continue;
      for (let q = 0; q < 4; q++) {
        for (const p of rec.fine[q] ? rec.quads[q] : rec.lod1[q]) {
          lamps.push(...p.lamps);
          lights.push(...p.lights);
        }
      }
    }
    for (const b of boats.values()) {
      const [c, s] = [Math.cos(b.pose.heading), Math.sin(b.pose.heading)];
      for (const l of b.local) lamps.push({ ...l, x: b.pose.x + l.x * c - l.z * s, y: b.pose.y + l.y, z: b.pose.z + l.x * s + l.z * c });
    }
    const far = (l) => (l.x - x) ** 2 + (l.z - z) ** 2;
    lamps.sort((a, b) => far(a) - far(b));
    shine.set(lighthouses, lamps.slice(0, knobs.glows));
    shine.lights = lights;
  }

  /** The nearest venue lamp gets a real light of the core pool; the rest are glow only. */
  function lampLight() {
    if (!lamp) return;
    const { night } = ctx.env;
    let best = null;
    let d = LAMP_REACH ** 2;
    if (night > 0.05) {
      const p = ctx.camera.position;
      for (const l of shine.lights) {
        const e = (l.x - p.x) ** 2 + (l.y - p.y) ** 2 + (l.z - p.z) ** 2;
        if (e < d) { d = e; best = l; }
      }
    }
    if (best) {
      lampAt.position.x = best.x; lampAt.position.y = best.y; lampAt.position.z = best.z;
      lampAt.color.r = best.color[0]; lampAt.color.g = best.color[1]; lampAt.color.b = best.color[2];
      // A third of what the models ask for: the night is exposed so that street lamps read, and white walls burned out.
      lampAt.intensity = best.intensity * 0.35 * Math.min(1, night * 1.6) * Math.min(1, (LAMP_REACH - Math.sqrt(d)) / 20);
      lampAt.distance = best.distance;
    } else lampAt.intensity = 0;
    lamp.set(lampAt);
  }
  const lampAt = { position: { x: 0, y: 0, z: 0 }, color: { r: 1, g: 1, b: 1 }, intensity: 0, distance: 10 };

  /** Nigel's boat rides the sea as it is drawn: height and tilt from bow, stern and beam. */
  function rock() {
    const { ocean } = ctx.systems;
    if (!ocean || !boats.size) return;
    const t = ctx.time.now;
    for (const { mesh, pose } of boats.values()) {
      const fx = Math.sin(pose.heading);
      const fz = -Math.cos(pose.heading);
      const bow = ocean.drawnHeightAt(pose.x + fx * 4.5, pose.z + fz * 4.5);
      const stern = ocean.drawnHeightAt(pose.x - fx * 4.5, pose.z - fz * 4.5);
      const right = ocean.drawnHeightAt(pose.x - fz * 1.6, pose.z + fx * 1.6);
      const left = ocean.drawnHeightAt(pose.x + fz * 1.6, pose.z - fx * 1.6);
      // Harbours lie still: a little swell of its own keeps a moored boat alive.
      mesh.position.y = pose.y + (bow + stern) / 2 + 0.025 * Math.sin(t * 0.9);
      mesh.rotation.x = Math.atan2(bow - stern, 9) * 0.8 + 0.006 * Math.sin(t * 0.7 + 1);
      mesh.rotation.z = Math.atan2(right - left, 3.2) * 0.6 + 0.018 * Math.sin(t * 1.1);
    }
  }

  // --- API -------------------------------------------------------------------------------

  /** Place, box and entrance of a landmark by id, or null. `exact` is false while its tile has never been loaded. */
  function get(id) {
    const { landmarks } = ctx.world.places;
    const i = landmarks.index.get(id);
    if (i === undefined) return null;
    const position = { x: landmarks.xz[2 * i], y: landmarks.y[i], z: landmarks.xz[2 * i + 1] };
    const kind = ctx.world.classes.landmarkKind[landmarks.kind[i]].name;
    const parts = Object.values(boxes.get(id) || {});
    if (!parts.length) {
      const r = landmarks.radius[i];
      const bounds = boundsOf([[position.x - r, position.z - r], [position.x + r, position.z + r]], position.y, position.y + 10);
      return { id, kind, position, bounds, entrance: { ...position, heading: 0 }, exact: false };
    }
    const bounds = boundsOf(parts.flatMap(({ bounds: b }) => [[b.min.x, b.min.z], [b.max.x, b.max.z]]),
      Math.min(...parts.map((p) => p.bounds.min.y)), Math.max(...parts.map((p) => p.bounds.max.y)));
    const first = parts.reduce((a, b) => (b.area * (b.gate ? 100 : 1) > a.area * (a.gate ? 100 : 1) ? b : a));      // of several houses that with the gate
    return { id, kind, position, bounds, entrance: { ...first.entrance }, exact: true };
  }

  /** Name for the player: the place name of the data, or the translated word for its kind. */
  function label(id) {
    const { landmarks } = ctx.world.places;
    const i = landmarks.index.get(id);
    if (i === undefined) return null;
    return landmarks.name[i] || ctx.t('landmarks.kind.' + ctx.world.classes.landmarkKind[landmarks.kind[i]].name);
  }

  /** Landmarks and venues with a model in the active tiles: `{ id, kind, source, quadrant, tile }`. */
  function list() {
    const out = [];
    for (const rec of records.values()) {
      for (const item of rec.items) out.push({ id: item.id, kind: item.kind, source: siteOf(ctx.world, rec.tile.data, item).source, tile: rec.tile.key, q: item.q });
    }
    return out;
  }

  /**
   * True for props of the data that nobody else shall draw: venue boats, venue tables while there is no `streets` system, and, where the place is
   * given (`heading` in radians), ordinary boats whose berth a venue's boat takes.
   */
  function ownsProp(type, ref, x, z, heading = 0) {
    const { propType } = ctx.world.ids;
    if (type === propType.boat) return x !== undefined && crossesBerth(ctx.world, x, z, heading);
    return ref >= 0 && (type === propType.venueBoat || (type === propType.table && !ctx.systems.streets));
  }

  /** @param {boolean} [fresh] measure the longest slice anew from here on */
  function count(fresh = false) {
    const out = {
      tiles: records.size, boats: boats.size, yards: [...yards.values()].reduce((n, l) => n + l.length, 0), glows: shine ? shine.mesh.geometry.instanceCount : 0, worst,
      main: main ? main.count() : null, shadow: shade ? shade.count() : null,
    };
    if (fresh) worst = { ms: 0, slice: 0, key: '' };
    return out;
  }

  /** Breaches of S5 in what is shown now; empty when all is well. */
  function check() {
    const bad = [];
    const seen = (pieces) => pieces.map((p) => main.live.get(p.main).visible);
    for (const [key, rec] of records) {
      if (!ctx.stream.active.has(key)) bad.push(`${key}: tile is gone`);
      for (let q = 0; q < 4; q++) {
        const quad = rec.quads[q];
        if (quad && rec.tile.qlod[q] !== 0) bad.push(`${key}.${q}: stale LOD0`);
        if (quad && !rec.lod1 && seen(quad).some(Boolean)) bad.push(`${key}.${q}: LOD0 before LOD1`);
        if (!rec.lod1) continue;
        if (seen(rec.lod1[q]).some((v) => v === rec.fine[q])) bad.push(`${key}.${q}: LOD1 with LOD0`);
        if (quad && seen(quad).some((v) => v !== rec.fine[q])) bad.push(`${key}.${q}: LOD0 hidden`);
      }
    }
    for (const l of lighthouses) if (main.live.get(l.piece).visible === standing(l)) bad.push(`${l.id}: silhouette`);
    return bad;
  }

  const venue = (id) => venueOf(ctx.world, id);
  /** Boxes in a venue's yard that are solid, besides its walls: `{ x, y (middle), z, w, h, d, heading }[]`. */
  const solids = (id) => solidsOf(ctx.world, id);

  return {
    id: 'landmarks',
    get, venue, solids, label, list, ownsProp, count, check,

    init() {
      ctx.i18n.register('landmarks', STRINGS);
      knobs = KNOBS[ctx.config.quality] || KNOBS.high;
      atlas = signs();
      material = surfaceMaterial(ctx, atlas, knobs.fine);
      shadowMaterial = new MeshBasicMaterial();
      ctx.scene.add(root);
      resources();
      lamp = ctx.gfx.lights.request({ kind: 'point', priority: 1 });
      ctx.events.on('tile:enter', onEnter);
      ctx.events.on('quad:lod', onLod);
      ctx.events.on('tile:exit', onExit);
      ctx.events.on('quality:change', onQuality);
      for (const [name, fn] of Object.entries({ get, venue, solids, list, count, check, label })) ctx.debug.register('landmarks.' + name, fn);
      unregister = ctx.gfx.knobs?.register({
        id: 'landmarks.detail', system: 'landmarks', label: 'landmarks.knob', levels: ['full', 'less', 'least'].map((w) => 'knobs.level.' + w),
        start: { low: 0, medium: 0, high: 0, ultra: 0 }, saves: [null, { triangles: 9000, share: 0.006 }, { triangles: 7000, share: 0.005 }],
        apply(level) {
          trim = level;
          records.forEach(retrim);
        },
      });
      for (const _ of rehearse((frame) => new Kit(frame, { detail: knobs.near }))) { /* behind the loading screen */ }
      letter();
    },

    update(dt) {
      lampTimer -= dt;
      if (lampTimer > 0) return;
      lampTimer = 0.2;
      for (const rec of records.values()) {
        retrim(rec);
        casters(rec);
      }
    },

    preRender() {
      if (!main) return;
      if (stale) collect();
      // Until play begins it is drawn, so that everything is on the GPU before anybody looks. The paint of cars mirrors it.
      if (ctx.game?.phase === 'play') main.settle(ctx.camera, true);
      shine.update();
      lampLight();
      rock();
    },

    dispose() {
      disposed = true;
      unregister?.();
      dropBoats();
      for (const key of [...yards.keys()]) unfence(key);
      dropResources();
      records.clear();
      if (lamp) lamp.release();
      lamp = null;
      if (material) material.dispose();
      if (shadowMaterial) shadowMaterial.dispose();
      if (atlas) atlas.dispose();
      atlas = null;
      ctx.gfx.untrack('landmarks.signs');
      ctx.scene.remove(root);
    },
  };
}
