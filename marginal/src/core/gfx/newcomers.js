/**
 * Things that come into the scene while the game runs, with a material nobody has drawn yet: its program is made before they are seen, in
 * the driver's own time, and they appear when it is ready, a few hundredths of a second later. Else the first frame that shows them
 * would stand still until the driver has finished. The same for what gets another material when the tier changes.
 */
import { adopt, castersOf, finished, lacksDepth } from './casters.js';

/** Has the material a program for this kind of object, and has not changed since it was drawn? */
const fits = (m, p, o) => finished(p) && (p.__version === undefined || p.__version === m.version) && p.batching === (o.isBatchedMesh === true) && p.instancing === (o.isInstancedMesh === true) && p.skinning === (o.isSkinnedMesh === true)
  && (!o.isInstancedMesh || p.instancingColor === (o.instanceColor !== null));

/** Will the next draw of this object ask for a program that it has not got? @param {import('./index.js').Gfx} gfx */
export function lacksProgram({ renderer: { properties }, lights }, o) {
  if (lights.sun.castShadow) adopt(o);
  if (!o.material || !o.geometry?.attributes?.position) return false;
  for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && !fits(m, properties.get(m), o)) return true;
  return lights.sun.castShadow && lacksDepth(o, properties);
}

/** Is one of the programs of this object not among the old ones, or still being made? */
function pending({ renderer: { properties }, lights }, old, o) {
  const late = (m) => { const p = m && properties.get(m); return !!p && p.currentProgram !== undefined && (!old.has(p.currentProgram) || !finished(p)); };
  return [o.material].flat().some(late) || (lights.sun.castShadow && o.castShadow && late(o.customDepthMaterial));
}

export class Newcomers {
  /** @param {import('./index.js').Gfx} gfx */
  constructor(gfx) {
    this.gfx = gfx;
    /** Things that were held back, for tests and the report. */
    this.count = 0;
    this._seen = new WeakSet();                        // objects with the listener
    this._waiting = new Map();                         // object → its layers
    this._watching = false;
    this._sweeps = 0;
    this._asked = new WeakMap();                       // object → the material it was looked at with since the tier has changed
    this._added = ({ child }) => this._look(child);
  }

  /** From now on. Everything that is in the scene already has been drawn (`Gfx.compile`). */
  watch() {
    this._watching = true;
    this.gfx.scene.traverse((o) => this._listen(o));
  }

  /** The tier has changed: for some frames systems give things that stand in the scene already new materials. */
  sweep(frames = 45) {
    if (!this._watching) return;
    this._sweeps = frames;
    this._asked = new WeakMap();
  }

  /** Before each drawing. */
  frame() {
    if (!this._sweeps) return;
    this._look(this.gfx.scene);
    if (!--this._sweeps) this._asked = new WeakMap();
  }

  _listen(o) {
    if (this._seen.has(o)) return;
    this._seen.add(o);
    o.addEventListener('childadded', this._added);
  }

  _look(child) {
    let fresh = null;
    child.traverse((o) => {
      this._listen(o);
      if (!this._waiting.has(o) && this._asked.get(o) !== o.material && lacksProgram(this.gfx, o)) (fresh ||= []).push(o);
    });
    if (fresh && this._inScene(child)) this._hold(fresh);
  }

  _inScene(o) {
    while (o.parent) o = o.parent;
    return o === this.gfx.scene;
  }

  _hold(asked) {
    const { renderer, scene, camera, sceneRT, lights, shade, ctx } = this.gfx;
    const before = renderer.getRenderTarget();
    const old = new Set(renderer.info.programs);
    const own = { traverse: (fn) => asked.forEach(fn), traverseVisible() {} };
    for (const o of asked) if (this._sweeps) this._asked.set(o, o.material);
    let ready;
    try {
      renderer.setRenderTarget(sceneRT);
      ready = [renderer.compileAsync(own, camera, scene)];
      if (lights.sun.castShadow && lights.sun.shadow.map) {
        renderer.setRenderTarget(lights.sun.shadow.map);
        ready.push(renderer.compileAsync(castersOf(own, renderer.properties), camera, shade));
      }
    } finally {
      renderer.setRenderTarget(before);
    }
    // Not what has a new material, but no new program and none that is still being made for something else.
    const list = asked.filter((o) => pending(this.gfx, old, o));
    if (!list.length) return;
    this.count += list.length;
    for (const o of list) {
      this._waiting.set(o, o.layers.mask);
      o.layers.mask = 0;
    }
    const show = () => {
      for (const o of list) {
        if (o.layers.mask === 0) o.layers.mask = this._waiting.get(o);
        this._waiting.delete(o);
      }
    };
    Promise.all(ready).then(show, (error) => {
      show();
      ctx.debug.error('core', error, 'compile');
    });
  }
}
