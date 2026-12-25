/**
 * World-global batches of static geometry (DESIGN 7, performance rule 1): one BatchedMesh per
 * material. Ranges of removed pieces are kept and used again for pieces that fit, so that the
 * buffers are compacted rarely; when nothing fits they are compacted, a few pieces at a time, then grown.
 */
import { Box3, BatchedMesh, BufferAttribute, BufferGeometry, Matrix4, Sphere } from 'three';
import { cullPieces } from './culling.js';

const ROUND = 256;                                  // vertices; reserved ranges are multiples of this
const SLICE = 1.5;                                  // milliseconds of moving pieces between two yields
const MATRIX = new Matrix4();
/** Indices into `to` from `at` on, each more by `by`. */
function shifted(to, at, from, by) {
  for (let k = 0; k < from.length; k++) to[at + k] = from[k] + by;
}
const roundUp = (n, k) => Math.ceil(n / k) * k;

/** A geometry without vertices that has the attributes of a piece: from it three makes the buffers. */
function blankOf(piece) {
  const g = new BufferGeometry();
  for (const name in piece.attributes) {
    const a = piece.attributes[name];
    g.setAttribute(name, new BufferAttribute(a.array.slice(0, 0), a.itemSize, a.normalized));
  }
  g.setIndex(new BufferAttribute(piece.index.slice(0, 0), 1));
  return g;
}

export class Batch {
  /**
   * @param {string} name
   * @param {import('three').Material} material
   * @param {{ pieces: number, vertices: number, indices: number, round?: number, casts?: boolean, distant?: (camera) => boolean }} o first capacities;
   *   `round`: ranges are multiples of so many vertices, and twice as many indices; small where nothing is ever replaced; `casts`: draws in the shadow pass only; `distant`: does this camera of a shadow map look at what is far away? Then only
   *   the first `core` indices of every piece are drawn
   */
  constructor(name, material, { pieces, vertices, indices, round = ROUND, casts = false, distant = null }) {
    this.material = material;
    this.mesh = new BatchedMesh(pieces, vertices, indices, material);
    this.mesh.name = name;
    this.mesh.sortObjects = false;
    this.mesh.perObjectFrustumCulled = true;
    this.mesh.frustumCulled = false;                // culled piece by piece; the whole surrounds the player
    this.culled = cullPieces(this.mesh, casts ? distant : null);
    this.mesh.castShadow = casts;
    this.mesh.receiveShadow = !casts;
    if (casts) {
      // The main pass has nothing to draw: no draw call is made for an empty batch.
      this.mesh.onBeforeRender = () => { this.mesh._multiDrawCount = 0; };
    }
    this.round = round;
    this.pieces = pieces;
    this.vertices = vertices;
    this.indices = indices;
    this.live = new Map();                          // instance id → piece
    this.free = [];                                 // { geometry, vertices, indices }
    this.gaps = false;
    this.wanted = null;                             // larger capacities still to come, see `want`
    this.compactions = 0;
    this.growths = 0;
  }

  /**
   * Put a piece (from `Writer.take`; packed or not, but all pieces of a batch alike) into the batch, invisible. A generator: it yields while it makes room; the
   * batch can be drawn, added to and removed from in between.
   * @returns {number|null} its id; null for an empty piece
   */
  * addSteps(piece) {
    if (!piece) return null;
    const v = roundUp(piece.vertices, this.round);
    const n = roundUp(piece.index.length, 2 * this.round);
    let best = this._hole(v, n);
    if (best < 0) {
      yield* this._room(v, n);
      best = this._hole(v, n);                      // another job may have left one meanwhile
    }
    const slot = best >= 0 ? this.free.splice(best, 1)[0] : { geometry: this._reserve(piece, v, n), vertices: v, indices: n };
    this._fill(slot.geometry, piece);
    if (this.live.size >= this.pieces) {
      this.pieces = Math.ceil(this.pieces * 1.5);
      this.mesh.setInstanceCount(this.pieces);
    }
    const id = this.mesh.addInstance(slot.geometry);
    if (piece.unit) this.mesh.setMatrixAt(id, MATRIX.makeScale(piece.unit, piece.unit, piece.unit).setPosition(...piece.origin));
    this.mesh.setVisibleAt(id, false);
    this.live.set(id, { ...slot, triangles: piece.index.length / 3, visible: false });
    return id;
  }

  /** Room for v vertices and n indices at the end of what is in use: `BatchedMesh.addGeometry` without its geometry. @returns {number} its id */
  _reserve(piece, v, n) {
    const { mesh } = this;
    if (!mesh._geometryInitialized) {
      const blank = blankOf(piece);
      mesh._initializeGeometry(blank);
      blank.dispose();
    }
    const info = {
      vertexStart: mesh._nextVertexStart, vertexCount: 0, reservedVertexCount: v, indexStart: mesh._nextIndexStart, indexCount: 0, reservedIndexCount: n,
      start: mesh._nextIndexStart, count: 0, core: 0, boundingBox: new Box3(), boundingSphere: new Sphere(), active: true,
    };
    mesh._nextVertexStart += v;
    mesh._nextIndexStart += n;
    const ids = mesh._availableGeometryIds;
    if (ids.length) {
      ids.sort((a, b) => a - b);
      const id = ids.shift();
      mesh._geometryInfo[id] = info;
      return id;
    }
    mesh._geometryInfo.push(info);
    return mesh._geometryCount++;
  }

  /**
   * Copy a piece into its range. `BatchedMesh.setGeometryAt` does the same number by number, and writes zeros over what is left of the range, up to
   * 10 ms for one piece; nothing draws what lies beyond `count`.
   */
  _fill(id, piece) {
    const { mesh } = this;
    const info = mesh._geometryInfo[id];
    const { attributes, index } = mesh.geometry;
    for (const name in attributes) {
      const to = attributes[name];
      const { array } = piece.attributes[name];
      const at = info.vertexStart * to.itemSize;
      to.array.set(array, at);
      to.addUpdateRange(at, array.length);
      to.needsUpdate = true;
    }
    shifted(index.array, info.indexStart, piece.index, info.vertexStart);
    index.addUpdateRange(info.indexStart, piece.index.length);
    index.needsUpdate = true;
    info.vertexCount = piece.vertices;
    info.indexCount = info.count = piece.index.length;
    info.start = info.indexStart;
    info.core = piece.core ?? piece.index.length;    // for `distant`
    const { box, origin: o, unit: s } = piece;
    const { min, max } = info.boundingBox;
    if (s) {
      min.set((box[0] - o[0]) / s, (box[1] - o[1]) / s, (box[2] - o[2]) / s);
      max.set((box[3] - o[0]) / s, (box[4] - o[1]) / s, (box[5] - o[2]) / s);
    } else {
      min.set(box[0], box[1], box[2]);
      max.set(box[3], box[4], box[5]);
    }
    info.boundingBox.getBoundingSphere(info.boundingSphere);
  }

  /** The smallest free range that takes a piece without much waste, or -1. */
  _hole(v, n) {
    let best = -1;
    this.free.forEach((f, k) => {
      if (f.vertices < v || f.indices < n || f.vertices > 1.7 * v + 2048) return;
      if (best < 0 || f.vertices < this.free[best].vertices) best = k;
    });
    return best;
  }

  /** Make room for v vertices and n indices at the end of the buffers. */
  * _room(v, n) {
    const { mesh } = this;
    const fits = () => mesh._nextVertexStart + v <= this.vertices && mesh._nextIndexStart + n <= this.indices;
    if (fits()) return;
    if (this.free.length || this.gaps) {
      yield;
      this.gaps = true;                             // until done: a cancelled job leaves the rest to the next
      for (const f of this.free) mesh.deleteGeometry(f.geometry);
      this.free = [];
      while (!this._compact(SLICE)) yield;
      this.gaps = false;
      this.compactions++;
      if (fits()) return;
      yield;
      if (fits()) return;                           // another job made room meanwhile
    }
    if (this.grow() && fits()) return;
    if (mesh._nextVertexStart + v > this.vertices) this.vertices = roundUp(Math.max(this.vertices * 1.35, mesh._nextVertexStart + v), ROUND);
    if (mesh._nextIndexStart + n > this.indices) this.indices = roundUp(Math.max(this.indices * 1.35, mesh._nextIndexStart + n), ROUND);
    this._resize();
    this.growths++;
  }

  /** The tier needs buffers this large: they grow to it once, at the next `grow()` or when a piece finds no room. */
  want({ vertices, indices }) {
    this.wanted = { vertices, indices };
  }

  /** Grow to the wanted size in one step; what is in the buffers stays. @returns {boolean} there was something to do */
  grow() {
    if (!this.wanted) return false;
    const { vertices, indices } = this.wanted;
    this.wanted = null;
    if (vertices <= this.vertices && indices <= this.indices) return false;
    this.vertices = Math.max(this.vertices, vertices);
    this.indices = Math.max(this.indices, indices);
    this._resize();
    return true;
  }

  _resize() {
    const { mesh } = this;
    if (mesh._geometryInitialized && (this.live.size || this.free.length)) mesh.setGeometrySize(this.vertices, this.indices);
    else this._reset();
  }

  /**
   * Move pieces towards the start of the buffers for up to `ms` milliseconds: `BatchedMesh.optimize()` in parts.
   * It starts from the state it finds, so pieces may come and go between two calls.
   * @returns {boolean} no gap is left
   */
  _compact(ms) {
    const { mesh } = this;
    const { geometry } = mesh;
    const { index, attributes } = geometry;
    const until = performance.now() + ms;
    const used = mesh._geometryInfo.filter((g) => g.active).sort((a, b) => a.vertexStart - b.vertexStart);
    let vertex = 0;
    let first = 0;
    for (const g of used) {
      if (g.indexStart !== first || g.vertexStart !== vertex) {
        if (performance.now() > until) return false;
        const { indexStart, vertexStart, reservedIndexCount, reservedVertexCount } = g;
        const { array } = index;
        const by = vertex - vertexStart;
        for (let j = 0; j < reservedIndexCount; j++) array[first + j] = array[indexStart + j] + by;              // downwards only
        index.addUpdateRange(first, reservedIndexCount);
        index.needsUpdate = true;
        g.indexStart = first;
        g.start = first;
        if (by) {
          for (const a of Object.values(attributes)) {
            a.array.copyWithin(vertex * a.itemSize, vertexStart * a.itemSize, (vertexStart + reservedVertexCount) * a.itemSize);
            a.addUpdateRange(vertex * a.itemSize, reservedVertexCount * a.itemSize);
            a.needsUpdate = true;
          }
          g.vertexStart = vertex;
        }
        mesh._visibilityChanged = true;
      }
      vertex += g.reservedVertexCount;
      first += g.reservedIndexCount;
    }
    mesh._nextVertexStart = vertex;
    mesh._nextIndexStart = first;
    this.culled.forget();
    return true;
  }

  /** Nothing is in use: start again with larger empty buffers. */
  _reset() {
    const { mesh } = this;
    mesh.geometry.dispose();
    mesh.geometry = new BufferGeometry();
    mesh._geometryInitialized = false;
    mesh._maxVertexCount = this.vertices;
    mesh._maxIndexCount = this.indices;
    mesh._nextVertexStart = 0;
    mesh._nextIndexStart = 0;
  }

  show(id, on) {
    if (id === null) return;
    this.live.get(id).visible = on;
    this.mesh.setVisibleAt(id, on);
  }

  remove(id) {
    if (id === null) return;
    const { geometry, vertices, indices } = this.live.get(id);
    this.live.delete(id);
    this.mesh.deleteInstance(id);
    this.free.push({ geometry, vertices, indices });
  }

  /**
   * Once a frame, before the picture is drawn: a batch with nothing to show takes no draw call and no change of program.
   * @param {import('three').Camera} camera @param {boolean} [mirrored] other cameras look at it too: hidden only when no piece is shown at all
   */
  settle(camera, mirrored = false) {
    this.mesh.visible = mirrored ? this.culled.any() : this.culled.inView(camera);
  }

  /** @returns {{ pieces, visible, triangles, vertices, capacity, free, compactions, growths }} */
  count() {
    const out = { pieces: this.live.size, visible: 0, triangles: 0, vertices: 0, capacity: this.vertices, free: this.free.length, compactions: this.compactions, growths: this.growths };
    for (const p of this.live.values()) {
      out.vertices += p.vertices;
      if (!p.visible) continue;
      out.visible++;
      out.triangles += p.triangles;
    }
    return out;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.live.clear();
    this.free = [];
  }
}
