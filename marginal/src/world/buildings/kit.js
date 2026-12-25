/**
 * What stands around the openings near the camera: stone surrounds with sills, shutters, roller boxes; three instanced meshes.
 * Within `reach` of the point the kit was last built around, the façade shader leaves out what stands here (`uKit`); both use
 * the rule of openings.js, so nothing is there twice or not at all. The list is worked out in a scheduler job, a few houses a
 * slice, and changes places with the old one in one step.
 */
import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh,
} from 'three';
import { OPENING, openingsOf, STONE_STYLES } from './openings.js';
import { ACCENTS } from './palette.js';
import { pacer } from './writer.js';

const MOVE = 7;                                     // metres the focus moves before the kit is built anew,
const FAST = { speed: 15, move: 22 };               // and at speed (m/s), when nobody looks at window sills
const BOX = [208, 206, 196];
const DEEP = 0.032;                                 // metres a surround stands out
const linear = (v) => (v / 255) ** 2.2;
const bytes = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));

/** A little writer for unit meshes: `corner` = [side, side, reach] as in `kitMaterial`, `at` = metres on top. */
class Unit {
  constructor() { this.position = []; this.normal = []; this.corner = []; this.index = []; }

  /** Four `[corner, at]` counter-clockwise from the front. */
  quad(normal, points) {
    const n = this.position.length / 3;
    for (const [corner, at] of points) {
      this.position.push(...at);
      this.normal.push(...normal);
      this.corner.push(...corner);
    }
    this.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('aCorner', new BufferAttribute(new Float32Array(this.corner), 3));
    g.setIndex(this.index);
    return g;
  }
}

/** Four mitred bars around the opening, and a sill (corners with reach 2). */
export function surroundUnit() {
  const u = new Unit();
  const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const sides = [[0, -1, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0]];
  ring.forEach((a, k) => {
    const c = ring[(k + 1) % 4];
    const n = sides[k];
    const p = (q, out, z) => [[...q, out], [0, 0, z]];
    u.quad([0, 0, 1], [p(a, 1, DEEP), p(c, 1, DEEP), p(c, 0, DEEP), p(a, 0, DEEP)]);
    u.quad(n, [p(a, 1, 0), p(c, 1, 0), p(c, 1, DEEP), p(a, 1, DEEP)]);
    u.quad(n.map((v) => -v), [p(c, 0, 0), p(a, 0, 0), p(a, 0, DEEP), p(c, 0, DEEP)]);
  });
  const s = (x, y, z) => [[x, -1, 2], [0.05 * x, y, z]];
  const [y0, y1, z1] = [-0.095, 0.004, 0.075];
  u.quad([0, 0, 1], [s(-1, y0, z1), s(1, y0, z1), s(1, y1, z1), s(-1, y1, z1)]);
  u.quad([0, 1, 0], [s(-1, y1, z1), s(1, y1, z1), s(1, y1, 0), s(-1, y1, 0)]);
  u.quad([0, -1, 0], [s(-1, y0, 0), s(1, y0, 0), s(1, y0, z1), s(-1, y0, z1)]);
  u.quad([1, 0, 0], [s(1, y0, z1), s(1, y0, 0), s(1, y1, 0), s(1, y1, z1)]);
  u.quad([-1, 0, 0], [s(-1, y0, 0), s(-1, y0, z1), s(-1, y1, z1), s(-1, y1, 0)]);
  return u.geometry();
}

/** Two leaves, 0 … 1 from the hinge. */
export function shutterUnit() {
  const u = new Unit();
  const t = 0.034;
  for (const s of [-1, 1]) {
    const p = (x, y, z) => [[s, y, 0], [x, y * 0.03, z]];
    const [a, c] = s > 0 ? [0, 1] : [1, 0];         // left and right end as seen from outside
    u.quad([0, 0, 1], [p(a, -1, t), p(c, -1, t), p(c, 1, t), p(a, 1, t)]);
    u.quad([1, 0, 0], [p(c, -1, t), p(c, -1, 0), p(c, 1, 0), p(c, 1, t)]);
    u.quad([-1, 0, 0], [p(a, -1, 0), p(a, -1, t), p(a, 1, t), p(a, 1, 0)]);
    u.quad([0, 1, 0], [p(a, 1, t), p(c, 1, t), p(c, 1, 0), p(a, 1, 0)]);
    u.quad([0, -1, 0], [p(a, -1, 0), p(c, -1, 0), p(c, -1, t), p(a, -1, t)]);
  }
  return u.geometry();
}

/** Box of a roller blind above the window. */
export function rollerUnit() {
  const u = new Unit();
  const [y0, y1, z] = [0, 0.2, 0.11];
  const p = (x, y, d) => [[x, 1, 0], [0.06 * x, y, d]];
  u.quad([0, 0, 1], [p(-1, y0, z), p(1, y0, z), p(1, y1, z), p(-1, y1, z)]);
  u.quad([0, 1, 0], [p(-1, y1, z), p(1, y1, z), p(1, y1, 0), p(-1, y1, 0)]);
  u.quad([0, -1, 0], [p(-1, y0, 0), p(1, y0, 0), p(1, y0, z), p(-1, y0, z)]);
  u.quad([1, 0, 0], [p(1, y0, z), p(1, y0, 0), p(1, y1, 0), p(1, y1, z)]);
  u.quad([-1, 0, 0], [p(-1, y0, 0), p(-1, y0, z), p(-1, y1, z), p(-1, y1, 0)]);
  return u.geometry();
}

/** Colour of the stone around an opening: what the façade shader paints there (linear 0 … 1 → bytes to the power of 1 / 2.2). */
export function stoneOf(styleName, trim) {
  const old = STONE_STYLES.includes(styleName);
  const [to, by] = old ? [[0.66, 0.62, 0.54], 0.75] : [[0.8, 0.8, 0.8], 0.4];
  return trim.map((v, k) => 255 * (linear(v) + (to[k] - linear(v)) * by) ** (1 / 2.2));
}

/** Numbers of an instance: place and turn (x, y, z, nx, nz), size (4), look (4), colour (3). */
const STRIDE = 16;

/** One list of instances, `STRIDE` numbers each, for each of the three meshes from the openings of a house. */
export function instancesOf(openings, styleName, trim, seed) {
  const out = [[], [], []];
  const stone = stoneOf(styleName, trim);
  const put = (k, o, size, look, tint) => out[k].push([o.x, o.y, o.z, o.nx, o.nz, ...size, ...look, ...tint]);
  for (const o of openings) {
    if (o.kind === OPENING.SHOP || o.kind === OPENING.GARAGE) continue;
    const window = o.kind === OPENING.WINDOW;
    if (o.frame > 0.03) put(0, o, [o.w / 2, o.h / 2, o.frame, window ? 1 : 0], [0, ((o.col * 7 + o.storey * 3 + seed) % 17) / 17, 0, 0], stone);
    if (o.shutter > 0) {
      const turn = 0.03 + 0.20 * (((o.col * 5 + o.storey * 11 + o.seed) % 13) / 13) ** 2;
      put(1, o, [o.w / 2, o.h / 2, o.shutter, o.frame * 0.5], [1, turn, o.shut ? 1 : 0, 0], bytes(ACCENTS[o.accent]));
    }
    if (o.box) put(2, o, [o.w / 2, o.h / 2, o.frame, 0], [2, 0, 0, 0], BOX);
  }
  return out;
}

/** A growing list of instances in one typed array that is kept. */
class Heap {
  constructor() {
    this.array = new Float32Array(STRIDE * 512);
    this.n = 0;
  }

  /** Instance i of the numbers of a house. */
  add(from, i) {
    const o = STRIDE * this.n++;
    if (o === this.array.length) {
      const more = new Float32Array(2 * o);
      more.set(this.array);
      this.array = more;
    }
    const { array } = this;
    for (let k = 0, j = STRIDE * i; k < STRIDE; k++) array[o + k] = from[j + k];
  }
}

/** What a mesh is told, with room for `room` instances. */
const sheetOf = (room) => ({ n: 0, casting: 0, room, matrix: new Float32Array(16 * room), size: new Float32Array(4 * room), look: new Float32Array(4 * room), tint: new Uint8Array(4 * room) });
const PACK = 600;                                   // instances written between two looks at the clock
const NOTHING = [new Float32Array(0), new Float32Array(0), new Float32Array(0)];

export class Kit {
  /**
   * @param {object} ctx @param {import('three').Material} material `kitMaterial`
   * @param {{ value: import('three').Vector4 }} uniform `uKit`
   * @param {(x: number, z: number, r: number) => object[]} housesNear `[{ key, layout() → { b, panels } }]`
   * @param {(camera: object) => boolean} [distant] cameras of shadow maps that need no surrounds, as for `Batch`
   */
  constructor(ctx, material, uniform, palettes, housesNear, distant = () => false) {
    Object.assign(this, { ctx, material, uniform, palettes, housesNear, distant });
    this.group = new Group();
    this.group.name = 'buildings.kit';
    this.meshes = [surroundUnit(), shutterUnit(), rollerUnit()].map((g, k) => this._mesh(g, k, 64));
    this.cache = new Map();                         // house → its instances for each mesh, `STRIDE` numbers each
    // Memory of the job, of which there is one at a time: what casts a shadow, what does not, and both one after the other as the meshes take it.
    this.near = this.meshes.map(() => new Heap());
    this.rest = this.meshes.map(() => new Heap());
    this.ready = this.meshes.map(() => sheetOf(64));
    this.at = null;
    this.reach = 0;
    this.cast = 0;
    this.busy = false;
    this.turn = 0;
    uniform.value.set(0, 0, 0, 0);
  }

  _mesh(geometry, k, capacity) {
    const mesh = new InstancedMesh(geometry, this.material, capacity);
    mesh.name = 'buildings.kit.' + ['surround', 'shutter', 'roller'][k];
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    geometry.setAttribute('iSize', new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage));
    geometry.setAttribute('iLook', new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage));
    geometry.setAttribute('iTint', new InstancedBufferAttribute(new Uint8Array(capacity * 4), 4, true).setUsage(DynamicDrawUsage));
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = k < 2;                        // roller boxes lie too flat to be worth a call
    mesh.userData = { all: 0, casting: 0 };
    // The nearest ones come first: only they are drawn into the shadow map.
    mesh.onBeforeShadow = (...a) => { mesh.count = this.distant(a[3]) ? 0 : mesh.userData.casting; };
    mesh.onAfterShadow = () => { mesh.count = mesh.userData.all; };
    this.group.add(mesh);
    return mesh;
  }

  /** Tier: metres around the focus that are built, and that cast shadows; 0: none. */
  setReach(reach, cast) {
    this.reach = reach;
    this.cast = cast;
    this.at = null;
    this.turn++;
    this.busy = false;
    if (!reach) this._clear();
  }

  _clear() {
    this.uniform.value.w = 0;
    for (const m of this.meshes) {
      m.userData.all = m.userData.casting = m.count = 0;
      m.visible = false;
    }
    this.cache.clear();
  }

  /** Houses came or went: look again. */
  stale() {
    this.at = null;
  }

  /** Every frame: ask for a new list when the focus has moved. */
  update(x, z) {
    if (!this.reach || this.busy) return;
    const now = this.ctx.time?.realNow ?? 0;
    if (this.at) {
      const way = Math.hypot(this.at.x - x, this.at.z - z);
      if (way < MOVE || (way < FAST.move && way > FAST.speed * (now - this.at.t))) return;
    }
    this.busy = true;
    this.at = { x, z, t: now };
    const turn = ++this.turn;
    this.ctx.scheduler.add(() => this._build(x, z, turn), { priority: 1, label: 'buildings.kit' });
  }

  * _build(x, z, turn) {
    const due = pacer(1);
    try {
      const { reach, cast, cache, palettes, near, rest, ready } = this;
      for (let k = 0; k < 3; k++) near[k].n = rest[k].n = 0;
      const seen = new Set();
      for (const house of this.housesNear(x, z, reach + 25)) {
        seen.add(house.key);
        let made = cache.get(house.key);
        if (!made) {
          const { b, panels } = house.layout();
          if (due()) yield;
          if (turn !== this.turn) return;
          made = b.is.blank ? NOTHING : instancesOf(openingsOf(b, panels), b.style.name, palettes[b.palette].trim, b.seed & 255).map((list) => Float32Array.from(list.flat()));
          cache.set(house.key, made);
        }
        for (let k = 0; k < 3; k++) {
          const all = made[k];
          for (let i = 0; STRIDE * i < all.length; i++) {
            const dx = all[STRIDE * i] - x;
            const dz = all[STRIDE * i + 2] - z;
            const d2 = dx * dx + dz * dz;
            if (d2 < reach * reach) (d2 < cast * cast ? near : rest)[k].add(all, i);
          }
        }
        if (due()) yield;
        if (turn !== this.turn) return;
      }
      for (const key of cache.keys()) if (!seen.has(key)) cache.delete(key);
      for (let k = 0; k < 3; k++) {
        const n = near[k].n + rest[k].n;
        if (n > ready[k].room) ready[k] = sheetOf(Math.ceil((n * 1.4) / 64) * 64);
        const sheet = ready[k];
        sheet.n = n;
        sheet.casting = near[k].n;
        for (let i = 0; i < n; i += PACK) {
          pack(near[k], sheet, 0, i, i + PACK);
          pack(rest[k], sheet, near[k].n, i, i + PACK);
          if (due()) yield;
          if (turn !== this.turn) return;
        }
      }
      yield;
      if (turn !== this.turn) return;
      for (let k = 0; k < 3; k++) this._show(k, ready[k]);    // in one step with the uniform
      this.uniform.value.set(x, 0, z, reach);
    } finally {
      if (turn === this.turn) this.busy = false;
    }
  }

  _show(k, { n, casting, matrix, size, look, tint }) {
    let mesh = this.meshes[k];
    if (n > mesh.instanceMatrix.count) {
      const geometry = mesh.geometry.clone();
      for (const name of ['iSize', 'iLook', 'iTint']) geometry.deleteAttribute(name);
      this.group.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
      mesh = this.meshes[k] = this._mesh(geometry, k, Math.ceil(n * 1.4 / 64) * 64);
    }
    const { iSize, iLook, iTint } = mesh.geometry.attributes;
    send(mesh.instanceMatrix, matrix, n);
    send(iSize, size, n);
    send(iLook, look, n);
    send(iTint, tint, n);
    Object.assign(mesh.userData, { all: n, casting });
    mesh.count = n;
    mesh.visible = n > 0;
  }

  /** `{ surrounds, shutters, rollers, casting, triangles }` */
  count() {
    const [a, c, r] = this.meshes;
    const triangles = this.meshes.reduce((s, m) => s + (m.userData.all * m.geometry.index.count) / 3, 0);
    return { surrounds: a.userData.all, shutters: c.userData.all, rollers: r.userData.all, casting: this.meshes.map((m) => m.userData.casting), triangles };
  }

  dispose() {
    this.turn++;
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    this.group.removeFromParent();
    this.material.dispose();
    this.cache.clear();
  }
}

function send(to, from, n) {
  const part = from.subarray(0, n * to.itemSize);
  to.array.set(part);
  to.clearUpdateRanges();
  to.addUpdateRange(0, part.length);
  to.needsUpdate = true;
}

/** Instances from…to − 1 of a heap into a sheet, the first of the heap at place `at`. */
function pack({ array, n }, { matrix, size, look, tint }, at, from, to) {
  for (let i = from; i < Math.min(n, to); i++) {
    const o = STRIDE * i;
    const m = 16 * (at + i);
    const q = 4 * (at + i);
    const nx = array[o + 3];
    const nz = array[o + 4];
    matrix[m] = matrix[m + 10] = nz;
    matrix[m + 2] = -nx;
    matrix[m + 8] = nx;
    matrix[m + 5] = matrix[m + 15] = 1;
    matrix[m + 1] = matrix[m + 3] = matrix[m + 4] = matrix[m + 6] = matrix[m + 7] = matrix[m + 9] = matrix[m + 11] = 0;
    for (let c = 0; c < 3; c++) matrix[m + 12 + c] = array[o + c];
    for (let c = 0; c < 4; c++) {
      size[q + c] = array[o + 5 + c];
      look[q + c] = array[o + 9 + c];
      tint[q + c] = c < 3 ? array[o + 13 + c] : 255;
    }
  }
}
