/**
 * World-global batches of static geometry (DESIGN 7, performance rule 1): one BatchedMesh per
 * material. Ranges of removed pieces are kept and used again for pieces that fit, so that the
 * buffers are compacted rarely; when nothing fits they are compacted, a few pieces at a time, then grown.
 */
import { Box3, BatchedMesh, BufferAttribute, BufferGeometry, Matrix4, Sphere, Vector3 } from 'three';
import { cullPieces } from './culling.js';

const ROUND = 256;                                  // vertices; reserved ranges are multiples of this
const SLICE = 1.5;                                  // milliseconds of moving pieces between two yields
const MATRIX = new Matrix4();
const roundUp = (n, k) => Math.ceil(n / k) * k;

function toGeometry(piece) {
  const g = new BufferGeometry();
  for (const [name, a] of Object.entries(piece.attributes)) g.setAttribute(name, new BufferAttribute(a.array, a.itemSize, a.normalized));
  g.setIndex(new BufferAttribute(piece.index, 1));
  const { origin: o, unit: s } = piece;
  const [x0, y0, z0, x1, y1, z1] = s ? piece.box.map((v, k) => (v - o[k % 3]) / s) : piece.box;
  g.boundingBox = new Box3(new Vector3(x0, y0, z0), new Vector3(x1, y1, z1));
  g.boundingSphere = g.boundingBox.getBoundingSphere(new Sphere());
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
    this.culled = cullPieces(this.mesh);
    this.mesh.castShadow = casts;
    this.mesh.receiveShadow = !casts;
    if (casts) {
      // The main pass has nothing to draw: no draw call is made for an empty batch.
      this.mesh.onBeforeRender = () => { this.mesh._multiDrawCount = 0; };
      if (distant) {
        this.mesh.onBeforeShadow = (...a) => {
          const info = this.mesh._geometryInfo;
          const less = distant(a[3]);
          if (less) for (const p of this.live.values()) info[p.geometry].count = p.core;
          BatchedMesh.prototype.onBeforeShadow.apply(this.mesh, a);                    // lists what the camera sees, with these counts
          if (less) for (const p of this.live.values()) info[p.geometry].count = 3 * p.triangles;
        };
      }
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
    const g = toGeometry(piece);
    let slot;
    if (best >= 0) {
      [slot] = this.free.splice(best, 1);
      this.mesh.setGeometryAt(slot.geometry, g);
    } else {
      slot = { geometry: this.mesh.addGeometry(g, v, n), vertices: v, indices: n };
    }
    g.dispose();
    if (this.live.size >= this.pieces) {
      this.pieces = Math.ceil(this.pieces * 1.5);
      this.mesh.setInstanceCount(this.pieces);
    }
    const id = this.mesh.addInstance(slot.geometry);
    if (piece.unit) this.mesh.setMatrixAt(id, MATRIX.makeScale(piece.unit, piece.unit, piece.unit).setPosition(...piece.origin));
    this.mesh.setVisibleAt(id, false);
    this.live.set(id, { ...slot, triangles: piece.index.length / 3, core: piece.core ?? piece.index.length, visible: false });
    return id;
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
