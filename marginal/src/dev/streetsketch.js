/**
 * A sketch of what `streets` will draw (wave 3), so that nothing solid is invisible in the free-drive build: raised
 * pavements, decks, walls, fences, hedges, rails, marks, bays and props of the LOD0 quadrants, from the builders of
 * `debugworld`. Part of `freedrive`; does nothing as soon as a system `streets` exists.
 * Consumes `quad:lod`, `tile:exit`. Tier knobs: none; no shadows on Low.
 */
import { BufferAttribute, BufferGeometry, Group, Mesh } from 'three';
import { buildDeckMesh, buildKerbMesh } from '../world/data/index.js';
import { InstancePool } from './debugworld/pool.js';
import { propInstances, propShape } from './debugworld/shapes.js';
import { buildDecals, buildSolids } from './debugworld/streetwork.js';
import { Writer } from './debugworld/writer.js';

const NONE = { count: 0, qStart: new Uint32Array(5) };

export class StreetSketch {
  constructor(ctx) {
    this.ctx = ctx;
    this.root = new Group();
    this.root.name = 'freedrive.streets';
    this.quads = new Map();                          // '<tile>.<q>' → meshes
    this.pools = new Map();
    this.materials = null;
    ctx.scene.add(this.root);
    ctx.events.on('quad:lod', ({ tile, q, lod }) => {
      if (ctx.systems.streets) return;
      if (lod === 0) ctx.scheduler.add(() => this._build(tile, q), { priority: 1, tile, q, label: 'freedrive.streets' });
      else this._drop(tile.key + '.' + q);
    });
    ctx.events.on('tile:exit', ({ tile }) => { for (let q = 0; q < 4; q++) this._drop(tile.key + '.' + q); });
  }

  _prepare() {
    const { gfx, systems, world, config } = this.ctx;
    const lit = (o) => gfx.registerMaterial(gfx.litMaterial({ roughness: 0.9, vertexColors: true, ...o }));
    const low = config.quality === 'low';
    this.materials = {
      solid: lit({}),
      decal: lit({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      // The same setts and asphalt as on the ground.
      paved: systems.terrain ? systems.terrain.surfaceMaterial(null) : lit({ vertexColors: false, color: 0xb9b3a4 }),
      prop: gfx.extendMaterial(lit({}), {
        key: 'freedrive.prop', vertexHead: 'attribute float aLevel;', vertexTransform: 'if (aLevel > 0.5) vColor.rgb = color.rgb;',
      }),
    };
    for (const type of world.classes.propType) {
      this.pools.set(type.name, new InstancePool(this.root, 'props.' + type.name, propShape(type).geometry({ level: true }), this.materials.prop, !low));
    }
  }

  * _build(tile, q) {
    const { world } = this.ctx;
    if (!this.materials) {
      this._prepare();
      yield;
    }
    const { data } = tile;
    if (data.empty) return;
    const paved = yield* this._paved(data, q);
    yield;
    const solids = new Writer();
    yield* buildSolids(solids, world, { ...data, kerbs: NONE, decks: NONE }, q);
    yield* this._deckSides(solids, data, q);
    const decals = new Writer();
    yield* buildDecals(decals, world, { ...data, parking: markedBays(world, data.parking) }, q);
    const props = propInstances(world, data, q);
    yield;
    const key = tile.key + '.' + q;
    this._drop(key);
    const cast = this.ctx.config.quality !== 'low';
    this.quads.set(key, [
      this._mesh(paved, this.materials.paved, 0, false, key),
      this._mesh(solids.geometry(), this.materials.solid, 0, cast, key),
      this._mesh(decals.geometry(), this.materials.decal, this.ctx.gfx.layers.DECAL, false, key),
    ].filter(Boolean));
    for (const [name, pool] of this.pools) pool.set(key, props[name]);
  }

  /** Raised pavements with their kerbs, and the tops of the decks: one geometry with a surface class per vertex. */
  * _paved(data, q) {
    const { world } = this.ctx;
    const { deckKind } = world.classes;
    const { surface } = world.ids;
    const kerbs = buildKerbMesh(data, q, world);
    const parts = [{ m: kerbs, start: 0, count: kerbs.indices.length, id: surface.pavement }];
    yield;
    for (let i = data.decks.qStart[q]; i < data.decks.qStart[q + 1]; i++) {
      const m = buildDeckMesh(data, i, world);
      parts.push({ m, ...m.groups.top, id: surface[deckKind[data.decks.kind[i]].surface] });
      yield;
    }
    const n = parts.reduce((sum, p) => sum + p.count, 0);
    if (!n) return null;
    const position = new Float32Array(3 * n);
    const normal = new Float32Array(3 * n);
    const aSurface = new Float32Array(n);
    let v = 0;
    for (const { m, start, count, id } of parts) {
      for (let k = start; k < start + count; k++, v++) {
        const from = 3 * m.indices[k];
        for (let c = 0; c < 3; c++) {
          position[3 * v + c] = m.positions[from + c];
          normal[3 * v + c] = m.normals[from + c];
        }
        aSurface[v] = id;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(position, 3));
    g.setAttribute('normal', new BufferAttribute(normal, 3));
    g.setAttribute('aSurface', new BufferAttribute(aSurface, 1));
    g.computeBoundingSphere();
    return g;
  }

  * _deckSides(w, data, q) {
    for (let i = data.decks.qStart[q]; i < data.decks.qStart[q + 1]; i++) {
      const m = buildDeckMesh(data, i, this.ctx.world);
      w.append(m, m.groups.slab, [0.38, 0.36, 0.32]);
      w.append(m, m.groups.ends, [0.45, 0.43, 0.38]);
      w.append(m, m.groups.parapet, [0.6, 0.58, 0.52]);
      yield;
    }
  }

  _mesh(geometry, material, order, cast, name) {
    if (!geometry) return null;
    const m = new Mesh(geometry, material);
    m.name = name;
    m.castShadow = cast;
    m.receiveShadow = true;
    m.renderOrder = order;
    this.root.add(m);
    return m;
  }

  _drop(key) {
    const meshes = this.quads.get(key);
    if (!meshes) return;
    this.quads.delete(key);
    for (const m of meshes) {
      this.root.remove(m);
      m.geometry.dispose();
    }
    for (const pool of this.pools.values()) pool.set(key, null);
  }

  /** Once a frame, before the render. */
  flush() {
    for (const pool of this.pools.values()) pool.flush();
  }

  dispose() {
    for (const key of [...this.quads.keys()]) this._drop(key);
    for (const pool of this.pools.values()) pool.dispose();
    this.pools.clear();
    if (this.materials) for (const m of Object.values(this.materials)) m.dispose();
    this.materials = null;
    this.ctx.scene.remove(this.root);
  }
}

/** The slots whose lines are painted. */
function markedBays(world, p) {
  const { parkingKind } = world.classes;
  const out = { count: 0, qStart: new Uint32Array(5), kind: [], xz: [], y: [], heading: [] };
  for (let q = 0; q < 4; q++) {
    for (let i = p.qStart[q]; i < p.qStart[q + 1]; i++) {
      if (!parkingKind[p.kind[i]].marked) continue;
      out.kind.push(p.kind[i]);
      out.xz.push(p.xz[2 * i], p.xz[2 * i + 1]);
      out.y.push(p.y[i]);
      out.heading.push(p.heading[i]);
      out.count++;
    }
    out.qStart[q + 1] = out.count;
  }
  return out;
}
