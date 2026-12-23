/**
 * World-global batches of the landmark models: one BatchedMesh for what is seen, one of bare positions for the shadow pass.
 * The buffers are sized for the fullest place of the real world (`KNOBS.room`), so growing is the exception.
 */
import { BatchedMesh, Box3, BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three';

const ROUND = 128;
const up = (n, k = ROUND) => Math.ceil(n / k) * k;

/** Geometry of a piece from `Kit.take()`. @param {'main' | 'shadow'} part @returns {BufferGeometry | null} */
export function geometryOf(piece, part = 'main') {
  const g = new BufferGeometry();
  if (part === 'main') {
    for (const [name, a] of Object.entries(piece.attributes)) g.setAttribute(name, new BufferAttribute(a.array, a.itemSize, a.normalized));
    g.setIndex(new BufferAttribute(piece.index, 1));
  } else {
    if (!piece.shadow.length) return null;
    const to = new Int32Array(piece.vertices).fill(-1);
    const from = piece.attributes.position.array;
    const index = new Uint32Array(piece.shadow.length);
    const position = [];
    piece.shadow.forEach((v, k) => {
      if (to[v] < 0) {
        to[v] = position.length / 3;
        position.push(from[3 * v], from[3 * v + 1], from[3 * v + 2]);
      }
      index[k] = to[v];
    });
    g.setAttribute('position', new BufferAttribute(Float32Array.from(position), 3));
    g.setIndex(new BufferAttribute(index, 1));
  }
  const b = piece.box;
  g.boundingBox = new Box3(new Vector3(b[0], b[1], b[2]), new Vector3(b[3], b[4], b[5]));
  g.boundingSphere = g.boundingBox.getBoundingSphere(new Sphere());
  return g;
}

export class Batch {
  constructor(name, material, { pieces, vertices, indices, shadow = false }) {
    const mesh = new BatchedMesh(pieces, vertices, indices, material);
    mesh.name = name;
    mesh.sortObjects = false;
    mesh.perObjectFrustumCulled = true;
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = !shadow;
    // The shadow batch draws in the shadow pass only: an empty draw list makes no draw call in the main pass.
    if (shadow) mesh.onBeforeRender = () => { mesh._multiDrawCount = 0; };
    this.mesh = mesh;
    this.room = { pieces, vertices, indices };
    this.live = new Map();                          // instance → { geometry, vertices, indices, triangles, visible }
    this.growths = 0;
  }

  /** Copy a geometry in, invisible. @returns {number} its id */
  add(g) {
    const { mesh, room } = this;
    const vertices = up(g.attributes.position.count);
    const indices = up(g.index.count, 3 * ROUND);
    if (mesh.unusedVertexCount < vertices || mesh.unusedIndexCount < indices) {
      if (mesh._geometryInitialized) mesh.optimize();
      if (mesh.unusedVertexCount < vertices || mesh.unusedIndexCount < indices) {
        room.vertices = up(Math.max(room.vertices * 1.3, room.vertices - mesh.unusedVertexCount + vertices));
        room.indices = up(Math.max(room.indices * 1.3, room.indices - mesh.unusedIndexCount + indices), 3 * ROUND);
        mesh.setGeometrySize(room.vertices, room.indices);
        this.growths++;
      }
    }
    if (this.live.size >= room.pieces) mesh.setInstanceCount(room.pieces = Math.ceil(room.pieces * 1.5));
    const geometry = mesh.addGeometry(g, vertices, indices);
    const id = mesh.addInstance(geometry);
    mesh.setVisibleAt(id, false);
    this.live.set(id, { geometry, vertices, indices, triangles: g.index.count / 3, visible: false });
    return id;
  }

  show(id, on) {
    const p = this.live.get(id);
    if (!p || p.visible === on) return;
    p.visible = on;
    this.mesh.setVisibleAt(id, on);
  }

  remove(id) {
    const p = this.live.get(id);
    if (!p) return;
    this.live.delete(id);
    this.mesh.deleteGeometry(p.geometry);            // its instance goes with it
  }

  count() {
    const out = { pieces: this.live.size, visible: 0, triangles: 0, vertices: 0, indices: 0, capacity: { ...this.room }, growths: this.growths };
    for (const p of this.live.values()) {
      out.vertices += p.vertices;
      out.indices += p.indices;
      if (p.visible) {
        out.visible++;
        out.triangles += p.triangles;
      }
    }
    return out;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.live.clear();
  }
}
