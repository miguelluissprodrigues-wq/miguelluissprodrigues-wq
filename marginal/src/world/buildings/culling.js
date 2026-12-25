/**
 * Less work for the renderer with the world's big static meshes. three walks every piece of a `BatchedMesh` for every camera, builds its matrix
 * and its sphere anew and sends the list of what is drawn to the GPU each time, changed or not.
 * `cullPieces` does the same with spheres that are kept, and keeps a list for every camera that looks: the picture and each cascade of the shadow
 * have their own, so that none overwrites that of another. A camera that has not moved, over pieces that have not changed, costs a comparison;
 * a list is sent only when it is another one. It uses private fields of three 0.187: `tests/unit/world.culling.test.mjs` compares the two.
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

/** Lists kept for a mesh at most: the view, the cascades, a side or two of a mirror. */
const MOST = 7;

/**
 * @param {import('three').BatchedMesh} mesh with `perObjectFrustumCulled`
 * @param {((camera) => boolean) | null} [less] does this camera see only the first `core` indices (a field of `_geometryInfo`) of every piece?
 * @returns {{ inView(camera): boolean, any(): boolean, forget(): void }} is any visible piece in the view of a camera; is any piece visible at all
 */
export function cullPieces(mesh, less = null) {
  let balls = new Float64Array(4 * 64);
  let known = new Uint8Array(64);
  let stamp = 0;                                    // changes of the pieces so far
  let shown = -1;                                   // `any` as of `counted`
  let counted = -1;
  /** camera → `{ texture, starts, counts, n, bytes, stamp, clip, short, used }` */
  const lists = new Map();
  let clock = 0;
  const three = mesh._updateDrawParameters;

  const change = (name, forget) => {
    const own = mesh[name];
    mesh[name] = function changed(...a) {
      const r = own.apply(this, a);
      stamp++;
      forget(a[0], r);
      return r;
    };
  };
  const all = () => { known.fill(0); stamp++; };
  const drop = () => {
    for (const l of lists.values()) if (l.texture !== mesh._indirectTexture) l.texture.dispose();
    lists.clear();
  };
  change('setMatrixAt', (i) => { known[i] = 0; });
  change('addInstance', (_, i) => { known[i] = 0; });
  for (const name of ['setGeometryAt', 'setGeometryIdAt', 'setGeometrySize', 'optimize']) change(name, all);
  change('setInstanceCount', () => { all(); drop(); });
  mesh.addEventListener('dispose', drop);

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

  /** The list of a camera: a new one takes the place of the one that was not asked for the longest. */
  const listOf = (camera) => {
    let l = lists.get(camera);
    if (l) return l;
    let texture = mesh._indirectTexture;
    if (lists.size >= MOST) {
      let old = null;
      for (const [c, o] of lists) if (!old || o.used < old[1].used) old = [c, o];
      lists.delete(old[0]);
      l = old[1];
      l.stamp = -1;
      lists.set(camera, l);
      return l;
    }
    if (lists.size) {
      mesh._initIndirectTexture();
      [texture, mesh._indirectTexture] = [mesh._indirectTexture, texture];
    }
    const first = lists.size === 0;
    l = {
      texture, starts: first ? mesh._multiDrawStarts : new Int32Array(mesh._maxInstanceCount), counts: first ? mesh._multiDrawCounts : new Int32Array(mesh._maxInstanceCount),
      n: 0, bytes: 1, stamp: -1, clip: new Float64Array(16), short: false, sent: false, used: 0,
    };
    lists.set(camera, l);
    return l;
  };

  /** Bring the list of a camera up to date. */
  const choose = (camera, geometry) => {
    if (mesh._visibilityChanged) {
      stamp++;
      mesh._visibilityChanged = false;
    }
    const l = listOf(camera);
    l.used = ++clock;
    sides(camera, mesh.matrixWorld);
    const short = !!less && less(camera);
    let same = l.stamp === stamp && l.short === short;
    const { elements } = clip;
    for (let k = 0; k < 16; k++) {
      if (l.clip[k] === elements[k]) continue;
      l.clip[k] = elements[k];
      same = false;
    }
    if (same) return l;
    l.stamp = stamp;
    l.short = short;
    const { _instanceInfo: pieces, _geometryInfo: info } = mesh;
    const { starts, counts, texture } = l;
    const list = texture.image.data;
    const index = geometry.getIndex();
    const bytes = l.bytes = index === null ? 1 : index.array.BYTES_PER_ELEMENT;
    let other = !l.sent;
    let n = 0;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (!p.visible || !p.active) continue;
      if (!known[i]) ballOf(i, p.geometryIndex);
      if (outside(balls, 4 * i)) continue;
      const g = info[p.geometryIndex];
      starts[n] = g.start * bytes;
      counts[n] = short ? g.core ?? g.count : g.count;
      if (list[n] !== i) {
        list[n] = i;
        other = true;
      }
      n++;
    }
    if (other && n) {
      texture.needsUpdate = true;
      l.sent = true;
    }
    l.n = n;
    return l;
  };

  mesh._updateDrawParameters = function draw(camera, geometry, material, format) {
    if (material.wireframe || camera.isArrayCamera || this.sortObjects || !this.perObjectFrustumCulled || (format && format !== 'multiDraw')) {
      for (const l of lists.values()) {
        l.stamp = -1;
        l.sent = false;
      }
      three.call(this, camera, geometry, material, format);
      return;
    }
    const l = choose(camera, geometry);
    this._indirectTexture = l.texture;
    this._multiDrawStarts = l.starts;
    this._multiDrawCounts = l.counts;
    this._multiDrawCount = l.n;
    this._multiDrawBytesPerElement = l.bytes;
  };

  return {
    any() {
      if (mesh._visibilityChanged) {
        stamp++;
        mesh._visibilityChanged = false;
      }
      if (counted !== stamp) {
        counted = stamp;
        shown = 0;
        for (const p of mesh._instanceInfo) if (p.visible && p.active) { shown = 1; break; }
      }
      return shown === 1;
    },
    /** For a second mesh over the same geometries, which does not hear of their changes. */
    forget: all,
    /** The list is then ready for the draw of this frame, too. */
    inView: (camera) => choose(camera, mesh.geometry).n > 0,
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
