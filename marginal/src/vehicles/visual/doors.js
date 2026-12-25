/**
 * Front doors that open. The triangles of a door are marked in the model (`TAG.doorL`, `TAG.doorR`); a car whose doors are shut is drawn as ever, in one
 * piece. While one stands open the body is drawn without it, and the door as a mesh of its own that turns about its hinge. Both share the vertices of
 * the model, or of the dented copy: all that is made is an index, once for a model.
 */
import { BufferAttribute, BufferGeometry, Matrix4, Object3D } from 'three';
import { TAG } from './mesh.js';
import { designOf } from './designs.js';
import { hasOverlay, makeMeshes } from './library.js';
import { Shell } from './shell.js';
import { entryOf } from './models.js';

/** Radians of a door that is wide open. */
export const WIDE = 1.08;
const TAGS = { '-1': TAG.doorL, 1: TAG.doorR };
const known = new Map();
const move = new Matrix4();

/** Hinges of the front doors of a type, vehicle frame: `{ '-1': { x, y, z }, 1: … }`; null for a type without doors. @param {string} name of a model */
export function hingesOf(name) {
  const id = name.split(':', 1)[0];
  if (!known.has(id)) {
    const design = designOf(name); const door = design?.doors?.[0];
    if (!door || design.bus) known.set(id, null);
    else { const shell = new Shell(entryOf(name).dims, design); const x = shell.sideX(door.n0, 0.75) - 0.015; const z = door.n0 + shell.z0 + 0.012; known.set(id, { '-1': { x: -x, y: 0.75, z }, 1: { x, y: 0.75, z } }); }
  }
  return known.get(id);
}

/** The index of a model in parts: the body without the doors of `mask` (1 left, 2 right), and each of these doors. Kept with the model. */
function partsOf(model, mask) {
  const all = model.doorParts ??= new Map(); let parts = all.get(mask);
  if (parts) return parts;
  const { index, tags, split, main, glass, proxy } = model; const n = tags.length; const Type = index.constructor;
  const gone = (t) => (t === TAG.doorL && mask & 1) || (t === TAG.doorR && mask & 2);
  const make = (keep, caster) => {                             // solid, then what is blended, then the shadow caster, as `drawBody`, `drawGlass` and the shadow pass want them
    const out = []; let cut = 0; let clear = 0;
    for (let i = 0; i < main; i += 3) { if (i === split) cut = out.length; if (keep(tags[index[i]])) { out.push(index[i], index[i + 1], index[i + 2]); if (i >= main - glass) clear += 3; } }
    if (split >= main) cut = out.length;
    const visible = out.length; if (caster) for (let i = main; i < main + proxy; i++) out.push(index[i]);
    return { attribute: new BufferAttribute(n > 65535 ? new Uint32Array(out) : new Type(out), 1), data: { main: visible, glass: clear, split: cut, layered: model.layered, proxy: caster ? proxy : 0 } };
  };
  parts = { body: make((t) => !gone(t), true), '-1': mask & 1 ? make((t) => t === TAG.doorL, false) : null, 1: mask & 2 ? make((t) => t === TAG.doorR, false) : null };
  all.set(mask, parts); return parts;
}

/** A geometry with the attributes of another and an index of its own. */
function share(g, part) {
  const o = new BufferGeometry(); for (const name in g.attributes) o.setAttribute(name, g.attributes[name]);
  o.setIndex(part.attribute); o.userData = { ...part.data }; o.boundingBox = g.boundingBox; o.boundingSphere = g.boundingSphere; o.setDrawRange(0, part.data.split);
  return o;
}
/** Free it without what it shares. */
function drop(g) { for (const name in g.attributes) g.deleteAttribute(name); g.setIndex(null); g.dispose(); }

/** The doors of one vehicle visual, made when the first opens. */
export class Doors {
  /** @param {object} visual a `VehicleVisual` */
  constructor(visual) { this.visual = visual; this.open = { '-1': 0, 1: 0 }; this.hinged = {}; this.body = null; this.of = null; this.mask = 0; }

  /** @param {-1|1} side left or right @param {number} amount 0 shut … 1 wide open @returns {boolean} whether there is such a door */
  set(side, amount) {
    const hinges = hingesOf(this.visual.model); if (!hinges || !(side in this.open)) return false;
    const a = Math.min(Math.max(Number(amount) || 0, 0), 1); if (a === this.open[side]) return true;
    this.open[side] = a; this.refresh();
    const h = this.hinged[side]; if (h) h.group.rotation.y = side * a * WIDE;
    return true;
  }

  /** After the level, the dents or the doors have changed: does the vehicle draw itself in parts, and from which vertices? */
  refresh() {
    const { visual } = this; const { _mesh: mesh, _glass: glass, _lib: lib } = visual; const level = visual._drawn; const g = visual._geometries[level];
    const mask = (this.open[-1] > 0 ? 1 : 0) | (this.open[1] > 0 ? 2 : 0); const model = lib.model(visual.model, level); const possible = mask && level !== 3 && level !== 2;
    if (!possible) { this._clear(); if (mesh.geometry !== g) mesh.geometry = glass.geometry = g; return; }
    if (this.of === g && this.mask === mask && mesh.geometry === this.body && this.at === g.attributes.position) return;
    this._clear(); const parts = partsOf(model, mask); this.of = g; this.mask = mask; this.at = g.attributes.position;
    this.body = mesh.geometry = glass.geometry = share(g, parts.body);
    for (const side of [-1, 1]) {
      if (!parts[side]) continue;
      const at = hingesOf(visual.model)[side]; const geometry = share(g, parts[side]); const m = makeMeshes(lib, geometry, 1, 'door');
      m.mesh.setMatrixAt(0, move.makeTranslation(-at.x, -at.y, -at.z)); m.mesh.frustumCulled = m.glass.frustumCulled = false; m.mesh.castShadow = false; m.mesh.material = mesh.material; m.glass.material = glass.material; m.glass.visible = hasOverlay(geometry.userData);
      const group = new Object3D(); group.name = 'vehicle.door'; group.position.set(at.x, at.y, at.z); group.rotation.y = side * this.open[side] * WIDE; group.add(m.mesh, m.glass); visual.object3D.add(group);
      this.hinged[side] = { group, geometry, ...m };
    }
  }

  /** Seen as the body is. */
  show(visible) { for (const side of [-1, 1]) { const h = this.hinged[side]; if (h) h.group.visible = visible; } }

  _clear() {
    for (const side of [-1, 1]) { const h = this.hinged[side]; if (!h) continue; this.visual.object3D.remove(h.group); drop(h.geometry); h.mesh.dispose(); h.glass.dispose(); this.hinged[side] = null; }
    if (this.body) { drop(this.body); this.body = null; }
    this.of = null;
  }

  dispose() { this._clear(); }
}
