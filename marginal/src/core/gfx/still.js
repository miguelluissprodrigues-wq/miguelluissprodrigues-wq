/**
 * The matrix walk. Before each drawing three visits every object, and because the root of the scene works out its own matrix every
 * time, it takes all others for moved and multiplies all their matrices anew, houses included.
 */
import { Object3D } from 'three';

/** Let an object work out its matrix only when it was moved, turned or scaled: what hangs on it is then left alone, too. */
export function calm(object) {
  if (Object.hasOwn(object, 'updateMatrix')) return object;
  const { position: p, quaternion: q, scale: s } = object;
  const was = new Float64Array(10).fill(NaN);
  const by = new Float64Array(16).fill(NaN);
  // On another parent the same place is another one in the world.
  object.addEventListener('added', () => { object.matrixWorldNeedsUpdate = true; });
  const walk = object.updateMatrixWorld;
  object.updateMatrixWorld = function updateMatrixWorld(force) {
    if (this.matrixAutoUpdate === false) {             // its owner writes the matrix, and need not say so
      const e = this.matrix.elements;
      for (let i = 0; i < 16; i++) if (by[i] !== e[i]) { by[i] = e[i]; this.matrixWorldNeedsUpdate = true; }
    }
    walk.call(this, force);
  };
  object.updateMatrix = function updateMatrix() {
    if (was[0] === p.x && was[1] === p.y && was[2] === p.z && was[3] === q.x && was[4] === q.y && was[5] === q.z && was[6] === q.w
      && was[7] === s.x && was[8] === s.y && was[9] === s.z) return;
    was[0] = p.x; was[1] = p.y; was[2] = p.z;
    was[3] = q.x; was[4] = q.y; was[5] = q.z; was[6] = q.w;
    was[7] = s.x; was[8] = s.y; was[9] = s.z;
    Object3D.prototype.updateMatrix.call(this);
  };
  return object;
}

/** The scene and everything that is put right into it, now and later. */
export function calmScene(scene) {
  calm(scene);
  for (const child of scene.children) calm(child);
  scene.addEventListener('childadded', ({ child }) => calm(child));
}

/**
 * Nothing below `root` moves: the walk stops there. What is added below it later is seen once, in the next frame.
 * @param {Object3D} root @returns {() => void} call it after something below was moved by hand
 */
export function still(root) {
  let fresh = true;
  const wake = () => { fresh = true; };
  const added = ({ child }) => { fresh = true; watch(child); };
  const watch = (o) => {
    if (!o.hasEventListener('childadded', added)) o.addEventListener('childadded', added);
    for (const c of o.children) watch(c);
  };
  watch(root);
  const walk = root.updateMatrixWorld;
  root.updateMatrixWorld = function updateMatrixWorld(force) {
    if (!fresh && !force) return;
    fresh = false;
    walk.call(this, force);
  };
  return wake;
}
