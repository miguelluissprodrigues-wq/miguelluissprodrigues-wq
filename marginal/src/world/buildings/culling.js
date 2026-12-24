/**
 * Less work for the renderer with the world's big static meshes. three walks every piece of a `BatchedMesh` for every camera, builds its matrix
 * and its sphere anew and sends the list of what is drawn to the GPU each time, changed or not.
 * `cullPieces` does the same with spheres that are kept, and sends the list only when it is another one. It uses private fields of three 0.187:
 * `tests/unit/world.culling.test.mjs` compares the two.
 */
import { Matrix4, MeshBasicMaterial, Sphere } from 'three';

const clip = new Matrix4();
const turn = new Matrix4();
const ball = new Sphere();
/** The four sides of a view, and for a perspective one what lies behind the eye. The far plane cuts nothing worth a test. */
const planes = new Float64Array(20);
let used = 16;

function sides(camera, world) {
  const e = clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world).elements;
  for (let k = 0; k < 4; k++) {
    const row = k >> 1;
    const s = k & 1 ? -1 : 1;
    const x = e[3] + s * e[row];
    const y = e[7] + s * e[4 + row];
    const z = e[11] + s * e[8 + row];
    const l = 1 / Math.sqrt(x * x + y * y + z * z);
    planes[4 * k] = x * l;
    planes[4 * k + 1] = y * l;
    planes[4 * k + 2] = z * l;
    planes[4 * k + 3] = (e[15] + s * e[12 + row]) * l;
  }
  const l = Math.sqrt(e[3] * e[3] + e[7] * e[7] + e[11] * e[11]);
  used = l > 1e-9 ? 20 : 16;
  if (l > 1e-9) for (let k = 0; k < 4; k++) planes[16 + k] = e[4 * k + 3] / l;
}

function outside(b, o) {
  for (let k = 0; k < used; k += 4) if (planes[k] * b[o] + planes[k + 1] * b[o + 1] + planes[k + 2] * b[o + 2] + planes[k + 3] < -b[o + 3]) return true;
  return false;
}

/**
 * @param {import('three').BatchedMesh} mesh with `perObjectFrustumCulled`
 * @returns {{ inView(camera): boolean, any(): boolean, forget(): void }} is any visible piece in the view of a camera; is any piece visible at all
 */
export function cullPieces(mesh) {
  let balls = new Float64Array(4 * 64);
  let known = new Uint8Array(64);
  let sent = null;                                  // the texture that holds what was written last
  const three = mesh._updateDrawParameters;

  const change = (name, forget) => {
    const own = mesh[name];
    mesh[name] = function changed(...a) {
      const r = own.apply(this, a);
      forget(a[0], r);
      return r;
    };
  };
  const all = () => { known.fill(0); };
  change('setMatrixAt', (i) => { known[i] = 0; });
  change('addInstance', (_, i) => { known[i] = 0; });
  for (const name of ['setGeometryAt', 'setGeometryIdAt', 'setInstanceCount', 'setGeometrySize', 'optimize']) change(name, all);

  const ballOf = (i, geometry) => {
    if (i >= known.length) {
      const more = new Uint8Array(2 * i);
      more.set(known);
      known = more;
      const wider = new Float64Array(8 * i);
      wider.set(balls);
      balls = wider;
    }
    if (known[i]) return;
    known[i] = 1;
    mesh.getMatrixAt(i, turn);
    mesh.getBoundingSphereAt(geometry, ball).applyMatrix4(turn);
    balls[4 * i] = ball.center.x;
    balls[4 * i + 1] = ball.center.y;
    balls[4 * i + 2] = ball.center.z;
    balls[4 * i + 3] = ball.radius;
  };

  mesh._updateDrawParameters = function draw(camera, geometry, material, format) {
    if (material.wireframe || camera.isArrayCamera || this.sortObjects || !this.perObjectFrustumCulled || (format && format !== 'multiDraw')) {
      sent = null;
      three.call(this, camera, geometry, material, format);
      return;
    }
    const { _instanceInfo: pieces, _geometryInfo: info, _multiDrawStarts: starts, _multiDrawCounts: counts, _indirectTexture: texture } = this;
    const list = texture.image.data;
    const index = geometry.getIndex();
    const bytes = index === null ? 1 : index.array.BYTES_PER_ELEMENT;
    let other = sent !== texture;
    let n = 0;
    sides(camera, this.matrixWorld);
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (!p.visible || !p.active) continue;
      if (!known[i]) ballOf(i, p.geometryIndex);
      if (outside(balls, 4 * i)) continue;
      const g = info[p.geometryIndex];
      starts[n] = g.start * bytes;
      counts[n] = g.count;
      if (list[n] !== i) {
        list[n] = i;
        other = true;
      }
      n++;
    }
    if (other && n) {
      texture.needsUpdate = true;
      sent = texture;
    }
    this._multiDrawCount = n;
    this._multiDrawBytesPerElement = bytes;
    this._visibilityChanged = false;
  };

  const any = () => mesh._instanceInfo.some((p) => p.visible && p.active);
  return {
    any,
    /** For a second mesh over the same geometries, which does not hear of their changes. */
    forget: all,
    inView(camera) {
      sides(camera, mesh.matrixWorld);
      const pieces = mesh._instanceInfo;
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i];
        if (!p.visible || !p.active) continue;
        if (!known[i]) ballOf(i, p.geometryIndex);
        if (!outside(balls, 4 * i)) return true;
      }
      return false;
    },
  };
}

const unseen = new MeshBasicMaterial({ visible: false });
/**
 * A mesh that only throws a shadow: outside the shadow pass its material is one that is not drawn, so that the picture pays neither a draw call nor
 * a change of program for nothing.
 * @param {import('three').Mesh} mesh @param {{ _drawing: boolean }} shadow that of the sun (core/gfx/shadows.js): true while its map is drawn
 */
export function onlyShadow(mesh, shadow) {
  let { material } = mesh;
  Object.defineProperty(mesh, 'material', {
    configurable: true, enumerable: true,
    get: () => (shadow._drawing ? material : unseen),
    set(m) { material = m; },
  });
}

/** What never moves and stands at the origin: three need not walk it for matrices. What is added later has the matrix of its parent already. */
export function stay(root) {
  root.updateMatrixWorld(true);
  root.updateMatrixWorld = () => {};
}
