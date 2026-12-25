/** From what a `Kit` wrote to geometries: the shadow proxy of a piece for its batch, and a geometry of its own for what moves. */
import { Box3, BufferAttribute, BufferGeometry, Vector3 } from 'three';

/** The triangles of a piece from `Kit.take()` that throw shadows, as a piece of bare positions; null when none does. */
export function shadowPiece(piece) {
  const { shadow, box } = piece;
  if (!shadow.length) return null;
  const to = new Int32Array(piece.vertices).fill(-1);
  const from = piece.attributes.position.array;
  const index = new Uint32Array(shadow.length);
  const position = new Float32Array(piece.vertices * 3);
  let n = 0;
  for (let k = 0; k < shadow.length; k++) {
    const v = shadow[k];
    if (to[v] < 0) {
      to[v] = n;
      position[3 * n] = from[3 * v];
      position[3 * n + 1] = from[3 * v + 1];
      position[3 * n + 2] = from[3 * v + 2];
      n++;
    }
    index[k] = to[v];
  }
  return { vertices: n, attributes: { position: { array: position.subarray(0, 3 * n), itemSize: 3, normalized: false } }, index, box };
}

/** @returns {BufferGeometry} */
export function geometryOf(piece) {
  const g = new BufferGeometry();
  for (const [name, a] of Object.entries(piece.attributes)) g.setAttribute(name, new BufferAttribute(a.array, a.itemSize, a.normalized));
  g.setIndex(new BufferAttribute(piece.index, 1));
  const b = piece.box;
  g.boundingBox = new Box3(new Vector3(b[0], b[1], b[2]), new Vector3(b[3], b[4], b[5]));
  g.computeBoundingSphere();
  return g;
}
